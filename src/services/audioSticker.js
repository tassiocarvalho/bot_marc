/**
 * Figurinha com som.
 *
 * O WhatsApp (ainda em beta no Android) manda a figurinha com som como
 * `audioStickerMessage` → `message.stickerMessage`, com o áudio em
 * `stickerMessage.audioMessage`. Aqui o vídeo vira a figurinha animada de
 * sempre e o som vai junto em ogg/opus: o do próprio vídeo ou um escolhido
 * pela pessoa (sendCustomSoundSticker). Quem não tem a novidade vê só a
 * figurinha animada.
 *
 * @author bot_marc
 */
import {
  generateWAMessageContent,
  generateWAMessageFromContent,
} from "baileys";
import { execFile } from "../utils/heavyProcess.js";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { TEMP_DIR } from "../config.js";
import { WarningError } from "../errors/index.js";
import "../utils/audioStickerProto.js";
import { getRandomName, removeFileIfExists } from "../utils/index.js";
import { errorLog, infoLog } from "../utils/logger.js";
import { blackBorderCropFilter } from "./borderCrop.js";
import { addStickerMetadata } from "./sticker.js";

export const AUDIO_STICKER_MAX_SECONDS = 10;

/**
 * Cronômetro das etapas do /fsom, para o log mostrar onde o tempo foi:
 * "Figurinha com som pronta em 12.3s (baixar 2.1s, clipe 5.0s, ...)".
 */
export function createStepTimer() {
  const startedAt = Date.now();
  let last = startedAt;
  const steps = [];
  const seconds = (ms) => (ms / 1000).toFixed(1);

  return {
    step(label) {
      const now = Date.now();
      steps.push(`${label} ${seconds(now - last)}s`);
      last = now;
    },
    log(title) {
      infoLog(
        `${title} em ${seconds(Date.now() - startedAt)}s (${steps.join(", ")})`,
      );
    },
  };
}

const AUDIO_MIMETYPE = "audio/ogg; codecs=opus";
const FFMPEG_TIMEOUT_MS = 2 * 60_000;

function run(command, args) {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout: FFMPEG_TIMEOUT_MS, maxBuffer: 10 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          errorLog(`${command} falhou: ${stderr || error.message}`);
          return reject(error);
        }

        resolve(stdout);
      },
    );
  });
}

export async function hasAudioStream(inputPath) {
  const output = await run("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "a",
    "-show_entries",
    "stream=index",
    "-of",
    "csv=p=0",
    inputPath,
  ]);

  return output.trim().length > 0;
}

/**
 * Duração em segundos de um stream (`v:0`, `a:0`) ou do arquivo todo.
 * Devolve 0 se o ffprobe não souber.
 */
