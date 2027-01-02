/**
 * Funções úteis para trabalhar
 * com dados.
 *
 * @author bot_marc
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PREFIX, SPIDER_API_TOKEN } from "../config.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const databasePath = path.resolve(__dirname, "..", "..", "database");

const AFK_GROUPS_FILE = "afk-groups";
const ANTI_LINK_GROUPS_FILE = "anti-link-groups";
const AUTO_RESPONDER_FILE = "auto-responder";
const AUTO_RESPONDER_GROUPS_FILE = "auto-responder-groups";
const AUTO_STICKER_GROUPS_FILE = "auto-sticker-groups";
const CONFIG_FILE = "config";
const EXIT_GROUPS_FILE = "exit-groups";
const GROUP_RESTRICTIONS_FILE = "group-restrictions";
const INACTIVE_GROUPS_FILE = "inactive-groups";
const MUTE_FILE = "muted";
const ONLY_ADMINS_FILE = "only-admins";
const PREFIX_GROUPS_FILE = "prefix-groups";
const RESTRICTED_MESSAGES_FILE = "restricted-messages";
const WELCOME_GROUPS_FILE = "welcome-groups";
const RPG_GROUPS_FILE = "rpg-groups";
const TIC_TAC_TOE_FILE = "tic-tac-toe-ranking";
const RPS_FILE = "rps-ranking";
const CHECKERS_FILE = "checkers-ranking";
const HANGMAN_FILE = "hangman-ranking";
const FISHING_FILE = "fishing-ranking";
const MESSAGE_RANKING_FILE = "message-ranking";
const DOWNLOAD_QUEUE_FILE = "download-queue";

function createIfNotExists(fullPath, formatIfNotExists = []) {
  if (!fs.existsSync(fullPath)) {
    fs.writeFileSync(fullPath, JSON.stringify(formatIfNotExists));
  }
}

function readJSON(jsonFile, formatIfNotExists = []) {
  const fullPath = path.resolve(databasePath, `${jsonFile}.json`);

  createIfNotExists(fullPath, formatIfNotExists);

  return JSON.parse(fs.readFileSync(fullPath, "utf8"));
}

function writeJSON(jsonFile, data, formatIfNotExists = []) {
  const fullPath = path.resolve(databasePath, `${jsonFile}.json`);

  createIfNotExists(fullPath, formatIfNotExists);

  fs.writeFileSync(fullPath, JSON.stringify(data, null, 2), "utf8");
}

export function setAfkMember(groupId, memberId, reason) {
  const afkGroups = readJSON(AFK_GROUPS_FILE, {});

  if (!afkGroups[groupId]) {
    afkGroups[groupId] = {};
  }

  afkGroups[groupId][memberId] = reason.trim();

  writeJSON(AFK_GROUPS_FILE, afkGroups, {});
}

export function getAfkReason(groupId, memberId) {
  const afkGroups = readJSON(AFK_GROUPS_FILE, {});

  return afkGroups[groupId]?.[memberId] || null;
}

export function listAfkMembers(groupId) {
  const afkGroups = readJSON(AFK_GROUPS_FILE, {});

  return { ...(afkGroups[groupId] || {}) };
}

export function removeAfkMember(groupId, memberId) {
  const afkGroups = readJSON(AFK_GROUPS_FILE, {});

  if (!afkGroups[groupId]?.[memberId]) {
    return false;
  }

  delete afkGroups[groupId][memberId];

  if (!Object.keys(afkGroups[groupId]).length) {
    delete afkGroups[groupId];
  }

  writeJSON(AFK_GROUPS_FILE, afkGroups, {});

  return true;
}

export function activateExitGroup(groupId) {
  const filename = EXIT_GROUPS_FILE;

  const exitGroups = readJSON(filename);

  if (!exitGroups.includes(groupId)) {
    exitGroups.push(groupId);
  }

  writeJSON(filename, exitGroups);
}

export function deactivateExitGroup(groupId) {
  const filename = EXIT_GROUPS_FILE;

  const exitGroups = readJSON(filename);

  const index = exitGroups.indexOf(groupId);

  if (index === -1) {
    return;
  }

  exitGroups.splice(index, 1);

  writeJSON(filename, exitGroups);
}

export function isActiveExitGroup(groupId) {
  const filename = EXIT_GROUPS_FILE;

  const exitGroups = readJSON(filename);

  return exitGroups.includes(groupId);
}

export function activateWelcomeGroup(groupId) {
  const filename = WELCOME_GROUPS_FILE;

  const welcomeGroups = readJSON(filename);

  if (!welcomeGroups.includes(groupId)) {
    welcomeGroups.push(groupId);
  }

  writeJSON(filename, welcomeGroups);
}

export function deactivateWelcomeGroup(groupId) {
  const filename = WELCOME_GROUPS_FILE;

  const welcomeGroups = readJSON(filename);

  const index = welcomeGroups.indexOf(groupId);

  if (index === -1) {
    return;
  }

  welcomeGroups.splice(index, 1);

  writeJSON(filename, welcomeGroups);
}

export function isActiveWelcomeGroup(groupId) {
  const filename = WELCOME_GROUPS_FILE;

  const welcomeGroups = readJSON(filename);

  return welcomeGroups.includes(groupId);
}

export function activateGroup(groupId) {
  const filename = INACTIVE_GROUPS_FILE;

  const inactiveGroups = readJSON(filename);

  const index = inactiveGroups.indexOf(groupId);

  if (index === -1) {
    return;
  }

  inactiveGroups.splice(index, 1);

  writeJSON(filename, inactiveGroups);
}

export function deactivateGroup(groupId) {
  const filename = INACTIVE_GROUPS_FILE;

  const inactiveGroups = readJSON(filename);

  if (!inactiveGroups.includes(groupId)) {
    inactiveGroups.push(groupId);
  }

  writeJSON(filename, inactiveGroups);
}

export function isActiveGroup(groupId) {
  const filename = INACTIVE_GROUPS_FILE;

  const inactiveGroups = readJSON(filename);

  return !inactiveGroups.includes(groupId);
}

export function getAutoResponderResponse(match) {
  const filename = AUTO_RESPONDER_FILE;

  const responses = readJSON(filename);

  const matchUpperCase = match.toLocaleUpperCase();

  const data = responses.find(
    (response) => response.match.toLocaleUpperCase() === matchUpperCase
  );

  if (!data) {
    return null;
  }

  return data.answer;
}

export function activateAutoResponderGroup(groupId) {
  const filename = AUTO_RESPONDER_GROUPS_FILE;

  const autoResponderGroups = readJSON(filename);

  if (!autoResponderGroups.includes(groupId)) {
    autoResponderGroups.push(groupId);
  }

  writeJSON(filename, autoResponderGroups);
}

export function deactivateAutoResponderGroup(groupId) {
  const filename = AUTO_RESPONDER_GROUPS_FILE;

  const autoResponderGroups = readJSON(filename);

  const index = autoResponderGroups.indexOf(groupId);

  if (index === -1) {
    return;
  }

  autoResponderGroups.splice(index, 1);

  writeJSON(filename, autoResponderGroups);
}

export function isActiveAutoResponderGroup(groupId) {
  const filename = AUTO_RESPONDER_GROUPS_FILE;

  const autoResponderGroups = readJSON(filename);

  return autoResponderGroups.includes(groupId);
}

export function activateAntiLinkGroup(groupId) {
  const filename = ANTI_LINK_GROUPS_FILE;

  const antiLinkGroups = readJSON(filename);

  if (!antiLinkGroups.includes(groupId)) {
    antiLinkGroups.push(groupId);
  }

  writeJSON(filename, antiLinkGroups);
}

export function deactivateAntiLinkGroup(groupId) {
  const filename = ANTI_LINK_GROUPS_FILE;

  const antiLinkGroups = readJSON(filename);

  const index = antiLinkGroups.indexOf(groupId);

  if (index === -1) {
    return;
  }

  antiLinkGroups.splice(index, 1);

  writeJSON(filename, antiLinkGroups);
}

export function isActiveAntiLinkGroup(groupId) {
  const filename = ANTI_LINK_GROUPS_FILE;

  const antiLinkGroups = readJSON(filename);

  return antiLinkGroups.includes(groupId);
}

export function activateAutoStickerGroup(groupId) {
  const filename = AUTO_STICKER_GROUPS_FILE;

  const autoStickerGroups = readJSON(filename);

  if (!autoStickerGroups.includes(groupId)) {
    autoStickerGroups.push(groupId);
  }

  writeJSON(filename, autoStickerGroups);
}

export function deactivateAutoStickerGroup(groupId) {
  const filename = AUTO_STICKER_GROUPS_FILE;

  const autoStickerGroups = readJSON(filename);

  const index = autoStickerGroups.indexOf(groupId);

  if (index === -1) {
    return;
  }

  autoStickerGroups.splice(index, 1);

  writeJSON(filename, autoStickerGroups);
}

export function isActiveAutoStickerGroup(groupId) {
  const filename = AUTO_STICKER_GROUPS_FILE;

  const autoStickerGroups = readJSON(filename);

  return autoStickerGroups.includes(groupId);
}

/** RPG ligado no grupo? Desligado por padrão; ligar/desligar nunca apaga dados. */
export function activateRpgGroup(groupId) {
  const rpgGroups = readJSON(RPG_GROUPS_FILE);

  if (!rpgGroups.includes(groupId)) {
    rpgGroups.push(groupId);
  }

  writeJSON(RPG_GROUPS_FILE, rpgGroups);
}

