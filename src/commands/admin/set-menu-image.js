import { PREFIX } from "../../config.js";
import { InvalidParameterError, WarningError } from "../../errors/index.js";
import { getRandomName, removeFileIfExists } from "../../utils/index.js";
import {
  resetGroupMenuImage,
  saveGroupMenuImage,
} from "../../utils/menuImage.js";

const RESET_WORDS = ["padrao", "padrão", "reset", "original"];

export default {
  name: "set-menu-image",
  description: "Troca a imagem do menu deste grupo",
  commands: [
    "set-menu-image",
    "set-image",
    "set-imagem-menu",
    "set-img-menu",
    "set-menu-imagem",
    "set-menu-img",
  ],
  usage: `${PREFIX}set-menu-image (responda ou mande com uma imagem)
${PREFIX}set-menu-image padrao (volta para a imagem original)`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({
    args,
    isGroup,
    isImage,
    remoteJid,
    downloadImage,
    sendSuccessReply,
    sendWaitReact,
    webMessage,
  }) => {
    if (!isGroup) {
      throw new WarningError("Este comando deve ser usado dentro de um grupo.");
    }

    if (RESET_WORDS.includes(String(args[0] || "").toLowerCase())) {
      const changed = await resetGroupMenuImage(remoteJid);

      await sendSuccessReply(
        changed
          ? "Imagem do menu voltou para a original!"
          : "Este grupo já usa a imagem original do menu.",
      );
      return;
    }

    if (!isImage) {
      throw new InvalidParameterError(
        `Responda uma imagem (ou mande uma imagem com a legenda) usando ${PREFIX}set-menu-image.`,
      );
    }

    await sendWaitReact();

    let tempPath = null;

    try {
      tempPath = await downloadImage(webMessage, getRandomName());
      await saveGroupMenuImage(remoteJid, tempPath);
    } finally {
      removeFileIfExists(tempPath);
    }

    await sendSuccessReply(
      `Imagem do menu deste grupo atualizada! Para voltar à original: ${PREFIX}set-menu-image padrao`,
    );
  },
};
