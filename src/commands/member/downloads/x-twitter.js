/**
 * Baixa o vídeo de um post do X (Twitter) com o yt-dlp, de graça, sem API
 * paga.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { InvalidParameterError, WarningError } from "../../../errors/index.js";
import { withDownloadQueue } from "../../../services/download-queue.js";
import { downloadFromX, parseXUrl } from "../../../services/ytdlp.js";
import { removeFileIfExists } from "../../../utils/index.js";

export default {
  name: "x-twitter",
  description: "Baixo vídeos do X (Twitter)",
  commands: ["x", "twitter", "xtwitter", "tw"],
  usage: `${PREFIX}x https://x.com/usuario/status/1234567890`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: withDownloadQueue("x", async ({
    sendVideoFromFile,
    fullArgs,
    sendWaitReact,
    sendSuccessReact,
    sendErrorReply,
  }) => {
    if (!fullArgs.length) {
      throw new InvalidParameterError(
        "Você precisa enviar o link de um post do X (Twitter), ou responder a mensagem que tem o link!",
      );
    }

    const url = parseXUrl(fullArgs);

    if (!url) {
      throw new WarningError("Esse link não é de um post do X (Twitter)!");
    }

    await sendWaitReact();

    let filePath = null;

    try {
      filePath = await downloadFromX(url);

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
  }, { isAccepted: parseXUrl }),
};
