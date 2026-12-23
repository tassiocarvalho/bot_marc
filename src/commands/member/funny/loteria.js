/**
 * /loteria — loteria diária do grupo, bancada pelo Banco Central.
 *
 *   /loteria                 mostra o banco acumulado e como jogar
 *   /loteria 1 3 5 7 8 10    registra seu bilhete do dia (6 números de 1 a 10)
 *
 * 1 jogada por dia. O sorteio sai no FECHAMENTO do dia — quando alguém abre a
 * loteria depois da virada. Ganhadores do mesmo nº de acertos dividem o prêmio.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import {
  BANCO_FLOOR,
  LOTTERY_PICKS,
  LOTTERY_POOL,
  enterLottery,
  lotteryStatus,
} from "../../../services/banco.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");
const nums = (list) => list.join(" · ");

/** Monta o anúncio do sorteio fechado e junta os LIDs a mencionar. */
function formatResult(result) {
  if (!result) return { text: "", mentions: [] };

  const header =
    `🎰 *LOTERIA — resultado do dia ${result.day}* 🎰\n` +
    `🔢 Números sorteados: *${nums(result.numbers)}*\n` +
    `🎟️ ${result.totalTickets} bilhete(s) na rodada`;

  if (!result.winners.length) {
    return {
      text: `${header}\n\n😴 Ninguém acertou 4+ números. O banco *acumulou*! 🏦\n🏦 Banco agora: *${fmt(result.bankAfter)}* gold`,
      mentions: [],
    };
  }

  const lines = result.winners.map(
    (w) => `🏆 @${onlyNumbers(w.player)} — *${w.hits} acertos* · +*${fmt(w.prize)}* gold`,
  );

  return {
    text:
      `${header}\n\n${lines.join("\n")}\n\n` +
      `💸 Pago: *${fmt(result.totalPaid)}* gold · 🏦 Banco agora: *${fmt(result.bankAfter)}*`,
    mentions: result.winners.map((w) => w.player),
  };
}

function helpBlock(status, prefix) {
  const youLine = status.played
    ? `✅ Você já jogou hoje: *${nums(status.yourPicks)}*`
    : `🎟️ Você ainda não jogou hoje.`;

  return [
    `🏦 *BANCO CENTRAL & LOTERIA* 🎰`,
    `💰 Acumulado no banco: *${fmt(status.balance)}* gold`,
    youLine,
    `📊 ${status.ticketCount} bilhete(s) na rodada de hoje.`,
    ``,
    `*Como jogar* — escolha ${LOTTERY_PICKS} números de 1 a ${LOTTERY_POOL}:`,
    `▢ ${prefix}loteria 1 3 5 7 8 10`,
    `🏆 ${LOTTERY_PICKS} acertos = leva *TUDO* · 5 = *30%* · 4 = *10%* · menos = nada`,
    `👥 Empatou? Quem acerta o mesmo tanto *divide* o prêmio.`,
    `🗓️ 1 jogada por dia. O sorteio sai no fechamento do dia (piso do banco: ${fmt(BANCO_FLOOR)}).`,
  ].join("\n");
}

export default {
  name: "loteria",
  description: "Loteria diária do grupo, bancada pelo Banco Central (dinheiro perdido no trade/cassino).",
  commands: ["loteria", "loto", "megasena", "sorteio"],
  usage: `${PREFIX}loteria 1 3 5 7 8 10`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ fullArgs, isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("A loteria só funciona em grupos!");
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    const words = (fullArgs || "").trim().split(/\s+/).filter(Boolean);
    const isHelp = !words.length || ["ajuda", "help", "banco"].includes(words[0].toLowerCase());

    // Sem números: mostra o banco e como jogar (e fecha a rodada vencida).
    if (isHelp) {
      const status = lotteryStatus(remoteJid, player);
      const { text, mentions } = formatResult(status.resolved);
      const body = `${text ? `${text}\n\n` : ""}${helpBlock(status, prefix)}`;
      return sendReply(body, mentions);
    }

    const result = enterLottery(remoteJid, player, words);
    const resolvedBlock = formatResult(result.resolved);
    const prefixText = resolvedBlock.text ? `${resolvedBlock.text}\n\n` : "";

    switch (result.outcome) {
      case "BAD_PICKS":
        throw new WarningError(
          `🎰 Escolha *${LOTTERY_PICKS} números diferentes de 1 a ${LOTTERY_POOL}*.\n` +
            `Ex.: *${prefix}loteria 1 3 5 7 8 10*`,
        );

      case "ALREADY":
        return sendReply(
          `${prefixText}📌 Você já jogou hoje! Seus números: *${nums(result.yourPicks)}*.\n` +
            `🏦 Banco central: *${fmt(result.balance)}* gold\n` +
            `🗓️ Volte amanhã pro próximo sorteio.`,
          resolvedBlock.mentions,
        );

      case "ENTERED":
        return sendReply(
          `${prefixText}🎟️ *BILHETE REGISTRADO!* 🍀\n` +
            `Seus números de hoje: *${nums(result.picks)}*\n` +
            `🏦 Banco central: *${fmt(result.balance)}* gold\n` +
            `📊 ${result.ticketCount} bilhete(s) na rodada de hoje.\n` +
            `🗓️ O sorteio sai no fechamento do dia. Boa sorte!`,
          resolvedBlock.mentions,
        );

      default:
        return;
    }
  },
};
