/**
 * /roubar @fulano — tenta roubar o gold de alguém. Pode dar certo ou não.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import {
  ROB_MIN_TARGET,
  formatDuration,
  robPlayer,
} from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId, getTargetPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const SUCCESS_PHRASES = [
  "Entrou pela janela, pegou a grana e sumiu na madrugada 🌙💨",
  "Pix na surdina 😈 nem viu de onde veio",
  "Operação limpa. Nem o cachorro latiu 🐕🤫",
];

const FAIL_PHRASES = [
  "Escorregou na fuga e a polícia pegou 🚓 pagou fiança!",
  "O alarme disparou 🚨 saiu correndo e ainda deixou cair a carteira",
  "O alvo acordou e deu com a vassoura 🧹 voltou chorando",
];

export default {
  name: "roubar",
  description: "Tenta roubar o gold de alguém (pode falhar e pagar multa!).",
  commands: ["roubar", "roubo", "assaltar", "rob"],
  usage: `${PREFIX}roubar @fulano`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ args, isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("Roubo só funciona em grupos!");
    }

    const robber = await getSenderPlayerId(socket, webMessage);
    if (!robber) return;

    const target = await getTargetPlayerId(socket, webMessage, args[0]);

    if (!target) {
      throw new WarningError(
        `🦹 Marque quem você quer roubar! Ex.: *${prefix}roubar @fulano* (ou responda a mensagem da pessoa).`,
      );
    }

    const result = robPlayer(remoteJid, robber, target);

    switch (result.outcome) {
      case "SELF":
        throw new WarningError("🤨 Você não pode roubar a si mesmo!");

      case "COOLDOWN":
        throw new WarningError(
          `😮‍💨 Calma, ladrão! Você já deu seus 3 roubos nesta janela. Volte em ${formatDuration(result.waitMs)}.`,
        );

      case "SHIELDED":
        return sendReply(
          result.divine
            ? `✨🛡️ @${onlyNumbers(target)} está com *ESCUDO DIVINO*! Você bateu numa parede sagrada e foi repelido sem nem gastar um roubo. 🙏😇`
            : `🛡️ @${onlyNumbers(target)} está com escudo! Você bateu na parede e voltou de mãos abanando. 😹`,
          [target],
        );

      case "SHIELD_BROKEN":
        return sendReply(
          `💥 *ESCUDO QUEBRADO!* 💥
@${onlyNumbers(robber)} bateu tão forte que estilhaçou o escudo de @${onlyNumbers(target)}! 🛡️➡️💔
O escudo absorveu o golpe e virou pó. @${onlyNumbers(target)} tá exposto agora — o próximo ataque passa! 😱
🦹 Roubos restantes nesta janela: *${result.robsLeft}*`,
          [robber, target],
        );

      case "TOO_POOR":
        throw new WarningError(
          `🪹 @${onlyNumbers(target)} tá duro (menos de ${fmt(ROB_MIN_TARGET)} gold). Não vale o esforço!`,
        );

      case "SUCCESS":
        return sendReply(
          `🦹 *ROUBO!* 🦹
@${onlyNumbers(robber)} roubou *${fmt(result.stolen)} gold* de @${onlyNumbers(target)}!
${pick(SUCCESS_PHRASES)}

💰 @${onlyNumbers(robber)}: *${fmt(result.robberTotal)}* · @${onlyNumbers(target)}: *${fmt(result.targetTotal)}*
🦹 Roubos restantes nesta janela: *${result.robsLeft}*`,
          [robber, target],
        );

      case "FAIL":
        return sendReply(
          `🚨 *DEU RUIM!* 🚨
@${onlyNumbers(robber)} tentou roubar @${onlyNumbers(target)} e se deu mal!
${pick(FAIL_PHRASES)}
Pagou *${fmt(result.fine)} gold* de multa pro alvo. 😂

💰 @${onlyNumbers(robber)}: *${fmt(result.robberTotal)}* · @${onlyNumbers(target)}: *${fmt(result.targetTotal)}*
🦹 Roubos restantes nesta janela: *${result.robsLeft}*`,
          [robber, target],
        );

      default:
        return;
    }
  },
};
