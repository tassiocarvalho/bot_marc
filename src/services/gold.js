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
const DAY = 24 * HOUR;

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
export const SHIELD_BREAK_CHANCE = 0.25; // chance de um roubo normal quebrar o escudo
export const SHIELD_FRAGILE_BREAK_CHANCE = 0.6; // chance enquanto o escudo está fragilizado
export const SHIELD_FRAGILE_MS = 30 * MINUTE; // quanto dura a fragilidade da lança

// Escudo divino (/escudodivino): caro, mas INQUEBRÁVEL e IMPENETRÁVEL. Nenhum
// roubo e nenhuma lança atravessa enquanto estiver ativo. Dura pouco de propósito.
export const DIVINE_SHIELD_COST = 400;
export const DIVINE_SHIELD_HOURS = 6;

// Investimento (/investir, /sacar): gold trancado no "banco". Sai do saldo
// líquido, então some do ranking e ninguém consegue roubar. Rende juros
// compostos por dia (só sobre os primeiros INVEST_YIELD_CAP, pra não virar bola
// de neve dos ricos). INVEST_LOCK = 0: saque liberado na hora (a trava de 24h
// foi desligada a pedido). Zerado, getInvestment nunca marca locked e
// withdrawInvestment nunca devolve LOCKED.
export const INVEST_DAILY_RATE = 0.02; // 2% ao dia, compondo
export const INVEST_MIN = 50; // depósito mínimo (abaixo disso o juro arredonda pra 0)
export const INVEST_YIELD_CAP = 10000; // rende só sobre os primeiros 10k investidos
export const INVEST_LOCK = 0; // trava de saque desligada (saca na hora)

// Daytrade (/trade): jogo estilo "crash". A pessoa aposta e escolhe a meta de
// multiplicação (o take-profit). O mercado sobe até um ponto aleatório e
// despenca; se chegou na meta, leva aposta × meta; se despencou antes, perde.
// A mágica é a distribuição: P(mercado chegar em m) = (1-edge)/m. Logo o retorno
// médio é o mesmo em qualquer meta — o que muda é só o RISCO. Meta baixa ganha
// quase sempre (lucro pequeno); meta alta é rara (paga muito). A casa fica com
// uma fatia pequena (TRADE_HOUSE_EDGE), que funciona como ralo anti-inflação.
export const TRADE_MIN_BET = 10;
export const TRADE_MAX_BET = 1000;
export const TRADE_MIN_TARGET = 1.2; // meta mínima (x)
export const TRADE_MAX_TARGET = 10; // meta máxima (x)
export const TRADE_HOUSE_EDGE = 0.05; // 5% = chance de crash instantâneo (1.00x)
export const TRADE_WIN_BOOST = 1.2; // empurra o crash pra cima: +20% de chance em toda meta
export const TRADE_PER_HOUR = 10; // quantos trades por hora, por pessoa
export const TRADE_WINDOW = HOUR;

// Lança (/lanca): consumível ofensivo. Só serve contra quem tem escudo. Tem
// alta chance de QUEBRAR o escudo, mas não garante o roubo. Quando não quebra,
// deixa o escudo fragilizado (bem mais fácil de quebrar) por SHIELD_FRAGILE_MS.
export const LANCA_COST = 150;
export const LANCA_BREAK_CHANCE = 0.8;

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
export const EXTRA_ROB_COST = 100; // preço de +1 roubo (/maisroubo), usado quando a janela estoura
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
    joined: false,
    dailyMsg: { last: null, streak: 0 },
    dailyGift: { last: null },
    shieldUntil: 0,
    shieldFragileUntil: 0,
    divineShieldUntil: 0,
    robLog: [],
    extraRobs: 0,
    lancas: 0,
    invest: { principal: 0, lastAccrual: 0, lockedUntil: 0 },
    tradeLog: [],
  };
}

/**
 * A pessoa participa da economia de gold? É considerada dentro se entrou de
 * propósito (joined) ou se já tem gold — isso mantém quem já jogava antes
 * desta regra sem precisar "entrar" de novo.
 */
