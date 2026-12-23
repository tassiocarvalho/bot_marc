/**
 * 🏦 Banco Central do grupo + Loteria diária.
 *
 * Todo gold "perdido" no grupo (aposta perdida no /trade, taxa perdida no
 * /cassino) some do jogador e vai ACUMULANDO aqui. O banco nunca cai abaixo de
 * um piso fixo (BANCO_FLOOR): depois de qualquer prêmio, se baixaria do piso,
 * volta pro piso. Ninguém saca do banco — ele só existe pra bancar a loteria.
 *
 * LOTERIA (estilo Caixa, 1 sorteio por dia e por grupo):
 *   Cartela de 1 a 10, cada um escolhe 6 números com /loteria.
 *   Os bilhetes do dia ficam guardados; o sorteio sai no FECHAMENTO — quando
 *   alguém abre a loteria depois da virada do dia (sem agendador). Aí sorteamos
 *   6 números e pagamos por acertos:
 *     6 acertos → leva TUDO que tem no banco (reseta pro piso)
 *     5 acertos → 30% do banco
 *     4 acertos → 10% do banco
 *     < 4       → nada
 *   Vários ganhadores do MESMO nível DIVIDEM o prêmio daquele nível em partes
 *   iguais. Um ganhador de 6 "varre" o banco: nesse dia o 5 e o 4 não pagam.
 *
 * Tudo por grupo, em database/banco.json.
 *
 * @author bot_marc
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addGold } from "./gold.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let bancoFile = path.resolve(__dirname, "..", "..", "database", "banco.json");

/** Troca o arquivo de dados (usado nos testes). */
export function setBancoFile(filePath) {
  bancoFile = filePath;
}

// ───────────────────────── AJUSTES DO BANCO/LOTERIA ────────────────────
export const BANCO_FLOOR = 20000; // piso fixo: o banco nunca fica abaixo disso
export const LOTTERY_POOL = 10; // cartela de 1 a 10
export const LOTTERY_PICKS = 6; // cada um escolhe 6
/** Acertos → fração do banco que aquele nível paga (6 = tudo). */
export const LOTTERY_TIERS = { 6: 1, 5: 0.3, 4: 0.1 };

// Seam de teste: força os números sorteados na próxima resolução.
let forcedDraw = null;
/** Só para testes: fixa o próximo sorteio. */
export function __forceDraw(numbers) {
  forcedDraw = numbers ? [...numbers] : null;
}

const dayKey = (now) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
    new Date(now),
  );

// ─────────────────────────── PERSISTÊNCIA ──────────────────────────────
function readAll() {
  try {
    return JSON.parse(fs.readFileSync(bancoFile, "utf8"));
  } catch {
    return {};
  }
}

function writeAll(data) {
  fs.mkdirSync(path.dirname(bancoFile), { recursive: true });
  fs.writeFileSync(bancoFile, JSON.stringify(data, null, 2), "utf8");
}

function getGroup(all, groupId) {
  if (!all[groupId]) {
    all[groupId] = { balance: BANCO_FLOOR, round: null, lastResult: null };
  }
  if (typeof all[groupId].balance !== "number") {
    all[groupId].balance = BANCO_FLOOR;
  }
  if (all[groupId].balance < BANCO_FLOOR) {
    all[groupId].balance = BANCO_FLOOR;
  }
  return all[groupId];
}

// ─────────────────────────── BANCO ─────────────────────────────────────
/** Saldo atual do banco (nunca abaixo do piso). */
export function getBanco(groupId) {
  const all = readAll();
  return Math.max(BANCO_FLOOR, all[groupId]?.balance ?? BANCO_FLOOR);
}

/** Deposita gold perdido (trade/cassino) no banco central. */
export function depositBanco(groupId, amount) {
  const value = Math.floor(Number(amount) || 0);
  if (!groupId || value <= 0) return getBanco(groupId);

  const all = readAll();
  const group = getGroup(all, groupId);
  group.balance += value;
  writeAll(all);
  return group.balance;
}

// ─────────────────────────── LOTERIA ───────────────────────────────────
/** Sorteia `count` números distintos de 1..pool (Fisher-Yates). */
function drawNumbers(count = LOTTERY_PICKS, pool = LOTTERY_POOL, rnd = Math.random) {
  const nums = Array.from({ length: pool }, (_, i) => i + 1);
  for (let i = nums.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [nums[i], nums[j]] = [nums[j], nums[i]];
  }
  return nums.slice(0, count).sort((a, b) => a - b);
}

