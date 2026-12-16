/**
 * /fsom com som escolhido pela pessoa.
 *
 * O som vem no próprio comando ("/fsom evidências 1:05") ou, quando falta, o
 * bot pergunta e a pessoa responde aquela mensagem com um áudio, um vídeo ou
 * o nome da música.
 *
 * @author bot_marc
 */
import { MAX_DOWNLOAD_DURATION_IN_MINUTES } from "../config.js";
import { InvalidParameterError, WarningError } from "../errors/index.js";
import { getPrefix } from "../utils/database.js";
import {
  baileysIs,
  formatCommand,
  formatSecondsToMinutesAndSeconds,
  getRandomName,
  removeFileIfExists,
} from "../utils/index.js";
import { errorLog } from "../utils/logger.js";
import { getSenderPlayerId } from "../utils/playerId.js";
import { buildStickerMetadata } from "../utils/stickerMetadata.js";
import {
  AUDIO_STICKER_MAX_SECONDS,
  hasAudioStream,
  sendCustomSoundSticker,
} from "./audioSticker.js";
import { runInDownloadQueue } from "./download-queue.js";
import { downloadFromYouTube, findOnYouTube } from "./ytdlp.js";

export const SOUND_STICKER_COMMANDS = [
  "fsom",
  "stickersom",
  "sticker-som",
  "figsom",
  "ssom",
];

const REQUEST_TTL_MS = 3 * 60_000;
/** Pedido vencido fica guardado mais um pouco só para avisar que expirou. */
const FORGET_AFTER_MS = 30 * 60_000;

const SOUND_COMMAND_NAMES = new Set(SOUND_STICKER_COMMANDS.map(formatCommand));

/** `grupo|id da pergunta` → pedido esperando o som. */
const requests = new Map();

const TIME = "(?:\\d{1,2}:)?\\d{1,3}:[0-5]\\d";
const TIME_AT_THE_END = new RegExp(
  `(?:^|[\\s|,])(${TIME})(?:\\s*(?:-|–|a|até|ate)\\s*(${TIME}))?\\s*$`,
  "i",
);

/** "1:05" → 65, "1:00:05" → 3605 */
const toSeconds = (time) =>
  time.split(":").reduce((total, part) => total * 60 + Number(part), 0);

/**
 * Separa a música do trecho: "evidências 1:05-1:10" → de 65s, por 5s.
 *
 * @param {string} text
 * @returns {{query: string, start: number, duration: number}}
 */
export function parseSoundRequest(text) {
  const match = text.match(TIME_AT_THE_END);
  const query = (match ? text.slice(0, match.index) : text)
    .replace(/[\s|,]+$/, "")
    .trim();

  if (!query) {
    throw new InvalidParameterError(
      "Faltou o nome da música! Exemplo: evidências 1:05",
    );
  }

  const start = match ? toSeconds(match[1]) : 0;
  const end = match?.[2] ? toSeconds(match[2]) : null;

  if (end !== null && end <= start) {
    throw new InvalidParameterError(
      "O fim do trecho precisa ser depois do começo! Exemplo: evidências 1:05-1:10",
    );
  }

  return {
    query,
    start,
    duration:
      end === null
        ? AUDIO_STICKER_MAX_SECONDS
        : Math.min(end - start, AUDIO_STICKER_MAX_SECONDS),
  };
}

/** Baixa a mídia, junta com o som e envia a figurinha. */
async function sendSticker(props, mediaMessage, sound) {
  const isImage = baileysIs(mediaMessage, "image");
  let mediaPath = null;

  try {
    mediaPath = isImage
      ? await props.downloadImage(mediaMessage, getRandomName())
      : await props.downloadVideo(mediaMessage, getRandomName());

    await sendCustomSoundSticker({
      ...sound,
      socket: props.socket,
      remoteJid: props.remoteJid,
      webMessage: props.webMessage,
      mediaPath,
      isImage,
      metadata: buildStickerMetadata(props.webMessage, props.userLid),
    });
  } finally {
    removeFileIfExists(mediaPath);
  }
}

/**
 * Som pelo nome ou link do YouTube. Passa pela fila de downloads, como o
 * /play, porque a VM não aguenta vários yt-dlp ao mesmo tempo.
 *
 * @param {CommandHandleProps} props
 * @param {object} mediaMessage mensagem com a imagem, GIF ou vídeo
 * @param {string} text música e, opcionalmente, o trecho
 */
export async function sendStickerWithSong(props, mediaMessage, text) {
  const { query, start, duration } = parseSoundRequest(text);

  const job = async () => {
    const song = await findOnYouTube(query);

    if (!song) {
      throw new WarningError("Não encontrei nenhuma música com esse nome!");
    }

    const length = formatSecondsToMinutesAndSeconds(song.durationInSeconds);

    if (song.durationInSeconds > MAX_DOWNLOAD_DURATION_IN_MINUTES * 60) {
      throw new WarningError(
        `Só uso músicas de até ${MAX_DOWNLOAD_DURATION_IN_MINUTES} minutos! "${song.title}" tem ${length}.`,
      );
    }

    if (song.durationInSeconds && start >= song.durationInSeconds) {
      throw new WarningError(
        `"${song.title}" só tem ${length}. Escolha um tempo antes disso!`,
      );
    }

    let soundPath = null;

    try {
      soundPath = await downloadFromYouTube({ url: song.url, type: "audio" });
      await sendSticker(props, mediaMessage, { soundPath, start, duration });
    } finally {
      removeFileIfExists(soundPath);
    }
  };

  await runInDownloadQueue(props.userLid, job, (position) =>
    props.sendReply(
      `⏳ Tem download em andamento. Você é o ${position}º da fila!`,
    ),
  );
}

