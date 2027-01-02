/**
 * /2048: jogo 2048 jogável dentro do próprio balão (só no Android).
 *
 * @author bot_marc
 */
import fs from "node:fs/promises";
import path from "node:path";
import { ASSETS_DIR, PREFIX } from "../../../config.js";
import { sendHtmlCard } from "../../../services/htmlCard.js";

const GAME_PATH = path.resolve(ASSETS_DIR, "games", "2048.html");

export default {
  name: "2048",
  description: "Jogue 2048 dentro da conversa (só no WhatsApp do Android).",
  commands: ["2048"],
  usage: `${PREFIX}2048`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ socket, remoteJid }) => {
    await sendHtmlCard(socket, remoteJid, await fs.readFile(GAME_PATH, "utf8"));
  },
};
