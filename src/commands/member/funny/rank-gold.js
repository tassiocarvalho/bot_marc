/**
 * /rankgold — top 10 de quem tem mais gold no grupo.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import { getRanking } from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";

const TOP_SIZE = 10;
const MEDALS = ["🥇", "🥈", "🥉"];
const MINUTE = 60 * 1000;
const fmt = (value) => value.toLocaleString("pt-BR");

/** Tempo restante no formato "(2h)" / "(3h 20min)" / "(45min)". */
const shieldTime = (until) => {
  const minutes = Math.max(1, Math.ceil((until - Date.now()) / MINUTE));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  if (!hours) return `(${rest}min)`;
  return rest ? `(${hours}h ${rest}min)` : `(${hours}h)`;
};

/** Marcador de escudo com o tempo restante ao lado. */
const shieldTag = (entry) => {
  if (entry.divineShielded) return ` ✨🛡️ ${shieldTime(entry.divineShieldUntil)}`;
  if (entry.shielded) return ` 🛡️ ${shieldTime(entry.shieldUntil)}`;
  return "";
};

export default {
  name: "rankgold",
  description: "Mostra o top 10 de quem tem mais gold no grupo",
  commands: ["rankgold", "goldrank", "topgold", "rankouro"],
  usage: `${PREFIX}rankgold`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ isGroup, prefix, remoteJid, sendReply }) => {
    if (!isGroup) {
      throw new WarningError("O rank de gold só funciona em grupos!");
    }

    const ranking = getRanking(remoteJid).slice(0, TOP_SIZE);

    if (!ranking.length) {
      await sendReply(
        `🪙 Ninguém tem gold ainda! Mande mensagem, pesque (${prefix}peixe) e cuide do pet (${prefix}pet) pra começar.`,
      );
      return;
    }

    const lines = ranking.map(
      (entry, index) =>
        `${MEDALS[index] || `*${index + 1}.*`} @${onlyNumbers(entry.player)} — 🪙 *${fmt(entry.gold)}*${shieldTag(entry)}`,
    );

    await sendReply(
      `🏆 *TOP ${TOP_SIZE} — MAIS RICOS EM GOLD* 🏆
━━━━━━━━━━━━━
${lines.join("\n")}
━━━━━━━━━━━━━
_Ganhe gold com ${prefix}peixe, ${prefix}pet, ${prefix}diario e a 1ª msg do dia._`,
      ranking.map((entry) => entry.player),
    );
  },
};