export function deactivateRpgGroup(groupId) {
  const rpgGroups = readJSON(RPG_GROUPS_FILE);

  const index = rpgGroups.indexOf(groupId);

  if (index === -1) {
    return;
  }

  rpgGroups.splice(index, 1);

  writeJSON(RPG_GROUPS_FILE, rpgGroups);
}

export function isActiveRpgGroup(groupId) {
  return readJSON(RPG_GROUPS_FILE).includes(groupId);
}

export function muteMember(groupId, memberId) {
  const filename = MUTE_FILE;

  const mutedMembers = readJSON(filename, JSON.stringify({}));

  if (!mutedMembers[groupId]) {
    mutedMembers[groupId] = [];
  }

  if (!mutedMembers[groupId]?.includes(memberId)) {
    mutedMembers[groupId].push(memberId);
  }

  writeJSON(filename, mutedMembers);
}

export function unmuteMember(groupId, memberId) {
  const filename = MUTE_FILE;

  const mutedMembers = readJSON(filename, JSON.stringify({}));

  if (!mutedMembers[groupId]) {
    return;
  }

  const index = mutedMembers[groupId].indexOf(memberId);

  if (index !== -1) {
    mutedMembers[groupId].splice(index, 1);
  }

  writeJSON(filename, mutedMembers);
}

