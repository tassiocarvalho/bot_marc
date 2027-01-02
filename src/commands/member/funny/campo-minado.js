/**
 * /campominado: Campo Minado jogável dentro do próprio balão (só no Android).
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { sendHtmlGame } from "../../../services/htmlCard.js";

export default {
  name: "campo-minado",
  description: "Jogue Campo Minado dentro da conversa (só no WhatsApp do Android).",
  commands: ["campo-minado", "minado", "campo", "mina"],
  usage: `${PREFIX}campominado`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ socket, remoteJid }) => {
    await sendHtmlGame(socket, remoteJid, "campo-minado");
  },
};
