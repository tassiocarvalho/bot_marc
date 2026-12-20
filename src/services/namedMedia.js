/**
 * Envia áudio e vídeo normais (tocando no chat) com o nome à mostra, e
 * acha/baixa áudio e vídeo para o /rename.
 *
 * @author bot_marc
 */
import { downloadContentFromMessage } from "baileys";
import { execFile } from "../utils/heavyProcess.js";
import fs from "node:fs";
import path from "node:path";
import { TEMP_DIR } from "../config.js";
import { getRandomName, removeFileIfExists } from "../utils/index.js";
import { errorLog } from "../utils/logger.js";

const FFMPEG_TIMEOUT_MS = 2 * 60_000;
const MAX_NAME_LENGTH = 100;

const EXTENSION_BY_MIMETYPE = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/flac": "flac",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "video/3gpp": "3gp",
  "video/x-matroska": "mkv",
};

const PLAYABLE_AUDIO_EXTENSIONS = new Set(["mp3", "m4a", "aac", "ogg", "opus"]);

// Formatos em que dá para gravar o título sem recodificar.
const TAGGABLE_EXTENSIONS = new Set(["mp3", "m4a", "mp4", "mov"]);

function run(command, args) {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        timeout: FFMPEG_TIMEOUT_MS,
        maxBuffer: 20 * 1024 * 1024,
        encoding: "buffer",
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          errorLog(`${command} falhou: ${String(stderr || error.message)}`);
          reject(error);
          return;
        }

        resolve(stdout);
      },
    );
  });
}

/**
 * Deixa o texto seguro para nome de arquivo em qualquer sistema:
 * tira / \ : * ? " < > |, emojis de controle e espaços sobrando.
 *
 * @param {string} name
 * @returns {string} nome sem extensão ("" se não sobrar nada)
 */
export function sanitizeFileName(name) {
  const clean = String(name || "")
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[\s.-]+|[\s.-]+$/g, "")
    .trim();

  return [...clean].slice(0, MAX_NAME_LENGTH).join("").trim();
}

/** "audio/ogg; codecs=opus" → "ogg" */
export function extensionFromMimetype(mimetype, fallback) {
  const base = String(mimetype || "").split(";")[0].trim().toLowerCase();

  return EXTENSION_BY_MIMETYPE[base] || fallback;
}

/**
 * Grava o título nas tags do arquivo (sem recodificar). Se não der, devolve
 * o arquivo original.
 */
async function writeTitleTag(filePath, title, extension, onlyAudio) {
  if (!title || !TAGGABLE_EXTENSIONS.has(extension)) {
    return filePath;
  }

  const taggedPath = path.resolve(TEMP_DIR, getRandomName(extension));

  try {
    await run("ffmpeg", [
      "-nostdin",
      "-y",
      "-loglevel",
      "error",
      "-i",
      filePath,
      // No áudio vai só o som: capa embutida (faixa de imagem) pode deixar
      // o áudio sem aparecer no WhatsApp.
      "-map",
      onlyAudio ? "0:a" : "0",
      "-c",
      "copy",
      ...(extension === "mp3" ? ["-id3v2_version", "3"] : []),
      "-metadata",
      `title=${title}`,
      taggedPath,
    ]);

    return taggedPath;
  } catch {
    removeFileIfExists(taggedPath);
    return filePath;
  }
}

/** Miniatura JPEG pequena do vídeo, para a prévia do documento. */
async function videoThumbnail(filePath) {
  try {
    const jpeg = await run("ffmpeg", [
      "-nostdin",
      "-loglevel",
      "error",
      "-ss",
      "1",
      "-i",
      filePath,
      "-frames:v",
      "1",
      "-vf",
      "scale=320:-2",
      "-q:v",
      "5",
      "-f",
      "image2",
      "-c:v",
      "mjpeg",
      "pipe:1",
    ]);

    return jpeg.length ? jpeg : null;
  } catch {
    return null;
  }
}

/**
 * Envia áudio ou vídeo com o nome escolhido.
 *
 * Mensagem de áudio/vídeo do WhatsApp não tem campo de nome de arquivo
 * (nem no proto mais novo): o "AUD-2026...-WA0001" que aparece no balão é
 * o celular de quem recebe que inventa. O único tipo de mensagem que leva
 * nome é o documento (`fileName`). Por isso:
 * - normal: toca no chat; o nome vai nas tags do áudio e na legenda do vídeo;
 * - `asDocument`: sai como documento "Nome.mp3"/"Nome.mp4" (usado pelo
 *   /rename, que existe justamente para dar nome ao arquivo).
 *
 * @param {object} params
 * @param {object} params.socket
 * @param {string} params.remoteJid
 * @param {object} params.webMessage mensagem citada na resposta
 * @param {string} params.filePath
 * @param {string} params.name nome (será limpo aqui)
 * @param {string} params.mimetype
 * @param {string} [params.caption] legenda do vídeo (padrão: o nome)
 * @param {boolean} [params.isVoice] manda como áudio de voz
 * @param {boolean} [params.asDocument] manda como documento com nome
 * @param {string} [params.fallbackName] usado se `name` ficar vazio
 */
