/**
 * /sistemapet — painel de pet do dono, só no PV e só para GOLD_ADMIN_NUMBERS.
 *
 *   /sistemapet                          lista os grupos (número, nome, membros, ID)
 *   /sistemapet 3                        lembra como dar XP/nível no grupo 3
 *   /sistemapet 3 75983258635 xp5000     dá 5000 XP ao pet do número no grupo 3
 *   /sistemapet 3 75983258635 5000       mesma coisa (número puro = XP)
 *   /sistemapet 3 75983258635 -2000      tira 2000 XP
 *   /sistemapet 3 75983258635 nivel10    coloca o pet direto no nível 10
 *
 * O grupo pode ser o número da lista ou o ID (com ou sem @g.us). O usuário é
 * pelo NÚMERO de telefone (com ou sem +55 / nono dígito); o bot acha o LID dele
 * entre os participantes do grupo — mesmo dono usado no /pet.
 *
 * Fica em member/ (não owner/) porque owner/ deixaria o dono de cada grupo passar.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../config.js";
import { InvalidParameterError, WarningError } from "../../errors/index.js";
import {
  adminGiveXp,
  adminSetLevel,
  levelFromXp,
  loadPet,
  titleFor,
} from "../../services/pet.js";
import { numberVariants, onlyNumbers } from "../../utils/index.js";
import { isGoldAdmin } from "../../utils/funnyMeter.js";
import { bareJid, resolvePlayerId } from "../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");

/** "5575...:12@s.whatsapp.net" -> "5575..." */
const jidUser = (jid) => String(jid || "").split("@")[0].split(":")[0];

/** Variações numéricas (com/sem 55, com/sem nono dígito) de um jid ou número. */
const variantsOf = (value) => numberVariants(onlyNumbers(jidUser(value)));

async function isAdmin(socket, webMessage, userLid) {
  const key = webMessage?.key || {};

  return isGoldAdmin(
    socket,
    [userLid, key.participant, key.participantAlt, key.remoteJid, key.remoteJidAlt].filter(
      (jid) => jid && !String(jid).endsWith("@g.us"),
    ),
  );
}

/** Grupos em que o bot está, em ordem alfabética. */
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

/** "3" (posição na lista) ou "120363...@g.us" / "120363..." (ID). */
function findGroup(groups, selector) {
  if (/^\d+$/.test(selector) && Number(selector) <= groups.length) {
    return groups[Number(selector) - 1] || null;
  }

  const id = selector.endsWith("@g.us") ? selector : `${selector}@g.us`;

  return groups.find((group) => group.id === id) || null;
}

/**
 * Acha o ID de jogador (LID) de um número dentro de um grupo. Primeiro pelos
 * participantes (fonte da verdade); se não achar, tenta o mapeamento PN->LID.
 */
async function findPlayerByNumber(socket, groupId, number) {
  const wanted = new Set(numberVariants(onlyNumbers(number)));

  let participants = [];
  try {
    const metadata = await socket.groupMetadata(groupId);
    participants = metadata?.participants || [];
  } catch {
    participants = [];
  }

  const match = participants.find((p) =>
    [p.id, p.phoneNumber, p.lid]
      .filter(Boolean)
      .some((jid) => variantsOf(jid).some((v) => wanted.has(v))),
  );

  if (match) {
    return resolvePlayerId(socket, match.id, match.lid || match.phoneNumber);
  }

  // Fallback: mapeamento número -> LID do Baileys.
  const lidMapping = socket?.signalRepository?.lidMapping;
  if (lidMapping?.getLIDForPN) {
    for (const variant of wanted) {
      const lid = await Promise.resolve(
        lidMapping.getLIDForPN(`${variant}@s.whatsapp.net`),
      ).catch(() => null);

      if (lid && String(lid).endsWith("@lid")) {
        return bareJid(lid);
      }
    }
  }

  return null;
}

function groupsList(groups) {
  const lines = groups.map(
    (group, index) =>
      `*${index + 1}.* ${group.name}\n    👥 ${group.members} membros\n    🆔 ${group.id}`,
  );

  return (
    `🐾 *SISTEMA PET* (só no privado)\n\n` +
    `📋 *Grupos (${groups.length})*\n\n` +
    lines.join("\n\n") +
    `\n\n*Como dar XP / nível:*\n` +
    `▢ ${PREFIX}sistemapet <grupo> <número> xp<quantidade>\n` +
    `   Ex.: ${PREFIX}sistemapet 1 75983258635 xp5000  (dá 5000 XP)\n` +
    `   Ex.: ${PREFIX}sistemapet 1 75983258635 -2000    (tira 2000 XP)\n` +
    `   Ex.: ${PREFIX}sistemapet 1 75983258635 nivel10  (vai pro nível 10)\n` +
    `_Grupo = número da lista ou o ID. Usuário = número de telefone._`
  );
}

/**
 * Lê o alvo: "nivel10" / "lvl10" / "nv10" (define nível) ou "xp5000" / "5000" /
 * "-2000" / "+300" (soma/tira XP). Retorna { mode, value } ou null.
 */