export function checkIfMemberIsMuted(groupId, memberId) {
  const filename = MUTE_FILE;

  const mutedMembers = readJSON(filename, JSON.stringify({}));

  if (!mutedMembers[groupId]) {
    return false;
  }

  return mutedMembers[groupId]?.includes(memberId);
}

export function activateOnlyAdmins(groupId) {
  const filename = ONLY_ADMINS_FILE;

  const onlyAdminsGroups = readJSON(filename, []);

  if (!onlyAdminsGroups.includes(groupId)) {
    onlyAdminsGroups.push(groupId);
  }

  writeJSON(filename, onlyAdminsGroups);
}

export function deactivateOnlyAdmins(groupId) {
  const filename = ONLY_ADMINS_FILE;

  const onlyAdminsGroups = readJSON(filename, []);

  const index = onlyAdminsGroups.indexOf(groupId);
  if (index === -1) {
    return;
  }

  onlyAdminsGroups.splice(index, 1);

  writeJSON(filename, onlyAdminsGroups);
}

export function isActiveOnlyAdmins(groupId) {
  const filename = ONLY_ADMINS_FILE;

  const onlyAdminsGroups = readJSON(filename, []);

  return onlyAdminsGroups.includes(groupId);
}

export function readGroupRestrictions() {
  return readJSON(GROUP_RESTRICTIONS_FILE, {});
}

export function saveGroupRestrictions(restrictions) {
  writeJSON(GROUP_RESTRICTIONS_FILE, restrictions, {});
}

export function isActiveGroupRestriction(groupId, restriction) {
  const restrictions = readGroupRestrictions();

  if (!restrictions[groupId]) {
    return false;
  }

  return restrictions[groupId][restriction] === true;
}

export function updateIsActiveGroupRestriction(groupId, restriction, isActive) {
  const restrictions = readGroupRestrictions();

  if (!restrictions[groupId]) {
    restrictions[groupId] = {};
  }

  restrictions[groupId][restriction] = isActive;

  saveGroupRestrictions(restrictions);
}

export function readRestrictedMessageTypes() {
  return readJSON(RESTRICTED_MESSAGES_FILE, {
    sticker: "stickerMessage",
    video: "videoMessage",
    image: "imageMessage",
    audio: "audioMessage",
    product: "productMessage",
    document: "documentMessage",
    event: "eventMessage",
  });
}