function enrolled(account) {
  return account?.joined === true || (account?.gold || 0) > 0;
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
    joined: enrolled(account),
    streak: account.dailyMsg?.streak || 0,
    shielded: (account.shieldUntil || 0) > now,
    shieldUntil: account.shieldUntil || 0,
    shieldFragile: (account.shieldFragileUntil || 0) > now,
    divineShielded: (account.divineShieldUntil || 0) > now,
    divineShieldUntil: account.divineShieldUntil || 0,
    lancas: account.lancas || 0,
    extraRobs: account.extraRobs || 0,
    invested: account.invest?.principal || 0,
  };
}

export function hasShield(groupId, player, now = Date.now()) {
  const account = getAccount(groupId, player, now);
  return account.shielded || account.divineShielded;
}

/** A pessoa está participando da economia de gold neste grupo? */
export function isInEconomy(groupId, player) {
  const all = readAll();
  const account = all[groupId]?.[player];

  return account ? enrolled(account) : false;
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
      divineShielded: (account.divineShieldUntil || 0) > Date.now(),
      shieldUntil: account.shieldUntil || 0,
      divineShieldUntil: account.divineShieldUntil || 0,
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
  // Ganhar gold por um jogo (peixe, pet, futuros) coloca a pessoa na economia
  // de forma durável — mesmo que depois seja roubada até zerar.
  account.joined = true;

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

  // Só ganha o gold automático por mensagem quem participa da economia. Quem
  // nunca jogou/entrou (ex.: alguém que acabou de entrar no grupo) não ganha
  // nada só por mandar mensagem.
  if (!enrolled(account)) {
    return null;
  }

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

  // Pegar o presente diário é uma ação ativa: também coloca a pessoa na economia.
  account.joined = true;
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
 * Compra o escudo divino: caro, dura DIVINE_SHIELD_HOURS e é INQUEBRÁVEL —
 * nenhum roubo e nenhuma lança atravessa enquanto estiver ativo. Não renova nem
 * empilha: se já tiver um divino ativo, não deixa gastar à toa.
 *
 * @returns {{cost, until, hours, total} | {error: "NO_GOLD", need, have} | {error: "ACTIVE", until}}
 */
export function buyDivineShield(groupId, player, now = Date.now()) {
  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);

  // Já tem um escudo divino ativo? Não deixa comprar outro por cima.
  if ((account.divineShieldUntil || 0) > now) {
    writeAll(all);
    return { error: "ACTIVE", until: account.divineShieldUntil };
  }

  if ((account.gold || 0) < DIVINE_SHIELD_COST) {
    return { error: "NO_GOLD", need: DIVINE_SHIELD_COST, have: account.gold || 0 };
  }

  account.gold -= DIVINE_SHIELD_COST;
  account.divineShieldUntil = now + DIVINE_SHIELD_HOURS * HOUR;
  // O divino torna qualquer fragilidade irrelevante; limpa pra não sobrar sujeira.
  account.shieldFragileUntil = 0;

  writeAll(all);
  return {
    cost: DIVINE_SHIELD_COST,
    until: account.divineShieldUntil,
    hours: DIVINE_SHIELD_HOURS,
    total: account.gold,
  };
}

/**
 * Compra uma lança (consumível ofensivo contra escudo). Acumula no inventário.
 *
 * @returns {{cost, lancas, total} | {error: "NO_GOLD", need, have}}
 */
export function buyLanca(groupId, player, now = Date.now()) {
  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);

  if ((account.gold || 0) < LANCA_COST) {
    return { error: "NO_GOLD", need: LANCA_COST, have: account.gold || 0 };
  }

  account.gold -= LANCA_COST;
  account.lancas = (account.lancas || 0) + 1;

  writeAll(all);
  return { cost: LANCA_COST, lancas: account.lancas, total: account.gold };
}

/**
 * Compra +1 roubo (/maisroubo). Vira um crédito que só é usado depois que a
 * janela grátis de roubos estoura.
 *
 * @returns {{cost, extraRobs, total} | {error: "NO_GOLD", need, have}}
 */
export function buyExtraRob(groupId, player, now = Date.now()) {
  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);

  if ((account.gold || 0) < EXTRA_ROB_COST) {
    return { error: "NO_GOLD", need: EXTRA_ROB_COST, have: account.gold || 0 };
  }

  account.gold -= EXTRA_ROB_COST;
  account.extraRobs = (account.extraRobs || 0) + 1;

  writeAll(all);
  return { cost: EXTRA_ROB_COST, extraRobs: account.extraRobs, total: account.gold };
}

