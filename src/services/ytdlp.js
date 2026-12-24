/**
 * Serviço de busca e download do YouTube usando yt-dlp.
 *
 * Os argumentos são passados via execFile (array), nunca interpolados em
 * uma string de shell, porque a busca vem do texto que o usuário envia.
 *
 * @author bot_marc
 */
import { execFile } from "../utils/heavyProcess.js";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import sharp from "sharp";
import {
  INSTAGRAM_COOKIES_FILE,
  TEMP_DIR,
  TIKTOK_COOKIES_FILE,
  X_COOKIES_FILE,
  YTDLP_COOKIES_FILE,
  YTDLP_FALLBACK_PROXY,
  YTDLP_PROXY,
} from "../config.js";
import { WarningError } from "../errors/index.js";
import { getRandomName } from "../utils/index.js";
import { errorLog } from "../utils/logger.js";

const TIMEOUT_IN_MILLISECONDS = 300_000;
const MAX_BUFFER_IN_BYTES = 10 * 1024 * 1024;
const SEPARATOR = "|||";

const AUDIO_MAX_FILESIZE = "16M";
const VIDEO_MAX_FILESIZE = "64M";
const VIDEO_MAX_HEIGHT = 480;

// O YouTube quebra de tempos em tempos o "player client" que o yt-dlp usa por
// padrao: a extracao continua respondendo (titulo e duracao vem normal), mas a
// URL da midia devolve 403 na hora de baixar. Qual cliente funciona muda a cada
// mudanca deles, entao em vez de fixar um, tentamos em ordem e deixamos o
// padrao por ultimo -- ele volta a ser o melhor assim que o upstream conserta.
// O "tv" entra no meio porque e o unico cliente que passa o "confirm you're
// not a bot" no IP do servidor usando so o PO Token (provider bgutil na porta
// 4416) -- sem depender de cookies, que vencem e dao trabalho. Com cookies
// validos o padrao (null) ja resolve e o tv nem e alcancado; quando o cookie
// vence, o tv segura o /play e /fsom de link direto.
const YOUTUBE_CLIENTS = [null, "tv", "web_safari,mweb"];

// So vale trocar de cliente se o erro for do tipo que trocar resolve. Video
// privado, removido ou falta de rede falha igual em todos.
const isClientError = (details) =>
  /\b403\b|Forbidden|Requested format is not available|needs to be reloaded|Sign in to confirm|player response|nsig|Failed to extract/i.test(
    details,
  );

// Conteúdo privado/restrito (conta fechada, vídeo privado, +18, só membros,
// pede login). Não adianta repetir nem trocar de rota: o usuário só fica
// sabendo que não tem como. Fica fora daqui o "Sign in to confirm you're
// not a bot" do YouTube, que é bloqueio de IP e tem solução (WARP).
export const PRIVATE_CONTENT_MESSAGE =
  "🔒 Esse vídeo é privado ou restrito (só abre com login), não tem como baixar!";

// +18 não é barrado pelo bot: tudo que o site entregar sem login baixa
// normal. Este aviso só aparece quando o próprio site recusa por idade.
export const ADULT_CONTENT_MESSAGE =
  "🔞 Esse vídeo é +18 e o site só libera para quem está logado, não tem como baixar!";

const ADULT_PATTERN =
  /age.?restricted|confirm your age|inappropriate for some users|NSFW|sensitive (?:content|media)|adult content|not be comfortable for some audiences|\b18\+/i;

const PRIVATE_PATTERN =
  /private (?:video|account|post|tweet|content)|video is private|is a private|account is private|protected (?:tweet|account|post)|members.only|join this channel|login required|requires? (?:a )?log.?in|(?:must|need to) (?:be )?log(?:ged)? ?in|only available for registered users|empty media response|checkpoint|HTTP Error 401/i;

const isAdultContent = (details) => ADULT_PATTERN.test(details || "");
const isPrivateContent = (details) => PRIVATE_PATTERN.test(details || "");

/** Aviso de +18 ou de privado, ou null se o erro for de outro tipo. */
function restrictedContentError(details) {
  const message = isAdultContent(details)
    ? ADULT_CONTENT_MESSAGE
    : isPrivateContent(details)
      ? PRIVATE_CONTENT_MESSAGE
      : null;

  if (!message) return null;

  const error = new WarningError(message);
  error.details = details;

  return error;
}

function buildError(message, details) {
  const error = new Error(message);

  error.details = details;

  return error;
}

/**
 * O yt-dlp regrava o arquivo passado em --cookies ao terminar, e quando o
 * site recusa a sessao ele apaga os cookies de login. Para o cookies.txt
 * original nao se estragar sozinho, cada execucao recebe uma copia temporaria.
 *
 * @param {string[]} args
 * @returns {{args: string[], cleanup: () => void}}
 */
function withCookiesCopy(args) {
  const index = args.indexOf("--cookies");

  if (index === -1 || !args[index + 1]) {
    return { args, cleanup: () => {} };
  }

  const copyPath = path.resolve(TEMP_DIR, getRandomName("txt"));

  try {
    fs.mkdirSync(TEMP_DIR, { recursive: true });
    fs.copyFileSync(args[index + 1], copyPath);
    fs.chmodSync(copyPath, 0o600);
  } catch (error) {
    errorLog(`Não consegui copiar o arquivo de cookies: ${error.message}`);
    return { args, cleanup: () => {} };
  }

  const copiedArgs = [...args];
  copiedArgs[index + 1] = copyPath;

  return {
    args: copiedArgs,
    cleanup: () => fs.rm(copyPath, { force: true }, () => {}),
  };
}

// ---------------------------------------------------------------------------
// Escudo anti-bloqueio
//
// YouTube, Instagram, X e TikTok desconfiam de IPs da AWS. Quando um download
// e bloqueado, o bot repete pela rota reserva (o proxy do Cloudflare WARP,
// que sai com IP da Cloudflare) e lembra disso: pelas proximas horas ja vai
// direto pela reserva, sem perder tempo levando bloqueio. Passado esse tempo,
// volta a tentar o caminho direto, que e mais rapido.
// ---------------------------------------------------------------------------

