/**
 * /diario — presente diário de gold (caixa surpresa, 1x por dia).
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import { claimDailyGift } from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");

export default {
  name: "diario",
  description: "Pegue seu presente diário de gold (uma vez por dia).",
  commands: ["diario", "diário", "presente", "daily"],
  usage: `${PREFIX}diario`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("O presente diário só funciona em grupos!");
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    const result = claimDailyGift(remoteJid, player);

    if (result.error === "ALREADY") {
      throw new WarningError(
        `🎁 Você já abriu o presente de hoje! Volte amanhã. 📅`,
      );
    }

    const header = result.jackpot
      ? `🎰 *JACKPOT!* Que sorte absurda! 🤑`
      : `🎁 *PRESENTE DIÁRIO* 🎁`;

    return sendReply(
      `${header}
@${onlyNumbers(player)} abriu a caixa e achou *${fmt(result.earned)} gold*! 🪙

💰 Agora você tem *${fmt(result.total)} gold*.
Volte amanhã pra abrir outra! Veja o rank em *${prefix}rankgold*`,
      [player],
    );
  },
};