export async function sendNamedMedia({
  socket,
  remoteJid,
  webMessage,
  filePath,
  name,
  mimetype,
  caption = "",
  isVoice = false,
  asDocument = false,
  fallbackName = "arquivo",
}) {
  const isVideo = mimetype.startsWith("video/");
  let extension =
    extensionFromMimetype(mimetype, null) ||
    path.extname(filePath).slice(1) ||
    (isVideo ? "mp4" : "mp3");
  const title = sanitizeFileName(name) || fallbackName;
  const quoted = { quoted: JSON.parse(JSON.stringify(webMessage)) };

  // O player do WhatsApp só toca mp3, m4a/aac e ogg/opus; wav, flac etc.
  // viram mp3.
  let sourcePath = filePath;

  if (
    !asDocument &&
    !isVideo &&
    !isVoice &&
    !PLAYABLE_AUDIO_EXTENSIONS.has(extension)
  ) {
    sourcePath = path.resolve(TEMP_DIR, getRandomName("mp3"));
    await run("ffmpeg", [
      "-nostdin",
      "-y",
      "-loglevel",
      "error",
      "-i",
      filePath,
      "-vn",
      "-c:a",
      "libmp3lame",
      "-b:a",
      "192k",
      sourcePath,
    ]);
    mimetype = "audio/mpeg";
    extension = "mp3";
  }

  const taggedPath = await writeTitleTag(sourcePath, title, extension, !isVideo);

  try {
    const media = fs.readFileSync(taggedPath);

    if (asDocument) {
      const jpegThumbnail = isVideo ? await videoThumbnail(taggedPath) : null;

      return await socket.sendMessage(
        remoteJid,
        {
          document: media,
          mimetype,
          fileName: `${title}.${extension}`,
          ...(jpegThumbnail ? { jpegThumbnail } : {}),
        },
        quoted,
      );
    }

    if (isVideo) {
      return await socket.sendMessage(
        remoteJid,
        { video: media, mimetype, caption: caption || `🎬 ${title}` },
        quoted,
      );
    }

    return await socket.sendMessage(
      remoteJid,
      {
        audio: media,
        mimetype: isVoice ? "audio/ogg; codecs=opus" : mimetype,
        ptt: isVoice,
      },
      quoted,
    );
  } finally {
    if (taggedPath !== sourcePath) {
      removeFileIfExists(taggedPath);
    }

    if (sourcePath !== filePath) {
      removeFileIfExists(sourcePath);
    }
  }
}

/** Tira os embrulhos (visualização única, documento com legenda etc.). */
function unwrap(message) {
  let current = message;

  for (let i = 0; i < 5 && current; i++) {
    const inner =
      current.ephemeralMessage?.message ||
      current.viewOnceMessage?.message ||
      current.viewOnceMessageV2?.message ||
      current.viewOnceMessageV2Extension?.message ||
      current.documentWithCaptionMessage?.message;

    if (!inner) break;
    current = inner;
  }

  return current;
}

/**
 * Acha o áudio, vídeo ou documento de áudio/vídeo na mensagem ou na
 * mensagem respondida.
 *
 * @returns {{content: object, type: "audio"|"video"|"document", mimetype: string, isVoice: boolean} | null}
 */
export function findAudioOrVideo(webMessage) {
  const candidates = [
    webMessage?.message,
    webMessage?.message?.extendedTextMessage?.contextInfo?.quotedMessage,
  ];

  for (const candidate of candidates) {
    const message = unwrap(candidate);

    if (!message) continue;

    if (message.audioMessage) {
      return {
        content: message.audioMessage,
        type: "audio",
        mimetype: message.audioMessage.mimetype || "audio/mpeg",
        isVoice: !!message.audioMessage.ptt,
      };
    }

    if (message.videoMessage) {
      return {
        content: message.videoMessage,
        type: "video",
        mimetype: message.videoMessage.mimetype || "video/mp4",
        isVoice: false,
      };
    }

    const document = message.documentMessage;

    if (document && /^(audio|video)\//i.test(document.mimetype || "")) {
      return {
        content: document,
        type: "document",
        mimetype: document.mimetype,
        isVoice: false,
      };
    }
  }

  return null;
}

/** Baixa a mídia achada por findAudioOrVideo para a pasta temporária. */
export async function downloadFoundMedia(media) {
  const isVideo = media.mimetype.toLowerCase().startsWith("video/");
  const extension = extensionFromMimetype(
    media.mimetype,
    isVideo ? "mp4" : "mp3",
  );
  const filePath = path.resolve(TEMP_DIR, getRandomName(extension));

  const stream = await downloadContentFromMessage(media.content, media.type);
  const chunks = [];

  for await (const chunk of stream) {
    chunks.push(chunk);
  }

  await fs.promises.writeFile(filePath, Buffer.concat(chunks));

  return filePath;
}