// ─────────────────────────── INVESTIMENTO ──────────────────────────────
/** Garante o objeto invest na conta. */
function investOf(account) {
  account.invest ??= { principal: 0, lastAccrual: 0, lockedUntil: 0 };
  return account.invest;
}

/**
 * Credita os juros dos dias cheios passados desde o último rendimento. Compõe
 * dia a dia, mas só sobre os primeiros INVEST_YIELD_CAP gold. Muta a conta e
 * devolve quanto rendeu no total.
 */
function settleInvestment(account, now) {
  const inv = investOf(account);

  if (!(inv.principal > 0) || !inv.lastAccrual) return 0;

  const days = Math.min(Math.floor((now - inv.lastAccrual) / DAY), 3650);
  if (days <= 0) return 0;

  let earned = 0;
  for (let i = 0; i < days; i++) {
    const base = Math.min(inv.principal, INVEST_YIELD_CAP);
    const gain = Math.floor(base * INVEST_DAILY_RATE);
    if (gain <= 0) break;
    inv.principal += gain;
    earned += gain;
  }

  inv.lastAccrual += days * DAY; // consome os dias cheios; guarda o resto
  return earned;
}

/**
 * Situação do investimento (credita juros atrasados e grava se rendeu algo).
 *
 * @returns {{principal, locked, unlockAt, nextInterestAt, dailyYield, justEarned}}
 */
export function getInvestment(groupId, player, now = Date.now()) {
  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);
  const inv = investOf(account);

  const justEarned = settleInvestment(account, now);
  if (justEarned > 0) writeAll(all);

  return {
    principal: inv.principal || 0,
    locked: INVEST_LOCK > 0 && (inv.lockedUntil || 0) > now,
    unlockAt: INVEST_LOCK > 0 ? inv.lockedUntil || 0 : 0,
    nextInterestAt: inv.principal > 0 ? inv.lastAccrual + DAY : 0,
    dailyYield: Math.floor(
      Math.min(inv.principal || 0, INVEST_YIELD_CAP) * INVEST_DAILY_RATE,
    ),
    justEarned,
  };
}

/**
 * Investe (deposita) gold no banco. Sai do saldo líquido (some do ranking e do
 * alcance dos ladrões) e passa a render. Tranca o saque por INVEST_LOCK.
 *
 * @returns {object} { outcome: "OK"|"BAD_AMOUNT"|"TOO_LOW"|"NO_GOLD", ... }
 */
export function investGold(groupId, player, amount, now = Date.now()) {
  const value = Math.floor(Number(amount));

  if (!Number.isFinite(value) || value <= 0) {
    return { outcome: "BAD_AMOUNT" };
  }

  if (value < INVEST_MIN) {
    return { outcome: "TOO_LOW", min: INVEST_MIN };
  }

  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);
  const inv = investOf(account);

  if ((account.gold || 0) < value) {
    return { outcome: "NO_GOLD", have: account.gold || 0 };
  }

  // Credita o que já rendia; se o banco estava vazio, começa o relógio agora.
  if (inv.principal > 0) {
    settleInvestment(account, now);
  } else {
    inv.lastAccrual = now;
  }

  account.gold -= value;
  inv.principal += value;
  inv.lockedUntil = now + INVEST_LOCK;
  account.joined = true; // investir é ação ativa: entra na economia

  writeAll(all);
  return {
    outcome: "OK",
    invested: value,
    principal: inv.principal,
    liquid: account.gold,
    unlockAt: inv.lockedUntil,
  };
}

/**
 * Saca gold do banco de volta pro saldo líquido. Só depois que a trava de
 * INVEST_LOCK passou. Sacar também re-tranca (qualquer transação zera o relógio).
 * amount pode ser um número ou "tudo"/"all".
 *
 * @returns {object} { outcome: "OK"|"EMPTY"|"LOCKED"|"BAD_AMOUNT", ... }
 */
