/**
 * Partida salva dos jogos do balão (/2048 e /campominado).
 *
 * O cartão roda isolado (sem rede nem armazenamento), então o jogo gera um
 * código, a pessoa manda no chat e o próximo pedido dela já abre com a partida.
 *
 * Cada cartão leva a chave de quem pediu (o dono) e o código é assinado com ela:
 * - a partida salva que veio no cartão só o dono pode salvar de novo;
 * - jogo começado do zero (marca "-nXXX") vale para qualquer um que jogou no
 *   cartão, porque no grupo todos recebem o mesmo, e fica de quem enviar
 *   primeiro: copiar um código já enviado é recusado.
 * A conta roda no celular do jogador, então ele ainda pode forjar pontos para
 * SI MESMO: não valer gold por esses recordes.
 *
 * @author bot_marc
 */
import { InvalidParameterError } from "../errors/index.js";
import {
  claimGameCode,
  getGamePlayer,
  readGamePlayers,
  saveGamePlayer,
} from "../utils/database.js";
import { errorLog } from "../utils/logger.js";
import { getSenderPlayerId } from "../utils/playerId.js";
import { readHtmlGame, sendHtmlCard } from "./htmlCard.js";

const MAX_OWNER_LENGTH = 20;
const LEVELS = ["Fácil", "Médio", "Difícil"];
const MINES = [10, 13, 16];
const CELLS = 72;

const from36 = (text) => parseInt(text, 36);

/**
 * parse: partes do código → partida, ou null se for impossível.
 * merge: junta com a anterior para o recorde nunca piorar.
 */
const GAMES = {
  // 16 casas (expoente em base 36) - pontos - recorde
  2048: {
    command: "2048",
    pattern: /^([0-9a-h]{16})-([0-9a-z]{1,5})-([0-9a-z]{1,5})$/,
    parse: ([cells, score36, best36]) => {
      const powers = [...cells].map(from36);
      const score = from36(score36);
      const best = from36(best36);
      // Nenhuma partida real passa deste total com estas peças.
      const limit = powers.reduce((sum, p) => sum + (p > 1 ? (p - 1) * 2 ** p : 0), 0);
      if (!powers.some(Boolean) || score > limit || best < score) return null;
      return { g: powers.map((p) => (p ? 2 ** p : 0)), score, best };
    },
    merge: (save, old) => ({ ...save, best: Math.max(save.best, old?.best ?? 0) }),
    summary: ({ score, best }) => `Pontos: ${score}\nRecorde: ${best}`,
  },
  // nível + tabuleiro (2 casas por letra; vazio = sem partida em andamento)
  // - segundos - melhor tempo de cada nível (0 = nenhum)
  "campo-minado": {
    command: "campominado",
    pattern: /^([0-2])([0-9a-o]{36})?-([0-9a-z]{1,4})-([0-9a-z]{1,4})-([0-9a-z]{1,4})-([0-9a-z]{1,4})$/,
    parse: ([level36, board, seconds36, ...best36]) => {
      const level = Number(level36);
      const save = { level, board: null, seconds: 0, best: best36.map(from36) };
      if (!board) return save;

      // 0 fechada, 1 fechada com mina, 2 aberta, 3 bandeira, 4 bandeira em mina
      const cells = [...board].flatMap((c) => [Math.floor(from36(c) / 5), from36(c) % 5]);
      const count = (...kinds) => cells.filter((cell) => kinds.includes(cell)).length;
      const opened = count(2);
      if (count(1, 4) !== MINES[level] || !opened || opened >= CELLS - MINES[level]) return null;
      return { ...save, board: cells.join(""), seconds: from36(seconds36) };
    },
    merge: (save, old) => ({
      ...save,
      best: save.best.map((time, i) => Math.min(...[time, old?.best[i]].filter(Boolean), Infinity)).map(
        (time) => (time === Infinity ? 0 : time),
      ),
    }),
    summary: ({ level, board, seconds, best }) =>
      [
        board ? `Nível: ${LEVELS[level]}\nTempo: ${seconds}s` : "Sem partida em andamento",
        ...best.map((time, i) => time && `Melhor no ${LEVELS[i]}: ${time}s`).filter(Boolean),
      ].join("\n"),
  },
};

