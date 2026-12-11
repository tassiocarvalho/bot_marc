import QRCode from "qrcode";
import { PREFIX } from "../../config.js";
import { WarningError } from "../../errors/index.js";
import {
  createPixCharge,
  formatDate,
  formatMoney,
  formatTime,
  getGroup,
  groupStatus,
  claimPixSend,
  isBillingEnabled,
  nextPaidUntil,
  priceTier,
} from "../../services/subscription.js";

export default {
  name: "pagar",
  description: "Gera o Pix da mensalidade do bot neste grupo.",
  commands: ["pagar", "pix", "mensalidade"],
  usage: `${PREFIX}pagar`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({
    isGroup,
    remoteJid,
    sendImageFromBuffer,
    sendReact,
    sendWaitReact,
    socket,
    userLid,
  }) => {
    if (!isGroup) {
      throw new WarningError(
        "Use o /pagar dentro do grupo que você quer renovar.",
      );
    }

    if (!isBillingEnabled()) {
      throw new WarningError("A cobrança está desligada no momento: o bot está liberado, não precisa pagar 😉");
    }

    const group = getGroup(remoteJid);

    if (groupStatus(group) === "exempt") {
      throw new WarningError("Este grupo é isento, não precisa pagar 😉");
    }

    await sendWaitReact();

    const charge = await createPixCharge({ groupId: remoteJid, requestedBy: userLid });

    // Mesmo Pix mandado há pouco: não repete o QR, só aponta para ele.
    if (!claimPixSend(charge.id)) {
      throw new WarningError(
        `O Pix já está logo acima ☝️ e vale até as *${formatTime(charge.expiresAt)}*. ` +
          `Para receber de novo, espere uns minutos.`,
      );
    }

    const { label } = priceTier(charge.members);

    const situation =
      Date.now() <= group.paidUntil
        ? `📅 Liberado até ${formatDate(group.paidUntil)}.`
        : group.zeroedOnJoin
          ? `📅 Bot ainda não ativado neste grupo.`
          : `📅 Venceu em ${formatDate(group.paidUntil)}.`;

    const caption =
      `💳 *Mensalidade do bot*\n\n` +
      `O preço é *${formatMoney(charge.amount)}* porque o grupo tem *${charge.members} membros* (faixa ${label}).\n\n` +
      `${situation}\n` +
      `Pagando agora, fica liberado até *${formatDate(nextPaidUntil(group))}*.\n\n` +
      `⏳ Este Pix vale até as *${formatTime(charge.expiresAt)}*.\n` +
      `Pague pelo QR code ou pelo *copia e cola* da próxima mensagem. ` +
      `A liberação é automática assim que o pagamento cair ✅`;

    const qrImage = charge.qrBase64
      ? Buffer.from(charge.qrBase64, "base64")
      : await QRCode.toBuffer(charge.qrCode, { width: 480, margin: 2 });

    await sendImageFromBuffer(qrImage, caption);

    // Sozinho na mensagem, para copiar fácil.
    await socket.sendMessage(remoteJid, { text: charge.qrCode });

    await sendReact("💳");
  },
};