const BLOCK_PATTERN =
  /confirm you.{0,4}re not a bot|Sign in to confirm|\b429\b|Too Many Requests|rate.?limit|IP address is blocked|blocked from accessing|not available (?:in|from) your (?:country|location|region)|login required|requested content is not available|\b403\b.*Forbidden/i;
const PROXY_FAILURE_PATTERN =
  /proxy|socks|Connection refused|ECONNREFUSED|Unable to connect|Network is unreachable/i;

const FALLBACK_STICKY_MS = 6 * 60 * 60 * 1000;
const PROXY_CHECK_TTL_MS = 60 * 1000;
const PROXY_CHECK_TIMEOUT_MS = 1500;

let preferFallbackUntil = 0;
let proxyCheck = { at: 0, alive: false };
let warnedProxyDown = false;

/** Avisa uma vez quando a reserva cai, e de novo só se ela voltar e cair. */
function logProxyState(alive) {
  if (alive) {
    warnedProxyDown = false;
    return;
  }

  if (warnedProxyDown) return;

  warnedProxyDown = true;
  errorLog(
    `Rota reserva do yt-dlp fora do ar (${YTDLP_FALLBACK_PROXY}): downloads bloqueados não vão ter segunda tentativa. ` +
      "Instale/ligue o WARP com scripts/setup-anti-bloqueio.sh ou use YTDLP_FALLBACK_PROXY=off.",
  );
}

function fallbackProxyAddress() {
  if (!YTDLP_FALLBACK_PROXY || YTDLP_FALLBACK_PROXY === "off") {
    return null;
  }

  try {
    const url = new URL(YTDLP_FALLBACK_PROXY);
    const port = Number(url.port) || (url.protocol.startsWith("socks") ? 1080 : 80);

    return { host: url.hostname, port };
  } catch {
    errorLog(`YTDLP_FALLBACK_PROXY inválido: ${YTDLP_FALLBACK_PROXY}`);
    return null;
  }
}