export function withdrawInvestment(groupId, player, amount, now = Date.now()) {
  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);
  const inv = investOf(account);

  settleInvestment(account, now); // juros sempre rendem, mesmo trancado

  if (!(inv.principal > 0)) {
    writeAll(all);
    return { outcome: "EMPTY" };
  }

  // Com a trava desligada (INVEST_LOCK<=0), ignora qualquer lockedUntil que
  // tenha ficado gravado de antes — senão o saque continuaria preso pelo
  // relógio antigo.
  if (INVEST_LOCK > 0 && (inv.lockedUntil || 0) > now) {
    writeAll(all);
    return { outcome: "LOCKED", waitMs: inv.lockedUntil - now };
  }

  let value;
  if (amount === "tudo" || amount === "all") {
    value = inv.principal;
  } else {
    value = Math.floor(Number(amount));
    if (!Number.isFinite(value) || value <= 0) {
      writeAll(all);
      return { outcome: "BAD_AMOUNT" };
    }
  }

  value = Math.min(value, inv.principal);
  inv.principal -= value;
  account.gold = Math.max(0, (account.gold || 0) + value);
  inv.lockedUntil = now + INVEST_LOCK; // re-tranca

  if (inv.principal <= 0) {
    inv.principal = 0;
    inv.lastAccrual = 0; // banco vazio: para o relógio
  }

  writeAll(all);
  return {
    outcome: "OK",
    withdrawn: value,
    principal: inv.principal,
    liquid: account.gold,
    unlockAt: inv.lockedUntil,
  };
}

/**
 * Coloca a pessoa na economia de gold (idempotente). Não dá gold por si só —
 * só habilita o ganho automático por mensagem. Jogar peixe/pet e o /gold entrar
 * chamam isso.
 *
 * @returns {{already: boolean}} already = já participava antes
 */
export function enrollPlayer(groupId, player) {
  if (!groupId || !player) return { already: false };

  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);
  const already = enrolled(account);

  account.joined = true;
  writeAll(all);
  return { already };
}

/**
 * Tira a pessoa da economia: zera o gold e todos os itens (escudo, lanças,
 * roubos extras, sequência). Depois disso ela para de ganhar gold automático.
 *
 * @returns {{wasIn: boolean, had: number, invested: number}} had = saldo líquido antes; invested = o que estava no banco
 */
