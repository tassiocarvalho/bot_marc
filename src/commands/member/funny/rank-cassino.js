/**
 * /rankcassino — top 10 de quem mais ganhou no cassino do grupo.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import { getCasinoRanking } from "../../../services/casino.js";
import { onlyNumbers } from "../../../utils/index.js";

const TOP_SIZE = 10;
const MEDALS = ["🥇", "🥈", "🥉"];
const fmt = (value) => value.toLocaleString("pt-BR");

export default {
  name: "rankcassino",
  description: "Top 10 de quem mais ganhou no cassino do grupo",
  commands: ["rankcassino", "rankcasino", "rankslot"],
  usage: `${PREFIX}rankcassino`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ isGroup, prefix, remoteJid, sendReply }) => {
    if (!isGroup) {
      throw new WarningError("O rank do cassino só funciona em grupos!");
    }

    const ranking = getCasinoRanking(remoteJid).slice(0, TOP_SIZE);

    if (!ranking.length) {
      await sendReply(
        `🎰 Ninguém ganhou no cassino ainda! Tente o 7️⃣7️⃣7️⃣ com ${prefix}cassino`,
      );
      return;
    }

    const lines = ranking.map(
      (entry, index) =>
        `${MEDALS[index] || `*${index + 1}.*`} @${onlyNumbers(entry.player)} — 🪙 *${fmt(entry.won)}* ganhos · 🎰 ${entry.jackpots} jackpot${entry.jackpots === 1 ? "" : "s"}`,
    );

    await sendReply(
      `🏆 *TOP ${TOP_SIZE} — CASSINO 777* 🏆
━━━━━━━━━━━━━
${lines.join("\n")}
━━━━━━━━━━━━━
_Gire e tente o 7️⃣7️⃣7️⃣ com ${prefix}cassino_`,
      ranking.map((entry) => entry.player),
    );
  },
};
