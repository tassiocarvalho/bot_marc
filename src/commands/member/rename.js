import fs from "node:fs";
import { PREFIX } from "../../config.js";
import { DangerError, InvalidParameterError } from "../../errors/index.js";
import {
  downloadFoundMedia,
  findAudioOrVideo,
  sanitizeFileName,
  sendNamedMedia,
} from "../../services/namedMedia.js";
import { recreateSquareSticker } from "../../services/sticker.js";
import { getRandomName, removeFileIfExists } from "../../utils/index.js";

/**
 * /rename em áudio, vídeo ou documento de áudio/vídeo: o texto todo vira o
 * nome do arquivo (sem "/", ao contrário da figurinha) e volta como
 * documento "Nome.mp3", o único jeito de o nome aparecer no WhatsApp.
 */
async function renameAudioOrVideo({
  media,
  fullArgs,
  socket,
  remoteJid,
  webMessage,
  sendWaitReact,
  sendSuccessReact,
}) {
  const name = sanitizeFileName(fullArgs);

  if (!name) {
    throw new InvalidParameterError(
      `Você precisa dizer o novo nome! Ex.: ${PREFIX}rename Minha música`,
    );
  }

  await sendWaitReact();

  let filePath = null;

  try {
    filePath = await downloadFoundMedia(media);

    await sendNamedMedia({
      socket,
      remoteJid,
      webMessage,
      filePath,
      name,
      mimetype: media.mimetype.split(";")[0].trim(),
      // Só documento leva nome no WhatsApp: áudio e vídeo comuns aparecem
      // como "AUD-xxxx"/"VID-xxxx" para quem recebe, seja qual for o nome.
      asDocument: true,
    });

    await sendSuccessReact();
  } catch (error) {
    throw new Error(`Erro ao renomear o arquivo: ${error.message}`);
  } finally {
    removeFileIfExists(filePath);
  }
}

export default {
  name: "rename",
  description:
    "Renomeia figurinha (pacote / autor) ou música/vídeo (novo nome).",
  commands: ["rename", "renomear", "rn"],
  usage: `${PREFIX}rename pacote / autor (figurinha) ou ${PREFIX}rename novo nome (áudio/vídeo)`,
  handle: async ({
    socket,
    remoteJid,
    fullArgs,
    isSticker,
    downloadSticker,
    webMessage,
    sendWaitReact,
    sendSuccessReact,
    sendStickerFromFile,
    args,
  }) => {
    if (!isSticker) {
      const media = findAudioOrVideo(webMessage);

      if (media) {
        return renameAudioOrVideo({
          media,
          fullArgs,
          socket,
          remoteJid,
          webMessage,
          sendWaitReact,
          sendSuccessReact,
        });
      }

      throw new InvalidParameterError(
        "Responda a uma figurinha (pacote / autor) ou a um áudio/vídeo (novo nome)!"
      );
    }

    if (args.length !== 2) {
      throw new InvalidParameterError(
        "Você precisa fornecer o pacote e o autor no formato: pacote / autor"
      );
    }

    const pack = args[0];
    const author = args[1];

    if (!pack || !author) {
      throw new InvalidParameterError(
        "Você precisa fornecer o pacote e o autor no formato: pacote / autor"
      );
    }

    const minLength = 2;
    const maxLength = 50;

    if (pack.length < minLength || pack.length > maxLength) {
      throw new DangerError(
        `O pacote deve ter entre ${minLength} e ${maxLength} caracteres.`
      );
    }

    if (author.length < minLength || author.length > maxLength) {
      throw new DangerError(
        `O autor deve ter entre ${minLength} e ${maxLength} caracteres.`
      );
    }

    let finalStickerPath = null;

    await sendWaitReact();

    const inputPath = await downloadSticker(webMessage, getRandomName("webp"));

    try {
      const metadata = {
        username: pack,
        botName: author,
      };

      // Recria sempre em quadro 1:1, igual ao /s.
      finalStickerPath = await recreateSquareSticker(inputPath, metadata);

      await sendSuccessReact();

      await sendStickerFromFile(finalStickerPath);
    } catch (error) {
      throw new Error(`Erro ao renomear a figurinha: ${error.message}`);
    } finally {
      if (fs.existsSync(inputPath)) {
        fs.unlinkSync(inputPath);
      }

      if (finalStickerPath && fs.existsSync(finalStickerPath)) {
        fs.unlinkSync(finalStickerPath);
      }
    }
  },
};
