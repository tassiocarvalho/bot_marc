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
  getContent,
  formatSecondsToMinutesAndSeconds,
  getRandomName,
  removeFileIfExists,
} from "../utils/index.js";
import { errorLog } from "../utils/logger.js";
import { getSenderPlayerId } from "../utils/playerId.js";
import { buildStickerMetadata } from "../utils/stickerMetadata.js";
import {
  AUDIO_STICKER_MAX_SECONDS,
  createStepTimer,
  hasAudioStream,
  sendAudioSticker,
  sendCustomSoundSticker,
} from "./audioSticker.js";
import { runQueuedJob } from "./download-queue.js";
import { downloadYouTubeSoundFor, findOnYouTube } from "./ytdlp.js";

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
async function sendSticker(props, mediaMessage, sound, timer) {
  const isImage = baileysIs(mediaMessage, "image");
  let mediaPath = null;

  try {
    mediaPath = isImage
      ? await props.downloadImage(mediaMessage, getRandomName())
      : await props.downloadVideo(mediaMessage, getRandomName());
    timer.step(isImage ? "baixar foto" : "baixar vídeo");

    await sendCustomSoundSticker({
      timer,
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

const RETRY_HINT = "Responda a pergunta de novo para tentar outro som.";

/**
 * Faz a figurinha na fila de downloads, como o /play: a VM não aguenta vários
 * yt-dlp e ffmpeg ao mesmo tempo, e a fila cuida da conexão que cai.
 *
 * @param {CommandHandleProps} props
 * @param {(props: CommandHandleProps) => Promise<boolean | void>} work
 * devolve false quando não enviou figurinha (aí não reage com ✅)
 * @param {{onFailure?: () => void}} [options] onFailure: chamado quando dá
 * errado (o caminho guiado libera a pergunta para tentar outro som)
 */
function queueSticker(props, work, { onFailure } = {}) {
  return runQueuedJob(props, async (current) => {
    try {
      if ((await work(current)) !== false) {
        await current.sendSuccessReact();
      }
    } catch (error) {
      if (!onFailure) {
        if (error instanceof WarningError || error instanceof InvalidParameterError) {
          throw new WarningError(error.message);
        }

        throw new Error(`Não consegui criar a figurinha com som. ${error.message}`);
      }

      onFailure();

      if (error instanceof WarningError || error instanceof InvalidParameterError) {
        throw new WarningError(`${error.message}\n\n${RETRY_HINT}`);
      }

      throw new Error(
        `Não consegui criar a figurinha com som. ${error.message}\n\n${RETRY_HINT}`,
      );
    }
  });
}

/**
 * Som pelo nome ou link do YouTube.
 *
 * @param {CommandHandleProps} props
 * @param {object} mediaMessage mensagem com a imagem, GIF ou vídeo
 * @param {string} text música e, opcionalmente, o trecho
 * @param {{onFailure?: () => void}} [options]
 */
export async function sendStickerWithSong(props, mediaMessage, text, options) {
  const { query, start, duration } = parseSoundRequest(text);

  await queueSticker(props, async (current) => {
    const timer = createStepTimer();
    const maxSeconds = MAX_DOWNLOAD_DURATION_IN_MINUTES * 60;
    let soundPath = null;

    try {
      // Busca e baixa só o som numa chamada só (sem converter para mp3: só
      // uns segundos vão ser usados).
      const song = await downloadYouTubeSoundFor(query, { maxSeconds });
      timer.step("buscar e baixar música");

      if (!song) {
        // Nada passou: descobre o motivo para avisar direito (raro).
        const found = await findOnYouTube(query);

        if (!found) {
          throw new WarningError("Não encontrei nenhuma música com esse nome!");
        }

        if (found.durationInSeconds > maxSeconds) {
          throw new WarningError(
            `Só uso músicas de até ${MAX_DOWNLOAD_DURATION_IN_MINUTES} minutos! "${found.title}" tem ${formatSecondsToMinutesAndSeconds(found.durationInSeconds)}.`,
          );
        }

        throw new WarningError("Não consegui baixar essa música! Tente outra.");
      }

      soundPath = song.filePath;

      if (song.durationInSeconds && start >= song.durationInSeconds) {
        throw new WarningError(
          `"${song.title}" só tem ${formatSecondsToMinutesAndSeconds(song.durationInSeconds)}. Escolha um tempo antes disso!`,
        );
      }

      await sendSticker(
        current,
        mediaMessage,
        { soundPath, start, duration },
        timer,
      );
    } finally {
      removeFileIfExists(soundPath);
    }
  }, options);
}

/**
 * /fsom num vídeo sem música escolhida: usa o som do próprio vídeo. Vídeo
 * sem som faz o bot perguntar qual som usar. Roda na fila, como o resto do
 * /fsom: vídeo longo demora, e a figurinha chega mesmo se a conexão cair
 * no meio.
 *
 * @param {CommandHandleProps} props
 */
export function sendStickerWithOwnSound(props) {
  return queueSticker(props, async (current) => {
    const timer = createStepTimer();
    let videoPath = null;

    try {
      videoPath = await current.downloadVideo(current.webMessage, getRandomName());
      timer.step("baixar vídeo");

      if (!(await hasAudioStream(videoPath))) {
        await askForSound(current);
        return false;
      }

      await sendAudioSticker({
        socket: current.socket,
        remoteJid: current.remoteJid,
        webMessage: current.webMessage,
        videoPath,
        seconds: Number(getContent(current.webMessage, "video")?.seconds) || 0,
        metadata: buildStickerMetadata(current.webMessage, current.userLid),
        timer,
      });
    } finally {
      removeFileIfExists(videoPath);
    }
  });
}

/** Som de um áudio ou vídeo que a pessoa mandou na resposta. */
function sendStickerWithRecording(props, mediaMessage, options) {
  return queueSticker(props, async (current) => {
    const timer = createStepTimer();
    let soundPath = null;

    try {
      soundPath = current.isAudio
        ? await current.downloadAudio(current.webMessage, getRandomName())
        : await current.downloadVideo(current.webMessage, getRandomName());
      timer.step("baixar som");

      if (!(await hasAudioStream(soundPath))) {
        throw new WarningError("Esse vídeo não tem som!");
      }

      await sendSticker(current, mediaMessage, { soundPath }, timer);
    } finally {
      removeFileIfExists(soundPath);
    }
  }, options);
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
🎤 um áudio (pode só gravar e mandar)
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
 * Áudio mandado sem responder a pergunta (a pessoa gravou direto): vale
 * para o pedido mais recente dela nesse chat, se ainda estiver no prazo.
 */
async function findLooseAudioRequest(props) {
  const { socket, remoteJid, webMessage } = props;

  if (!webMessage.message?.audioMessage || repliedMessageId(webMessage)) {
    return null;
  }

  const now = Date.now();
  const candidates = [...requests].filter(
    ([key, request]) =>
      key.startsWith(`${remoteJid}|`) &&
      now - request.createdAt <= REQUEST_TTL_MS,
  );

  if (!candidates.length) return null;

  const sender = await getSenderPlayerId(socket, webMessage);
  const [key] =
    candidates
      .filter(([, request]) => request.owner === sender)
      .sort(([, a], [, b]) => b.createdAt - a.createdAt)[0] || [];

  return key || null;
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

  let key = `${remoteJid}|${repliedMessageId(webMessage)}`;

  if (!requests.has(key)) {
    key = await findLooseAudioRequest(props);
    if (!key) return false;
  }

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

  // Deu errado: a pergunta volta a valer para tentar outro som.
  const restore = () =>
    requests.set(key, { ...request, createdAt: Date.now() });

  try {
    await props.sendWaitReact();

    if (isRecording) {
      await sendStickerWithRecording(props, request.mediaMessage, {
        onFailure: restore,
      });
    } else {
      await sendStickerWithSong(props, request.mediaMessage, song, {
        onFailure: restore,
      });
    }
  } catch (error) {
    // Só chega aqui o que falha antes da fila: trecho inválido ou fila cheia.
    restore();

    if (
      error instanceof WarningError ||
      error instanceof InvalidParameterError
    ) {
      await props.sendWarningReply(`${error.message}\n\n${RETRY_HINT}`);
    } else {
      errorLog(`Erro no som escolhido do /fsom: ${error.message}`);
      await props.sendErrorReply(
        `Não consegui criar a figurinha com som. ${error.message}\n\n${RETRY_HINT}`,
      );
    }
  }

  return true;
}