/** Som de um áudio ou vídeo que a pessoa mandou na resposta. */
async function sendStickerWithRecording(props, mediaMessage) {
  let soundPath = null;

  try {
    soundPath = props.isAudio
      ? await props.downloadAudio(props.webMessage, getRandomName())
      : await props.downloadVideo(props.webMessage, getRandomName());

    if (!(await hasAudioStream(soundPath))) {
      throw new WarningError("Esse vídeo não tem som!");
    }

    await sendSticker(props, mediaMessage, { soundPath });
  } finally {
    removeFileIfExists(soundPath);
  }
}

/**
 * Pergunta qual som usar e guarda o pedido até a resposta.
 *
 * @param {CommandHandleProps} props
 */
export async function askForSound({
  socket,
  remoteJid,
  webMessage,
  sendReact,
  sendReply,
}) {
  const now = Date.now();

  for (const [key, request] of requests) {
    if (now - request.createdAt > FORGET_AFTER_MS) requests.delete(key);
  }

  await sendReact("🔊");

  const question = await sendReply(
    `🔊 *Qual som você quer?*

*Responda esta mensagem* com:
🎤 um áudio
🎬 um vídeo com som
🎵 o nome da música (ex: evidências 1:05)

O *1:05* é onde o som começa. Uso até ${AUDIO_STICKER_MAX_SECONDS} segundos.

💡 Dá para mandar tudo de uma vez: ${getPrefix(remoteJid)}fsom evidências 1:05`,
  );

  if (!question?.key?.id) return;

  requests.set(`${remoteJid}|${question.key.id}`, {
    mediaMessage: webMessage,
    owner: await getSenderPlayerId(socket, webMessage),
    createdAt: Date.now(),
  });
}

/** Id da mensagem respondida, seja a resposta texto, áudio ou vídeo. */
function repliedMessageId(webMessage) {
  for (const content of Object.values(webMessage?.message || {})) {
    if (content?.contextInfo?.stanzaId) return content.contextInfo.stanzaId;
  }

  return null;
}

/**
 * Trata a mensagem se ela for a resposta de quem pediu a figurinha.
 *
 * @param {CommandHandleProps} props
 * @returns {Promise<boolean>} true se era uma resposta e já foi tratada
 */
export async function handleSoundReply(props) {
  const { socket, remoteJid, webMessage, fullMessage, prefix } = props;

  if (!requests.size) return false;

  const key = `${remoteJid}|${repliedMessageId(webMessage)}`;
  const request = requests.get(key);

  if (!request) return false;

  const isRecording =
    !!webMessage.message.audioMessage || !!webMessage.message.videoMessage;
  let song = webMessage.message.extendedTextMessage ? fullMessage : "";

  // Quem responde com "/fsom evidências" também está escolhendo o som.
  if (prefix === getPrefix(remoteJid)) {
    song = SOUND_COMMAND_NAMES.has(props.commandName) ? props.fullArgs : "";
  }

  // Outro comando, figurinha, foto... segue o caminho normal.
  if (!isRecording && !song.trim()) {
    return false;
  }

  if ((await getSenderPlayerId(socket, webMessage)) !== request.owner) {
    return false;
  }

  // Tira antes de começar: a segunda resposta não gera outra figurinha. Se
  // outra resposta chegou primeiro (durante o await acima), esta é ignorada.
  if (!requests.delete(key)) return true;

  if (Date.now() - request.createdAt > REQUEST_TTL_MS) {
    await props.sendWarningReply(
      `Esse pedido expirou! Mande ${getPrefix(remoteJid)}fsom na mídia de novo.`,
    );
    return true;
  }

  try {
    await props.sendWaitReact();

    if (isRecording) {
      await sendStickerWithRecording(props, request.mediaMessage);
    } else {
      await sendStickerWithSong(props, request.mediaMessage, song);
    }

    await props.sendSuccessReact();
  } catch (error) {
    // Deu errado: a pergunta volta a valer para tentar outro som.
    requests.set(key, { ...request, createdAt: Date.now() });

    const retryHint = "Responda a pergunta de novo para tentar outro som.";

    if (
      error instanceof WarningError ||
      error instanceof InvalidParameterError
    ) {
      await props.sendWarningReply(`${error.message}\n\n${retryHint}`);
    } else {
      errorLog(`Erro no som escolhido do /fsom: ${error.message}`);
      await props.sendErrorReply(
        `Não consegui criar a figurinha com som. ${error.message}\n\n${retryHint}`,
      );
    }
  }

  return true;
}
