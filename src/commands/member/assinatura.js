import { PREFIX } from "../../config.js";
import { WarningError } from "../../errors/index.js";
import {
  blockedAt,
  formatDate,
  formatDateTime,
  formatMoney,
  getGroup,
  groupStatus,
  isBillingEnabled,
  priceTier,
} from "../../services/subscription.js";

const STATUS_TEXT = {
  active: "✅ Ativo",
  grace: "⚠️ Vencido (em carência)",
  blocked: "🔒 Suspenso",
  exempt: "🎁 Isento",
};

export default {
  name: "assinatura",
  description: "Mostra até quando o bot está pago neste grupo e o valor.",
  commands: ["assinatura", "vencimento"],
  usage: `${PREFIX}assinatura`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ isGroup, remoteJid, sendReply, socket }) => {
    if (!isGroup) {
      throw new WarningError("Use dentro de um grupo.");
    }

    if (!isBillingEnabled()) {
      throw new WarningError("A cobrança está desligada no momento: o bot está liberado 😉");
    }

    const group = getGroup(remoteJid);
    const status = groupStatus(group);

    if (status === "exempt") {
      await sendReply(`💳 *Mensalidade do bot*\n\n${STATUS_TEXT.exempt}: este grupo não paga.`);
      return;
    }

    const { participants } = await socket.groupMetadata(remoteJid);
    const members = participants.length;
    const { price, label } = priceTier(members);

    const lines = [
      `💳 *Mensalidade do bot*`,
      ``,
      `Situação: *${STATUS_TEXT[status]}*`,
      status === "active"
        ? `Pago até: *${formatDateTime(group.paidUntil)}*`
        : group.zeroedOnJoin
          ? `Ainda não ativado: falta o primeiro pagamento.`
          : `Venceu em: *${formatDate(group.paidUntil)}*`,
    ];

    if (status === "grace") {
      lines.push(`Para de funcionar em: *${formatDateTime(blockedAt(group))}*`);
    }

    lines.push(
      ``,
      `👥 ${members} membros → *${formatMoney(price)}* por mês (faixa ${label}).`,
      `Para pagar: *${PREFIX}pagar*`,
    );

    await sendReply(lines.join("\n"));
  },
};
