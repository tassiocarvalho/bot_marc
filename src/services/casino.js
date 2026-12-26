/**
 * 🎰 Cassino 777 do grupo.
 *
 * Caça-níquel de 3 rolos. Cada giro cobra uma taxa que vai pro *pote* do grupo.
 * O pote começa em 10000 e acumula a cada giro. Prêmios por trio:
 *   7️⃣7️⃣7️⃣ → leva o pote inteiro (reseta pra 10000)
 *   💲💲💲 → leva 30% do pote
 *   😁😁😁 → leva 10% do pote
 * O pote nunca cai abaixo de 10000 (o "ponto 0"): depois de um prêmio parcial,
 * se baixaria de 10000, fica em 10000.
 *
 * O gold dos jogadores é movido pelo serviço de gold (taxa debitada, prêmio
 * creditado). Aqui guardamos só o pote, o limite de giros e quanto cada um já
 * ganhou (pro rank), em database/casino.json.
 *
 * @author bot_marc
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addGold, getGold, spendGold } from "./gold.js";
import { depositBanco } from "./banco.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let casinoFile = path.resolve(__dirname, "..", "..", "database", "casino.json");

/** Troca o arquivo de dados (usado nos testes). */
export function setCasinoFile(filePath) {
  casinoFile = filePath;
}

// ───────────────────────── AJUSTES DO CASSINO ──────────────────────────
export const CASINO_SEED = 10000; // pote inicial, piso e valor do reset do jackpot
export const CASINO_FEE = 25; // taxa por giro (vai pro pote)
export const CASINO_MIN_BALANCE = 100; // só joga quem tem ACIMA disso
export const CASINO_SPINS_PER_WINDOW = 5; // giros grátis por janela, por pessoa
export const CASINO_WINDOW_MS = 3 * 60 * 60 * 1000; // janela de 3 horas
export const CASINO_EXTRA_SPIN_PRICE = 150; // preço de 1 giro extra comprado
export const CASINO_EXTRA_SPIN_MAX_BUY = 20; // quantos giros extras dá pra comprar de uma vez

// Chances de cada trio (o resto é derrota). Ganha algo ~1 em 7 giros.
export const CASINO_JACKPOT_CHANCE = 0.02; // 7️⃣7️⃣7️⃣ → pote inteiro (1 em 50)
export const CASINO_PRIZE50_CHANCE = 0.08; // 💲💲💲 → 30% do pote (~1 em 12)
export const CASINO_PRIZE20_CHANCE = 0.05; // 😁😁😁 → 10% do pote (1 em 20)

const SEVEN = "7️⃣";
const DOLLAR = "💲";
const GRIN = "😁";

// Símbolos que aparecem nos rolos (os 3 premiados + enfeites).
export const SYMBOLS = [SEVEN, DOLLAR, GRIN, "🍒", "🍋", "💎", "⭐"];

const MINUTE = 60 * 1000;

// ─────────────────────────── PERSISTÊNCIA ──────────────────────────────
function readAll() {
  try {
    return JSON.parse(fs.readFileSync(casinoFile, "utf8"));
  } catch {
    return {};
  }
}

function writeAll(data) {
  fs.mkdirSync(path.dirname(casinoFile), { recursive: true });
  fs.writeFileSync(casinoFile, JSON.stringify(data, null, 2), "utf8");
}

