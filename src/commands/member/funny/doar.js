/**
 * /doar @fulano <quantia> — transfere gold para outra pessoa.
 * Só pode doar quem tem acima de DONATE_MIN_BALANCE gold.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import { DONATE_MIN_BALANCE, donateGold } from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId, getTargetPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");

export default {
  name: "doar",
  description: `Doa gold para alguém (só quem tem acima de ${DONATE_MIN_BALANCE} gold).`,
  commands: ["doar", "dar", "transferir", "pix"],
  usage: `${PREFIX}doar @fulano 50`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ fullArgs, isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("A doação de gold só funciona em grupos!");
    }

    const from = await getSenderPlayerId(socket, webMessage);
    if (!from) return;

    // O args padrão só separa por / | \, então separo por espaço aqui pra achar
    // a menção e a quantia (ex.: "@fulano 50").
    const words = (fullArgs || "").trim().split(/\s+/).filter(Boolean);
    const target = await getTargetPlayerId(socket, webMessage, words[0]);

    if (!target) {
      throw new WarningError(
        `🎁 Marque quem vai receber! Ex.: *${prefix}doar @fulano 50* (ou responda a mensagem da pessoa com *${prefix}doar 50*).`,
      );
    }

    // A quantia é o primeiro número puro entre os argumentos.
    const amountArg = words.find((word) => /^\d+$/.test(word));

    if (!amountArg) {
      throw new WarningError(
        `💰 Diga quanto doar! Ex.: *${prefix}doar @fulano 50*`,
      );
    }

    const result = donateGold(remoteJid, from, target, amountArg);

    switch (result.outcome) {
      case "SELF":
        throw new WarningError("🤨 Você não pode doar pra si mesmo!");

      case "BAD_AMOUNT":
        throw new WarningError("💰 Diga uma quantia válida (ex.: 50).");

      case "TOO_LOW":
        throw new WarningError(
          `🔒 Só pode doar quem tem *acima de ${fmt(DONATE_MIN_BALANCE)} gold*. Você tem *${fmt(result.have)}*.`,
        );

      case "NO_GOLD":
        throw new WarningError(
          `💸 Você não tem tudo isso! Seu saldo é *${fmt(result.have)} gold*.`,
        );

      case "OK":
        return sendReply(
          `🎁 *DOAÇÃO!* 🎁
@${onlyNumbers(from)} doou *${fmt(result.amount)} gold* para @${onlyNumbers(target)}! 🤝

💰 @${onlyNumbers(from)}: *${fmt(result.fromTotal)}* · @${onlyNumbers(target)}: *${fmt(result.toTotal)}*`,
          [from, target],
        );

      default:
        return;
    }
  },
};
