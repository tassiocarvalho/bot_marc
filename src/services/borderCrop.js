/**
 * Tira as tarjas pretas (letterbox/pillarbox) de imagem e vídeo antes de
 * virar figurinha. Sem isso a tarja é esticada junto e a figurinha sai com
 * faixas pretas.
 *
 * Uma figurinha normal não pode perder pedaço, então na dúvida não corta:
 * - só conta como tarja a linha preta chapada de ponta a ponta em todos os
 *   quadros amostrados (cena escura ou começo preto não contam: basta um
 *   quadro com conteúdo ali para a linha ficar);
 * - a tarja precisa existir dos dois lados, com tamanhos parecidos, e o
 *   conteúdo começar claro logo depois dela;
 * - corta só um eixo (em cima e embaixo, ou nos lados);
 * - o que sobra não pode ser escuro, e imagem transparente não é mexida.
 *
 * @author bot_marc
 */
import { execFile } from "../utils/heavyProcess.js";
import sharp from "sharp";
import { errorLog, infoLog } from "../utils/logger.js";

/** Os quadros são lidos em 360x360 cinza: sobra precisão e é rápido. */
const SIDE = 360;
/** Até aqui o pixel conta como preto (a leitura em cinza põe o preto em 0). */
const DARK_LEVEL = 24;
/** Parte da linha que precisa ser preta (tolera ruído de compressão). */
const DARK_SHARE = 0.99;
/**
 * Média máxima da linha. Tarja de verdade dá 0 a 2; cinza bem escuro de cena
 * (palco, noite) já dá uns 16.
 */
const MAX_LINE_AVERAGE = 10;
/** Cada lado da tarja precisa ter pelo menos isso do tamanho. */
const MIN_SIDE_CUT = 0.02;
/** O lado menor da tarja precisa ter pelo menos 1/3 do maior. */
const MIN_SIDE_RATIO = 1 / 3;
/** Sobrar menos que isso indica imagem escura, não tarja. */
const MIN_KEEP = 0.2;
/** Brilho mínimo logo depois da tarja (o corte da tarja é nítido). */
const MIN_EDGE_BRIGHTNESS = 40;
/** Brilho médio mínimo do que sobra, no quadro mais claro. */
const MIN_CONTENT_BRIGHTNESS = 40;
const SAMPLES_PER_SECOND = 2;
const MAX_SAMPLES = 40;
const TIMEOUT_MS = 30_000;

function readGrayFrames(inputPath, { isImage, maxSeconds }) {
  const args = ["-nostdin", "-v", "error"];

  if (!isImage) args.push("-t", String(maxSeconds));

  args.push(
    "-i",
    inputPath,
    "-map",
    "0:v:0",
    "-vf",
    `${isImage ? "" : `fps=${SAMPLES_PER_SECOND},`}scale=${SIDE}:${SIDE}:flags=area,format=gray`,
    "-frames:v",
    String(isImage ? 1 : MAX_SAMPLES),
    "-f",
    "rawvideo",
    "-",
  );

  const frameSize = SIDE * SIDE;

  return new Promise((resolve, reject) => {
    execFile(
      "ffmpeg",
      args,
      {
        encoding: "buffer",
        maxBuffer: frameSize * (MAX_SAMPLES + 1),
        timeout: TIMEOUT_MS,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(String(stderr || error.message).trim()));
          return;
        }

        const frames = [];

        for (let start = 0; start + frameSize <= stdout.length; start += frameSize) {
          frames.push(stdout.subarray(start, start + frameSize));
        }

        resolve(frames);
      },
    );
  });
}

const pixelAt = (frame, line, i) =>
  line.row !== undefined ? frame[line.row * SIDE + i] : frame[i * SIDE + line.col];

function lineAverage(frame, line) {
  let sum = 0;

  for (let i = line.from; i < line.to; i++) sum += pixelAt(frame, line, i);

  return sum / (line.to - line.from);
}

function isDarkLine(frame, line) {
  let dark = 0;

  for (let i = line.from; i < line.to; i++) {
    if (pixelAt(frame, line, i) <= DARK_LEVEL) dark++;
  }

  return (
    dark >= (line.to - line.from) * DARK_SHARE &&
    lineAverage(frame, line) <= MAX_LINE_AVERAGE
  );
}

function averageBrightness(frame, { left, top, right, bottom }) {
  let sum = 0;

  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) sum += frame[y * SIDE + x];
  }

  return sum / ((right - left) * (bottom - top));
}

/**
 * Mede a tarja de um eixo: quantas linhas pretas há no começo e no fim.
 * `line(i)` monta a linha de índice i.
 */
