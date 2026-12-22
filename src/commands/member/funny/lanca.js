/**
 * /lanca — compra uma lança (sem marcar ninguém) ou usa a lança contra alguém
 * que está de escudo (marcando o alvo). A lança tem alta chance de QUEBRAR o
 * escudo, mas não garante o roubo. Se não quebrar, fragiliza o escudo por 30min.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import {
  LANCA_BREAK_CHANCE,
  LANCA_COST,
  buyLanca,
  useLanca,
} from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId, getTargetPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const BROKE_ROBBED_PHRASES = [
  "Furou a defesa e ainda saiu com o bolso cheio 😈💰",
  "O escudo virou confete e o ouro trocou de dono 🎉🪙",
  "Perfurou tudo: escudo no chão e grana no bolso 🏹💥",
];

const DEFENDED_PHRASES = [
  "mas o cara defendeu o ouro com unhas e dentes e não deixou levar nada! 🛡️🦷",
  "mas o alvo abraçou o cofre e não largou um gold sequer! 😤",
  "só que na hora do roubo o alvo reagiu feito leão e salvou a grana! 🦁",
];

export default {
  name: "lanca",
  description: `Compra (${LANCA_COST} gold) ou usa uma lança: ${Math.round(LANCA_BREAK_CHANCE * 100)}% de quebrar o escudo do alvo (não garante roubo).`,
  commands: ["lanca", "lança", "spear"],
  usage: `${PREFIX}lanca  (compra)  |  ${PREFIX}lanca @fulano  (usa)`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ args, isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("A lança só funciona em grupos!");
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    const target = await getTargetPlayerId(socket, webMessage, args[0]);

    // ───────── SEM ALVO: comprar uma lança ─────────
    if (!target) {
      const result = buyLanca(remoteJid, player);

      if (result.error === "NO_GOLD") {
        throw new WarningError(
          `🏹 A lança custa *${fmt(result.need)} gold* e você só tem *${fmt(result.have)}*.\nJunte mais com *${prefix}diario*, *${prefix}peixe* e *${prefix}pet*.`,
        );
      }

      return sendReply(
        `🏹 *LANÇA COMPRADA!* 🏹
@${onlyNumbers(player)} gastou *${fmt(result.cost)} gold* e agora tem *${result.lancas}* lança(s) no arsenal.
Use com *${prefix}lanca @alguém de escudo*: ${Math.round(LANCA_BREAK_CHANCE * 100)}% de quebrar o escudo (mas roubar não é garantido!).

💰 Saldo: *${fmt(result.total)} gold*`,
        [player],
      );
    }

    // ───────── COM ALVO: usar a lança ─────────
    const result = useLanca(remoteJid, player, target);

    switch (result.outcome) {
      case "SELF":
        throw new WarningError("🤨 Não dá pra lançar em você mesmo!");

      case "NO_LANCA":
        throw new WarningError(
          `🏹 Você não tem nenhuma lança! Compre uma com *${prefix}lanca* (${fmt(LANCA_COST)} gold).`,
        );

      case "NO_SHIELD":
        throw new WarningError(
          `🏹 A lança só serve contra quem está de escudo, e @${onlyNumbers(target)} não tá protegido. Use o *${prefix}roubar* normal!`,
        );

      case "DIVINE":
        throw new WarningError(
          `✨🛡️ @${onlyNumbers(target)} está com *ESCUDO DIVINO*! A lança nem arranhou a proteção sagrada — você guardou ela de volta no arsenal. 🙏`,
        );

      case "FRAGILE":
        return sendReply(
          `🏹 *A LANÇA RICOCHETEOU!* 🏹
@${onlyNumbers(player)} acertou o escudo de @${onlyNumbers(target)} mas não quebrou de primeira...
🩹 O escudo ficou *FRAGILIZADO* por 30min — qualquer roubo agora tem uma chance BEM maior de estourar ele! Ataquem! ⚔️
🏹 Lanças restantes: *${result.lancasLeft}*`,
          [player, target],
        );

      case "BROKE_ROBBED":
        return sendReply(
          `🏹💥 *ESCUDO PERFURADO E ROUBO CERTEIRO!* 💥🏹
@${onlyNumbers(player)} estourou o escudo de @${onlyNumbers(target)} e levou *${fmt(result.stolen)} gold*!
${pick(BROKE_ROBBED_PHRASES)}

💰 @${onlyNumbers(player)}: *${fmt(result.robberTotal)}* · @${onlyNumbers(target)}: *${fmt(result.targetTotal)}*
🏹 Lanças restantes: *${result.lancasLeft}*`,
          [player, target],
        );

      case "BROKE_NO_ROB":
        return sendReply(
          `🏹 *ESCUDO QUEBROU, MAS...* 🛡️💔
@${onlyNumbers(player)} estourou o escudo de @${onlyNumbers(target)}, ${pick(DEFENDED_PHRASES)}
O escudo já era, mas o ouro continua com o dono. Alguém aproveita a brecha! 👀
🏹 Lanças restantes: *${result.lancasLeft}*`,
          [player, target],
        );

      default:
        return;
    }
  },
};
