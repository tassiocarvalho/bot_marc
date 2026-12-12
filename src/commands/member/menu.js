import { PREFIX } from "../../config.js";
import { menuMessage } from "../../menu.js";
import { menuImageFor } from "../../utils/menuImage.js";

export default {
  name: "menu",
  description: "Menu de comandos",
  commands: ["menu", "help"],
  usage: `${PREFIX}menu`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({
    remoteJid,
    sendSuccessReact,
    sendImageFromFile,
    sendGifFromFile,
  }) => {
    await sendSuccessReact();

    await sendImageFromFile(
      menuImageFor(remoteJid),
      `\n\n${menuMessage(remoteJid)}`,
    );
  },
};
