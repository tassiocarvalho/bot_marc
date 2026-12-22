/**
 * /sacar <quantia> | /sacar tudo — tira gold do banco de volta pro saldo livre.
 * Só depois de 1 dia desde a última mexida no investimento. Sacar re-tranca.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import {
  formatDuration,
  withdrawInvestment,
} from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");

export default {
  name: "sacar",
  description: "Saca gold do banco de volta pro saldo (só 1 dia após mexer no investimento).",
  commands: ["sacar", "resgatar", "retirar"],
  usage: `${PREFIX}sacar tudo`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ fullArgs, isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("O investimento só funciona em grupos!");
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    const words = (fullArgs || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    const wantsAll = words.some((word) => word === "tudo" || word === "all");
    const amountArg = words.find((word) => /^\d+$/.test(word));

    if (!wantsAll && !amountArg) {
      throw new WarningError(
        `🏦 Diga quanto sacar! Ex.: *${prefix}sacar 300* ou *${prefix}sacar tudo*.`,
      );
    }

    const result = withdrawInvestment(remoteJid, player, wantsAll ? "tudo" : amountArg);

    if (result.outcome === "EMPTY") {
      throw new WarningError(
        `🏦 Você não tem nada no banco. Invista com *${prefix}investir <quantia>*.`,
      );
    }

    if (result.outcome === "LOCKED") {
      throw new WarningError(
        `🔒 Ainda trancado! Você mexeu no investimento há pouco. Dá pra sacar em *${formatDuration(result.waitMs)}*.`,
      );
    }

    if (result.outcome === "BAD_AMOUNT") {
      throw new WarningError(`🏦 Diga uma quantia válida. Ex.: *${prefix}sacar 300*`);
    }

    return sendReply(
      `🏦 *SAQUE!* 💸
@${onlyNumbers(player)} resgatou *${fmt(result.withdrawn)} gold* do banco.
🔒 Mexeu no banco: novo saque só daqui a *1 dia*.

🏦 Ainda no banco: *${fmt(result.principal)} gold* · 💰 Livre: *${fmt(result.liquid)} gold*`,
      [player],
    );
  },
};
