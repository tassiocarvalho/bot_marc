/**
 * Figurinha com som a partir de imagem, GIF ou vídeo.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../config.js";
import { InvalidParameterError } from "../../errors/index.js";
import { AUDIO_STICKER_MAX_SECONDS } from "../../services/audioSticker.js";
import {
  askForSound,
  sendStickerWithOwnSound,
  sendStickerWithSong,
  SOUND_STICKER_COMMANDS,
} from "../../services/stickerSound.js";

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
    const { webMessage, fullArgs, isImage, isVideo, sendWaitReact } = props;

    if (!isImage && !isVideo) {
      throw new InvalidParameterError(
        "Marque ou responda uma imagem, GIF ou vídeo para virar figurinha com som!",
      );
    }

    const song = fullArgs.trim();

    // Tudo pesado roda na fila, que responde o resultado (✅ ou o aviso do
    // erro), inclusive se a conexão cair no meio.
    if (song) {
      await sendWaitReact();
      await sendStickerWithSong(props, webMessage, song);
      return;
    }

    if (isImage) {
      await askForSound(props);
      return;
    }

    // Vídeo: usa o som dele; se não tiver som, pergunta qual usar.
    await sendWaitReact();
    await sendStickerWithOwnSound(props);
  },
};
