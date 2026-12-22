/**
 * Economia de GOLD do grupo. 🪙
 *
 * Tudo por grupo e por jogador, salvo em database/gold.json. As fontes de
 * ganho (primeira mensagem do dia, presente diário, pesca, pet) e os gastos
 * (escudo, roubo) passam todos por aqui, com limites para não dar pra burlar.
 *
 * @author bot_marc
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let goldFile = path.resolve(__dirname, "..", "..", "database", "gold.json");

/** Troca o arquivo de dados (usado nos testes). */
export function setGoldFile(filePath) {
  goldFile = filePath;
}

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

// ───────────────────────── AJUSTES DA ECONOMIA ─────────────────────────
// Primeira mensagem do dia (automático, silencioso): base + bônus de sequência.
export const DAILY_BASE = 10;
export const DAILY_STREAK_STEP = 2;
export const DAILY_STREAK_CAP = 20; // no máximo +40 de bônus

// Presente diário (/diario): caixa surpresa, uma vez por dia.
export const GIFT_MIN = 20;
export const GIFT_MAX = 120;
export const GIFT_JACKPOT_CHANCE = 0.05;
export const GIFT_JACKPOT_MULT = 3;

// Escudo (/escudo): protege contra roubo por um tempo, mas pode estilhaçar.
export const SHIELD_COST = 200;
export const SHIELD_HOURS = 12;
export const SHIELD_MAX_HOURS = 24; // teto ao renovar
export const SHIELD_BREAK_CHANCE = 0.25; // chance de cada ataque quebrar o escudo

// Doação (/doar): só pode doar quem tem ACIMA deste saldo.
export const DONATE_MIN_BALANCE = 100;

// Roubo (/roubar).
export const ROB_COOLDOWN = 2 * HOUR; // janela do ladrão (vale ROB_MAX_PER_WINDOW roubos)
export const ROB_MAX_PER_WINDOW = 3; // quantos roubos o ladrão pode dar na janela
export const ROB_SUCCESS_CHANCE = 0.7; // chance de dar certo
export const ROB_MIN_PERCENT = 0.12;
export const ROB_MAX_PERCENT = 0.3;
export const ROB_CAP = 500; // teto do que dá pra levar de uma vez
export const ROB_MIN_TARGET = 30; // só vale roubar quem tem pelo menos isso
export const ROB_FINE_MIN = 40; // multa paga ao alvo quando o roubo falha (aleatória)
export const ROB_FINE_MAX = 80;
// Sem proteção por alvo: qualquer um pode atacar qualquer um ao mesmo tempo.
// A única defesa é o escudo (/escudo); o freio do ladrão é o limite por janela.

// ─────────────────────────── PERSISTÊNCIA ──────────────────────────────
function readAll() {
  try {
    return JSON.parse(fs.readFileSync(goldFile, "utf8"));
  } catch {
    return {};
  }
}

function writeAll(data) {
  fs.mkdirSync(path.dirname(goldFile), { recursive: true });
  fs.writeFileSync(goldFile, JSON.stringify(data, null, 2), "utf8");
}

function freshAccount() {
  return {
    gold: 0,
    dailyMsg: { last: null, streak: 0 },
    dailyGift: { last: null },
    shieldUntil: 0,
    robLog: [],
  };
}

function getAccountFrom(group, player) {
  if (!group[player]) {
    group[player] = freshAccount();
  }

  return group[player];
}

const dayKey = (now) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
    new Date(now),
  );

// ─────────────────────────── LEITURA ───────────────────────────────────
/** Saldo atual (só leitura). */
export function getGold(groupId, player) {
  const all = readAll();

  return all[groupId]?.[player]?.gold || 0;
}

/** Conta completa, para mostrar saldo/escudo. */
export function getAccount(groupId, player, now = Date.now()) {
  const all = readAll();
  const account = all[groupId]?.[player] || freshAccount();

  return {
    gold: account.gold || 0,
    streak: account.dailyMsg?.streak || 0,
    shielded: (account.shieldUntil || 0) > now,
    shieldUntil: account.shieldUntil || 0,
  };
}

export function hasShield(groupId, player, now = Date.now()) {
  return getAccount(groupId, player, now).shielded;
}

/** Ranking do grupo, do mais rico para o mais pobre (só quem tem > 0). */
export function getRanking(groupId) {
  const all = readAll();
  const group = all[groupId] || {};

  return Object.entries(group)
    .map(([player, account]) => ({
      player,
      gold: account.gold || 0,
      shielded: (account.shieldUntil || 0) > Date.now(),
    }))
    .filter((entry) => entry.gold > 0)
    .sort((a, b) => b.gold - a.gold);
}

// ─────────────────────────── GANHOS ────────────────────────────────────
/**
 * Soma gold a alguém (fontes internas: pesca, pet). Nunca deixa negativo.
 *
 * @returns {number} o saldo depois de somar
 */
