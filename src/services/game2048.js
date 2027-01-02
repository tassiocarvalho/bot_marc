/**
 * Partida salva do /2048.
 *
 * O cartão roda isolado (sem rede nem armazenamento), então o jogo gera um
 * código, a pessoa manda no chat e o próximo /2048 dela já abre com a partida.
 *
 * Cada cartão leva a chave de quem pediu e o código é assinado com ela: copiar
 * o código de outra pessoa, ou salvar jogando no cartão dela, é recusado.
 * A conta roda no celular do jogador, então ele ainda pode forjar pontos para
 * SI MESMO: não valer gold por esse recorde.
 *
 * @author bot_marc
 */
import { get2048Player, read2048Players } from "../utils/database.js";
import { readHtmlGame, sendHtmlCard } from "./htmlCard.js";

const MAX_OWNER_LENGTH = 20;

/** Mesma conta de saveCode() em assets/games/2048.html. */
export function sign(key, body) {
  let n = 0x811c9dc5;
  for (const char of key + body) n = Math.imul(n ^ char.charCodeAt(0), 0x01000193);
  return ((n >>> 0) % 36 ** 5).toString(36).padStart(5, "0");
}

/**
 * Lê o código enviado por uma pessoa: 16 casas (expoente em base 36) - pontos
 * - recorde - assinatura.
 * @returns {{ save?: {g: number[], score: number, best: number}, error?: "invalid" | "other" }}
 */
export function read2048Code(playerId, code) {
  const match =
    /^(([0-9a-h]{16})-([0-9a-z]{1,5})-([0-9a-z]{1,5}))-([0-9a-z]{5})$/.exec(
      code.replace(/\s/g, "").toLowerCase(),
    );
  if (!match) return { error: "invalid" };

  const [, body, cells, score36, best36, signature] = match;
  const players = read2048Players();

  if (!players[playerId] || sign(players[playerId].key, body) !== signature) {
    const isFromOther = Object.values(players).some(
      ({ key }) => sign(key, body) === signature,
    );
    return { error: isFromOther ? "other" : "invalid" };
  }

  const powers = [...cells].map((cell) => parseInt(cell, 36));
  const score = parseInt(score36, 36);
  const best = parseInt(best36, 36);
  // Nenhuma partida real passa deste total com estas peças.
  const limit = powers.reduce((sum, p) => sum + (p > 1 ? (p - 1) * 2 ** p : 0), 0);
  if (!powers.some(Boolean) || score > limit || best < score) {
    return { error: "invalid" };
  }

  return { save: { g: powers.map((p) => (p ? 2 ** p : 0)), score, best } };
}

/** Envia o jogo de uma pessoa, já com a partida salva dela (se houver). */
export async function send2048({ socket, remoteJid, playerId, prefix, name }) {
  const { key, save } = get2048Player(playerId);
  const data = JSON.stringify({
    saved: save,
    command: `${prefix}2048`,
    key,
    owner: [...(name || "").trim()].slice(0, MAX_OWNER_LENGTH).join(""),
  }).replaceAll("<", "\\u003c"); // o nome é livre: não pode fechar o <script>

  const html = (await readHtmlGame("2048")).replace(
    /const BOT = .*;/,
    () => `const BOT = ${data};`,
  );
  await sendHtmlCard(socket, remoteJid, html);
}