function measureBars(frames, line) {
  const darkInAll = (i) => frames.every((frame) => isDarkLine(frame, line(i)));

  let start = 0;
  let end = SIDE;

  while (start < SIDE && darkInAll(start)) start++;
  while (end > start && darkInAll(end - 1)) end--;

  return { start, end };
}

/**
 * A tarja só vale se tiver os dois lados, de tamanhos parecidos, e o
 * conteúdo começar claro logo depois dela (em algum quadro). Céu escuro só
 * em cima, vinheta ou degradê não passam.
 */
function looksLikeBars(frames, { start, end }, line) {
  const before = start;
  const after = SIDE - end;
  const smaller = Math.min(before, after);
  const bigger = Math.max(before, after);

  if (smaller < MIN_SIDE_CUT * SIDE || smaller < bigger * MIN_SIDE_RATIO) {
    return false;
  }

  // Pula a linha da divisa, que mistura tarja e conteúdo na redução.
  const edgeIsBright = (indexes) =>
    frames.some(
      (frame) =>
        indexes.reduce((sum, i) => sum + lineAverage(frame, line(i)), 0) /
          indexes.length >=
        MIN_EDGE_BRIGHTNESS,
    );

  return (
    edgeIsBright([start + 1, start + 2, start + 3]) &&
    edgeIsBright([end - 2, end - 3, end - 4])
  );
}

/**
 * Acha a área sem tarja preta nos quadros (todos em SIDE x SIDE).
 * Corta só um eixo: tarja em cima e embaixo, ou nos lados.
 *
 * @param {Buffer[]} frames
 * @returns {{x: number, y: number, w: number, h: number} | null} frações do
 * tamanho original, ou null se não houver tarja (ou se for arriscado cortar)
 */
export function findContentBox(frames) {
  if (!frames.length) return null;

  const rows = measureBars(frames, (row) => ({ row, from: 0, to: SIDE }));
  const cols = measureBars(frames, (col) => ({ col, from: 0, to: SIDE }));

  // Quase tudo preto em todos os quadros: imagem escura.
  if (
    rows.end - rows.start < MIN_KEEP * SIDE ||
    cols.end - cols.start < MIN_KEEP * SIDE
  ) {
    return null;
  }

  const cutRows = looksLikeBars(frames, rows, (row) => ({ row, from: 0, to: SIDE }));
  const cutCols = looksLikeBars(frames, cols, (col) => ({ col, from: 0, to: SIDE }));

  // Os quatro lados pretos é mais fundo preto (meme, foto noturna) que tarja.
  if (cutRows === cutCols) return null;

  const box = cutRows
    ? { left: 0, right: SIDE, top: rows.start, bottom: rows.end }
    : { left: cols.start, right: cols.end, top: 0, bottom: SIDE };

  const brightest = Math.max(...frames.map((frame) => averageBrightness(frame, box)));

  // O que sobrou também é quase preto: é imagem escura, não tarja.
  if (brightest < MIN_CONTENT_BRIGHTNESS) return null;

  return {
    x: box.left / SIDE,
    y: box.top / SIDE,
    w: (box.right - box.left) / SIDE,
    h: (box.bottom - box.top) / SIDE,
  };
}

const fraction = (value) => Number(value.toFixed(4));

/**
 * Filtro do ffmpeg que tira as tarjas pretas, já com a vírgula para vir antes
 * do scale (ex: "crop=...,scale=512:512"). Volta "" quando não há tarja ou
 * quando a detecção falha: nesse caso a figurinha sai como antes.
 *
 * @param {string} inputPath
 * @param {{isImage?: boolean, maxSeconds?: number}} [options]
 * @returns {Promise<string>}
 */
export async function blackBorderCropFilter(
  inputPath,
  { isImage = false, maxSeconds = 10 } = {},
) {
  try {
    // Fundo transparente fica preto na leitura em cinza: não mexe. (PNG de
    // print costuma ter canal alfa todo opaco, e esse pode cortar.)
    if (isImage && !(await sharp(inputPath).stats()).isOpaque) return "";

    const box = findContentBox(
      await readGrayFrames(inputPath, { isImage, maxSeconds }),
    );

    if (!box) return "";

    const { x, y, w, h } = box;

    infoLog(
      `Tarja preta removida da figurinha: sobra ${Math.round(w * 100)}% da largura e ${Math.round(h * 100)}% da altura.`,
    );

    return `crop=trunc(iw*${fraction(w)}/2)*2:trunc(ih*${fraction(h)}/2)*2:trunc(iw*${fraction(x)}):trunc(ih*${fraction(y)}),`;
  } catch (error) {
    errorLog(`Não consegui procurar tarja preta: ${error.message}`);
    return "";
  }
}