function parseTarget(tokens) {
  const spec = tokens.join("").toLowerCase().replace(/\s+/g, "");

  let m = spec.match(/^(?:nivel|nível|lvl|level|nv)([+-]?\d+)$/);
  if (m) return { mode: "level", value: Math.max(1, Math.abs(Number.parseInt(m[1], 10))) };

  m = spec.match(/^(?:xp)?([+-]?\d+)$/);
  if (m) return { mode: "xp", value: Number.parseInt(m[1], 10) };

  return null;
}

export default {
  name: "sistema-pet",
  description: "Painel de pet do dono (PV): dá XP ou sobe o nível do pet de qualquer um.",
  commands: ["sistemapet", "sistema-pet", "petadmin", "admpet"],
  usage: `${PREFIX}sistemapet (no privado)`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({
    fullArgs,
    isGroup,
    sendReply,
    sendSuccessReply,
    socket,
    userLid,
    webMessage,
  }) => {
    if (!(await isAdmin(socket, webMessage, userLid))) {
      throw new WarningError("Só o dono do bot pode usar o /sistemapet.");
    }

    if (isGroup) {
      throw new WarningError("O /sistemapet só funciona no meu privado.");
    }

    const words = String(fullArgs || "").trim().split(/\s+/).filter(Boolean);
    const groups = await fetchGroups(socket);

    if (!groups.length) {
      throw new WarningError("Não estou em nenhum grupo.");
    }

    // Sem argumentos: mostra a lista de grupos.
    if (!words.length) {
      await sendReply(groupsList(groups));
      return;
    }

    // Grupo escolhido.
    const group = findGroup(groups, words[0]);
    if (!group) {
      throw new InvalidParameterError(
        `Grupo não encontrado. Veja a lista com ${PREFIX}sistemapet (sem nada).`,
      );
    }

    // Só o grupo: lembra como proceder.
    if (words.length === 1) {
      await sendReply(
        `🐾 Grupo escolhido: *${group.name}*\n🆔 ${group.id}\n\n` +
          `Agora diga o número e o XP/nível:\n` +
          `▢ ${PREFIX}sistemapet ${words[0]} 75983258635 xp5000  (dá 5000 XP)\n` +
          `▢ ${PREFIX}sistemapet ${words[0]} 75983258635 nivel10  (vai pro nível 10)`,
      );
      return;
    }

    const numberArg = words[1];
    if (!/\d/.test(numberArg)) {
      throw new InvalidParameterError(
        `Diga o número do usuário. Ex.: ${PREFIX}sistemapet ${words[0]} 75983258635 xp5000`,
      );
    }

    const target = parseTarget(words.slice(2));
    if (!target || (target.mode === "xp" && target.value === 0)) {
      throw new InvalidParameterError(
        `Diga o XP ou o nível. Ex.: ${PREFIX}sistemapet ${words[0]} ${numberArg} xp5000 ` +
          `(ou nivel10 pra ir direto pro nível 10).`,
      );
    }

    const player = await findPlayerByNumber(socket, group.id, numberArg);
    if (!player) {
      throw new WarningError(
        `Não achei o número *${onlyNumbers(numberArg)}* no grupo *${group.name}*. ` +
          `Confere se ele está no grupo e se o número está certo (com DDD).`,
      );
    }

    // Precisa ter pet nesse grupo.
    const existing = loadPet(group.id, player);
    if (!existing) {
      throw new WarningError(
        `O número *${onlyNumbers(numberArg)}* ainda não tem pet no grupo *${group.name}*. ` +
          `Ele precisa adotar com ${PREFIX}pet primeiro.`,
      );
    }

    const result =
      target.mode === "level"
        ? adminSetLevel(group.id, player, target.value)
        : adminGiveXp(group.id, player, target.value);

    if (result.error) {
      throw new WarningError("Não consegui alterar esse pet. Tente de novo.");
    }

    const { pet, beforeXp, afterXp, beforeLevel, afterLevel } = result;
    const { current, needed } = levelFromXp(afterXp);

    const action =
      target.mode === "level"
        ? `🏷️ Coloquei *${pet.nome}* no nível *${afterLevel}*`
        : target.value >= 0
          ? `➕ Dei *${fmt(target.value)} XP* para *${pet.nome}*`
          : `➖ Tirei *${fmt(Math.abs(target.value))} XP* de *${pet.nome}*`;

    await sendSuccessReply(
      `🐾 *SISTEMA PET*\n` +
        `${action} (número *${onlyNumbers(numberArg)}*, grupo *${group.name}*).\n` +
        `🆔 dono: ${player}\n` +
        `📊 XP: *${fmt(beforeXp)}* → *${fmt(afterXp)}*\n` +
        `🏷️ Nível: *${beforeLevel}* → *${afterLevel}* (${titleFor(afterLevel)}) · ${current}/${needed} XP`,
    );
  },
};