export function leaveEconomy(groupId, player) {
  if (!groupId || !player) return { wasIn: false, had: 0, invested: 0 };

  const all = readAll();
  const account = all[groupId]?.[player];

  if (!account || !enrolled(account)) {
    return { wasIn: false, had: 0, invested: 0 };
  }

  const had = account.gold || 0;
  const invested = account.invest?.principal || 0;
  all[groupId][player] = freshAccount(); // zera tudo; joined volta a false

  writeAll(all);
  return { wasIn: true, had, invested };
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
  // O ladrão tem ROB_MAX_PER_WINDOW roubos grátis por janela, mais os roubos
  // extras comprados (/maisroubo), que só entram quando a janela estoura.
  robberAcc.robLog = (robberAcc.robLog || []).filter(
    (time) => now - time < ROB_COOLDOWN,
  );

  const freeLeft = () => Math.max(0, ROB_MAX_PER_WINDOW - robberAcc.robLog.length);
  const robsAvailable = () => freeLeft() + (robberAcc.extraRobs || 0);

  // Gasta um roubo: usa primeiro a janela grátis, depois os roubos comprados.
  const spendRob = () => {
    if (robberAcc.robLog.length < ROB_MAX_PER_WINDOW) {
      robberAcc.robLog.push(now);
    } else {
      robberAcc.extraRobs = Math.max(0, (robberAcc.extraRobs || 0) - 1);
    }
  };

  if (robsAvailable() <= 0) {
    const nextFreeAt = robberAcc.robLog[0] + ROB_COOLDOWN;
    writeAll(all);
    return { outcome: "COOLDOWN", waitMs: Math.max(MINUTE, nextFreeAt - now) };
  }

  // Escudo divino é inquebrável: nenhum roubo passa e ele nunca estilhaça.
  // Nem gasta o roubo do ladrão — bate na parede divina e volta.
  if ((targetAcc.divineShieldUntil || 0) > now) {
    writeAll(all);
    return { outcome: "SHIELDED", divine: true };
  }

  // Única defesa do alvo é o escudo; fora isso, todos podem atacar ao mesmo
  // tempo (não há proteção por alvo). Mas o escudo não é eterno: cada ataque
  // tem uma chance de estilhaçá-lo (maior se a lança já o deixou fragilizado).
  // Quando quebra, o escudo absorve ESTE ataque (bloqueia dessa vez) e some —
  // o próximo roubo já passa. Quebrar gasta um roubo (o ladrão de fato agiu).
  if ((targetAcc.shieldUntil || 0) > now) {
    const breakChance =
      (targetAcc.shieldFragileUntil || 0) > now
        ? SHIELD_FRAGILE_BREAK_CHANCE
        : SHIELD_BREAK_CHANCE;

    if (Math.random() < breakChance) {
      spendRob();
      targetAcc.shieldUntil = 0;
      targetAcc.shieldFragileUntil = 0;
      writeAll(all);
      return { outcome: "SHIELD_BROKEN", robsLeft: robsAvailable() };
    }

    writeAll(all);
    return { outcome: "SHIELDED" };
  }

  if ((targetAcc.gold || 0) < ROB_MIN_TARGET) {
    writeAll(all);
    return { outcome: "TOO_POOR", min: ROB_MIN_TARGET };
  }

  // A partir daqui é uma tentativa de verdade: gasta um roubo.
  spendRob();
  const robsLeft = robsAvailable();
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
 * Usa uma lança contra o alvo. Só funciona em quem tem escudo. Tem alta chance
 * de QUEBRAR o escudo, mas não garante o roubo. Se não quebrar, fragiliza o
 * escudo (fica fácil de quebrar) por SHIELD_FRAGILE_MS. Consome 1 lança.
 *
 * @returns {object} { outcome: "SELF"|"NO_LANCA"|"NO_SHIELD"|"DIVINE"|"FRAGILE"|"BROKE_ROBBED"|"BROKE_NO_ROB", ... }
 */
export function useLanca(groupId, attacker, target, now = Date.now()) {
  if (!attacker || !target || attacker === target) {
    return { outcome: "SELF" };
  }

  const all = readAll();
  all[groupId] ??= {};
  const attackerAcc = getAccountFrom(all[groupId], attacker);
  const targetAcc = getAccountFrom(all[groupId], target);

  // Precisa ter uma lança no inventário.
  if ((attackerAcc.lancas || 0) < 1) {
    return { outcome: "NO_LANCA" };
  }

  // Escudo divino é impenetrável: a lança nem arranha e NÃO é gasta.
  if ((targetAcc.divineShieldUntil || 0) > now) {
    return { outcome: "DIVINE" };
  }

  // Só serve contra quem está com escudo ativo.
  if ((targetAcc.shieldUntil || 0) <= now) {
    return { outcome: "NO_SHIELD" };
  }

  // Consome a lança (ela é gasta mesmo se não quebrar).
  attackerAcc.lancas -= 1;
  const lancasLeft = attackerAcc.lancas;

  // Não quebrou: deixa o escudo fragilizado por um tempo.
  if (Math.random() >= LANCA_BREAK_CHANCE) {
    targetAcc.shieldFragileUntil = now + SHIELD_FRAGILE_MS;
    writeAll(all);
    return {
      outcome: "FRAGILE",
      lancasLeft,
      fragileMs: SHIELD_FRAGILE_MS,
    };
  }

  // Quebrou o escudo: ele some e a fragilidade some junto.
  targetAcc.shieldUntil = 0;
  targetAcc.shieldFragileUntil = 0;

  // Tenta roubar — não é garantido. Alvo sem grana: quebrou mas não há o que levar.
  const canRob =
    (targetAcc.gold || 0) >= ROB_MIN_TARGET && Math.random() < ROB_SUCCESS_CHANCE;

  if (!canRob) {
    writeAll(all);
    return {
      outcome: "BROKE_NO_ROB",
      lancasLeft,
      robberTotal: attackerAcc.gold || 0,
      targetTotal: targetAcc.gold || 0,
    };
  }

  const percent =
    ROB_MIN_PERCENT + Math.random() * (ROB_MAX_PERCENT - ROB_MIN_PERCENT);
  const stolen = Math.min(
    ROB_CAP,
    Math.max(1, Math.floor((targetAcc.gold || 0) * percent)),
  );

  targetAcc.gold = Math.max(0, (targetAcc.gold || 0) - stolen);
  attackerAcc.gold = Math.max(0, (attackerAcc.gold || 0) + stolen);

  writeAll(all);
  return {
    outcome: "BROKE_ROBBED",
    stolen,
    lancasLeft,
    robberTotal: attackerAcc.gold,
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

// ─────────────────────────── DAYTRADE ──────────────────────────────────
/**
 * Sorteia onde o "mercado" despenca (o crash). Distribuição de jogo crash:
 * P(crash >= m) = (1 - edge) * BOOST / m. Com chance = edge, crash instantâneo (1.00x).
 * Senão, crash = BOOST/(1-u) com u uniforme — cauda longa, metas altas são raras.
 * O BOOST empurra o crash pra cima, dando +20% de chance de ganhar em toda meta.
 */
function rollCrashPoint(rnd = Math.random) {
  if (rnd() < TRADE_HOUSE_EDGE) return 1.0;

  const w = 1 - rnd(); // (0, 1]
  const raw = w > 0 ? TRADE_WIN_BOOST / w : 1000;

  // 2 casas decimais, teto de 1000x só pra não estourar a exibição.
  return Math.max(1.0, Math.min(1000, Math.floor(raw * 100) / 100));
}

/** Normaliza a meta digitada: aceita "3", "3x", "2.5", "2,5". */
export function parseTradeTarget(raw) {
  const cleaned = String(raw ?? "")
    .toLowerCase()
    .replace(",", ".")
    .replace(/x/g, "")
    .trim();

  const value = Number.parseFloat(cleaned);
  if (!Number.isFinite(value)) return null;

  return Math.round(value * 100) / 100; // 2 casas
}

/**
 * Joga o daytrade: aposta `bet` mirando `target`x. Se o mercado chegar na meta,
 * leva bet × target; se despencar antes, perde a aposta. Limite por hora.
 *
 * @returns {object} { outcome: "WIN"|"LOSS"|"BAD_BET"|"TOO_LOW"|"TOO_HIGH"|"BAD_TARGET"|"NOT_IN"|"NO_GOLD"|"COOLDOWN", ... }
 */
export function playTrade(groupId, player, bet, target, now = Date.now()) {
  const stake = Math.floor(Number(bet));
  const goal = parseTradeTarget(target);

  if (!Number.isFinite(stake) || stake <= 0) {
    return { outcome: "BAD_BET" };
  }

  if (goal === null || goal < TRADE_MIN_TARGET || goal > TRADE_MAX_TARGET) {
    return { outcome: "BAD_TARGET", min: TRADE_MIN_TARGET, max: TRADE_MAX_TARGET };
  }

  if (stake < TRADE_MIN_BET) return { outcome: "TOO_LOW", min: TRADE_MIN_BET };
  if (stake > TRADE_MAX_BET) return { outcome: "TOO_HIGH", max: TRADE_MAX_BET };

  const all = readAll();
  all[groupId] ??= {};
  const account = getAccountFrom(all[groupId], player);

  if (!enrolled(account)) {
    return { outcome: "NOT_IN" };
  }

  account.tradeLog = (account.tradeLog || []).filter(
    (time) => now - time < TRADE_WINDOW,
  );

  if (account.tradeLog.length >= TRADE_PER_HOUR) {
    const nextAt = account.tradeLog[0] + TRADE_WINDOW;
    writeAll(all);
    return { outcome: "COOLDOWN", waitMs: Math.max(MINUTE, nextAt - now) };
  }

  if ((account.gold || 0) < stake) {
    return { outcome: "NO_GOLD", have: account.gold || 0, need: stake };
  }

  // Cobra a aposta e registra o trade.
  account.gold -= stake;
  account.tradeLog.push(now);

  const crash = rollCrashPoint();
  const won = crash >= goal;

  let payout = 0;
  let profit = -stake;

  if (won) {
    payout = Math.floor(stake * goal);
    account.gold = Math.max(0, (account.gold || 0) + payout);
    profit = payout - stake;
  }

  writeAll(all);
  return {
    outcome: won ? "WIN" : "LOSS",
    bet: stake,
    target: goal,
    crash,
    payout,
    profit,
    total: account.gold,
    tradesLeft: TRADE_PER_HOUR - account.tradeLog.length,
  };
}

export const formatDuration = (ms) => {
  const minutes = Math.max(1, Math.ceil(ms / MINUTE));

  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return rest ? `${hours}h${String(rest).padStart(2, "0")}` : `${hours}h`;
};