export function setPrefix(groupJid, prefix) {
  const filename = PREFIX_GROUPS_FILE;

  const prefixGroups = readJSON(filename, {});

  prefixGroups[groupJid] = prefix;

  writeJSON(filename, prefixGroups, {});
}

export function getPrefix(groupJid) {
  const filename = PREFIX_GROUPS_FILE;

  const prefixGroups = readJSON(filename, {});

  return prefixGroups[groupJid] || PREFIX;
}

export function listAutoResponderItems() {
  const filename = AUTO_RESPONDER_FILE;
  const responses = readJSON(filename, []);

  return responses.map((item, index) => ({
    key: index + 1,
    match: item.match,
    answer: item.answer,
  }));
}

export function addAutoResponderItem(match, answer) {
  const filename = AUTO_RESPONDER_FILE;
  const responses = readJSON(filename, []);

  const matchUpperCase = match.toLocaleUpperCase();

  const existingItem = responses.find(
    (response) => response.match.toLocaleUpperCase() === matchUpperCase
  );

  if (existingItem) {
    return false;
  }

  responses.push({
    match: match.trim(),
    answer: answer.trim(),
  });

  writeJSON(filename, responses, []);

  return true;
}

export function removeAutoResponderItemByKey(key) {
  const filename = AUTO_RESPONDER_FILE;
  const responses = readJSON(filename, []);

  const index = key - 1;

  if (index < 0 || index >= responses.length) {
    return false;
  }

  responses.splice(index, 1);

  writeJSON(filename, responses, []);

  return true;
}

export function setSpiderApiToken(token) {
  const filename = CONFIG_FILE;

  const config = readJSON(filename, {});

  config.spider_api_token = token;

  writeJSON(filename, config, {});
}

export function getSpiderApiToken() {
  const filename = CONFIG_FILE;

  const config = readJSON(filename, {});

  return config.spider_api_token || SPIDER_API_TOKEN;
}

/**
 * Soma um lote de contagens no arquivo do /rank.
 *
 * @param {Record<string, Record<string, Record<string, number>>>} pendingByGroup
 * Formato: { grupo: { membro: { categoria: quantidade } } }
 */
export function addMessageCounts(pendingByGroup) {
  const data = readJSON(MESSAGE_RANKING_FILE, {});

  for (const [groupId, users] of Object.entries(pendingByGroup)) {
    data[groupId] ??= { since: new Date().toISOString(), users: {} };

    const storedUsers = data[groupId].users;

    for (const [userId, counts] of Object.entries(users)) {
      storedUsers[userId] ??= {};

      for (const [category, amount] of Object.entries(counts)) {
        storedUsers[userId][category] =
          (storedUsers[userId][category] || 0) + amount;
      }
    }
  }

  writeJSON(MESSAGE_RANKING_FILE, data, {});
}

export function getDownloadQueue() {
  return readJSON(DOWNLOAD_QUEUE_FILE, []);
}

export function saveDownloadQueue(requests) {
  writeJSON(DOWNLOAD_QUEUE_FILE, requests, []);
}

export function getMessageCounts(groupId) {
  return readJSON(MESSAGE_RANKING_FILE, {})[groupId] || null;
}

export function addTicTacToeResult(groupId, result) {
  addMatchResult(TIC_TAC_TOE_FILE, groupId, result);
}

function addMatchResult(file, groupId, { winner, loser, players }) {
  const ranking = readJSON(file, {});

  if (!ranking[groupId]) {
    ranking[groupId] = {};
  }

  const group = ranking[groupId];

  for (const player of players) {
    if (!group[player]) {
      group[player] = { wins: 0, losses: 0, draws: 0 };
    }
  }

  if (winner && loser) {
    group[winner].wins += 1;
    group[loser].losses += 1;
  } else {
    for (const player of players) {
      group[player].draws += 1;
    }
  }

  writeJSON(file, ranking, {});
}

export function getTicTacToeRanking(groupId) {
  return getRankingFrom(TIC_TAC_TOE_FILE, groupId);
}

function getRankingFrom(file, groupId) {
  const ranking = readJSON(file, {});

  return Object.entries(ranking[groupId] || {})
    .map(([player, stats]) => ({
      player,
      ...stats,
      points: stats.wins * 3 + stats.draws,
    }))
    .sort((a, b) => b.points - a.points || b.wins - a.wins || a.losses - b.losses);
}

export function addRpsResult(groupId, { winner, loser }) {
  addMatchResult(RPS_FILE, groupId, { winner, loser, players: [winner, loser] });
}

