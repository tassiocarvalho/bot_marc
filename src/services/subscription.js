/**
 * Mensalidade dos grupos com Pix do Mercado Pago, tudo automático:
 *
 *  - Todo grupo ganha SUBSCRIPTION_DAYS dias ao ser visto pela primeira vez.
 *  - Faltando 1 dia para vencer, avisa UMA vez marcando só os admins (hidetag).
 *  - Vencido, ainda funciona por SUBSCRIPTION_GRACE_DAYS dias (carência).
 *    Depois disso bloqueia tudo, menos o /pagar e o /assinatura.
 *  - Vencido, o primeiro comando do dia manda o pedido de pagamento com o
 *    Pix marcando os admins (hidetag). Só 1x por dia; outro Pix, só no /pagar.
 *  - /pagar gera o Pix com o valor da faixa de membros do grupo. O bot
 *    consulta o Mercado Pago a cada 20s e, quando o pagamento é aprovado,
 *    libera mais SUBSCRIPTION_DAYS dias e avisa no grupo.
 *
 * Sem webhook nem servidor extra: só consultas à API, de dentro do bot.
 * Só liga com MERCADO_PAGO_ACCESS_TOKEN definido.
 *
 * @author bot_marc
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import QRCode from "qrcode";
import {
  DATABASE_DIR,
  MERCADO_PAGO_ACCESS_TOKEN,
  MERCADO_PAGO_PAYER_EMAIL,
  PIX_EXPIRATION_MINUTES,
  SUBSCRIPTION_DAYS,
  SUBSCRIPTION_GRACE_DAYS,
  SUBSCRIPTION_PRICE_TIERS,
} from "../config.js";
import { WarningError } from "../errors/index.js";
import { getPrefix } from "../utils/database.js";
import { isVipTarget } from "../utils/funnyMeter.js";
import { extractDataFromMessage, formatCommand } from "../utils/index.js";
import { errorLog, infoLog } from "../utils/logger.js";

const FILE = path.join(DATABASE_DIR, "subscriptions.json");
const MP_API = "https://api.mercadopago.com";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const CHECK_INTERVAL_MS = 10 * MINUTE;
const PAYMENT_POLL_MS = 20 * 1000;
const KEEP_PAYMENTS_MS = 60 * DAY;

/** Comandos que continuam funcionando com o grupo bloqueado. */
export const PAYMENT_COMMANDS = ["pagar", "pix", "assinatura", "mensalidade"];

/** Tem o token do Mercado Pago? (sem ele não dá para gerar Pix) */
export const isBillingConfigured = () => !!MERCADO_PAGO_ACCESS_TOKEN;

/**
 * Cobrança ligada: precisa do token E do dono ter ligado com /cobranca on.
 * Desligada, nenhum grupo é cobrado, avisado ou bloqueado.
 */
export const isBillingEnabled = () =>
  isBillingConfigured() && db().settings.enabled === true;

// ---------------------------------------------------------------------------
// Armazenamento
// ---------------------------------------------------------------------------

let state = null;

function db() {
  if (state) return state;

  try {
    const data = JSON.parse(fs.readFileSync(FILE, "utf8"));
    state = {
      settings: data.settings || { enabled: false },
      groups: data.groups || {},
      payments: data.payments || {},
    };
  } catch {
    state = { settings: { enabled: false }, groups: {}, payments: {} };
  }

  return state;
}

