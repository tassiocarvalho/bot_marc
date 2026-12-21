/**
 * /escudo — compra/renova um escudo que deixa imune a roubo por um tempo.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import {
  SHIELD_COST,
  SHIELD_HOURS,
  buyShield,
  formatDuration,
  getAccount,
} from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");

export default {
  name: "escudo",
  description: `Fica imune a roubo por ${SHIELD_HOURS}h (custa ${SHIELD_COST} gold).`,
  commands: ["escudo", "shield", "protecao", "proteção"],
  usage: `${PREFIX}escudo`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("O escudo só funciona em grupos!");
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    const result = buyShield(remoteJid, player);

    if (result.error === "NO_GOLD") {
      throw new WarningError(
        `🛡️ O escudo custa *${fmt(result.need)} gold* e você só tem *${fmt(result.have)}*.\nJunte mais com *${prefix}diario*, *${prefix}peixe* e *${prefix}pet*.`,
      );
    }

    if (result.error === "MAXED") {
      const account = getAccount(remoteJid, player);

      throw new WarningError(
        `🛡️ Seu escudo já está no máximo! Ainda dura ${formatDuration(account.shieldUntil - Date.now())}.`,
      );
    }

    return sendReply(
      `🛡️ *ESCUDO ATIVADO!* 🛡️
@${onlyNumbers(player)} gastou *${fmt(result.cost)} gold* e agora está imune a roubo por *${formatDuration(result.until - Date.now())}*.

💰 Saldo: *${fmt(result.total)} gold*`,
      [player],
    );
  },
};