export function addGold(groupId, player, amount) {
  const rounded = Math.round(amount);

  if (!groupId || !player || !Number.isFinite(rounded) || rounded === 0) {
    return getGold(groupId, player);
  }

  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);

  account.gold = Math.max(0, (account.gold || 0) + rounded);

  writeAll(all);
  return account.gold;
}

/**
 * Debita gold de alguém (ex.: taxa do cassino). Falha se não tiver o valor.
 *
 * @returns {{ok: true, total: number} | {ok: false, have: number}}
 */
export function spendGold(groupId, player, amount) {
  const value = Math.floor(Number(amount));

  if (!Number.isFinite(value) || value <= 0) {
    return { ok: true, total: getGold(groupId, player) };
  }

  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);

  if ((account.gold || 0) < value) {
    return { ok: false, have: account.gold || 0 };
  }

  account.gold -= value;

  writeAll(all);
  return { ok: true, total: account.gold };
}

/**
 * Bônus da primeira mensagem do dia (automático). Uma vez por dia, com
 * sequência. Devolve null se já ganhou hoje (nada é gravado então).
 *
 * @returns {{earned: number, streak: number, total: number} | null}
 */
export function claimMessageDaily(groupId, player, now = Date.now()) {
  if (!groupId || !player) return null;

  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);
  const today = dayKey(now);

  if (account.dailyMsg.last === today) {
    return null;
  }

  const yesterday = dayKey(now - 24 * HOUR);
  account.dailyMsg.streak =
    account.dailyMsg.last === yesterday ? account.dailyMsg.streak + 1 : 1;
  account.dailyMsg.last = today;

  const bonus = Math.min(account.dailyMsg.streak - 1, DAILY_STREAK_CAP);
  const earned = DAILY_BASE + bonus * DAILY_STREAK_STEP;
  account.gold = Math.max(0, (account.gold || 0) + earned);

  writeAll(all);
  return { earned, streak: account.dailyMsg.streak, total: account.gold };
}

/**
 * Presente diário (/diario): caixa surpresa, uma vez por dia.
 *
 * @returns {{earned: number, jackpot: boolean, total: number} | {error: "ALREADY"}}
 */
export function claimDailyGift(groupId, player, now = Date.now()) {
  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);
  const today = dayKey(now);

  if (account.dailyGift.last === today) {
    return { error: "ALREADY" };
  }

  account.dailyGift.last = today;

  let earned = GIFT_MIN + Math.floor(Math.random() * (GIFT_MAX - GIFT_MIN + 1));
  const jackpot = Math.random() < GIFT_JACKPOT_CHANCE;

  if (jackpot) {
    earned *= GIFT_JACKPOT_MULT;
  }

  account.gold = Math.max(0, (account.gold || 0) + earned);

  writeAll(all);
  return { earned, jackpot, total: account.gold };
}

// ─────────────────────────── GASTOS ────────────────────────────────────
/**
 * Compra/renova o escudo. Enquanto ativo, ninguém te rouba.
 *
 * @returns {{cost, until, hours, total} | {error: "NO_GOLD", need, have} | {error: "MAXED", until}}
 */
export function buyShield(groupId, player, now = Date.now()) {
  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);

  const current = account.shieldUntil || 0;
  const maxUntil = now + SHIELD_MAX_HOURS * HOUR;

  // Já tem escudo cheio? Não deixa torrar gold à toa.
  if (current >= maxUntil) {
    writeAll(all);
    return { error: "MAXED", until: current };
  }

  if ((account.gold || 0) < SHIELD_COST) {
    return { error: "NO_GOLD", need: SHIELD_COST, have: account.gold || 0 };
  }

  account.gold -= SHIELD_COST;
  const base = Math.max(current, now);
  account.shieldUntil = Math.min(base + SHIELD_HOURS * HOUR, maxUntil);

  writeAll(all);
  return {
    cost: SHIELD_COST,
    until: account.shieldUntil,
    hours: SHIELD_HOURS,
    total: account.gold,
  };
}

/**
 * Tenta roubar o alvo. Vários resultados, todos com limites anti-abuso.
 *
 * @returns {object} { outcome: "SUCCESS"|"FAIL"|"SHIELDED"|"SHIELD_BROKEN"|"COOLDOWN"|"TOO_POOR"|"SELF", ... }
 */
