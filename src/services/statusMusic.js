/**
 * Status de grupo com música (/statusgrupo frase/música).
 *
 * A pessoa escreve a frase, põe uma "/" e o nome da música (com um tempo
 * opcional, ex.: "billie jean 0:10"). O bot baixa a música (mesma busca do
 * /play, via SoundCloud), corta um clipe curto a partir do tempo escolhido e
 * monta um vídeo: o fundo é a imagem anexada OU um card colorido com a frase,
 * e a música toca por cima. Esse vídeo vira o status do grupo, com a frase de
 * legenda.
 *
 * @author bot_marc
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { TEMP_DIR } from "../config.js";
import { WarningError } from "../errors/index.js";
import { execFile } from "../utils/heavyProcess.js";
import {
  formatSecondsToMinutesAndSeconds,
  getRandomName,
  removeFileIfExists,
} from "../utils/index.js";
import { errorLog } from "../utils/logger.js";
import { findAndDownloadSong } from "./music.js";
import {
  STATUS_MUSIC_CLIP_SECONDS,
  parseMusicRequest,
  splitPhraseAndMusic,
} from "./statusMusicParse.js";

export { STATUS_MUSIC_CLIP_SECONDS, parseMusicRequest, splitPhraseAndMusic };

const CARD_WIDTH = 720;
const CARD_HEIGHT = 1280;
const ENCODE_TIMEOUT_MS = 4 * 60_000;

function run(command, args, timeout = ENCODE_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout, maxBuffer: 10 * 1024 * 1024 },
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

const escapeXml = (text) =>
  String(text).replace(
    /[<>&'"]/g,
    (char) =>
      ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[
        char
      ],
  );

/** Quebra a frase em linhas de no máximo `maxChars` caracteres. */
function wrapText(text, maxChars) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (`${current} ${word}`.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }

  if (current) lines.push(current);

  return lines.slice(0, 8); // não deixa estourar o card
}

// Paletas (gradiente de cima pra baixo) sorteadas pra cada card.
const PALETTES = [
  ["#5f0f40", "#9a031e"],
  ["#0b486b", "#3b8686"],
  ["#2b2140", "#7048e8"],
  ["#1a2a6c", "#b21f1f"],
  ["#134e5e", "#71b280"],
  ["#232526", "#414345"],
];

/** Gera um card PNG (gradiente + a frase centralizada) pra servir de fundo. */
async function makeCardPng(phrase) {
  const [from, to] = PALETTES[Math.floor(Math.random() * PALETTES.length)];
  const lines = wrapText(phrase, 18);
  const fontSize = lines.length > 4 ? 56 : 68;
  const lineHeight = Math.round(fontSize * 1.25);
  const blockHeight = Math.max(1, lines.length) * lineHeight;
  const startY = Math.round(CARD_HEIGHT / 2 - blockHeight / 2 + fontSize);

  const texts = lines
    .map(
      (line, index) =>
        `<text x="${CARD_WIDTH / 2}" y="${startY + index * lineHeight}" fill="#ffffff" font-family="DejaVu Sans, Arial, sans-serif" font-size="${fontSize}" font-weight="bold" text-anchor="middle" style="paint-order:stroke" stroke="#00000055" stroke-width="2">${escapeXml(line)}</text>`,
    )
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${from}"/>
          <stop offset="1" stop-color="${to}"/>
        </linearGradient>
      </defs>
      <rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="url(#bg)"/>
      <text x="${CARD_WIDTH / 2}" y="${CARD_HEIGHT - 90}" fill="#ffffffcc" font-family="DejaVu Sans, Arial, sans-serif" font-size="64" text-anchor="middle">♪ ♫ ♪</text>
      ${texts}
    </svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}

// Lado menor até 720px, dimensões pares (exigência do H.264) e yuv420p.
const SCALE =
  "scale='if(gte(iw,ih),-2,min(720,iw))':'if(gte(iw,ih),min(720,ih),-2)',format=yuv420p";

/**
 * Monta o vídeo do status com música. O chamador deve apagar o arquivo
 * devolvido depois de publicar.
 *
 * @param {{phrase: string, music: string, imagePath: string|null}} params
 * @returns {Promise<string>} caminho do mp4
 */
export async function buildMusicStatusVideo({ phrase, music, imagePath }) {
  const { query, start, duration } = parseMusicRequest(music);

  const song = await findAndDownloadSong(query);

  if (!song.file) {
    throw new WarningError(
      "Não achei essa música! Confira o nome e tente de novo.",
    );
  }

  let cardPath = null;
  const outputPath = path.join(TEMP_DIR, getRandomName("mp4"));

  try {
    if (song.duration && start >= song.duration) {
      throw new WarningError(
        `Essa música só tem ${formatSecondsToMinutesAndSeconds(song.duration)}. Escolha um tempo antes disso!`,
      );
    }

    const clip = song.duration
      ? Math.max(1, Math.min(duration, song.duration - start))
      : duration;

    let background = imagePath;
    if (!background) {
      cardPath = path.join(TEMP_DIR, getRandomName("png"));
      fs.writeFileSync(cardPath, await makeCardPng(phrase));
      background = cardPath;
    }

    await run("ffmpeg", [
      "-nostdin",
      "-y",
      "-loglevel",
      "error",
      "-loop",
      "1",
      "-i",
      background,
      "-ss",
      String(start),
      "-t",
      clip.toFixed(3),
      "-i",
      song.file,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-vf",
      SCALE,
      "-r",
      "30",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-tune",
      "stillimage",
      "-pix_fmt",
      "yuv420p",
      "-profile:v",
      "main",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-ac",
      "2",
      "-t",
      clip.toFixed(3),
      "-shortest",
      "-movflags",
      "+faststart",
      outputPath,
    ]);

    return outputPath;
  } catch (error) {
    removeFileIfExists(outputPath);
    throw error;
  } finally {
    removeFileIfExists(song.file);
    removeFileIfExists(cardPath);
  }
}