async function probeDuration(inputPath, stream = null) {
  const args = ["-v", "error"];

  if (stream) {
    args.push("-select_streams", stream, "-show_entries", "stream=duration");
  } else {
    args.push("-show_entries", "format=duration");
  }

  args.push("-of", "default=noprint_wrappers=1:nokey=1", inputPath);

  const seconds = Number.parseFloat((await run("ffprobe", args)).trim());

  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

const STICKER_FPS = 15;
/** Lado menor do clipe de trabalho: sobra para a figurinha de 350x350. */
const WORK_SIDE = 480;

/**
 * Recodifica só o começo do vídeo num MP4 pequeno e limpo, que vira a base
 * de tudo depois (tarja, figurinha e som):
 * - lê só os primeiros `limit` segundos: vídeo de 1 minuto não é lido todo;
 * - 15 FPS e lado menor de até 480 px: o original (1080p, 60 FPS) é
 *   decodificado uma vez só, e o resto trabalha em cima do clipe pequeno;
 * - imagem e som começando juntos no zero, sem edit list nem metadados.
 *   Vídeo cortado no editor do WhatsApp costuma ter o áudio deslocado, e o
 *   ogg gerado dele não toca na figurinha. Se o som começar depois da
 *   imagem, o início é preenchido com silêncio para continuar sincronizado.
 */
async function renderWorkClip(
  inputPath,
  outputPath,
  limit,
  { withAudio = true } = {},
) {
  const side = `trunc(min(%s,${WORK_SIDE})/2)*2`;
  const args = [
    "-nostdin",
    "-y",
    "-loglevel",
    "error",
    // O filtro de suavização do decodificador é o que mais pesa, e não faz
    // diferença numa figurinha de 350x350.
    "-skip_loop_filter",
    "all",
    // Margem para o som que começa um pouco depois da imagem.
    "-t",
    (limit + 1).toFixed(3),
    "-i",
    inputPath,
    "-map",
    "0:v:0",
  ];

  if (withAudio) args.push("-map", "0:a:0");

  args.push(
    "-t",
    limit.toFixed(3),
    "-vf",
    `setpts=PTS-STARTPTS,fps=${STICKER_FPS},scale='if(gt(iw,ih),-2,${side.replace("%s", "iw")})':'if(gt(iw,ih),${side.replace("%s", "ih")},-2)',format=yuv420p`,
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    "18",
  );

  if (withAudio) {
    args.push(
      "-af",
      "aresample=48000:async=1:first_pts=0",
      "-c:a",
      "aac",
      "-b:a",
      "160k",
      "-ac",
      "2",
    );
  }

  args.push(
    "-map_metadata",
    "-1",
    "-avoid_negative_ts",
    "make_zero",
    outputPath,
  );

  await run("ffmpeg", args);
}

/** Mesmos parâmetros do /sticker de vídeo, cortado em `limit` segundos. */
async function videoToAnimatedWebp(inputPath, outputPath, limit) {
  const crop = await blackBorderCropFilter(inputPath, { maxSeconds: limit });

  await run("ffmpeg", [
    "-nostdin",
    "-y",
    "-loglevel",
    "error",
    "-i",
    inputPath,
    "-t",
    limit.toFixed(3),
    "-vf",
    `${crop}scale=350:350,fps=15`,
    "-c:v",
    "libwebp",
    "-loop",
    "0",
    "-quality",
    "8",
    "-compression_level",
    "6",
    "-method",
    "6",
    "-preset",
    "picture",
    "-an",
    "-f",
    "webp",
    outputPath,
  ]);
}

/**
 * Imagem parada como WebP animado. Vai com 2 quadros por segundo, e não um só,
 * para a figurinha durar o mesmo tempo do som.
 */
async function imageToAnimatedWebp(inputPath, outputPath, duration) {
  const pngPath = path.resolve(TEMP_DIR, getRandomName("png"));

  try {
    // O sharp lê qualquer formato de imagem, sem depender da extensão do
    // arquivo baixado, e já endireita a foto pela orientação (EXIF). A foto
    // é reduzida (a figurinha tem 512x512): o ffmpeg lê o PNG de novo a cada
    // quadro, e foto de câmera em tamanho cheio deixava tudo lento.
    await sharp(inputPath)
      .rotate()
      .resize({
        width: 1024,
        height: 1024,
        fit: "inside",
        withoutEnlargement: true,
      })
      .png({ compressionLevel: 1 })
      .toFile(pngPath);

    const crop = await blackBorderCropFilter(pngPath, { isImage: true });

    await run("ffmpeg", [
      "-nostdin",
      "-y",
      "-loglevel",
      "error",
      "-loop",
      "1",
      "-framerate",
      "2",
      "-i",
      pngPath,
      "-t",
      duration.toFixed(3),
      // Esticada em 512x512, igual ao /sticker.
      "-vf",
      `${crop}scale=512:512`,
      "-c:v",
      "libwebp",
      "-loop",
      "0",
      "-quality",
      "50",
      "-compression_level",
      "6",
      "-preset",
      "picture",
      "-f",
      "webp",
      outputPath,
    ]);
  } finally {
    removeFileIfExists(pngPath);
  }
}

/**
 * Mesma figurinha de videoToAnimatedWebp, repetida até dar `duration`. O
 * vídeo passa antes pelo clipe de trabalho, então vídeo longo ou pesado não
 * atrasa a figurinha.
 */
async function loopVideoToAnimatedWebp(inputPath, outputPath, duration) {
  const frames = AUDIO_STICKER_MAX_SECONDS * STICKER_FPS;
  const clipPath = path.resolve(TEMP_DIR, getRandomName("mp4"));

  try {
    await renderWorkClip(inputPath, clipPath, AUDIO_STICKER_MAX_SECONDS, {
      withAudio: false,
    });

    const crop = await blackBorderCropFilter(clipPath, {
      maxSeconds: AUDIO_STICKER_MAX_SECONDS,
    });

    await run("ffmpeg", [
      "-nostdin",
      "-y",
      "-loglevel",
      "error",
      "-i",
      clipPath,
      "-map",
      "0:v:0",
      "-vf",
      `setpts=PTS-STARTPTS,fps=${STICKER_FPS},${crop}scale=350:350,loop=loop=-1:size=${frames},setpts=N/${STICKER_FPS}/TB`,
      "-t",
      duration.toFixed(3),
      "-c:v",
      "libwebp",
      "-loop",
      "0",
      "-quality",
      "8",
      "-compression_level",
      "6",
      "-preset",
      "picture",
      "-an",
      "-f",
      "webp",
      outputPath,
    ]);
  } finally {
    removeFileIfExists(clipPath);
  }
}

/** Som em opus mono 48 kHz, o mesmo formato dos áudios do WhatsApp. */
async function toOpus(inputPath, outputPath, limit, start = 0) {
  await run("ffmpeg", [
    "-nostdin",
    "-y",
    "-loglevel",
    "error",
    "-ss",
    start.toFixed(3),
    "-i",
    inputPath,
    "-t",
    limit.toFixed(3),
    "-vn",
    "-ac",
    "1",
    "-ar",
    "48000",
    "-c:a",
    "libopus",
    "-b:a",
    "64k",
    "-map_metadata",
    "-1",
    "-avoid_negative_ts",
    "make_zero",
    "-f",
    "ogg",
    outputPath,
  ]);
}

/** Junta a figurinha animada com o som e envia citando `webMessage`. */
async function relayAudioSticker({
  socket,
  remoteJid,
  webMessage,
  webpPath,
  audioPath,
  audioSeconds,
  metadata,
}) {
  let stickerPath = null;

  try {
    stickerPath = await addStickerMetadata(
      await fs.promises.readFile(webpPath),
      metadata,
    );

    const upload = { upload: socket.waUploadToServer };

    const [{ stickerMessage }, { audioMessage }] = await Promise.all([
      generateWAMessageContent(
        { sticker: await fs.promises.readFile(stickerPath) },
        upload,
      ),
      generateWAMessageContent(
        {
          audio: await fs.promises.readFile(audioPath),
          mimetype: AUDIO_MIMETYPE,
          seconds: Math.max(1, Math.round(audioSeconds)),
        },
        upload,
      ),
    ]);

    const waMessage = generateWAMessageFromContent(
      remoteJid,
      {
        audioStickerMessage: {
          message: {
            stickerMessage: {
              ...stickerMessage,
              isAnimated: true,
              audioMessage,
            },
          },
        },
      },
      {
        quoted: JSON.parse(JSON.stringify(webMessage)),
        userJid: socket.user?.id,
      },
    );

    await socket.relayMessage(remoteJid, waMessage.message, {
      messageId: waMessage.key.id,
    });

    return waMessage;
  } finally {
    removeFileIfExists(stickerPath);
  }
}

/**
 * @param {object} params
 * @param {object} params.socket
 * @param {string} params.remoteJid
 * @param {object} params.webMessage mensagem que será citada
 * @param {string} params.videoPath vídeo já baixado
 * @param {number} params.seconds duração do vídeo
 * @param {{username: string, botName: string}} params.metadata
 */
export async function sendAudioSticker({
  socket,
  remoteJid,
  webMessage,
  videoPath,
  seconds,
  metadata,
  timer = createStepTimer(),
}) {
  if (!(await hasAudioStream(videoPath))) {
    throw new WarningError(
      "Esse vídeo não tem som! Mande um vídeo com áudio para virar figurinha com som.",
    );
  }

  const clipPath = path.resolve(TEMP_DIR, getRandomName("mp4"));
  const webpPath = path.resolve(TEMP_DIR, getRandomName("webp"));
  const audioPath = path.resolve(TEMP_DIR, getRandomName("ogg"));

  try {
    // Vídeo cortado no editor do WhatsApp pode trazer o áudio inteiro do
    // original ou com o tempo deslocado. O som é cortado na duração real do
    // vídeo para não sobrar áudio além da animação.
    const videoSeconds =
      (await probeDuration(videoPath, "v:0").catch(() => 0)) ||
      seconds ||
      AUDIO_STICKER_MAX_SECONDS;
    const limit = Math.min(videoSeconds, AUDIO_STICKER_MAX_SECONDS);

    // Vídeo longo ou em alta vira primeiro um clipe pequeno só com os
    // primeiros segundos; tarja, figurinha e som saem dele.
    await renderWorkClip(videoPath, clipPath, limit);
    timer.step("clipe");

    await Promise.all([
      videoToAnimatedWebp(clipPath, webpPath, limit),
      toOpus(clipPath, audioPath, limit),
    ]);
    timer.step("figurinha e som");

    const audioSeconds =
      (await probeDuration(audioPath).catch(() => 0)) || limit;

    const sent = await relayAudioSticker({
      socket,
      remoteJid,
      webMessage,
      webpPath,
      audioPath,
      audioSeconds,
      metadata,
    });

    timer.step("envio");
    timer.log("Figurinha com som pronta");

    return sent;
  } finally {
    removeFileIfExists(clipPath);
    removeFileIfExists(webpPath);
    removeFileIfExists(audioPath);
  }
}

/**
 * Figurinha de uma imagem, GIF ou vídeo com um som que não é o dele.
 *
 * @param {object} params
 * @param {object} params.socket
 * @param {string} params.remoteJid
 * @param {object} params.webMessage mensagem que será citada
 * @param {string} params.mediaPath imagem ou vídeo já baixado
 * @param {boolean} params.isImage
 * @param {string} params.soundPath áudio (ou vídeo com som) já baixado
 * @param {number} [params.start] segundo em que o trecho do som começa
 * @param {number} [params.duration] tamanho do trecho, em segundos
 * @param {{username: string, botName: string}} params.metadata
 */
export async function sendCustomSoundSticker({
  socket,
  remoteJid,
  webMessage,
  mediaPath,
  isImage,
  soundPath,
  start = 0,
  duration = AUDIO_STICKER_MAX_SECONDS,
  metadata,
  timer = createStepTimer(),
}) {
  const webpPath = path.resolve(TEMP_DIR, getRandomName("webp"));
  const audioPath = path.resolve(TEMP_DIR, getRandomName("ogg"));

  try {
    const limit = Math.min(duration, AUDIO_STICKER_MAX_SECONDS);
    const [soundSeconds, videoSeconds] = await Promise.all([
      probeDuration(soundPath).catch(() => 0),
      isImage ? 0 : probeDuration(mediaPath, "v:0").catch(() => 0),
    ]);

    if (soundSeconds && soundSeconds - start < 0.5) {
      throw new WarningError(
        "Esse som acaba antes do trecho escolhido! Escolha um tempo menor.",
      );
    }

    // Tamanho do trecho já se sabe pela duração do som, então o áudio e a
    // figurinha são feitos ao mesmo tempo.
    const expectedSeconds = soundSeconds
      ? Math.min(soundSeconds - start, limit)
      : limit;

    await Promise.all([
      toOpus(soundPath, audioPath, limit, start),
      isImage
        ? // Pelo menos 1s, para o WebP nunca sair com um quadro só.
          imageToAnimatedWebp(
            mediaPath,
            webpPath,
            Math.min(Math.max(expectedSeconds, 1), AUDIO_STICKER_MAX_SECONDS),
          )
        : // GIF curto se repete até o som acabar; vídeo maior que o som
          // aparece inteiro (até o limite).
          loopVideoToAnimatedWebp(
            mediaPath,
            webpPath,
            Math.min(
              Math.max(expectedSeconds, videoSeconds),
              AUDIO_STICKER_MAX_SECONDS,
            ),
          ),
    ]);

    timer.step("figurinha e som");

    const audioSeconds =
      (await probeDuration(audioPath).catch(() => 0)) || expectedSeconds;

    const sent = await relayAudioSticker({
      socket,
      remoteJid,
      webMessage,
      webpPath,
      audioPath,
      audioSeconds,
      metadata,
    });

    timer.step("envio");
    timer.log("Figurinha com som pronta");

    return sent;
  } finally {
    removeFileIfExists(webpPath);
    removeFileIfExists(audioPath);
  }
}
