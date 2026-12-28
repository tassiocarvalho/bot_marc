/**
 * Leitura do pedido "frase/música" do /statusgrupo (parte pura, sem ffmpeg nem
 * download — fica separada para dar pra testar sem as libs pesadas).
 *
 * @author bot_marc
 */
import { WarningError } from "../errors/index.js";

/** Tamanho do clipe da música no status (segundos). */
export const STATUS_MUSIC_CLIP_SECONDS = 30;

// hh:mm:ss ou mm:ss no fim do texto, com intervalo opcional (0:10-0:40).
const TIME = "(?:\\d{1,2}:)?\\d{1,3}:[0-5]\\d";
const TIME_AT_THE_END = new RegExp(
  `(?:^|[\\s|,])(${TIME})(?:\\s*(?:-|–|a|até|ate)\\s*(${TIME}))?\\s*$`,
  "i",
);

/** "1:05" → 65, "1:00:05" → 3605 */
const toSeconds = (time) =>
  time.split(":").reduce((total, part) => total * 60 + Number(part), 0);

/**
 * Separa a frase (legenda) da música: tudo antes da primeira "/" é a frase,
 * o resto é o pedido da música. Sem "/", não há música.
 *
 * @param {string} text
 * @returns {{phrase: string, music: string|null}}
 */
export function splitPhraseAndMusic(text) {
  const value = String(text || "");
  const slash = value.indexOf("/");

  if (slash === -1) {
    return { phrase: value.trim(), music: null };
  }

  const music = value.slice(slash + 1).trim();

  return { phrase: value.slice(0, slash).trim(), music: music || null };
}

/**
 * Lê o pedido da música: nome e, opcionalmente, o tempo. Aceita parênteses
 * ("billie jean (0:10)") e intervalo ("0:10-0:40"). Duração limitada ao clipe.
 *
 * @param {string} text
 * @returns {{query: string, start: number, duration: number}}
 */
export function parseMusicRequest(text) {
  const cleaned = String(text || "")
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const match = cleaned.match(TIME_AT_THE_END);
  const query = (match ? cleaned.slice(0, match.index) : cleaned)
    .replace(/[\s|,]+$/, "")
    .trim();

  if (!query) {
    throw new WarningError(
      "Faltou o nome da música depois da /! Exemplo: frase/billie jean 0:10",
    );
  }

  const start = match ? toSeconds(match[1]) : 0;
  const end = match?.[2] ? toSeconds(match[2]) : null;

  if (end !== null && end <= start) {
    throw new WarningError(
      "O fim do trecho precisa ser depois do começo! Exemplo: frase/música 0:10-0:40",
    );
  }

  const duration =
    end === null
      ? STATUS_MUSIC_CLIP_SECONDS
      : Math.min(end - start, STATUS_MUSIC_CLIP_SECONDS);

  return { query, start, duration };
}
