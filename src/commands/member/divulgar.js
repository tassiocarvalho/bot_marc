/**
 * /divulgar: propaganda do bot no grupo, numa mensagem só (no formato de
 * pedido de pagamento de R$ 0,00, que chama mais atenção), marcando todo
 * mundo (hidetag). Comando oculto: não aparece no menu; só os admins gerais e o próprio número do bot usam.
 *
 * Fica em member/ com checagem de VIP pelo mesmo motivo do painel do dono:
 * em owner/ o dono de cada grupo também passaria.
 *
 * @author bot_marc
 */
import { generateWAMessageFromContent, jidNormalizedUser } from "baileys";
import { BOT_NAME, PREFIX, SUBSCRIPTION_PRICE_TIERS } from "../../config.js";
import { WarningError } from "../../errors/index.js";
import { formatMoney, priceTier } from "../../services/subscription.js";
import { getPrefix } from "../../utils/database.js";
import { isGeneralAdmin } from "../../utils/funnyMeter.js";
import { errorLog } from "../../utils/logger.js";

function priceTable() {
  return SUBSCRIPTION_PRICE_TIERS.map((tier, index) => {
    const { label } = priceTier(
      tier.maxMembers === Infinity
        ? SUBSCRIPTION_PRICE_TIERS[index - 1].maxMembers + 1
        : tier.maxMembers,
    );
    const nice = label.charAt(0).toUpperCase() + label.slice(1);

    return `▢ ${nice}: *${formatMoney(tier.price)}*/mês`;
  }).join("\n");
}

function promoText(prefix, members) {
  const { price } = priceTier(members);

  return (
    `🤖✨ *CONHEÇA O ${BOT_NAME.toUpperCase()}!* ✨🤖\n` +
    `O bot que deixa seu grupo mais *divertido*, *organizado* e *seguro* 🚀\n\n` +
    `🎨 *FIGURINHAS*\n` +
    `▢ *${prefix}sticker*: foto, vídeo ou GIF vira figurinha na hora\n` +
    `▢ *${prefix}fsom*: figurinha *COM SOM* 🔊 (foto, GIF ou vídeo, com o som que você quiser!)\n` +
    `▢ *${prefix}attp* e *${prefix}brat*: figurinha só com texto\n` +
    `▢ *${prefix}rename*: coloca o nome que quiser na figurinha\n` +
    `▢ *${prefix}to-gif* e *${prefix}to-image*: converte figurinha de volta\n\n` +
    `🛡️ *SEGURANÇA DO GRUPO*\n` +
    `▢ *Anti-link*: links de fora são apagados automaticamente\n` +
    `▢ *Anti-mídia*: bloqueia imagem, vídeo, áudio, figurinha, documento, pagamento…\n` +
    `▢ Advertência, banimento e mute de quem passar dos limites\n` +
    `▢ Abrir e fechar o grupo, mensagens agendadas e boas-vindas automáticas\n\n` +
    `🎶 *DOWNLOADS*\n` +
    `▢ *${prefix}play* e *${prefix}video*: música e vídeo do YouTube\n` +
    `▢ TikTok, Instagram e X (Twitter) direto no grupo\n\n` +
    `🎮 *DIVERSÃO*\n` +
    `▢ Jogo da velha, forca, dama e pedra-papel-tesoura\n` +
    `▢ Rank gay, corno, fuzilar, pescaria, pet virtual e muito mais 😂\n\n` +
    `━━━━━━━━━━━━━━━\n` +
    `💳 *QUER O BOT LIBERADO NO SEU GRUPO?*\n` +
    `É só assinar! Pagamento por *Pix* e liberação *automática* na hora ⚡\n\n` +
    `${priceTable()}\n\n` +
    `👥 Este grupo tem *${members} membros*: sai por apenas *${formatMoney(price)}/mês*.\n\n` +
    `👉 Um admin digita *${prefix}pagar*, paga o Pix e pronto: o bot libera sozinho ✅`
  );
}

/**
 * Manda o texto no formato de "pedido de pagamento" de R$ 0,00 (não cobra
 * nada, só chama atenção), marcando todo mundo (hidetag).
 */
async function sendAsPaymentRequest(socket, remoteJid, text, mentions) {
  const content = {
    requestPaymentMessage: {
      noteMessage: {
        extendedTextMessage: {
          text,
          contextInfo: { mentionedJid: mentions },
        },
      },
      currencyCodeIso4217: "BRL",
      amount1000: 0,
      requestFrom: jidNormalizedUser(socket.user.id),
      expiryTimestamp: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
    },
  };

  const waMessage = generateWAMessageFromContent(remoteJid, content, {
    userJid: socket.user.id,
  });

  await socket.relayMessage(remoteJid, waMessage.message, {
    messageId: waMessage.key.id,
  });
}

export default {
  name: "divulgar",
  description: "Divulga o bot no grupo marcando todos (oculto: dono e o número do bot).",
  commands: ["divulgar"],
  usage: `${PREFIX}divulgar`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ isGroup, remoteJid, socket, userLid, webMessage, sendReact }) => {
    const key = webMessage?.key || {};

    // Pode usar: o dono (VIP) ou o próprio número do bot (digitado no
    // celular/WhatsApp Web do bot, a mensagem chega como "fromMe").
    const isAllowed =
      key.fromMe ||
      (await isGeneralAdmin(
        socket,
        [userLid, key.participant, key.participantAlt].filter(Boolean),
      ));

    // Oculto: para quem não pode, faz de conta que o comando não existe.
    if (!isAllowed) return;

    if (!isGroup) {
      throw new WarningError("Use o /divulgar dentro do grupo onde quer divulgar o bot.");
    }

    const { participants } = await socket.groupMetadata(remoteJid);
    const text = promoText(getPrefix(remoteJid), participants.length);
    const mentions = participants.map(({ id }) => id);

    try {
      await sendAsPaymentRequest(socket, remoteJid, text, mentions);
    } catch (error) {
      // Se o WhatsApp recusar o formato de pagamento, vai como texto normal.
      errorLog(`/divulgar: pedido de pagamento falhou (${error.message}), mandando como texto.`);
      await socket.sendMessage(remoteJid, { text, mentions });
    }

    await sendReact("📢");
  },
};
