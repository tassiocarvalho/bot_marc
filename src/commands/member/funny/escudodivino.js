/**
 * /escudodivino — compra o escudo divino: caro, mas INQUEBRÁVEL e IMPENETRÁVEL.
 * Nenhum roubo e nenhuma lança atravessa enquanto estiver ativo.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import {
  DIVINE_SHIELD_COST,
  DIVINE_SHIELD_HOURS,
  buyDivineShield,
  formatDuration,
} from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");

export default {
  name: "escudodivino",
  description: `Escudo DIVINO: ${DIVINE_SHIELD_HOURS}h inquebrável e impenetrável (custa ${DIVINE_SHIELD_COST} gold).`,
  commands: ["escudodivino", "divino", "escudosagrado", "escudosanto"],
  usage: `${PREFIX}escudodivino`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("O escudo divino só funciona em grupos!");
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    const result = buyDivineShield(remoteJid, player);

    if (result.error === "NO_GOLD") {
      throw new WarningError(
        `✨ O escudo divino custa *${fmt(result.need)} gold* e você só tem *${fmt(result.have)}*.\nÉ proteção de rei — junte mais com *${prefix}diario*, *${prefix}peixe* e *${prefix}pet*.`,
      );
    }

    if (result.error === "ACTIVE") {
      throw new WarningError(
        `✨ Você já está sob a bênção divina! Ainda dura ${formatDuration(result.until - Date.now())}. Não dá pra empilhar.`,
      );
    }

    return sendReply(
      `✨🛡️ *ESCUDO DIVINO ATIVADO!* 🛡️✨
@${onlyNumbers(player)} invocou a proteção dos céus por *${fmt(result.cost)} gold*!
🙏 *INQUEBRÁVEL* e *IMPENETRÁVEL* por *${formatDuration(result.until - Date.now())}* — nenhum roubo e nenhuma lança atravessam. Nem na sorte, nem na marra.

💰 Saldo: *${fmt(result.total)} gold*`,
      [player],
    );
  },
};