/** Mesma conta de saveCode() nos jogos em assets/games. */
export function sign(key, body) {
  let n = 0x811c9dc5;
  for (const char of key + body) n = Math.imul(n ^ char.charCodeAt(0), 0x01000193);
  return ((n >>> 0) % 36 ** 5).toString(36).padStart(5, "0");
}

/** Lê o código enviado por uma pessoa: { save } ou { error: "invalid" | "other" }. */
function readCode(game, playerId, code) {
  const [, body, fresh, signature] =
    /^(.+?)(-n[0-9a-z]{3})?-([0-9a-z]{5})$/.exec(code.replace(/\s/g, "").toLowerCase()) ?? [];
  const match = body && GAMES[game].pattern.exec(body);
  if (!match) return { error: "invalid" };

  const signed = body + (fresh ?? "");
  const [ownerId, owner] =
    Object.entries(readGamePlayers(game)).find(
      ([, { key }]) => sign(key, signed) === signature,
    ) ?? [];
  const save = owner && GAMES[game].parse(match.slice(1));
  if (!save) return { error: "invalid" };

  const allowed = fresh
    ? claimGameCode(game, ownerId, signature, playerId)
    : ownerId === playerId;
  return allowed ? { save } : { error: "other" };
}

/** Envia o jogo de uma pessoa, já com a partida salva dela (se houver). */
async function sendGame({ socket, remoteJid, game, playerId, command, name }) {
  const { key, save } = getGamePlayer(game, playerId);
  const data = JSON.stringify({
    saved: save,
    command,
    key,
    owner: [...(name || "").trim()].slice(0, MAX_OWNER_LENGTH).join(""),
  }).replaceAll("<", "\\u003c"); // o nome é livre: não pode fechar o <script>

  const html = (await readHtmlGame(game)).replace(
    /const BOT = .*;/,
    () => `const BOT = ${data};`,
  );
  await sendHtmlCard(socket, remoteJid, html);
}

/**
 * Comando de um jogo com partida salva: sem código abre o jogo, com código guarda.
 *
 * @param {string} game nome do arquivo em assets/games
 * @param {string} code o que veio depois do comando
 * @param {CommandHandleProps} props
 */
export async function handleHtmlGame(game, code, props) {
  const { socket, remoteJid, webMessage, prefix, isGroup, userLid } = props;
  const command = `${prefix}${GAMES[game].command}`;
  // No privado não há participante: o próprio chat identifica a pessoa.
  const playerId = (await getSenderPlayerId(socket, webMessage)) ?? remoteJid;

  if (!code.trim()) {
    await sendGame({ socket, remoteJid, game, playerId, command, name: webMessage.pushName });
    return;
  }

  const { save, error } = readCode(game, playerId, code);
  if (error === "invalid") {
    throw new InvalidParameterError(
      "Esse código não está certo. Toque em *Salvar partida* no jogo e cole o código inteiro.",
    );
  }

  const saved =
    save &&
    saveGamePlayer(game, playerId, GAMES[game].merge(save, getGamePlayer(game, playerId).save));

  // No grupo o código some do chat (se o bot for admin) e a resposta vai
  // solta, com menção: citar a mensagem mostraria o código de novo.
  let mention = "";
  if (isGroup) {
    mention = `@${userLid.split("@")[0]} `;
    if (props.reactionState) props.reactionState.reacted = true; // sem ✅ em mensagem apagada
    await props.deleteMessage(webMessage.key).catch((err) =>
      errorLog(`${command}: não consegui apagar o código: ${err.message}`),
    );
  }

  await props.sendText(
    saved
      ? `${mention}*partida salva!*\n${GAMES[game].summary(saved)}\n\nMande ${command} para continuar de onde parou.`
      : `${mention}esse código é da partida de outra pessoa. Mande ${command} para jogar e salvar a sua.`,
    isGroup ? [userLid] : undefined,
  );
}
