import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import { getFishingRanking } from "../../../utils/database.js";
import { onlyNumbers } from "../../../utils/index.js";

const TOP_SIZE = 10;
const MEDALS = ["🥇", "🥈", "🥉"];

function formatKg(kg) {
  if (kg < 1) {
    return `${Math.round(kg * 1000)} g`;
  }

  return `${kg.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg`;
}

function formatEntry({ player, totalKg, catches, best }, index) {
  const position = MEDALS[index] || `*${index + 1}.*`;
  const bestLine = best
    ? `\n      🏅 maior: ${best.name} (${formatKg(best.kg)})`
    : "";

  return `${position} @${onlyNumbers(player)}
      ⚖️ *${formatKg(totalKg)}* em ${catches} ${catches === 1 ? "peixe" : "peixes"}${bestLine}`;
}

export default {
  name: "rankpesca",
  description: "Mostra o top 10 de quem mais pescou (peso total) no grupo",
  commands: ["rankpesca", "rank-pesca", "rankpeixe", "rankpescaria"],
  usage: `${PREFIX}rankpesca`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ isGroup, remoteJid, sendReply }) => {
    if (!isGroup) {
      throw new WarningError("O rank de pesca só funciona em grupos!");
    }

    const ranking = getFishingRanking(remoteJid).filter(
      (entry) => entry.catches > 0,
    );

    if (!ranking.length) {
      await sendReply(
        `🎣 Ninguém pescou nada ainda! Jogue a vara com ${PREFIX}peixe`,
      );
      return;
    }

    const top = ranking.slice(0, TOP_SIZE);

    await sendReply(
      `🎣 *TOP ${TOP_SIZE} — PESCARIA* 🎣
━━━━━━━━━━━━━
${top.map(formatEntry).join("\n\n")}
━━━━━━━━━━━━━
_Peso total pescado no grupo. Jogue a vara com ${PREFIX}peixe_`,
      top.map(({ player }) => player),
    );
  },
};
