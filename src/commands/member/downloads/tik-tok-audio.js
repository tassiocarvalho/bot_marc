/**
 * Baixa só o som de um vídeo do TikTok com o yt-dlp, de graça, sem API
 * paga.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { InvalidParameterError, WarningError } from "../../../errors/index.js";
import { withDownloadQueue } from "../../../services/download-queue.js";
import {
  downloadTikTokAudio,
  parseTikTokUrl,
} from "../../../services/ytdlp.js";
import { removeFileIfExists } from "../../../utils/index.js";

export default {
  name: "tik-tok-audio",
  description: "Baixo o áudio de vídeos do TikTok",
  commands: [
    "tiktok-audio",
    "tik-tok-audio",
    "tik-tok-mp3",
    "tik-audio",
    "tik-mp3",
    "ttk-audio",
    "ttk-mp3",
  ],
  usage: `${PREFIX}tiktok-audio https://www.tiktok.com/@usuario/video/7384803418855984389`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: withDownloadQueue("tiktok-audio", async ({
    sendAudioFromFile,
    fullArgs,
    sendWaitReact,
    sendSuccessReact,
    sendErrorReply,
  }) => {
    if (!fullArgs.length) {
      throw new InvalidParameterError(
        "Você precisa enviar o link de um vídeo do TikTok, ou responder a mensagem que tem o link!",
      );
    }

    const url = parseTikTokUrl(fullArgs);

    if (!url) {
      throw new WarningError("Esse link não é do TikTok!");
    }

    await sendWaitReact();

    let filePath = null;

    try {
      filePath = await downloadTikTokAudio(url);

      await sendSuccessReact();

      await sendAudioFromFile(filePath);
    } catch (error) {
      if (error instanceof WarningError) {
        throw error;
      }

      await sendErrorReply(error.message);
    } finally {
      removeFileIfExists(filePath);
    }
  }, { isAccepted: parseTikTokUrl }),
};
