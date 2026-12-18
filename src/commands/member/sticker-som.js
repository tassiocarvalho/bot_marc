/**
 * Figurinha com som a partir de imagem, GIF ou vídeo.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../config.js";
import { InvalidParameterError, WarningError } from "../../errors/index.js";
import {
  AUDIO_STICKER_MAX_SECONDS,
  hasAudioStream,
  sendAudioSticker,
} from "../../services/audioSticker.js";
import {
  askForSound,
  sendStickerWithSong,
  SOUND_STICKER_COMMANDS,
} from "../../services/stickerSound.js";
import {
  getContent,
  getRandomName,
  removeFileIfExists,
} from "../../utils/index.js";
import { buildStickerMetadata } from "../../utils/stickerMetadata.js";

export default {
  name: "sticker-som",
  description: `Cria figurinha com som (até ${AUDIO_STICKER_MAX_SECONDS}s) de imagem, GIF ou vídeo, com o som do vídeo ou um da sua escolha.`,
  commands: SOUND_STICKER_COMMANDS,
  usage: `${PREFIX}fsom (marque ou responda um vídeo com som)
${PREFIX}fsom evidências 1:05 (marque ou responda uma imagem, GIF ou vídeo)`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async (props) => {
    const {
      socket,
      remoteJid,
      webMessage,
      userLid,
      fullArgs,
      isImage,
      isVideo,
      downloadVideo,
      sendWaitReact,
      sendSuccessReact,
      sendErrorReply,
    } = props;

    if (!isImage && !isVideo) {
      throw new InvalidParameterError(
        "Marque ou responda uma imagem, GIF ou vídeo para virar figurinha com som!",
      );
    }

    const song = fullArgs.trim();
    let videoPath = null;

    try {
      // A fila responde o resultado (✅ ou o aviso do erro).
      if (song) {
        await sendWaitReact();
        await sendStickerWithSong(props, webMessage, song);
        return;
      }

      if (isImage) {
        await askForSound(props);
        return;
      }

      await sendWaitReact();

      videoPath = await downloadVideo(webMessage, getRandomName());

      if (!(await hasAudioStream(videoPath))) {
        await askForSound(props);
        return;
      }

      await sendAudioSticker({
        socket,
        remoteJid,
        webMessage,
        videoPath,
        seconds: Number(getContent(webMessage, "video")?.seconds) || 0,
        metadata: buildStickerMetadata(webMessage, userLid),
      });

      await sendSuccessReact();
    } catch (error) {
      if (
        error instanceof WarningError ||
        error instanceof InvalidParameterError
      ) {
        throw error;
      }

      await sendErrorReply(
        `Não consegui criar a figurinha com som. ${error.message}`,
      );
    } finally {
      removeFileIfExists(videoPath);
    }
  },
};
