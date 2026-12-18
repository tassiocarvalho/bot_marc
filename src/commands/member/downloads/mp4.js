/**
 * Encontra no YouTube (por nome ou link) e devolve o vídeo em mp4.
 *
 * @author bot_marc
 */
import {
  MAX_DOWNLOAD_DURATION_IN_MINUTES,
  PREFIX,
} from "../../../config.js";
import { InvalidParameterError, WarningError } from "../../../errors/index.js";
import { withDownloadQueue } from "../../../services/download-queue.js";
import { sendNamedMedia } from "../../../services/namedMedia.js";
import {
  downloadFromYouTube,
  findOnYouTube,
  parseYouTubeUrl,
} from "../../../services/ytdlp.js";
import {
  formatSecondsToMinutesAndSeconds,
  removeFileIfExists,
} from "../../../utils/index.js";

export default {
  name: "mp4",
  description: "Busco o vídeo no YouTube, por nome ou link, e envio o mp4",
  commands: [
    "mp4",
    "video",
    "play-video",
    "pv",
    "yt-mp4",
    "youtube-mp4",
    "yt-video",
    "youtube-video",
  ],
  usage: `${PREFIX}video Billie Jean`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: withDownloadQueue("mp4", async ({
    socket,
    remoteJid,
    webMessage,
    fullArgs,
    sendWaitReact,
    sendSuccessReact,
    sendErrorReply,
  }) => {
    if (!fullArgs.length) {
      throw new InvalidParameterError(
        "Você precisa me dizer o nome do vídeo ou enviar um link do YouTube, ou responder a mensagem que tem o link!",
      );
    }

    await sendWaitReact();

    const data = await findOnYouTube(fullArgs);

    if (!data) {
      throw new WarningError("Não encontrei nada com esse nome!");
    }

    if (data.durationInSeconds > MAX_DOWNLOAD_DURATION_IN_MINUTES * 60) {
      throw new WarningError(
        `Só baixo conteúdo de até ${MAX_DOWNLOAD_DURATION_IN_MINUTES} minutos! Esse tem ${formatSecondsToMinutesAndSeconds(
          data.durationInSeconds,
        )}.`,
      );
    }

    let filePath = null;

    try {
      filePath = await downloadFromYouTube({ url: data.url, type: "video" });

      await sendSuccessReact();

      await sendNamedMedia({
        socket,
        remoteJid,
        webMessage,
        filePath,
        name: data.title,
        mimetype: "video/mp4",
        fallbackName: "video",
        caption: `*Título*: ${data.title}

*Canal*: ${data.channel}
*Duração*: ${formatSecondsToMinutesAndSeconds(data.durationInSeconds)}
*Link*: ${data.url}`,
      });
    } catch (error) {
      await sendErrorReply(error.message);
    } finally {
      removeFileIfExists(filePath);
    }
  }, { isAccepted: parseYouTubeUrl }),
};
