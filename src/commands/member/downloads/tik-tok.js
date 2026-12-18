/**
 * Baixa vídeo do TikTok com o yt-dlp, de graça, sem API paga.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { InvalidParameterError, WarningError } from "../../../errors/index.js";
import { withDownloadQueue } from "../../../services/download-queue.js";
import {
  downloadFromTikTok,
  parseTikTokUrl,
} from "../../../services/ytdlp.js";
import { removeFileIfExists } from "../../../utils/index.js";

export default {
  name: "tik-tok",
  description: "Baixo vídeos do TikTok",
  commands: ["tiktok", "tik-tok", "ttk", "tik", "tt"],
  usage: `${PREFIX}tiktok https://www.tiktok.com/@usuario/video/7359413022483287301`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: withDownloadQueue("tiktok", async ({
    sendVideoFromFile,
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
      filePath = await downloadFromTikTok(url);

      await sendSuccessReact();

      await sendVideoFromFile(filePath);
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