/** Valida os palpites: exatamente LOTTERY_PICKS números distintos em 1..POOL. */
export function parsePicks(tokens) {
  const list = Array.isArray(tokens) ? tokens : [];
  const nums = [];

  for (const token of list) {
    const n = Number.parseInt(token, 10);
    if (!Number.isInteger(n) || n < 1 || n > LOTTERY_POOL) return null;
    if (!nums.includes(n)) nums.push(n);
  }

  return nums.length === LOTTERY_PICKS ? nums.sort((a, b) => a - b) : null;
}

/**
 * Fecha a rodada aberta se ela for de um dia anterior: sorteia, divide e paga.
 * Retorna o resultado (pra anunciar) ou null se não havia nada pra fechar.
 */
function resolveIfDue(group, groupId, now) {
  const today = dayKey(now);
  const round = group.round;

  if (!round || round.day === today) return null;

  const tickets = Object.entries(round.tickets || {});
  if (!tickets.length) {
    group.round = null;
    return null;
  }

  const numbers = forcedDraw && forcedDraw.length === LOTTERY_PICKS
    ? [...forcedDraw].sort((a, b) => a - b)
    : drawNumbers();
  forcedDraw = null;

  // Agrupa jogadores por nº de acertos.
  const byHits = {};
  for (const [player, picks] of tickets) {
    const hits = picks.filter((n) => numbers.includes(n)).length;
    (byHits[hits] ??= []).push(player);
  }

  const balance = Math.max(BANCO_FLOOR, group.balance);
  const winners = [];
  let paid = 0;

  const payTier = (players, pot, hits) => {
    if (!players?.length || pot <= 0) return;
    const share = Math.floor(pot / players.length);
    if (share <= 0) return;
    for (const player of players) {
      addGold(groupId, player, share);
      winners.push({ player, hits, prize: share });
      paid += share;
    }
  };

  const jackpot = byHits[6] || [];
  if (jackpot.length) {
    // 6 acertos varre o banco inteiro (dividido entre os ganhadores de 6).
    payTier(jackpot, balance, 6);
    group.balance = BANCO_FLOOR;
  } else {
    payTier(byHits[5], Math.floor(balance * LOTTERY_TIERS[5]), 5);
    payTier(byHits[4], Math.floor(balance * LOTTERY_TIERS[4]), 4);
    group.balance = Math.max(BANCO_FLOOR, balance - paid);
  }

  const result = {
    day: round.day,
    numbers,
    winners: winners.sort((a, b) => b.hits - a.hits || b.prize - a.prize),
    totalTickets: tickets.length,
    bankBefore: balance,
    bankAfter: group.balance,
    totalPaid: paid,
  };

  group.round = null;
  group.lastResult = result;
  return result;
}

/**
 * Situação da loteria pra mostrar (também fecha a rodada vencida, se houver).
 */
export function lotteryStatus(groupId, player, now = Date.now()) {
  const all = readAll();
  const group = getGroup(all, groupId);
  const resolved = resolveIfDue(group, groupId, now);
  if (resolved) writeAll(all);

  const round = group.round;
  return {
    balance: group.balance,
    day: dayKey(now),
    played: !!round?.tickets?.[player],
    yourPicks: round?.tickets?.[player] || null,
    ticketCount: round ? Object.keys(round.tickets).length : 0,
    resolved,
    lastResult: group.lastResult || null,
  };
}

/**
 * Registra o bilhete do jogador no sorteio de hoje (1 por dia). Antes disso,
 * fecha a rodada do dia anterior, se estiver pendente.
 *
 * @returns {object} { outcome:"ENTERED"|"ALREADY"|"BAD_PICKS", resolved, ... }
 */
export function enterLottery(groupId, player, rawPicks, now = Date.now()) {
  const picks = parsePicks(rawPicks);
  if (!picks) return { outcome: "BAD_PICKS" };

  const all = readAll();
  const group = getGroup(all, groupId);
  const resolved = resolveIfDue(group, groupId, now);

  const today = dayKey(now);
  group.round ??= { day: today, tickets: {} };

  if (group.round.tickets[player]) {
    writeAll(all);
    return {
      outcome: "ALREADY",
      resolved,
      yourPicks: group.round.tickets[player],
      balance: group.balance,
      ticketCount: Object.keys(group.round.tickets).length,
    };
  }

  group.round.tickets[player] = picks;
  writeAll(all);

  return {
    outcome: "ENTERED",
    resolved,
    picks,
    balance: group.balance,
    ticketCount: Object.keys(group.round.tickets).length,
    day: today,
  };
}