export function getRpsRanking(groupId) {
  return getRankingFrom(RPS_FILE, groupId);
}

export function addCheckersResult(groupId, result) {
  addMatchResult(CHECKERS_FILE, groupId, result);
}

export function getCheckersRanking(groupId) {
  return getRankingFrom(CHECKERS_FILE, groupId);
}

export function addHangmanScores(groupId, scores, winner) {
  const ranking = readJSON(HANGMAN_FILE, {});

  if (!ranking[groupId]) {
    ranking[groupId] = {};
  }

  for (const [player, points] of Object.entries(scores)) {
    const stats = ranking[groupId][player] || { points: 0, words: 0, games: 0 };
    stats.points += points;
    stats.games += 1;
    if (player === winner) stats.words += 1;
    ranking[groupId][player] = stats;
  }

  writeJSON(HANGMAN_FILE, ranking, {});
}

export function getHangmanRanking(groupId) {
  const ranking = readJSON(HANGMAN_FILE, {});

  return Object.entries(ranking[groupId] || {})
    .map(([player, stats]) => ({ player, ...stats }))
    .sort((a, b) => b.points - a.points || b.words - a.words);
}

/**
 * Registra uma pescaria (/peixe) no ranking do grupo.
 *
 * - `kg`: peso do que foi pescado (número). `null` = peso incalculável
 *   (mítico), 0 = fracasso (não fisgou nada).
 * - `name`: o que foi fisgado, ou `null`/vazio quando foi fracasso.
 *
 * @param {string} groupId
 * @param {string} player
 * @param {{kg: number | null, name?: string | null}} param2
 */
export function addFishingCatch(groupId, player, { kg, name }) {
  const ranking = readJSON(FISHING_FILE, {});

  if (!ranking[groupId]) {
    ranking[groupId] = {};
  }

  const stats = ranking[groupId][player] || {
    totalKg: 0,
    catches: 0,
    attempts: 0,
    best: null,
  };

  stats.attempts += 1;

  if (name) {
    stats.catches += 1;

    if (typeof kg === "number" && kg > 0) {
      stats.totalKg += kg;

      if (!stats.best || kg > stats.best.kg) {
        stats.best = { kg, name };
      }
    }
  }

  ranking[groupId][player] = stats;

  writeJSON(FISHING_FILE, ranking, {});
}

/**
 * Ranking de pesca do grupo, do maior peso total para o menor.
 *
 * @param {string} groupId
 */
export function getFishingRanking(groupId) {
  const ranking = readJSON(FISHING_FILE, {});

  return Object.entries(ranking[groupId] || {})
    .map(([player, stats]) => ({ player, ...stats }))
    .sort(
      (a, b) =>
        b.totalKg - a.totalKg ||
        b.catches - a.catches ||
        a.attempts - b.attempts,
    );
}

const gameSavesFile = (game) => `${game}-saves`;

/** Partidas salvas de um jogo do balão (valem em todos os grupos): { [pessoa]: { key, save } }. */
export function readGamePlayers(game) {
  return readJSON(gameSavesFile(game), {});
}

/** Registro da pessoa; no primeiro pedido cria a chave que assina os códigos dela. */
export function getGamePlayer(game, playerId) {
  const players = readGamePlayers(game);

  if (!players[playerId]) {
    players[playerId] = { key: randomBytes(8).toString("hex"), save: null };
    writeJSON(gameSavesFile(game), players, {});
  }

  return players[playerId];
}

export function saveGamePlayer(game, playerId, save) {
  const player = getGamePlayer(game, playerId);
  const players = readGamePlayers(game);

  writeJSON(gameSavesFile(game), { ...players, [playerId]: { ...player, save } }, {});

  return save;
}

const MAX_CLAIMED_CODES = 200;

/**
 * Registra quem enviou primeiro um código feito no cartão de alguém.
 * @returns {boolean} false se outra pessoa já tinha enviado o mesmo código
 */
export function claimGameCode(game, ownerId, signature, playerId) {
  const players = readGamePlayers(game);
  const owner = players[ownerId];
  const claimed = owner.claimed ?? [];
  const previous = claimed.find(([code]) => code === signature);

  if (previous) return previous[1] === playerId;

  owner.claimed = [...claimed, [signature, playerId]].slice(-MAX_CLAIMED_CODES);
  writeJSON(gameSavesFile(game), players, {});

  return true;
}
