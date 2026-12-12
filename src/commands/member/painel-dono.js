/**
 * Painel do dono: controla a mensalidade de todos os grupos pelo privado.
 *
 *   /grupos                    lista os grupos (número, nome, membros, ID, situação)
 *   /grupo 3                   detalhes do grupo 3
 *   /isentar 3                 grupo 3 sem cobrança (liberado para sempre)
 *   /cobrar 3                  grupo 3 volta a ser cobrado
 *   /liberar 3 30              soma 30 dias no grupo 3
 *   /dias 3 15                 define que faltam exatamente 15 dias (0 = vence agora)
 *
 * O grupo pode ser o número da lista do /grupos ou o ID (com ou sem @g.us).
 * Dentro de um grupo, sem informar qual, vale o próprio grupo.
 *
 * Só os admins gerais usam (GENERAL_ADMIN_NUMBERS no config). Fica em member/ porque em owner/ o dono
 * de cada grupo também passaria e poderia se liberar sozinho.
 *
 * @author bot_marc
 */
import { PREFIX, SUBSCRIPTION_DAYS } from "../../config.js";
import { InvalidParameterError, WarningError } from "../../errors/index.js";
import {
  addDays,
  chargeGroupNow,
  daysLeft,
  formatDate,
  formatDateTime,
  formatMoney,
  getGroup,
  groupStatus,
  isBillingConfigured,
  isBillingEnabled,
  priceTier,
  setExempt,
  setBillingEnabled,
  setRemainingDays,
} from "../../services/subscription.js";
import { isGeneralAdmin } from "../../utils/funnyMeter.js";

const STATUS = {
  active: "✅ Pago",
  grace: "⚠️ Vencido (carência)",
  blocked: "🔒 Bloqueado",
  exempt: "🎁 Sem cobrança",
};

const MAX_DAYS = 3650;

async function isOwner(socket, webMessage, userLid) {
  const key = webMessage?.key || {};

  return isGeneralAdmin(
    socket,
    [userLid, key.participant, key.participantAlt, key.remoteJid, key.remoteJidAlt].filter(
      (jid) => jid && !String(jid).endsWith("@g.us"),
    ),
  );
}