export function robPlayer(groupId, robber, target, now = Date.now()) {
  if (!robber || !target || robber === target) {
    return { outcome: "SELF" };
  }

  const all = readAll();
  all[groupId] ??= {};
  const robberAcc = getAccountFrom(all[groupId], robber);
  const targetAcc = getAccountFrom(all[groupId], target);

  // Checagens que NÃO consomem um roubo (o ladrão nem chegou a agir).
  // O ladrão pode roubar até ROB_MAX_PER_WINDOW vezes na janela.
  const recentRobs = (robberAcc.robLog || []).filter(
    (time) => now - time < ROB_COOLDOWN,
  );

  if (recentRobs.length >= ROB_MAX_PER_WINDOW) {
    const nextFreeAt = recentRobs[0] + ROB_COOLDOWN;
    robberAcc.robLog = recentRobs;
    writeAll(all);
    return { outcome: "COOLDOWN", waitMs: Math.max(MINUTE, nextFreeAt - now) };
  }

  // Única defesa do alvo é o escudo; fora isso, todos podem atacar ao mesmo
  // tempo (não há proteção por alvo). Mas o escudo não é eterno: cada ataque
  // tem uma chance de estilhaçá-lo. Quando quebra, o escudo absorve ESTE
  // ataque (bloqueia dessa vez) e some — o próximo roubo já passa. Quebrar
  // gasta um roubo da janela (o ladrão de fato agiu).
  if ((targetAcc.shieldUntil || 0) > now) {
    if (Math.random() < SHIELD_BREAK_CHANCE) {
      recentRobs.push(now);
      robberAcc.robLog = recentRobs;
      targetAcc.shieldUntil = 0;
      writeAll(all);
      return {
        outcome: "SHIELD_BROKEN",
        robsLeft: ROB_MAX_PER_WINDOW - recentRobs.length,
      };
    }

    writeAll(all);
    return { outcome: "SHIELDED" };
  }

  if ((targetAcc.gold || 0) < ROB_MIN_TARGET) {
    writeAll(all);
    return { outcome: "TOO_POOR", min: ROB_MIN_TARGET };
  }

  // A partir daqui é uma tentativa de verdade: gasta um roubo da janela.
  recentRobs.push(now);
  robberAcc.robLog = recentRobs;
  const robsLeft = ROB_MAX_PER_WINDOW - recentRobs.length;
  const success = Math.random() < ROB_SUCCESS_CHANCE;

  if (success) {
    const percent =
      ROB_MIN_PERCENT + Math.random() * (ROB_MAX_PERCENT - ROB_MIN_PERCENT);
    const stolen = Math.min(
      ROB_CAP,
      Math.max(1, Math.floor((targetAcc.gold || 0) * percent)),
    );

    targetAcc.gold = Math.max(0, (targetAcc.gold || 0) - stolen);
    robberAcc.gold = Math.max(0, (robberAcc.gold || 0) + stolen);

    writeAll(all);
    return {
      outcome: "SUCCESS",
      stolen,
      robsLeft,
      robberTotal: robberAcc.gold,
      targetTotal: targetAcc.gold,
    };
  }

  // Falhou: paga multa aleatória ao alvo (no máximo o que o ladrão tem).
  const fineRoll =
    ROB_FINE_MIN + Math.floor(Math.random() * (ROB_FINE_MAX - ROB_FINE_MIN + 1));
  const fine = Math.min(fineRoll, robberAcc.gold || 0);
  robberAcc.gold = Math.max(0, (robberAcc.gold || 0) - fine);
  targetAcc.gold = Math.max(0, (targetAcc.gold || 0) + fine);

  writeAll(all);
  return {
    outcome: "FAIL",
    fine,
    robsLeft,
    robberTotal: robberAcc.gold,
    targetTotal: targetAcc.gold,
  };
}

/**
 * Doa gold de um jogador para outro. Zero-soma (não cria gold). Só pode doar
 * quem tem acima de DONATE_MIN_BALANCE.
 *
 * @returns {object} { outcome: "OK"|"SELF"|"BAD_AMOUNT"|"TOO_LOW"|"NO_GOLD", ... }
 */
export function donateGold(groupId, from, to, amount) {
  if (!from || !to || from === to) {
    return { outcome: "SELF" };
  }

  const value = Math.floor(Number(amount));

  if (!Number.isFinite(value) || value <= 0) {
    return { outcome: "BAD_AMOUNT" };
  }

  const all = readAll();
  all[groupId] ??= {};
  const fromAcc = getAccountFrom(all[groupId], from);

  if ((fromAcc.gold || 0) <= DONATE_MIN_BALANCE) {
    return {
      outcome: "TOO_LOW",
      min: DONATE_MIN_BALANCE,
      have: fromAcc.gold || 0,
    };
  }

  if (value > (fromAcc.gold || 0)) {
    return { outcome: "NO_GOLD", have: fromAcc.gold || 0 };
  }

  const toAcc = getAccountFrom(all[groupId], to);

  fromAcc.gold -= value;
  toAcc.gold = Math.max(0, (toAcc.gold || 0) + value);

  writeAll(all);
  return {
    outcome: "OK",
    amount: value,
    fromTotal: fromAcc.gold,
    toTotal: toAcc.gold,
  };
}

export const formatDuration = (ms) => {
  const minutes = Math.max(1, Math.ceil(ms / MINUTE));

  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return rest ? `${hours}h${String(rest).padStart(2, "0")}` : `${hours}h`;
};
