/**
 * /rankforca — top 10 do jogo da forca no grupo.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import { getHangmanRanking } from "../../../utils/database.js";
import { onlyNumbers } from "../../../utils/index.js";

const TOP_SIZE = 10;
const MEDALS = ["🥇", "🥈", "🥉"];

export default {
  name: "rankforca",
  description: "Mostra o top 10 do jogo da forca no grupo",
  commands: ["rankforca", "forcarank", "rankhangman"],
  usage: `${PREFIX}rankforca`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ isGroup, prefix, remoteJid, sendReply }) => {
    if (!isGroup) {
      throw new WarningError("O rank da forca só funciona em grupos!");
    }

    const ranking = getHangmanRanking(remoteJid).slice(0, TOP_SIZE);

    if (!ranking.length) {
      await sendReply(`🏆 Ninguém jogou forca ainda. Comece com ${prefix}forca`);
      return;
    }

    const lines = ranking.map(
      (entry, index) =>
        `${MEDALS[index] || `*${index + 1}.*`} @${onlyNumbers(entry.player)} — *${entry.points} pts*\n      🎯 ${entry.words} palavra${
          entry.words === 1 ? "" : "s"
        } matada${entry.words === 1 ? "" : "s"} · 🎮 ${entry.games} rodada${
          entry.games === 1 ? "" : "s"
        }`,
    );

    await sendReply(
      `🏆 *RANKING — FORCA* 🏆\n━━━━━━━━━━━━━\n${lines.join("\n\n")}`,
      ranking.map((entry) => entry.player),
    );
  },
};