function save() {
  try {
    fs.mkdirSync(DATABASE_DIR, { recursive: true });
    const tmp = `${FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db(), null, 2));
    fs.renameSync(tmp, FILE);
  } catch (error) {
    errorLog(`Não consegui salvar as mensalidades: ${error.message}`);
  }
}

/** Dados do grupo. Na primeira vez, registra com SUBSCRIPTION_DAYS dias. */
export function getGroup(groupId, now = Date.now()) {
  const { groups } = db();

  if (!groups[groupId]) {
    groups[groupId] = {
      registeredAt: now,
      paidUntil: now + SUBSCRIPTION_DAYS * DAY,
      exempt: false,
      warned: false,
      blockedNoticeAt: 0,
    };
    save();
    infoLog(`💳 Grupo ${groupId} registrado na mensalidade.`);
  }

  return groups[groupId];
}

// ---------------------------------------------------------------------------
// Regras
// ---------------------------------------------------------------------------

export function priceTier(members) {
  const index = SUBSCRIPTION_PRICE_TIERS.findIndex(
    (tier) => members <= tier.maxMembers,
  );
  const tier = SUBSCRIPTION_PRICE_TIERS[index];
  const min = index === 0 ? 0 : SUBSCRIPTION_PRICE_TIERS[index - 1].maxMembers + 1;

  let label;
  if (tier.maxMembers === Infinity) label = `acima de ${min - 1} membros`;
  else if (index === 0) label = `até ${tier.maxMembers} membros`;
  else label = `de ${min} a ${tier.maxMembers} membros`;

  return { price: tier.price, label };
}

/** "active" | "grace" (vencido, na carência) | "blocked" | "exempt" */
export function groupStatus(group, now = Date.now()) {
  if (group.exempt) return "exempt";
  if (now <= group.paidUntil) return "active";
  if (now <= group.paidUntil + SUBSCRIPTION_GRACE_DAYS * DAY) return "grace";
  return "blocked";
}

export const blockedAt = (group) =>
  group.paidUntil + SUBSCRIPTION_GRACE_DAYS * DAY;

/** Até quando fica liberado se pagar agora. */
export const nextPaidUntil = (group, now = Date.now()) =>
  Math.max(now, group.paidUntil) + SUBSCRIPTION_DAYS * DAY;

export const formatMoney = (value) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const inBrazil = (ts, options) =>
  new Date(ts).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    ...options,
  });

export const formatDate = (ts) =>
  inBrazil(ts, { day: "2-digit", month: "2-digit", year: "numeric" });

export const formatTime = (ts) =>
  inBrazil(ts, { hour: "2-digit", minute: "2-digit" });

export const formatDateTime = (ts) => `${formatDate(ts)} às ${formatTime(ts)}`;

// ---------------------------------------------------------------------------
// Conexão atual do WhatsApp
// ---------------------------------------------------------------------------

let currentSocket = null;

async function sendToGroup(groupId, content) {
  if (!currentSocket) return;

  try {
    await currentSocket.sendMessage(groupId, content);
  } catch (error) {
    errorLog(`Não consegui avisar o grupo ${groupId}: ${error.message}`);
  }
}

async function groupInfo(groupId) {
  const { participants, subject } = await currentSocket.groupMetadata(groupId);

  return {
    subject,
    members: participants.length,
    admins: participants
      .filter((p) => p.admin === "admin" || p.admin === "superadmin")
      .map((p) => p.id),
  };
}

// ---------------------------------------------------------------------------
// Bloqueio
// ---------------------------------------------------------------------------

/** Para o welcome/saída e outros eventos que não têm autor. */
export function isGroupBlocked(groupId) {
  if (!isBillingEnabled()) return false;

  return groupStatus(getGroup(groupId)) === "blocked";
}

function commandOf(webMessage, groupId) {
  const { fullMessage } = extractDataFromMessage(webMessage);
  const prefix = getPrefix(groupId);
  const text = String(fullMessage || "").trim();

  if (!prefix || !text.startsWith(prefix)) return null;

  return formatCommand(text.slice(prefix.length).split(/\s+/)[0]);
}

/** Já mandou o pedido de pagamento hoje (dia no horário de Brasília)? */
const noticedToday = (group, now = Date.now()) =>
  !!group.blockedNoticeAt && formatDate(group.blockedNoticeAt) === formatDate(now);

/**
 * Manda no grupo o pedido de pagamento marcando só os admins (hidetag):
 * QR code do Pix com a explicação e, depois, o copia e cola.
 * Se o Pix falhar, vai só o texto pedindo o /pagar.
 */
async function sendPaymentRequest(groupId, group, header) {
  const info = await groupInfo(groupId);
  const { price, label } = priceTier(info.members);
  const prefix = getPrefix(groupId);

  const details =
    `👥 O grupo tem *${info.members} membros*, então o valor é *${formatMoney(price)}* (faixa ${label}).`;

  let charge = null;

  try {
    charge = await createPixCharge({ groupId, requestedBy: "aviso" });
  } catch (error) {
    errorLog(`Não consegui gerar o Pix do aviso em ${groupId}: ${error.message}`);
  }

  if (!charge) {
    await sendToGroup(groupId, {
      text:
        `${header}\n\n${details}\n\n` +
        `Para pagar, um admin digita *${prefix}pagar* e o bot gera o Pix. A liberação é automática ✅`,
      mentions: info.admins,
    });
    return { members: info.members, price, expiresAt: null };
  }

  // O aviso sempre sai; só marca, para um /pagar logo depois não repetir o QR.
  claimPixSend(charge.id, { force: true });

  const image = charge.qrBase64
    ? Buffer.from(charge.qrBase64, "base64")
    : await QRCode.toBuffer(charge.qrCode, { width: 480, margin: 2 });

  await sendToGroup(groupId, {
    image,
    caption:
      `${header}\n\n${details}\n\n` +
      `💳 Pague o Pix deste QR code: fica liberado até *${formatDate(nextPaidUntil(group))}*. A liberação é automática ✅\n` +
      `⏳ Vale até as *${formatTime(charge.expiresAt)}*. O copia e cola vai na próxima mensagem.\n\n` +
      `Para gerar outro QR code ou chave Pix, um admin digita *${prefix}pagar*.`,
    mentions: info.admins,
  });
  await sendToGroup(groupId, { text: charge.qrCode });

  return { members: info.members, price, expiresAt: charge.expiresAt };
}

/**
 * Pedido de pagamento automático do grupo vencido: no máximo UMA vez por
 * dia, disparado pelo primeiro comando usado no grupo naquele dia.
 */
async function noticeExpired(groupId, group, status) {
  const now = Date.now();

  if (noticedToday(group, now)) return;

  // Marca antes de qualquer await: dois comandos juntos não geram dois avisos.
  group.blockedNoticeAt = now;
  save();

  const header =
    status === "blocked"
      ? `🔒 *Bot suspenso: mensalidade vencida*\n\n` +
        `A mensalidade venceu em *${formatDate(group.paidUntil)}* e a carência já acabou. ` +
        `O bot só volta a funcionar aqui depois do pagamento.`
      : `⚠️ *Mensalidade do bot vencida*\n\n` +
        `A mensalidade venceu em *${formatDate(group.paidUntil)}*. ` +
        `O bot ainda funciona até *${formatDateTime(blockedAt(group))}*; depois disso, para de funcionar aqui.`;

  try {
    await sendPaymentRequest(groupId, group, header);
  } catch (error) {
    errorLog(`Não consegui mandar o pedido de pagamento em ${groupId}: ${error.message}`);
  }
}

/**
 * Diz se a mensagem deve ser ignorada porque o grupo está bloqueado.
 * Passam: o /pagar e o /assinatura, as mensagens do próprio bot e o dono.
 * Vencido (carência ou bloqueado), o primeiro comando do dia dispara o
 * pedido de pagamento com o Pix marcando os admins. Só 1x por dia.
 */
export async function shouldBlockMessage(socket, webMessage) {
  if (!isBillingEnabled()) return false;

  const key = webMessage?.key || {};
  const groupId = key.remoteJid;

  if (!groupId?.endsWith("@g.us") || key.fromMe) return false;

  const group = getGroup(groupId);
  const status = groupStatus(group);

  if (status !== "blocked" && status !== "grace") return false;

  const command = commandOf(webMessage, groupId);

  if (command && PAYMENT_COMMANDS.includes(command)) return false;

  const senderJids = [key.participant, key.participantAlt].filter(Boolean);

  if (await isVipTarget(socket, senderJids)) return false;

  // Primeiro comando do dia num grupo vencido: pede o pagamento (1x por dia).
  // Sem await: gerar o Pix leva uns segundos e não pode segurar as mensagens.
  if (command) noticeExpired(groupId, group, status);

  // Na carência o bot ainda funciona; bloqueado, ignora tudo.
  return status === "blocked";
}

// ---------------------------------------------------------------------------
// Mercado Pago
// ---------------------------------------------------------------------------

async function mpRequest(method, urlPath, body) {
  const response = await fetch(`${MP_API}${urlPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${MERCADO_PAGO_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
      ...(body ? { "X-Idempotency-Key": crypto.randomUUID() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(
      `Mercado Pago respondeu ${response.status}: ${data.message || "erro desconhecido"}`,
    );
    error.details = data;
    throw error;
  }

  return data;
}

const toMoneyString = (value) => Number(value).toFixed(2);

/** Referência só com letras, números e "_": "120363...@g.us" -> "grupo_120363..." */
const referenceOf = (groupId) => `grupo_${String(groupId).split("@")[0].replace(/\W/g, "")}`;

/** Primeiro pagamento da order (a API de Orders devolve uma lista). */
const orderPayment = (order) => order?.transactions?.payments?.[0] || {};

function pendingChargeOf(groupId, now = Date.now()) {
  const entry = Object.entries(db().payments).find(
    ([, payment]) =>
      payment.groupId === groupId &&
      payment.status === "pending" &&
      payment.expiresAt > now + MINUTE,
  );

  return entry ? { id: entry[0], ...entry[1], reused: true } : null;
}

/**
 * Gera o Pix do grupo (ou devolve o que ainda está valendo, para não
 * espalhar vários QR codes pelo grupo).
 */
const creatingCharge = new Map();

export async function createPixCharge({ groupId, requestedBy }) {
  // Vários /pagar ao mesmo tempo esperam o mesmo Pix em vez de criar vários.
  if (creatingCharge.has(groupId)) return creatingCharge.get(groupId);

  const promise = createPixChargeNow({ groupId, requestedBy });
  creatingCharge.set(groupId, promise);

  try {
    return await promise;
  } finally {
    creatingCharge.delete(groupId);
  }
}

/** Intervalo mínimo para reenviar no grupo o mesmo Pix (anti-spam do /pagar). */
export const PIX_RESEND_COOLDOWN_MS = 2 * MINUTE;

/**
 * Reserva o envio do Pix no grupo. Devolve false se o mesmo Pix foi mandado
 * há menos de PIX_RESEND_COOLDOWN_MS. Marca na hora (antes de enviar), então
 * vários /pagar juntos mandam o QR uma vez só.
 */
export function claimPixSend(id, { force = false } = {}) {
  const payment = db().payments[id];
  if (!payment) return true;

  const now = Date.now();
  if (!force && now - (payment.sentAt || 0) < PIX_RESEND_COOLDOWN_MS) return false;

  payment.sentAt = now;
  save();
  return true;
}

async function createPixChargeNow({ groupId, requestedBy }) {
  if (!isBillingEnabled()) {
    throw new WarningError("A cobrança está desligada no momento: o bot está liberado, não precisa pagar 😉");
  }

  if (!currentSocket) {
    throw new WarningError("O bot está reconectando. Tente de novo em instantes.");
  }

  const existing = pendingChargeOf(groupId);
  if (existing) return existing;

  const { members } = await groupInfo(groupId);
  const { price } = priceTier(members);
  const expiresAt = Date.now() + PIX_EXPIRATION_MINUTES * MINUTE;

  // API de Orders (a de Payments está sendo descontinuada).
  // O Pix aceita validade de 30 minutos a 30 dias.
  const data = await mpRequest("POST", "/v1/orders", {
    type: "online",
    processing_mode: "automatic",
    total_amount: toMoneyString(price),
    external_reference: referenceOf(groupId),
    transactions: {
      payments: [
        {
          amount: toMoneyString(price),
          payment_method: { id: "pix", type: "bank_transfer" },
          expiration_time: `PT${Math.max(30, PIX_EXPIRATION_MINUTES)}M`,
        },
      ],
    },
    payer: { email: MERCADO_PAGO_PAYER_EMAIL },
  });

  const transaction = orderPayment(data).payment_method;

  if (!transaction?.qr_code) {
    throw new Error("O Mercado Pago não devolveu o código do Pix.");
  }

  const payment = {
    groupId,
    amount: price,
    members,
    status: "pending",
    createdAt: Date.now(),
    expiresAt,
    requestedBy: requestedBy || null,
    qrCode: transaction.qr_code,
    // Pode vir vazio: aí o /pagar gera a imagem a partir do copia e cola.
    qrBase64: transaction.qr_code_base64 || "",
  };

  db().payments[String(data.id)] = payment;
  save();
  ensurePaymentPolling();

  infoLog(`💳 Pix ${data.id} gerado para ${groupId}: ${formatMoney(price)}.`);

  return { id: String(data.id), ...payment, reused: false };
}

async function confirmPayment(id, payment, data) {
  const paid = orderPayment(data);
  const paidAmount = Number(paid.paid_amount ?? paid.amount ?? data.total_amount);

  if (data.external_reference !== referenceOf(payment.groupId) || paidAmount < payment.amount) {
    payment.status = "mismatch";
    save();
    errorLog(
      `Pagamento ${id} aprovado mas não confere (grupo ${data.external_reference}, valor ${paidAmount}). Não liberei.`,
    );
    return;
  }

  const group = getGroup(payment.groupId);

  payment.status = "approved";
  payment.paidAt = Date.now();
  group.paidUntil = nextPaidUntil(group);
  group.warned = false;
  group.blockedNoticeAt = 0;
  delete group.zeroedOnJoin;
  save();

  infoLog(
    `✅ Pagamento ${id} aprovado: ${payment.groupId} liberado até ${formatDateTime(group.paidUntil)}.`,
  );

  await sendToGroup(payment.groupId, {
    text:
      `✅ *Pagamento confirmado!*\n\n` +
      `Recebemos ${formatMoney(paidAmount)}. Obrigado! 🙏\n` +
      `O bot está liberado até *${formatDate(group.paidUntil)}*.`,
  });
}

// Status da order na API de Orders.
const FINAL_STATUSES = ["canceled", "cancelled", "expired", "failed", "refunded", "charged_back"];

const isOrderPaid = (order) =>
  order.status === "processed" ||
  orderPayment(order).status === "processed" ||
  order.status_detail === "accredited";

let pollTimer = null;
let polling = false;

async function pollPayments() {
  if (polling) return;
  polling = true;

  try {
    const pending = Object.entries(db().payments).filter(
      ([, payment]) => payment.status === "pending",
    );

    if (!pending.length) {
      clearInterval(pollTimer);
      pollTimer = null;
      return;
    }

    for (const [id, payment] of pending) {
      let data;

      try {
        data = await mpRequest("GET", `/v1/orders/${id}`);
      } catch (error) {
        errorLog(`Não consegui consultar o Pix ${id}: ${error.message}`);
        continue;
      }

      if (isOrderPaid(data)) {
        await confirmPayment(id, payment, data);
      } else if (FINAL_STATUSES.includes(data.status)) {
        payment.status = data.status;
        save();
      } else if (Date.now() > payment.expiresAt + 10 * MINUTE) {
        payment.status = "expired";
        save();
      }
    }
  } finally {
    polling = false;
  }
}

function ensurePaymentPolling() {
  if (pollTimer) return;

  pollTimer = setInterval(() => {
    pollPayments().catch((error) =>
      errorLog(`Erro ao consultar pagamentos: ${error.message}`),
    );
  }, PAYMENT_POLL_MS);
}

// ---------------------------------------------------------------------------
// Aviso de vencimento (1 dia antes, uma vez, só para os admins)
// ---------------------------------------------------------------------------

async function warnBeforeExpiry(groupId, group) {
  let info;

  try {
    info = await groupInfo(groupId);
  } catch {
    return; // O bot saiu do grupo ou o WhatsApp não respondeu: tenta depois.
  }

  const { price, label } = priceTier(info.members);
  const prefix = getPrefix(groupId);

  group.warned = true;
  save();

  // Hidetag: marca os admins sem mostrar o @ no texto.
  await sendToGroup(groupId, {
    text:
      `⏰ *Aviso de mensalidade do bot*\n\n` +
      `O bot deste grupo vence em *${formatDateTime(group.paidUntil)}*.\n\n` +
      `👥 O grupo tem *${info.members} membros*, então o valor é *${formatMoney(price)}* (faixa ${label}).\n\n` +
      `Para renovar, um admin manda *${prefix}pagar* e paga o Pix. A liberação é automática ✅\n` +
      `Depois de vencer, o bot ainda funciona por ${SUBSCRIPTION_GRACE_DAYS} dia; depois disso, para de funcionar aqui.`,
    mentions: info.admins,
  });
}

async function checkGroups() {
  if (!isBillingEnabled() || !currentSocket) return;

  const now = Date.now();
  const { groups, payments } = db();

  for (const [groupId, group] of Object.entries(groups)) {
    if (group.exempt || group.warned) continue;

    const status = groupStatus(group, now);
    const dueSoon = status === "active" && now >= group.paidUntil - DAY;

    if (dueSoon) await warnBeforeExpiry(groupId, group);
  }

  // Limpa cobranças antigas que já foram resolvidas.
  let changed = false;
  for (const [id, payment] of Object.entries(payments)) {
    if (payment.status !== "pending" && now - payment.createdAt > KEEP_PAYMENTS_MS) {
      delete payments[id];
      changed = true;
    }
  }
  if (changed) save();
}

// ---------------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------------

let checkTimer = null;

async function registerAllGroups(socket) {
  try {
    const all = await socket.groupFetchAllParticipating();
    Object.keys(all || {}).forEach((groupId) => getGroup(groupId));
  } catch (error) {
    errorLog(`Não consegui listar os grupos para a mensalidade: ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
// Bot adicionado num grupo novo: começa zerado
// ---------------------------------------------------------------------------

/** Janela em que um grupo recém-registrado ainda conta como "acabou de entrar". */
const JUST_JOINED_MS = 2 * MINUTE;

const userPart = (jid) => String(jid || "").split("@")[0].split(":")[0];

function isBotJid(socket, jid) {
  const id = userPart(typeof jid === "string" ? jid : jid?.id || jid?.lid || jid?.phoneNumber);
  if (!id) return false;

  return [socket.user?.id, socket.user?.lid].some((own) => own && userPart(own) === id);
}

/**
 * O bot entrou num grupo pela PRIMEIRA vez: sem dias grátis, bloqueado até
 * pagar. Avisa os admins (hidetag) e já manda o Pix.
 *
 * Só vale com a cobrança ligada. Grupo que o bot já conhecia (saiu e voltou)
 * mantém os dias que tinha.
 */
async function onBotJoinedGroup(groupId) {
  if (!isBillingEnabled() || !groupId?.endsWith("@g.us")) return;

  const known = !!db().groups[groupId];
  const group = getGroup(groupId);
  const now = Date.now();

  // Uma mensagem do grupo pode chegar antes do evento de entrada e já
  // registrar o grupo: por isso "novo" = desconhecido OU registrado agora há pouco.
  const isNew = !known || now - group.registeredAt < JUST_JOINED_MS;
  const paidBefore = Object.values(db().payments).some(
    (p) => p.groupId === groupId && p.status === "approved",
  );

  if (!isNew || group.joinedAt || group.exempt || paidBefore) return;

  group.joinedAt = now;
  group.zeroedOnJoin = true;
  group.paidUntil = now - SUBSCRIPTION_GRACE_DAYS * DAY - MINUTE;
  group.warned = true;
  group.blockedNoticeAt = now; // conta como o pedido de pagamento de hoje
  save();

  infoLog(`💳 Bot entrou no grupo ${groupId}: começa zerado, aguardando pagamento.`);

  // Dá um tempo para o WhatsApp liberar os dados do grupo recém-entrado.
  await new Promise((resolve) => setTimeout(resolve, 3000));

  try {
    await sendPaymentRequest(
      groupId,
      group,
      `👋 *Olá! Sou o bot do grupo.*\n\n` +
        `Para eu funcionar aqui, é preciso pagar a mensalidade. ` +
        `Até o pagamento cair, fico desativado neste grupo.`,
    );
  } catch (error) {
    errorLog(`Não consegui mandar a cobrança de entrada em ${groupId}: ${error.message}`);
  }
}

/** Liga a mensalidade à conexão atual. Chamar a cada nova conexão. */
export function connectSubscriptions(socket) {
  currentSocket = socket;

  // Sem token não há o que fazer. Com token, os timers rodam e cada ciclo
  // confere se a cobrança está ligada (/cobranca on|off muda na hora).
  if (!isBillingConfigured()) return;

  const joined = (groupId) => {
    if (socket !== currentSocket) return;

    onBotJoinedGroup(groupId).catch((error) =>
      errorLog(`Erro na entrada do bot em ${groupId}: ${error.message}`),
    );
  };

  // O WhatsApp avisa a entrada de um desses dois jeitos (às vezes dos dois).
  socket.ev.on("groups.upsert", (groups) => {
    for (const group of groups || []) joined(group.id);
  });

  socket.ev.on("group-participants.update", ({ id, participants, action }) => {
    if (action === "add" && (participants || []).some((p) => isBotJid(socket, p))) {
      joined(id);
    }
  });

  socket.ev.on("connection.update", ({ connection }) => {
    if (connection !== "open" || socket !== currentSocket) return;

    registerAllGroups(socket).then(() =>
      checkGroups().catch((error) =>
        errorLog(`Erro ao verificar as mensalidades: ${error.message}`),
      ),
    );

    if (Object.values(db().payments).some((p) => p.status === "pending")) {
      ensurePaymentPolling();
    }
  });

  if (!checkTimer) {
    checkTimer = setInterval(() => {
      checkGroups().catch((error) =>
        errorLog(`Erro ao verificar as mensalidades: ${error.message}`),
      );
    }, CHECK_INTERVAL_MS);
  }
}

// ---------------------------------------------------------------------------
// Ações do dono
// ---------------------------------------------------------------------------

export function addDays(groupId, days) {
  const group = getGroup(groupId);

  group.paidUntil = Math.max(Date.now(), group.paidUntil) + days * DAY;
  group.warned = false;
  group.blockedNoticeAt = 0;
  delete group.zeroedOnJoin;
  save();

  return group;
}

/**
 * Liga ou desliga a cobrança de todos os grupos.
 *
 * Ao ligar, grupo (não isento) que já estaria vencido ganha SUBSCRIPTION_DAYS
 * dias a partir de agora: ninguém é bloqueado no instante em que liga.
 */
export function setBillingEnabled(enabled) {
  const { settings, groups } = db();
  const now = Date.now();
  let renewed = 0;

  if (enabled && !settings.enabled) {
    for (const group of Object.values(groups)) {
      // Grupo que entrou zerado continua devendo: não ganha dias grátis.
      if (!group.exempt && !group.zeroedOnJoin && group.paidUntil < now) {
        group.paidUntil = now + SUBSCRIPTION_DAYS * DAY;
        group.warned = false;
        group.blockedNoticeAt = 0;
        renewed += 1;
      }
    }
  }

  settings.enabled = enabled;
  save();

  if (enabled && currentSocket) {
    registerAllGroups(currentSocket).catch(() => {});
  }

  return { renewed };
}

/**
 * Cobra o grupo AGORA, sem carência: tira a isenção, bloqueia na hora,
 * avisa os admins (hidetag) e já manda o Pix no grupo.
 */
export async function chargeGroupNow(groupId) {
  if (!isBillingEnabled()) {
    throw new WarningError(
      "A cobrança está desligada. Ligue com /cobranca on antes de cobrar um grupo.",
    );
  }

  if (!currentSocket) {
    throw new WarningError("O bot está reconectando. Tente de novo em instantes.");
  }

  const group = getGroup(groupId);
  const now = Date.now();

  // Vencido há mais que a carência = bloqueado já.
  group.exempt = false;
  group.paidUntil = now - SUBSCRIPTION_GRACE_DAYS * DAY - MINUTE;
  group.warned = true;
  group.blockedNoticeAt = now; // o aviso de suspenso já vai abaixo
  save();

  // Conta como o pedido de pagamento de hoje: o automático só volta amanhã.
  return sendPaymentRequest(
    groupId,
    group,
    `🔒 *Bot suspenso: mensalidade em aberto*\n\n` +
      `O bot só volta a funcionar aqui depois do pagamento.`,
  );
}

/** Define que faltam exatamente `days` dias (0 = vence agora e entra na carência). */
export function setRemainingDays(groupId, days) {
  const group = getGroup(groupId);

  group.paidUntil = Date.now() + days * DAY;
  group.warned = false;
  group.blockedNoticeAt = 0;
  delete group.zeroedOnJoin;
  save();

  return group;
}

export const daysLeft = (group, now = Date.now()) =>
  Math.ceil((group.paidUntil - now) / DAY);

export function setExempt(groupId, exempt) {
  const group = getGroup(groupId);

  group.exempt = exempt;
  delete group.zeroedOnJoin;
  save();

  return group;
}

export function listGroups() {
  return Object.entries(db().groups);
}
