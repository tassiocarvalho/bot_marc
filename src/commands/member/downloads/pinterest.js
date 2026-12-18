/**
 * Baixa foto, GIF ou vídeo de um pin do Pinterest com o yt-dlp, de graça,
 * sem API paga.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { InvalidParameterError, WarningError } from "../../../errors/index.js";
import { withDownloadQueue } from "../../../services/download-queue.js";
import {
  downloadFromPinterest,
  parsePinterestUrl,
} from "../../../services/ytdlp.js";
import { removeFileIfExists } from "../../../utils/index.js";

export default {
  name: "pinterest",
  description: "Baixo a foto, o GIF ou o vídeo de um pin do Pinterest",
  commands: ["pinterest", "pin"],
  usage: `${PREFIX}pinterest https://pin.it/abc123`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: withDownloadQueue("pinterest", async ({
    sendImageFromFile,
    sendGifFromFile,
    sendVideoFromFile,
    fullArgs,
    sendWaitReact,
    sendSuccessReact,
    sendErrorReply,
  }) => {
    if (!fullArgs.length) {
      throw new InvalidParameterError(
        "Você precisa enviar o link de um pin do Pinterest, ou responder a mensagem que tem o link!",
      );
    }

    const url = parsePinterestUrl(fullArgs);

    if (!url) {
      throw new WarningError(
        "Mande o link de um pin do Pinterest (pin.it/... ou pinterest.com/pin/...). A busca por palavra não funciona mais.",
      );
    }

    await sendWaitReact();

    let filePath = null;

    try {
      const media = await downloadFromPinterest(url);
      filePath = media.filePath;

      await sendSuccessReact();

      if (media.type === "image") {
        await sendImageFromFile(filePath);
      } else if (media.type === "gif") {
        await sendGifFromFile(filePath);
      } else {
        await sendVideoFromFile(filePath);
      }
    } catch (error) {
      if (error instanceof WarningError) {
        throw error;
      }

      await sendErrorReply(error.message);
    } finally {
      removeFileIfExists(filePath);
    }
  }, { isAccepted: parsePinterestUrl }),
};
