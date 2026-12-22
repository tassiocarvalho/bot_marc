/**
 * /maisroubo — compra +1 roubo. Vira um crédito que só é usado quando a janela
 * grátis de roubos (3 por janela) estoura.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import { EXTRA_ROB_COST, buyExtraRob } from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");

export default {
  name: "maisroubo",
  description: `Compra +1 roubo por ${EXTRA_ROB_COST} gold (usado quando sua janela de roubos acaba).`,
  commands: ["maisroubo", "comprarroubo", "rouboextra", "roubo+"],
  usage: `${PREFIX}maisroubo`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("Isso só funciona em grupos!");
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    const result = buyExtraRob(remoteJid, player);

    if (result.error === "NO_GOLD") {
      throw new WarningError(
        `🦹 Um roubo extra custa *${fmt(result.need)} gold* e você só tem *${fmt(result.have)}*.\nJunte mais com *${prefix}diario*, *${prefix}peixe* e *${prefix}pet*.`,
      );
    }

    return sendReply(
      `🦹 *+1 ROUBO!* 🦹
@${onlyNumbers(player)} gastou *${fmt(result.cost)} gold* e comprou um roubo extra.
Você tem *${result.extraRobs}* roubo(s) extra guardado(s) — eles entram assim que seus 3 roubos da janela acabarem. 😈

💰 Saldo: *${fmt(result.total)} gold*`,
      [player],
    );
  },
};
