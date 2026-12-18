/**
 * Baixa vídeo do Facebook com o yt-dlp, de graça, sem API paga.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { InvalidParameterError, WarningError } from "../../../errors/index.js";
import { withDownloadQueue } from "../../../services/download-queue.js";
import {
  downloadFromFacebook,
  parseFacebookUrl,
} from "../../../services/ytdlp.js";
import { removeFileIfExists } from "../../../utils/index.js";

export default {
  name: "facebook",
  description: "Faço o download de vídeos do Facebook",
  commands: ["facebook", "face", "fb"],
  usage: `${PREFIX}facebook https://www.facebook.com/reel/123456789012345`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: withDownloadQueue("facebook", async ({
    sendVideoFromFile,
    fullArgs,
    sendWaitReact,
    sendSuccessReact,
    sendErrorReply,
  }) => {
    if (!fullArgs.length) {
      throw new InvalidParameterError(
        "Você precisa enviar o link de um vídeo do Facebook, ou responder a mensagem que tem o link!",
      );
    }

    const url = parseFacebookUrl(fullArgs);

    if (!url) {
      throw new WarningError("Esse link não é do Facebook!");
    }

    await sendWaitReact();

    let filePath = null;

    try {
      filePath = await downloadFromFacebook(url);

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
  }, { isAccepted: parseFacebookUrl }),
};
