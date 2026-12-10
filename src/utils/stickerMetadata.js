/**
 * Assinatura padrão das figurinhas do bot.
 *
 * O WhatsApp mostra dois campos ao tocar na figurinha: o nome do pacote (em
 * cima, em destaque) e o autor (embaixo). A marca + quem pediu vai em cima
 * e o contato para alugar o bot embaixo:
 *
 *   🤖 Tássio BOT • p/ Fulano
 *   📲 Alugar fale: (75) 98325-8635
 *
 * @author bot_marc
 */
import { STICKER_BRAND, STICKER_CONTACT } from "../config.js";
import { getUserName } from "./index.js";

// Nome de perfil muito grande é cortado pelo WhatsApp; corta antes, sem
// quebrar emoji no meio.
const MAX_NAME_LENGTH = 25;

function shortName(name) {
  const chars = [...String(name || "").trim()];

  return chars.length > MAX_NAME_LENGTH
    ? `${chars.slice(0, MAX_NAME_LENGTH - 1).join("")}…`
    : chars.join("");
}

/**
 * @param {object} webMessage mensagem de quem pediu a figurinha
 * @param {string} userLid
 * @returns {{username: string, botName: string}} no formato que os serviços
 * de figurinha esperam (username = nome do pacote, botName = autor)
 */
export function buildStickerMetadata(webMessage, userLid) {
  const name = shortName(getUserName(webMessage, userLid));

  return {
    username: name
      ? `🤖 ${STICKER_BRAND} • p/ ${name}`
      : `🤖 ${STICKER_BRAND}`,
    botName: `📲 ${STICKER_CONTACT}`,
  };
}