function getGroup(all, groupId) {
  if (!all[groupId]) {
    all[groupId] = { pool: CASINO_SEED, players: {} };
  }

  if (typeof all[groupId].pool !== "number") {
    all[groupId].pool = CASINO_SEED;
  }
  // Piso: nunca abaixo do seed (vale também pra grupos de antes do novo piso).
  if (all[groupId].pool < CASINO_SEED) {
    all[groupId].pool = CASINO_SEED;
  }

  all[groupId].players ??= {};
  return all[groupId];
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

function shuffle(reels) {
  for (let i = reels.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [reels[i], reels[j]] = [reels[j], reels[i]];
  }
  return reels;
}

/** Rolos de uma derrota: nunca um trio; às vezes um par pra dar aquele "quase!". */
function losingReels() {
  // 18% de chance de um "quase" com um par de símbolo premiado.
  if (Math.random() < 0.18) {
    const pair = pick([SEVEN, DOLLAR, GRIN]);
    const other = pick(SYMBOLS.filter((symbol) => symbol !== pair));
    return shuffle([pair, pair, other]);
  }

  let reels = [pick(SYMBOLS), pick(SYMBOLS), pick(SYMBOLS)];

  // Garante que um giro perdedor nunca mostre um trio.
  while (reels[0] === reels[1] && reels[1] === reels[2]) {
    reels = [pick(SYMBOLS), pick(SYMBOLS), pick(SYMBOLS)];
  }

  return reels;
}

// ─────────────────────────── LEITURA ───────────────────────────────────
export function getPool(groupId) {
  const all = readAll();
  return all[groupId]?.pool ?? CASINO_SEED;
}

/** Quantos giros GRÁTIS a pessoa ainda tem na janela atual. */
export function spinsLeft(groupId, player, now = Date.now()) {
  const all = readAll();
  const recent = (all[groupId]?.players?.[player]?.spins || []).filter(
    (time) => now - time < CASINO_WINDOW_MS,
  );

  return Math.max(0, CASINO_SPINS_PER_WINDOW - recent.length);
}

/** Quantos giros EXTRAS comprados a pessoa tem guardados (não expiram). */
export function extraSpins(groupId, player) {
  const all = readAll();
  return all[groupId]?.players?.[player]?.bonusSpins || 0;
}

/**
 * Compra giros extras do cassino (guardados, não expiram). O gold vai pro banco
 * central (como os outros gastos). Usados só depois de acabarem os grátis da hora.
 */
export function buyCasinoSpins(groupId, player, quantity = 1, now = Date.now()) {
  const qty = Math.max(1, Math.min(CASINO_EXTRA_SPIN_MAX_BUY, Math.floor(Number(quantity) || 1)));
  const price = CASINO_EXTRA_SPIN_PRICE * qty;

  const paid = spendGold(groupId, player, price);
  if (!paid.ok) {
    return { outcome: "NO_GOLD", price, have: paid.have, qty };
  }

  // Metade do valor engorda o pote do cassino; a outra metade vai pro banco central.
  const toPool = Math.floor(price / 2);
  const toBanco = price - toPool;
  depositBanco(groupId, toBanco);

  const all = readAll();
  const group = getGroup(all, groupId);
  const stats = (group.players[player] ??= { spins: [], won: 0, jackpots: 0 });
  stats.bonusSpins = (stats.bonusSpins || 0) + qty;
  group.pool += toPool;
  writeAll(all);

  return {
    outcome: "BOUGHT",
    qty,
    price,
    toPool,
    toBanco,
    pool: group.pool,
    total: paid.total,
    bonusSpins: stats.bonusSpins,
    freeLeft: spinsLeft(groupId, player, now),
  };
}

/** Ranking de quem mais ganhou no cassino do grupo. */
export function getCasinoRanking(groupId) {
  const all = readAll();
  const players = all[groupId]?.players || {};

  return Object.entries(players)
    .map(([player, stats]) => ({
      player,
      won: stats.won || 0,
      jackpots: stats.jackpots || 0,
    }))
    .filter((entry) => entry.won > 0)
    .sort((a, b) => b.won - a.won || b.jackpots - a.jackpots);
}

// ─────────────────────────── GIRO ──────────────────────────────────────
/**
 * Dá um giro. Cobra a taxa, soma no pote e sorteia o jackpot.
 *
 * @returns {object} { outcome: "WIN"|"LOSS"|"LIMIT"|"NO_GOLD", reels, pool, ... }
 */
export function spin(groupId, player, now = Date.now()) {
  const all = readAll();
  const group = getGroup(all, groupId);
  const stats = (group.players[player] ??= { spins: [], won: 0, jackpots: 0 });

  // Limite de giros na janela: gasta os grátis da hora; esgotados, usa um giro
  // extra comprado (se tiver). Sem grátis e sem extra: bloqueia.
  const recent = (stats.spins || []).filter(
    (time) => now - time < CASINO_WINDOW_MS,
  );
  const freeAvailable = recent.length < CASINO_SPINS_PER_WINDOW;
  const usingBonus = !freeAvailable && (stats.bonusSpins || 0) > 0;

  if (!freeAvailable && !usingBonus) {
    const nextFreeAt = recent[0] + CASINO_WINDOW_MS;
    stats.spins = recent;
    writeAll(all);

    return {
      outcome: "LIMIT",
      waitMs: Math.max(MINUTE, nextFreeAt - now),
      spinsLeft: 0,
      bonusSpins: 0,
    };
  }

  // Só joga quem tem acima do saldo mínimo (além de cobrir a taxa).
  const balance = getGold(groupId, player);
  if (balance <= CASINO_MIN_BALANCE) {
    return { outcome: "MIN_BALANCE", min: CASINO_MIN_BALANCE, have: balance };
  }

  // Precisa ter a taxa.
  const paid = spendGold(groupId, player, CASINO_FEE);
  if (!paid.ok) {
    return { outcome: "NO_GOLD", need: CASINO_FEE, have: paid.have };
  }

  // Registra o giro e soma a taxa no pote. Giro grátis entra na janela; giro
  // extra comprado é descontado do estoque (não conta na janela da hora).
  if (usingBonus) {
    stats.bonusSpins = (stats.bonusSpins || 0) - 1;
    stats.spins = recent;
  } else {
    recent.push(now);
    stats.spins = recent;
  }
  group.pool += CASINO_FEE;

  const roll = Math.random();
  const spinsRemaining = Math.max(0, CASINO_SPINS_PER_WINDOW - recent.length);
  const bonusRemaining = stats.bonusSpins || 0;

  // Define o prêmio pelo sorteio. Faixas somadas (jackpot < 50% < 20%).
  let tier = null;
  if (roll < CASINO_JACKPOT_CHANCE) {
    tier = "JACKPOT";
  } else if (roll < CASINO_JACKPOT_CHANCE + CASINO_PRIZE50_CHANCE) {
    tier = "PRIZE50";
  } else if (
    roll <
    CASINO_JACKPOT_CHANCE + CASINO_PRIZE50_CHANCE + CASINO_PRIZE20_CHANCE
  ) {
    tier = "PRIZE20";
  }

  if (tier) {
    let prize;
    let reels;

    if (tier === "JACKPOT") {
      // Leva o pote inteiro e reseta pro piso.
      prize = group.pool;
      reels = [SEVEN, SEVEN, SEVEN];
      group.pool = CASINO_SEED;
    } else {
      const percent = tier === "PRIZE50" ? 0.3 : 0.1;
      prize = Math.floor(group.pool * percent);
      reels = tier === "PRIZE50" ? [DOLLAR, DOLLAR, DOLLAR] : [GRIN, GRIN, GRIN];
      // O pote nunca cai abaixo do piso (o "ponto 0").
      group.pool = Math.max(CASINO_SEED, group.pool - prize);
    }

    const total = addGold(groupId, player, prize);
    stats.won = (stats.won || 0) + prize;
    if (tier === "JACKPOT") stats.jackpots = (stats.jackpots || 0) + 1;

    writeAll(all);
    return {
      outcome: "WIN",
      tier,
      reels,
      prize,
      pool: group.pool,
      total,
      spinsLeft: spinsRemaining,
      bonusSpins: bonusRemaining,
    };
  }

  writeAll(all);

  // Giro perdido: a taxa vira "dinheiro perdido" e acumula no banco central
  // (que banca a loteria diária). Não mexe no pote do cassino.
  depositBanco(groupId, CASINO_FEE);

  return {
    outcome: "LOSS",
    reels: losingReels(),
    pool: group.pool,
    total: paid.total,
    spinsLeft: spinsRemaining,
    bonusSpins: bonusRemaining,
  };
}
