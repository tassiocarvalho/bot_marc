/**
 * /2048: jogo 2048 jogável dentro do próprio balão (só no Android).
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { sendHtmlGame } from "../../../services/htmlCard.js";

export default {
  name: "2048",
  description: "Jogue 2048 dentro da conversa (só no WhatsApp do Android).",
  commands: ["2048"],
  usage: `${PREFIX}2048`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ socket, remoteJid }) => {
    await sendHtmlGame(socket, remoteJid, "2048");
  },
};
