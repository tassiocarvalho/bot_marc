/**
 * Fluxo de "comprar giros extras" do cassino com a quantidade escolhida no chat.
 *
 * Quando a pessoa toca no botão 🎫 Comprar (ou manda /cassino comprar sem número),
 * o bot pergunta quantos giros e guarda o pedido. A próxima resposta dela — um
 * número, respondendo a pergunta OU digitado solto — fecha a compra.
 *
 * Mesmo padrão do /fsom (services/stickerSound.js): um Map de pedidos pendentes
 * e um gancho no dynamicCommand que trata a resposta antes do fluxo normal.
 *
 * @author bot_marc
 */
import { BOT_EMOJI } from "../config.js";
import { getPrefix } from "../utils/database.js";
import { getSenderPlayerId } from "../utils/playerId.js";
import {
  CASINO_EXTRA_SPIN_MAX_BUY,
  CASINO_EXTRA_SPIN_PRICE,
  buyCasinoSpins,
} from "./casino.js";

const REQUEST_TTL_MS = 3 * 60_000;
/** Pedido vencido fica guardado mais um pouco só para avisar que expirou. */
const FORGET_AFTER_MS = 30 * 60_000;

/** `grupo|id da pergunta` → { owner, createdAt } esperando a quantidade. */
const requests = new Map();

const fmt = (value) => value.toLocaleString("pt-BR");
const DIV = "━━━━━━━━━━━━━";

/** Os 3 botões de atalho do cassino (abertos: cada um joga com o próprio gold). */
export function casinoActionButtons(prefix) {
  return [
    { buttonId: `${prefix}cassino`, buttonText: { displayText: "🎰 Girar" } },
    { buttonId: `${prefix}cassino comprar`, buttonText: { displayText: "🎫 Comprar giro" } },
    { buttonId: `${prefix}cassino pote`, buttonText: { displayText: "💰 Pote" } },
  ];
}

/** Texto de compra bem-sucedida (usado pelo comando e por este fluxo). */
export function formatBuyResult(bought, prefix) {
  return `🎫 *GIROS EXTRAS COMPRADOS!* 🎰
${DIV}
Você levou *${bought.qty}* giro(s) extra por *${fmt(bought.price)} gold*.
💰 Metade (*${fmt(bought.toPool)}*) engordou o pote · 🏦 metade (*${fmt(bought.toBanco)}*) foi pro banco da loteria.
🎟️ Agora tem *${bought.freeLeft}* grátis + *${bought.bonusSpins}* extra(s) guardado(s).
💰 Pote agora: *${fmt(bought.pool)} gold* · 🪙 Saldo: *${fmt(bought.total)}*
${DIV}
Os extras não expiram e só são usados quando acabam os grátis da janela. Gire com *${prefix}cassino*! 🍀`;
}

/** Texto de "sem gold pra comprar" (usado pelo comando e por este fluxo). */
export function formatBuyNoGold(bought, prefix) {
  return `🎫 ${bought.qty} giro(s) extra custam *${fmt(bought.price)} gold* (${fmt(CASINO_EXTRA_SPIN_PRICE)} cada) e você só tem *${fmt(bought.have)}*.\nJunte mais com *${prefix}diario*, *${prefix}peixe* e *${prefix}pet*.`;
}

/** Id da mensagem que a pessoa respondeu (se respondeu alguma). */
function repliedMessageId(webMessage) {
  for (const content of Object.values(webMessage?.message || {})) {
    if (content?.contextInfo?.stanzaId) return content.contextInfo.stanzaId;
  }
  return null;
}

/**
 * Pergunta quantos giros comprar e guarda o pedido até a resposta.
 *
 * @param {object} props { socket, remoteJid, webMessage, sendReply, player, prefix }
 */
export async function askCasinoBuyQuantity({ socket, remoteJid, webMessage, sendReply, player, prefix }) {
  const now = Date.now();
  for (const [key, request] of requests) {
    if (now - request.createdAt > FORGET_AFTER_MS) requests.delete(key);
  }

  const question = await sendReply(
    `🎫 *Quantos giros extras você quer?*

Responda com o *número* aqui no chat (ex: *5*).
🪙 Cada giro custa *${fmt(CASINO_EXTRA_SPIN_PRICE)} gold* · máximo *${CASINO_EXTRA_SPIN_MAX_BUY}* por vez.

Ou já manda direto: *${prefix}cassino comprar 5*`,
  );

  if (!question?.key?.id) return;

  requests.set(`${remoteJid}|${question.key.id}`, {
    owner: player,
    createdAt: Date.now(),
  });
}

/**
 * Trata a mensagem se for a quantidade de giros que alguém pediu pra comprar.
 * Aceita tanto a resposta à pergunta quanto um número digitado solto por quem
 * tem um pedido aberto.
 *
 * @param {CommandHandleProps} props
 * @returns {Promise<boolean>} true se era uma resposta e já foi tratada
 */
export async function handleCasinoBuyReply(props) {
  const { remoteJid, webMessage, fullMessage, socket } = props;

  if (!requests.size) return false;

  const now = Date.now();
  for (const [key, request] of requests) {
    if (now - request.createdAt > FORGET_AFTER_MS) requests.delete(key);
  }

  const text = (fullMessage || "").trim();
  if (!/^\d{1,6}$/.test(text)) return false; // só número puro vira quantidade

  const sender = await getSenderPlayerId(socket, webMessage);

  // Acha o pedido: por resposta direta à pergunta, ou o pedido aberto do próprio
  // remetente (número digitado solto).
  let key = `${remoteJid}|${repliedMessageId(webMessage)}`;
  if (!requests.has(key)) {
    key =
      [...requests]
        .filter(
          ([entryKey, request]) =>
            entryKey.startsWith(`${remoteJid}|`) &&
            request.owner === sender &&
            now - request.createdAt <= REQUEST_TTL_MS,
        )
        .sort(([, a], [, b]) => b.createdAt - a.createdAt)[0]?.[0] || null;
    if (!key) return false;
  }

  const request = requests.get(key);
  if (!request || request.owner !== sender) return false;

  // Tira antes de agir: uma segunda resposta não compra de novo.
  if (!requests.delete(key)) return true;

  const groupPrefix = getPrefix(remoteJid);

  if (now - request.createdAt > REQUEST_TTL_MS) {
    await props.sendWarningReply(
      `Esse pedido de giros expirou! Use *${groupPrefix}cassino comprar* de novo.`,
    );
    return true;
  }

  await props.sendWaitReact();

  const bought = buyCasinoSpins(remoteJid, sender, Number(text));

  if (bought.outcome === "NO_GOLD") {
    await props.sendWarningReply(formatBuyNoGold(bought, groupPrefix));
    return true;
  }

  await socket.sendMessage(
    remoteJid,
    {
      text: `${BOT_EMOJI} ${formatBuyResult(bought, groupPrefix)}`,
      footer: "🎰 Toque pra jogar de novo",
      buttons: casinoActionButtons(groupPrefix),
      viewOnce: true,
      mentions: [sender],
    },
    { quoted: JSON.parse(JSON.stringify(webMessage)) },
  );

  await props.sendSuccessReact();
  return true;
}