/** A rota reserva só vale se a porta do proxy estiver aberta (WARP ligado). */
function isFallbackProxyAlive() {
  const address = fallbackProxyAddress();

  if (!address) {
    return Promise.resolve(false);
  }

  if (Date.now() - proxyCheck.at < PROXY_CHECK_TTL_MS) {
    return Promise.resolve(proxyCheck.alive);
  }

  return new Promise((resolve) => {
    const done = (alive) => {
      socket.destroy();
      proxyCheck = { at: Date.now(), alive };
      logProxyState(alive);
      resolve(alive);
    };

    const socket = net.connect(address);
    socket.setTimeout(PROXY_CHECK_TIMEOUT_MS);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

const isBlocked = (error) => BLOCK_PATTERN.test(error?.details || "");

// Erros em que trocar de rota não ajuda: yt-dlp ausente ou download que
// estourou o tempo (repetir só faria o usuário esperar o dobro).
const isFinalError = (error) =>
  /não está instalado|demorou demais/.test(error?.message || "");

/**
 * Roda o yt-dlp escolhendo a rota: direta ou pela reserva (WARP).
 * Quem já passa --proxy (YTDLP_PROXY configurado) não é mexido.
 */
async function runYtDlp(args) {
  const canReroute = !args.includes("--proxy") && (await isFallbackProxyAlive());

  if (!canReroute) {
    return execYtDlp(args);
  }

  const viaFallback = ["--proxy", YTDLP_FALLBACK_PROXY, ...args];

  if (Date.now() < preferFallbackUntil) {
    try {
      return await execYtDlp(viaFallback);
    } catch (error) {
      if (isFinalError(error)) {
        throw error;
      }

      if (!isBlocked(error) && !PROXY_FAILURE_PATTERN.test(error.details || "")) {
        throw error;
      }

      errorLog("Rota reserva falhou, tentando o caminho direto.");
      preferFallbackUntil = 0;

      return execYtDlp(args);
    }
  }

  try {
    return await execYtDlp(args);
  } catch (error) {
    if (isFinalError(error) || !isBlocked(error)) {
      throw error;
    }

    errorLog("Bloqueio no IP do servidor, repetindo pela rota reserva (WARP).");

    try {
      const output = await execYtDlp(viaFallback);
      preferFallbackUntil = Date.now() + FALLBACK_STICKY_MS;
      return output;
    } catch (fallbackError) {
      if (PROXY_FAILURE_PATTERN.test(fallbackError.details || "")) {
        proxyCheck = { at: 0, alive: false };
        throw error;
      }

      throw fallbackError;
    }
  }
}

function execYtDlp(rawArgs) {
  const { args, cleanup } = withCookiesCopy(rawArgs);

  return new Promise((resolve, reject) => {
    execFile(
      "yt-dlp",
      args,
      {
        timeout: TIMEOUT_IN_MILLISECONDS,
        maxBuffer: MAX_BUFFER_IN_BYTES,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        cleanup();

        if (error) {
          const details = (stderr || error.message || "").trim();

          errorLog(`yt-dlp falhou: ${details}`);

          if (error.code === "ENOENT") {
            reject(
              buildError(
                "O yt-dlp não está instalado ou não está no PATH do sistema.",
                details,
              ),
            );
            return;
          }

          if (error.killed) {
            reject(
              buildError("O download demorou demais e foi cancelado.", details),
            );
            return;
          }

          if (details.includes("confirm you") && details.includes("bot")) {
            reject(
              buildError(
                "O YouTube bloqueou o servidor do bot. Tente de novo daqui a pouco.",
                details,
              ),
            );
            return;
          }

          const restrictedError = restrictedContentError(details);

          if (restrictedError) {
            reject(restrictedError);
            return;
          }

          reject(
            buildError(
              "Não consegui baixar esse conteúdo do YouTube.",
              details,
            ),
          );
          return;
        }

        resolve(stdout.trim());
      },
    );
  });
}

/**
 * Roda o yt-dlp tentando cada player_client da lista ate um dar certo.
 *
 * O yt-dlp sai com codigo 0 mesmo quando aborta por --max-filesize, entao
 * codigo de saida sozinho nao prova sucesso: quem chama passa `validate` para
 * conferir se o arquivo esperado realmente apareceu.
 *
 * @param {string[]} args
 * @param {{beforeRetry?: () => void, validate?: () => boolean}} [hooks]
 */
async function runYtDlpWithFallback(args, hooks = {}) {
  const { beforeRetry, validate } = hooks;

  let lastError;

  for (const client of YOUTUBE_CLIENTS) {
    const clientArgs = client
      ? ["--extractor-args", `youtube:player_client=${client}`]
      : [];

    try {
      const output = await runYtDlp([...clientArgs, ...args]);

      if (!validate || validate()) {
        return output;
      }

      lastError = buildError(
        "O yt-dlp terminou sem gerar o arquivo esperado.",
        "saida vazia",
      );

      errorLog(
        `yt-dlp nao gerou arquivo com player_client=${client || "padrão"}.`,
      );
    } catch (error) {
      lastError = error;

      if (!isClientError(error.details || "")) {
        throw error;
      }

      errorLog(
        `yt-dlp falhou com player_client=${client || "padrão"}, tentando o proximo.`,
      );
    }

    beforeRetry?.();
  }

  throw lastError;
}

/**
 * Monta os argumentos de autenticacao/rede do yt-dlp.
 *
 * Sao necessarios quando o bot roda em nuvem: o YouTube bloqueia IPs de
 * datacenter e exige cookies de uma sessao logada ou um proxy residencial.
 *
 * @returns {string[]}
 */
function buildAuthArgs() {
  // Sem runtime JS o yt-dlp perde formatos do YouTube (o desafio "n" nao e
  // resolvido). O deno da conta do desafio novo que o node sozinho nao resolve,
  // entao fica na frente; o node (sempre presente) e a reserva se faltar deno.
  const args = ["--js-runtimes", "deno", "--js-runtimes", "node"];

  if (YTDLP_COOKIES_FILE) {
    if (fs.existsSync(YTDLP_COOKIES_FILE)) {
      args.push("--cookies", YTDLP_COOKIES_FILE);
    } else {
      errorLog(
        `YTDLP_COOKIES_FILE aponta para um arquivo inexistente: ${YTDLP_COOKIES_FILE}`,
      );
    }
  }

  if (YTDLP_PROXY) {
    args.push("--proxy", YTDLP_PROXY);
  }

  return args;
}

const LOOKS_LIKE_LINK =
  /^(?:https?:\/\/|(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\/)/i;
const YOUTUBE_HOST = /^(?:(?:www|m|music)\.)?youtube\.com$|^youtu\.be$/i;

/**
 * Valida um link digitado pelo usuário.
 *
 * Só o link remontado pelo URL chega ao yt-dlp: um texto solto como
 * "--exec comando" seria lido por ele como uma opção de linha de comando.
 *
 * @param {string} link
 * @returns {string | null}
 */
export function parseYouTubeUrl(link) {
  try {
    const url = new URL(/^https?:/i.test(link) ? link : `https://${link}`);

    return YOUTUBE_HOST.test(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Lê os dados do primeiro vídeo de uma busca (ytsearch1:) ou de um link.
 *
 * @param {string} target
 * @returns {Promise<{title: string, channel: string, durationInSeconds: number, url: string, thumbnail: string} | null>}
 */
async function fetchVideoInfo(target) {
  const template = [
    "%(title)s",
    "%(channel)s",
    "%(duration)s",
    "%(webpage_url)s",
    "%(thumbnail)s",
    "%(is_live)s",
  ].join(SEPARATOR);

  const output = await runYtDlpWithFallback([
    ...buildAuthArgs(),
    "--no-playlist",
    "--playlist-items",
    "1",
    "--force-ipv4",
    "--no-warnings",
    "--skip-download",
    "--print",
    template,
    target,
  ]);

  if (!output) {
    return null;
  }

  const [title, channel, duration, url, thumbnail, isLive] = output
    .split("\n")[0]
    .split(SEPARATOR);

  if (!url) {
    return null;
  }

  // Sem esse corte, o yt-dlp grava a live até estourar o timeout.
  if (isLive === "True") {
    throw new WarningError("Não consigo baixar transmissões ao vivo!");
  }

  return {
    title: title || "Sem título",
    channel: channel || "Desconhecido",
    durationInSeconds: Number(duration) || 0,
    url,
    thumbnail: thumbnail && thumbnail !== "NA" ? thumbnail : null,
  };
}

/**
 * Encontra um vídeo do YouTube pelo nome ou por um link.
 *
 * @param {string} input Nome da música/vídeo ou link digitado pelo usuário.
 * @returns {ReturnType<typeof fetchVideoInfo>}
 */
export async function findOnYouTube(input) {
  const text = input.trim();

  if (!LOOKS_LIKE_LINK.test(text)) {
    return fetchVideoInfo(`ytsearch1:${text}`);
  }

  const url = parseYouTubeUrl(text.split(/\s+/)[0]);

  if (!url) {
    throw new WarningError("Só consigo baixar links do YouTube!");
  }

  return fetchVideoInfo(url);
}

/** Arquivo que o yt-dlp terminou de baixar com esse nome-base (sem .part). */
function findDownloadedFile(basePath) {
  try {
    const base = `${path.basename(basePath)}.`;
    const file = fs
      .readdirSync(path.dirname(basePath))
      .find(
        (name) =>
          name.startsWith(base) && !/\.(?:part|ytdl|temp)$/i.test(name),
      );

    return file ? path.join(path.dirname(basePath), file) : null;
  } catch {
    return null;
  }
}

/**
 * Busca (nome ou link do YouTube) e baixa só o som numa chamada só do
 * yt-dlp: buscar e depois baixar abria o vídeo duas vezes e dobrava a espera.
 * Live e vídeo maior que `maxSeconds` são pulados pelo próprio yt-dlp.
 *
 * @param {string} input nome da música ou link do YouTube
 * @param {{maxSeconds: number}} options
 * @returns {Promise<{title: string, durationInSeconds: number, url: string,
 * filePath: string} | null>} null quando nada passou: sem resultado, live ou
 * longo demais (use findOnYouTube para saber o motivo)
 */
export async function downloadYouTubeSoundFor(input, { maxSeconds }) {
  const text = input.trim();
  let target = `ytsearch1:${text}`;

  if (LOOKS_LIKE_LINK.test(text)) {
    target = parseYouTubeUrl(text.split(/\s+/)[0]);

    if (!target) {
      throw new WarningError("Só consigo baixar links do YouTube!");
    }
  }

  const basePath = path.resolve(TEMP_DIR, getRandomName());
  const removePartials = () => {
    const file = findDownloadedFile(basePath);
    if (file) fs.rmSync(file, { force: true });
  };

  const output = await runYtDlpWithFallback(
    [
      ...buildAuthArgs(),
      "--no-playlist",
      "--playlist-items",
      "1",
      "--force-ipv4",
      "--no-warnings",
      "--no-progress",
      "--quiet",
      "--no-simulate",
      "--print",
      `video:${["%(title)s", "%(duration)s", "%(webpage_url)s"].join(SEPARATOR)}`,
      "--match-filter",
      `!is_live & duration <= ${Math.floor(maxSeconds)}`,
      "--format",
      "bestaudio[ext=m4a]/bestaudio/best",
      "--max-filesize",
      VIDEO_MAX_FILESIZE,
      "--output",
      `${basePath}.%(ext)s`,
      target,
    ],
    { beforeRetry: removePartials },
  );

  const [title, duration, url] = String(output || "")
    .split("\n")[0]
    .split(SEPARATOR);
  const filePath = findDownloadedFile(basePath);

  if (!url) {
    removePartials();
    return null;
  }

  if (!filePath) {
    throw new Error("O áudio passou do limite de tamanho ou não pôde ser baixado.");
  }

  return {
    title,
    durationInSeconds: Number.parseInt(duration, 10) || 0,
    url,
    filePath,
  };
}

/**
 * Baixa um vídeo do YouTube como mp3 ou mp4 na pasta temporária.
 *
 * @param {{url: string, type: "audio" | "video"}} params
 * @returns {Promise<string>} Caminho do arquivo baixado.
 */
export async function downloadFromYouTube({ url, type }) {
  const isAudio = type === "audio";
  const extension = isAudio ? "mp3" : "mp4";
  const basePath = path.resolve(TEMP_DIR, getRandomName());
  const outputPath = `${basePath}.${extension}`;

  const commonArgs = [
    "--no-playlist",
    "--force-ipv4",
    "--no-warnings",
    "--no-progress",
    "--quiet",
    "--output",
    `${basePath}.%(ext)s`,
  ];

  const formatArgs = isAudio
    ? [
        "--format",
        "bestaudio[ext=m4a]/bestaudio/best",
        "--extract-audio",
        "--audio-format",
        "mp3",
        "--audio-quality",
        "5",
        "--embed-metadata",
        "--max-filesize",
        AUDIO_MAX_FILESIZE,
      ]
    : [
        "--format",
        [
          `bv*[vcodec^=avc1][height<=${VIDEO_MAX_HEIGHT}]+ba[acodec^=mp4a]`,
          `b[vcodec^=avc1][height<=${VIDEO_MAX_HEIGHT}]`,
          `bv*[height<=${VIDEO_MAX_HEIGHT}]+ba`,
          `b[height<=${VIDEO_MAX_HEIGHT}]`,
          "b",
        ].join("/"),
        "--merge-output-format",
        "mp4",
        "--postprocessor-args",
        "ffmpeg:-movflags +faststart",
        "--max-filesize",
        VIDEO_MAX_FILESIZE,
      ];

  // Uma tentativa que falhou deixa .part e afins com o mesmo nome-base; sem
  // limpar, o yt-dlp da tentativa seguinte acha que ja baixou.
  const limparParciais = () => {
    try {
      const base = path.basename(basePath);

      for (const arquivo of fs.readdirSync(TEMP_DIR)) {
        if (arquivo.startsWith(`${base}.`)) {
          fs.unlinkSync(path.join(TEMP_DIR, arquivo));
        }
      }
    } catch {
      // limpeza best-effort: se falhar, a proxima tentativa e que sofre
    }
  };

  await runYtDlpWithFallback(
    [...buildAuthArgs(), ...commonArgs, ...formatArgs, url],
    {
      beforeRetry: limparParciais,
      validate: () => fs.existsSync(outputPath),
    },
  );
  if (!fs.existsSync(outputPath)) {
    throw new Error(
      isAudio
        ? "O áudio passou do limite de tamanho ou não pôde ser convertido."
        : "O vídeo passou do limite de tamanho ou não pôde ser convertido.",
    );
  }

  return outputPath;
}

const INSTAGRAM_HOST = /^(?:(?:www|m)\.)?instagram\.com$|^instagr\.am$/i;
const INSTAGRAM_MEDIA_PATH = /^\/(?:[\w.]+\/)?(?:reels?|p|tv|share)\//i;

/**
 * Valida um link do Instagram (reel, post ou IGTV) e devolve ele limpo, sem
 * os parâmetros de rastreio (?igsh=...). Igual ao YouTube, só o link
 * remontado chega ao yt-dlp.
 *
 * @param {string} input
 * @returns {string | null}
 */
export function parseInstagramUrl(input) {
  const link = String(input || "").trim().split(/\s+/)[0];

  try {
    const url = new URL(/^https?:/i.test(link) ? link : `https://${link}`);

    if (!INSTAGRAM_HOST.test(url.hostname)) {
      return null;
    }

    if (!INSTAGRAM_MEDIA_PATH.test(url.pathname)) {
      return null;
    }

    return `https://www.instagram.com${url.pathname}`;
  } catch {
    return null;
  }
}

const X_HOST = /^(?:(?:www|mobile)\.)?(?:x|twitter)\.com$/i;
const X_STATUS_PATH = /^\/(\w+|i(?:\/web)?)\/status(?:es)?\/(\d+)/i;

/**
 * Valida um link de post do X (Twitter) e devolve ele limpo:
 * https://x.com/usuario/status/123. Aceita twitter.com, mobile e /i/status.
 *
 * @param {string} input
 * @returns {string | null}
 */
export function parseXUrl(input) {
  const link = String(input || "").trim().split(/\s+/)[0];

  try {
    const url = new URL(/^https?:/i.test(link) ? link : `https://${link}`);

    if (!X_HOST.test(url.hostname)) {
      return null;
    }

    const match = url.pathname.match(X_STATUS_PATH);

    if (!match) {
      return null;
    }

    const user = /^i/i.test(match[1]) ? "i" : match[1];

    return `https://x.com/${user}/status/${match[2]}`;
  } catch {
    return null;
  }
}

const TIKTOK_HOST = /^(?:[\w-]+\.)?tiktok\.com$/i;

const PINTEREST_HOST =
  /^(?:[\w-]+\.)?pinterest\.(?:com|[a-z]{2}|com?\.[a-z]{2})$/i;
const PIN_SHORT_HOST = /^pin\.it$/i;
const PIN_PATH = /^\/pin\/(?:[\w-]*--)?(\d+)/i;

/**
 * Valida um link de pin (pinterest.com/pin/123, de qualquer país, ou o
 * curto pin.it/abc) e devolve ele limpo. O curto é resolvido no download.
 *
 * @param {string} input
 * @returns {string | null}
 */
export function parsePinterestUrl(input) {
  const link = String(input || "").trim().split(/\s+/)[0];

  try {
    const url = new URL(/^https?:/i.test(link) ? link : `https://${link}`);

    if (PIN_SHORT_HOST.test(url.hostname)) {
      const code = url.pathname.match(/^\/([\w-]+)/)?.[1];
      return code ? `https://pin.it/${code}` : null;
    }

    const id = PINTEREST_HOST.test(url.hostname)
      ? url.pathname.match(PIN_PATH)?.[1]
      : null;

    return id ? `https://www.pinterest.com/pin/${id}/` : null;
  } catch {
    return null;
  }
}

const FACEBOOK_HOST = /^(?:(?:www|m|web|mbasic)\.)?(?:facebook\.com|fb\.watch|fb\.com)$/i;

/**
 * Valida um link do Facebook (reel, watch, vídeo, share ou fb.watch) e
 * devolve ele sem parâmetros de rastreio. Do /watch?v= guarda só o "v".
 *
 * @param {string} input
 * @returns {string | null}
 */
export function parseFacebookUrl(input) {
  const link = String(input || "").trim().split(/\s+/)[0];

  try {
    const url = new URL(/^https?:/i.test(link) ? link : `https://${link}`);

    if (!FACEBOOK_HOST.test(url.hostname) || url.pathname.length < 2) {
      return null;
    }

    const host = /fb\.watch$/i.test(url.hostname) ? "fb.watch" : "www.facebook.com";
    const videoId = url.searchParams.get("v");

    return `https://${host}${url.pathname}${videoId ? `?v=${encodeURIComponent(videoId)}` : ""}`;
  } catch {
    return null;
  }
}

/**
 * Valida um link do TikTok (vídeo ou link curto vm./vt.tiktok.com) e
 * devolve ele sem os parâmetros de rastreio.
 *
 * @param {string} input
 * @returns {string | null}
 */
export function parseTikTokUrl(input) {
  const link = String(input || "").trim().split(/\s+/)[0];

  try {
    const url = new URL(/^https?:/i.test(link) ? link : `https://${link}`);

    if (!TIKTOK_HOST.test(url.hostname) || url.pathname.length < 2) {
      return null;
    }

    return `https://${url.hostname.toLowerCase()}${url.pathname}`;
  } catch {
    return null;
  }
}

/**
 * Cada rede: nome para as mensagens e de onde vêm os cookies (conta logada),
 * para quando o site pedir login.
 */
const SOCIAL_SITES = {
  instagram: {
    label: "Instagram",
    cookies: () => INSTAGRAM_COOKIES_FILE || YTDLP_COOKIES_FILE,
    cookiesSetting: "INSTAGRAM_COOKIES_FILE",
  },
  x: {
    label: "X (Twitter)",
    cookies: () => X_COOKIES_FILE || YTDLP_COOKIES_FILE,
    cookiesSetting: "X_COOKIES_FILE",
  },
  tiktok: {
    label: "TikTok",
    cookies: () => TIKTOK_COOKIES_FILE || YTDLP_COOKIES_FILE,
    cookiesSetting: "TIKTOK_COOKIES_FILE",
  },
  facebook: {
    label: "Facebook",
    cookies: () => YTDLP_COOKIES_FILE,
    cookiesSetting: "YTDLP_COOKIES_FILE",
  },
  // Pin público não pede login.
  pinterest: {
    label: "Pinterest",
    cookies: () => null,
    cookiesSetting: null,
  },
};

function buildSocialAuthArgs(site) {
  const args = [];
  const cookies = site.cookies();

  if (cookies) {
    if (fs.existsSync(cookies)) {
      args.push("--cookies", cookies);
    } else {
      errorLog(`Arquivo de cookies do ${site.label} não existe: ${cookies}`);
    }
  }

  if (YTDLP_PROXY) {
    args.push("--proxy", YTDLP_PROXY);
  }

  return args;
}

/** Troca a mensagem genérica do yt-dlp por uma que explica o problema. */
function socialError(site, details) {
  if (/no video|There is no video|No video formats|does not contain a video|Unsupported URL.*photo/i.test(details)) {
    return new WarningError("Esse post não tem vídeo, só foto ou texto!");
  }

  if (/rate.?limit|Too Many Requests|\b429\b/i.test(details)) {
    return new WarningError(
      `O ${site.label} está limitando os downloads agora. Tenta de novo daqui a pouco!`,
    );
  }

  const restrictedError = restrictedContentError(details);

  if (restrictedError) return restrictedError;

  if (/login|log in|sign in|authenticat|cookies/i.test(details)) {
    return new WarningError(PRIVATE_CONTENT_MESSAGE);
  }

  if (/IP address is blocked|geo.?restrict|not available in your (country|region)/i.test(details)) {
    return new WarningError(
      `O ${site.label} bloqueia esse vídeo na região do servidor do bot.`,
    );
  }

  if (/private|protected/i.test(details)) {
    return new WarningError(PRIVATE_CONTENT_MESSAGE);
  }

  if (/not available|unavailable|404|Unable to extract|doesn't exist|suspended|deleted/i.test(details)) {
    return new WarningError(
      "Não achei esse vídeo. Ele pode ter sido apagado ou o link está errado.",
    );
  }

  return null;
}

const WHATSAPP_MAX_SIDE = 1280;

function runFfmpegTool(command, args, timeout = TIMEOUT_IN_MILLISECONDS) {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout, maxBuffer: MAX_BUFFER_IN_BYTES, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          errorLog(
            error.killed
              ? `${command} passou de ${timeout / 1000}s e foi cancelado.`
              : `${command} falhou: ${(stderr || error.message || "").trim()}`,
          );
          reject(error);
          return;
        }

        resolve(stdout);
      },
    );
  });
}

/**
 * Diz se o mp4 já toca no WhatsApp: H.264 8 bits (yuv420p), áudio AAC (ou
 * sem áudio) e no máximo WHATSAPP_MAX_SIDE de lado. Reels costumam vir em
 * VP9, AV1 ou HEVC, que o WhatsApp recusa com "algo errado com o arquivo".
 */
async function isWhatsAppFriendly(filePath) {
  try {
    const output = await runFfmpegTool("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type,codec_name,profile,pix_fmt,width,height",
      "-of",
      "json",
      filePath,
    ]);

    const streams = JSON.parse(output).streams || [];
    const video = streams.find((stream) => stream.codec_type === "video");
    const audio = streams.find((stream) => stream.codec_type === "audio");

    if (!video) {
      return false;
    }

    return (
      video.codec_name === "h264" &&
      // yuvj420p é o mesmo 4:2:0 em faixa de cor cheia (comum em vídeo de
      // celular e do X); o WhatsApp toca normal.
      ["yuv420p", "yuvj420p"].includes(video.pix_fmt) &&
      /baseline|main|^high$/i.test(video.profile || "") &&
      Math.max(video.width || 0, video.height || 0) <= WHATSAPP_MAX_SIDE &&
      (!audio || audio.codec_name === "aac")
    );
  } catch {
    return false;
  }
}

// O servidor é fraco (2 núcleos): uma conversão longa segura a fila de
// downloads de todo mundo. Passou disso, cancela e libera a fila.
const CONVERT_TIMEOUT_MS = 2 * 60 * 1000;

/** Converte para H.264/AAC num mp4 que o WhatsApp aceita. */
async function convertForWhatsApp(inputPath, outputPath) {
  await runFfmpegTool("ffmpeg", [
    "-nostdin",
    "-y",
    "-loglevel",
    "error",
    "-i",
    inputPath,
    "-map",
    "0:v:0",
    "-map",
    "0:a:0?",
    "-vf",
    `scale=w='min(${WHATSAPP_MAX_SIDE},iw)':h='min(${WHATSAPP_MAX_SIDE},ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2:out_range=tv,format=yuv420p`,
    "-fpsmax",
    "30",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "26",
    "-profile:v",
    "main",
    "-color_range",
    "tv",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-ac",
    "2",
    "-movflags",
    "+faststart",
    outputPath,
  ], CONVERT_TIMEOUT_MS);
}

/**
 * Devolve um mp4 que o WhatsApp toca: o próprio arquivo, se já estiver bom,
 * ou uma cópia convertida para H.264/AAC (e apaga o original).
 */
async function ensureWhatsAppVideo(downloadedPath, convertedPath) {
  if (await isWhatsAppFriendly(downloadedPath)) {
    return downloadedPath;
  }

  try {
    await convertForWhatsApp(downloadedPath, convertedPath);
  } catch (error) {
    fs.rmSync(convertedPath, { force: true });

    if (error.killed) {
      throw new WarningError(
        "O vídeo é pesado demais: a conversão passou de 2 minutos e foi cancelada. Tente um vídeo mais curto.",
      );
    }

    throw new Error("Baixei o vídeo, mas não consegui converter para o WhatsApp.");
  } finally {
    fs.rmSync(downloadedPath, { force: true });
  }

  return convertedPath;
}

/**
 * Baixa o vídeo de um post (Instagram, X, TikTok) em mp4 na pasta
 * temporária, já num formato que o WhatsApp toca. Em carrossel/thread com
 * vários vídeos, pega o primeiro.
 *
 * @param {keyof SOCIAL_SITES} siteKey
 * @param {string} url link já validado pelo parse* do site
 * @returns {Promise<string>} caminho do mp4
 */
async function downloadSocialVideo(siteKey, url, extraArgs = []) {
  const site = SOCIAL_SITES[siteKey];
  const basePath = path.resolve(TEMP_DIR, getRandomName());
  const downloadedPath = `${basePath}.mp4`;
  const convertedPath = `${basePath}-wa.mp4`;

  try {
    await runYtDlp([
      ...buildSocialAuthArgs(site),
      ...extraArgs,
      "--playlist-items",
      "1",
      "--force-ipv4",
      "--no-warnings",
      "--no-progress",
      "--quiet",
      "--format",
      [
        `bv*[vcodec~='^(avc1|h264)'][height<=${WHATSAPP_MAX_SIDE}]+ba`,
        `b[vcodec~='^(avc1|h264)'][height<=${WHATSAPP_MAX_SIDE}]`,
        "b[ext=mp4]",
        "bv*+ba",
        "b",
      ].join("/"),
      "--merge-output-format",
      "mp4",
      "--remux-video",
      "mp4",
      "--max-filesize",
      VIDEO_MAX_FILESIZE,
      "--output",
      `${basePath}.%(ext)s`,
      url,
    ]);
  } catch (error) {
    throw socialError(site, error.details || "") ||
      new Error(`Não consegui baixar esse vídeo do ${site.label}.`);
  }

  if (!fs.existsSync(downloadedPath)) {
    throw new WarningError(
      "O vídeo passou do limite de tamanho ou não pôde ser convertido.",
    );
  }

  return ensureWhatsAppVideo(downloadedPath, convertedPath);
}

/**
 * Baixa só o som de um post (ex.: música de um TikTok) em mp3.
 *
 * @param {keyof SOCIAL_SITES} siteKey
 * @param {string} url
 * @returns {Promise<string>} caminho do mp3
 */
async function downloadSocialAudio(siteKey, url) {
  const site = SOCIAL_SITES[siteKey];
  const basePath = path.resolve(TEMP_DIR, getRandomName());
  const outputPath = `${basePath}.mp3`;

  try {
    await runYtDlp([
      ...buildSocialAuthArgs(site),
      "--playlist-items",
      "1",
      "--force-ipv4",
      "--no-warnings",
      "--no-progress",
      "--quiet",
      "--format",
      "bestaudio/best",
      "--extract-audio",
      "--audio-format",
      "mp3",
      "--audio-quality",
      "5",
      "--max-filesize",
      VIDEO_MAX_FILESIZE,
      "--output",
      `${basePath}.%(ext)s`,
      url,
    ]);
  } catch (error) {
    throw socialError(site, error.details || "") ||
      new Error(`Não consegui baixar esse áudio do ${site.label}.`);
  }

  if (!fs.existsSync(outputPath)) {
    throw new WarningError(
      "O áudio passou do limite de tamanho ou não pôde ser convertido.",
    );
  }

  return outputPath;
}

/** @param {string} url link validado por parseInstagramUrl */
export const downloadFromInstagram = (url) =>
  downloadSocialVideo("instagram", url);

const FXTWITTER_API = "https://api.fxtwitter.com/status";
const FALLBACK_MAX_BYTES = 64 * 1024 * 1024;
const FALLBACK_TIMEOUT_MS = 120_000;

/**
 * Caminho principal do /x: o api.fxtwitter.com (serviço gratuito que lê
 * posts do X) devolve o link direto do mp4. É bem mais rápido que o yt-dlp
 * e não sofre com o X escondendo o vídeo de IP de servidor (EC2).
 * Pega o primeiro vídeo do post ou, se não houver, o do post citado.
 *
 * @returns {Promise<string | null>} caminho do mp4, ou null se não achou vídeo
 */
/**
 * O `url` do fxtwitter é a maior qualidade (muitas vezes 1080p a 10 Mbps),
 * pesada demais para converter neste servidor. Entre as variantes mp4, pega
 * a maior que caiba em WHATSAPP_MAX_SIDE (o X já serve em H.264, então quase
 * sempre dispensa conversão); sem nenhuma que caiba, a menor.
 */
function pickFxTwitterVariant(video) {
  if (!video) return null;

  const variants = (video.variants || [])
    .filter((variant) => variant?.content_type === "video/mp4" && variant.url)
    .map((variant) => {
      const [, width, height] = variant.url.match(/\/(\d+)x(\d+)\//) || [];

      return { ...variant, side: Math.max(Number(width) || 0, Number(height) || 0) };
    })
    .sort((a, b) => (a.bitrate || 0) - (b.bitrate || 0));

  const fitting = variants.filter(
    (variant) => variant.side && variant.side <= WHATSAPP_MAX_SIDE,
  );

  return (fitting.at(-1) || variants[0] || video).url;
}

async function downloadXViaFxTwitter(url) {
  const id = url.match(/\/status\/(\d+)/)?.[1];

  if (!id) return null;

  const response = await fetch(`${FXTWITTER_API}/${id}`, {
    headers: { "User-Agent": "bot-whatsapp/1.0" },
    signal: AbortSignal.timeout(20_000),
  });

  // 401 é post de conta protegida (privada): nem o yt-dlp sem login vê.
  if (response.status === 401) {
    throw new WarningError(PRIVATE_CONTENT_MESSAGE);
  }

  if (!response.ok) return null;

  const { tweet } = await response.json();
  const videos = [
    ...(tweet?.media?.videos || []),
    ...(tweet?.quote?.media?.videos || []),
  ];
  const videoUrl = pickFxTwitterVariant(videos.find((video) => video?.url));

  if (!videoUrl || !/^https:\/\/video\.twimg\.com\//.test(videoUrl)) {
    return null;
  }

  const media = await fetch(videoUrl, {
    signal: AbortSignal.timeout(FALLBACK_TIMEOUT_MS),
  });

  if (!media.ok) return null;

  if (Number(media.headers.get("content-length")) > FALLBACK_MAX_BYTES) {
    throw new WarningError("O vídeo passou do limite de tamanho.");
  }

  const buffer = Buffer.from(await media.arrayBuffer());

  if (buffer.length > FALLBACK_MAX_BYTES) {
    throw new WarningError("O vídeo passou do limite de tamanho.");
  }

  const basePath = path.resolve(TEMP_DIR, getRandomName());
  const downloadedPath = `${basePath}.mp4`;

  await fs.promises.writeFile(downloadedPath, buffer);

  return ensureWhatsAppVideo(downloadedPath, `${basePath}-wa.mp4`);
}

/**
 * /x: tenta primeiro o fxtwitter (rápido) e, se ele falhar ou não achar
 * vídeo, o yt-dlp. "Sem vídeo" só vira resposta quando os dois concordam.
 *
 * @param {string} url link validado por parseXUrl
 */
export async function downloadFromX(url) {
  let fxFailed = false;

  try {
    const filePath = await downloadXViaFxTwitter(url);

    if (filePath) return filePath;
  } catch (error) {
    if (error instanceof WarningError) throw error;

    fxFailed = true;
    errorLog(`fxtwitter falhou, tentando o yt-dlp: ${error.message}`);
  }

  try {
    return await downloadSocialVideo("x", url);
  } catch (ytDlpError) {
    if (!fxFailed && /não tem vídeo/.test(ytDlpError.message)) {
      throw new WarningError(
        "Não achei vídeo nesse post! Se ele tem vídeo, deve ser +18 ou de conta privada, que o X só libera com login, e aí não tem como baixar.",
      );
    }

    throw ytDlpError;
  }
}

/** @param {string} url link validado por parseFacebookUrl */
export const downloadFromFacebook = (url) =>
  downloadSocialVideo("facebook", url);

/** @param {string} url link validado por parseTikTokUrl */
export const downloadFromTikTok = (url) => downloadSocialVideo("tiktok", url);

/** @param {string} url link validado por parseTikTokUrl */
export const downloadTikTokAudio = (url) => downloadSocialAudio("tiktok", url);

const PIN_REDIRECT_HOPS = 5;
const PIN_IMAGE_HOST = /^i\.pinimg\.com$/i;
const PIN_IMAGE_MAX_BYTES = 20 * 1024 * 1024;

/** pin.it/abc → https://www.pinterest.com/pin/123/ seguindo os redirects. */
async function resolvePinShortLink(url) {
  let current = url;

  for (let hop = 0; hop < PIN_REDIRECT_HOPS; hop++) {
    const parsed = parsePinterestUrl(current);

    if (parsed && !parsed.startsWith("https://pin.it/")) return parsed;

    const response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    const location = response.headers.get("location");

    await response.body?.cancel();

    if (!location) break;

    current = new URL(location, current).href;
  }

  throw new WarningError("Não consegui abrir esse link do pin.it. Mande o link completo do pin!");
}

/** Escolhe a imagem original do pin (ou a maior que tiver). */
function pickPinImage(info) {
  const thumbnails = (info?.thumbnails || []).filter((thumbnail) => {
    try {
      return PIN_IMAGE_HOST.test(new URL(thumbnail.url).hostname);
    } catch {
      return false;
    }
  });

  return (
    thumbnails.find((thumbnail) => /\/originals\//.test(thumbnail.url)) ||
    thumbnails.sort((a, b) => (b.width || 0) - (a.width || 0))[0] ||
    null
  )?.url;
}

/**
 * Baixa a foto do pin. GIF animado vira mp4 (é assim que o WhatsApp mostra
 * GIF); o resto vira jpg, que o WhatsApp sempre aceita como foto.
 *
 * @returns {Promise<{type: "image" | "gif", filePath: string}>}
 */
async function downloadPinImage(imageUrl) {
  const response = await fetch(imageUrl, {
    signal: AbortSignal.timeout(60_000),
  });

  if (!response.ok) {
    throw new Error("Não consegui baixar a imagem desse pin.");
  }

  if (Number(response.headers.get("content-length")) > PIN_IMAGE_MAX_BYTES) {
    throw new WarningError("A imagem desse pin passou do limite de tamanho.");
  }

  const buffer = Buffer.from(await response.arrayBuffer());

  if (buffer.length > PIN_IMAGE_MAX_BYTES) {
    throw new WarningError("A imagem desse pin passou do limite de tamanho.");
  }

  const { pages = 1, format } = await sharp(buffer).metadata();
  const basePath = path.resolve(TEMP_DIR, getRandomName());

  if (format === "gif" && pages > 1) {
    const gifPath = `${basePath}.gif`;
    const mp4Path = `${basePath}.mp4`;

    await fs.promises.writeFile(gifPath, buffer);

    try {
      await runFfmpegTool("ffmpeg", [
        "-nostdin",
        "-y",
        "-loglevel",
        "error",
        "-i",
        gifPath,
        "-vf",
        `scale=w='min(${WHATSAPP_MAX_SIDE},iw)':h='min(${WHATSAPP_MAX_SIDE},ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p`,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-movflags",
        "+faststart",
        "-an",
        mp4Path,
      ], CONVERT_TIMEOUT_MS);
    } finally {
      fs.rmSync(gifPath, { force: true });
    }

    return { type: "gif", filePath: mp4Path };
  }

  const jpgPath = `${basePath}.jpg`;

  await sharp(buffer)
    .rotate()
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 92 })
    .toFile(jpgPath);

  return { type: "image", filePath: jpgPath };
}

/**
 * /pinterest: baixa o vídeo do pin ou, se ele for de foto, a imagem original.
 *
 * @param {string} url link validado por parsePinterestUrl
 * @returns {Promise<{type: "video" | "image" | "gif", filePath: string}>}
 */
export async function downloadFromPinterest(url) {
  const site = SOCIAL_SITES.pinterest;
  const pinUrl = url.startsWith("https://pin.it/")
    ? await resolvePinShortLink(url)
    : url;

  let info;

  try {
    // Pin de foto não tem "formato de vídeo"; sem essa opção o yt-dlp para
    // com erro em vez de devolver os dados (e a imagem) do pin.
    const output = await runYtDlp([
      ...buildSocialAuthArgs(site),
      "--ignore-no-formats-error",
      "--force-ipv4",
      "--no-warnings",
      "--dump-single-json",
      pinUrl,
    ]);

    info = JSON.parse(output);
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error("Não consegui ler esse pin do Pinterest.");
    }

    throw socialError(site, error.details || "") ||
      new Error("Não consegui baixar esse pin do Pinterest.");
  }

  if (info?.formats?.length) {
    return {
      type: "video",
      filePath: await downloadSocialVideo("pinterest", pinUrl),
    };
  }

  const imageUrl = pickPinImage(info);

  if (!imageUrl) {
    throw new WarningError("Não achei foto nem vídeo nesse pin.");
  }

  return downloadPinImage(imageUrl);
}