/** Todos os grupos em que o bot está, em ordem alfabética (a ordem dos números). */
async function fetchGroups(socket) {
  const all = await socket.groupFetchAllParticipating();

  return Object.values(all || {})
    .map((group) => ({
      id: group.id,
      name: group.subject || "(sem nome)",
      members: group.participants?.length || 0,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

function describe(group, index) {
  const data = getGroup(group.id);
  const status = groupStatus(data);
  const { price } = priceTier(group.members);

  let until;
  if (status === "exempt") until = "nunca vence";
  else if (status === "active") until = `até ${formatDate(data.paidUntil)} (${daysLeft(data)} dias)`;
  else until = `venceu em ${formatDate(data.paidUntil)}`;

  return (
    `*${index + 1}.* ${group.name}\n` +
    `    👥 ${group.members} membros · ${formatMoney(price)}\n` +
    `    ${STATUS[status]} — ${until}\n` +
    `    🆔 ${group.id}`
  );
}

/** "3" (número da lista) ou "120363...@g.us" / "120363..." (ID). */
function findGroup(groups, selector) {
  // Número pequeno = posição na lista; o resto é ID (os IDs têm 18+ dígitos).
  if (/^\d+$/.test(selector) && Number(selector) <= groups.length) {
    return groups[Number(selector) - 1] || null;
  }

  const id = selector.endsWith("@g.us") ? selector : `${selector}@g.us`;

  return groups.find((group) => group.id === id) || null;
}

function billingState() {
  if (!isBillingConfigured()) {
    return "⚪ *Desligada* (falta o MERCADO_PAGO_ACCESS_TOKEN no servidor)";
  }

  return isBillingEnabled() ? "🟢 *Ligada*" : "🔴 *Desligada*";
}

function adminMenu() {
  const p = PREFIX;

  return [
    `👑 *MENU ADMIN* (só você, no privado)`,
    ``,
    `💳 Cobrança: ${billingState()}`,
    ``,
    `*Cobrança geral*`,
    `▢ ${p}cobranca — mostra se está ligada`,
    `▢ ${p}cobranca on — liga a cobrança de todos os grupos`,
    `▢ ${p}cobranca off — desliga: ninguém paga nem é bloqueado`,
    ``,
    `*Grupos*`,
    `▢ ${p}grupos — lista os grupos com número, membros, valor e ID`,
    `▢ ${p}grupo 1 — detalhes do grupo 1`,
    ``,
    `*Por grupo* (número do ${p}grupos ou o ID)`,
    `▢ ${p}isentar 1 — grupo 1 sem cobrança, liberado sempre`,
    `▢ ${p}cobrar 1 — grupo 1 volta a ser cobrado`,
    `▢ ${p}zerar 1 — cobra AGORA: bloqueia sem carência e manda o Pix no grupo`,
    `▢ ${p}liberar 1 30 — soma 30 dias`,
    `▢ ${p}dias 1 15 — define que faltam 15 dias (0 = vence agora)`,
    ``,
    `*Bot*`,
    `▢ ${p}get-group-id — mostra o ID do grupo (use dentro do grupo)`,
    ``,
    `_Dentro de um grupo, ${p}isentar, ${p}cobrar, ${p}liberar 30 e ${p}dias 15 sem o número valem para aquele grupo._`,
  ].join("\n");
}

function toggleBilling(fullArgs) {
  const option = String(fullArgs || "").trim().toLowerCase();

  if (!option) {
    return `💳 Cobrança: ${billingState()}\n\nUse ${PREFIX}cobranca on ou ${PREFIX}cobranca off.`;
  }

  if (!["on", "off", "ligar", "desligar", "1", "0"].includes(option)) {
    throw new InvalidParameterError(`Use ${PREFIX}cobranca on ou ${PREFIX}cobranca off.`);
  }

  const enable = ["on", "ligar", "1"].includes(option);

  if (enable && !isBillingConfigured()) {
    throw new WarningError(
      "Não dá para ligar ainda: falta configurar o MERCADO_PAGO_ACCESS_TOKEN no servidor.",
    );
  }

  const { renewed } = setBillingEnabled(enable);

  if (!enable) {
    return "🔴 *Cobrança desligada.* Nenhum grupo é cobrado, avisado ou bloqueado. As datas e isenções ficam guardadas.";
  }

  const renewedText = renewed
    ? `${renewed} grupo(s) que já estariam vencidos ganharam ${SUBSCRIPTION_DAYS} dias a partir de hoje, para ninguém ser bloqueado na hora.`
    : "Os grupos seguem com as datas que já tinham.";

  return `🟢 *Cobrança ligada.*\n\n${renewedText}\n\nVeja tudo com ${PREFIX}grupos.`;
}

export default {
  name: "painel-dono",
  description: "Painel do dono: lista os grupos e controla a mensalidade de cada um.",
  commands: [
    "menuadmin",
    "cobranca",
    "grupos",
    "mensalidades",
    "grupo",
    "isentar",
    "cobrar",
    "liberar",
    "dias",
    "zerar",
    "cobrarja",
  ],
  usage: `${PREFIX}menuadmin (no privado)`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({
    commandName,
    fullArgs,
    isGroup,
    remoteJid,
    sendReply,
    sendSuccessReply,
    socket,
    userLid,
    webMessage,
  }) => {
    if (!(await isOwner(socket, webMessage, userLid))) {
      throw new WarningError("Só o dono do bot pode usar este comando.");
    }

    const command = commandName.toLowerCase();

    if (command === "menuadmin") {
      if (isGroup) {
        throw new WarningError("O /menuadmin só funciona no meu privado.");
      }

      await sendReply(adminMenu());
      return;
    }

    if (command === "cobranca") {
      if (isGroup) {
        throw new WarningError("Use o /cobranca no meu privado.");
      }

      await sendReply(toggleBilling(fullArgs));
      return;
    }
    const words = String(fullArgs || "").trim().split(/\s+/).filter(Boolean);
    const groups = await fetchGroups(socket);

    const billingNote = isBillingEnabled()
      ? ""
      : `\n\nℹ️ Cobrança: ${billingState()}. As configurações já ficam salvas e valem quando ligar.`;

    if (command === "grupos" || command === "mensalidades") {
      // Em grupo, a lista mostraria os IDs e nomes dos outros grupos a todo mundo.
      if (isGroup) {
        throw new WarningError("Use o /grupos no meu privado.");
      }

      if (!groups.length) {
        await sendReply("Não estou em nenhum grupo.");
        return;
      }

      await sendReply(
        `📋 *Grupos do bot (${groups.length})*\n\n` +
          groups.map(describe).join("\n\n") +
          `\n\n*Comandos* (use o número ou o ID):\n` +
          `${PREFIX}grupo 1 · ${PREFIX}isentar 1 · ${PREFIX}cobrar 1\n` +
          `${PREFIX}liberar 1 30 · ${PREFIX}dias 1 15` +
          billingNote,
      );
      return;
    }

    // Qual grupo: o informado ou, dentro de um grupo, o próprio.
    let target = null;

    if (words[0] && (command !== "liberar" && command !== "dias" ? true : words.length >= 2)) {
      target = findGroup(groups, words.shift());

      if (!target) {
        throw new InvalidParameterError(
          `Grupo não encontrado. Veja os números com ${PREFIX}grupos no privado.`,
        );
      }
    } else if (isGroup) {
      target = groups.find((group) => group.id === remoteJid) || {
        id: remoteJid,
        name: "este grupo",
        members: 0,
      };
    } else {
      throw new InvalidParameterError(
        `Diga qual grupo. Ex.: ${PREFIX}${command} 1${
          command === "liberar" || command === "dias" ? " 30" : ""
        }`,
      );
    }

    if (command === "grupo") {
      const data = getGroup(target.id);
      const status = groupStatus(data);
      const { price, label } = priceTier(target.members);

      await sendReply(
        `📌 *${target.name}*\n\n` +
          `🆔 ${target.id}\n` +
          `👥 ${target.members} membros → ${formatMoney(price)} (faixa ${label})\n` +
          `Situação: ${STATUS[status]}\n` +
          (status === "exempt" ? "" : `Pago até: ${formatDateTime(data.paidUntil)}\n`) +
          `Registrado em: ${formatDate(data.registeredAt)}` +
          billingNote,
      );
      return;
    }

    if (command === "zerar" || command === "cobrarja") {
      const { members, price, expiresAt } = await chargeGroupNow(target.id);

      await sendSuccessReply(
        `*${target.name}* zerado e bloqueado agora (sem carência).\n` +
          (expiresAt
            ? `Mandei no grupo o aviso aos admins e o Pix de ${formatMoney(price)} (${members} membros), ` +
              `válido até ${formatDateTime(expiresAt)}. Quando pagarem, libera sozinho.`
            : `Mandei o aviso aos admins (${formatMoney(price)}, ${members} membros), mas o Pix falhou: ` +
              `eles podem gerar com /pagar.`),
      );
      return;
    }

    if (command === "isentar" || command === "cobrar") {
      const exempt = command === "isentar";
      const data = setExempt(target.id, exempt);

      await sendSuccessReply(
        exempt
          ? `*${target.name}* agora não paga mensalidade. 🎁`
          : `*${target.name}* volta a ser cobrado. Pago até ${formatDate(data.paidUntil)}.`,
      );
      return;
    }

    // liberar / dias
    const days = Number.parseInt(words[0], 10);
    const minDays = command === "dias" ? 0 : 1;

    if (!Number.isInteger(days) || days < minDays || days > MAX_DAYS) {
      throw new InvalidParameterError(
        `Informe os dias. Ex.: ${PREFIX}${command} 1 30`,
      );
    }

    const data =
      command === "liberar"
        ? addDays(target.id, days)
        : setRemainingDays(target.id, days);

    const exemptNote = data.exempt
      ? "\n_(Este grupo está sem cobrança, então os dias só valem se ele voltar a ser cobrado.)_"
      : "";

    await sendSuccessReply(
      `*${target.name}*: ${
        command === "liberar" ? `+${days} dias.` : `faltam ${days} dias.`
      } Pago até ${formatDateTime(data.paidUntil)}.${exemptNote}`,
    );
  },
};
