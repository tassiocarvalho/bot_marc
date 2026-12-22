/**
 * /gold — vê seu saldo de gold, o escudo e o resumo da economia do grupo.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import {
  ROB_CAP,
  SHIELD_COST,
  SHIELD_HOURS,
  formatDuration,
  getAccount,
  getRanking,
} from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

const MEDALS = ["🥇", "🥈", "🥉"];
const fmt = (value) => value.toLocaleString("pt-BR");

function helpText(prefix) {
  return `🪙 *GOLD DO GRUPO* 🪙
Acumule gold e vire o mais rico do grupo!

💰 *${prefix}gold* — seu saldo e escudo
🎁 *${prefix}diario* — presente do dia (1x por dia)
🎰 *${prefix}cassino* — caça-níquel 777 (pote do grupo)
🛡️ *${prefix}escudo* — fica imune a roubo (${fmt(SHIELD_COST)} gold / ${SHIELD_HOURS}h)
🦹 *${prefix}roubar @fulano* — tenta roubar o gold de alguém
🎁 *${prefix}doar @fulano 50* — doa gold (precisa ter acima de 100)
🏆 *${prefix}rankgold* — top 10 mais ricos

*Como ganhar gold:*
• 1ª mensagem do dia (quanto mais dias seguidos, mais gold 🔥)
• Presente diário no *${prefix}diario*
• Pescando no *${prefix}peixe* (quanto mais raro, mais gold)
• Cuidando do seu *${prefix}pet*

*Roubo:* dá certo nem sempre, leva até ${fmt(ROB_CAP)} gold de uma vez, e quem falha paga multa pro alvo. Tenha escudo pra se proteger! 🛡️`;
}

export default {
  name: "gold",
  description: "Veja seu saldo de gold, escudo e como funciona a economia.",
  commands: ["gold", "ouro", "atm", "banco"],
  usage: `${PREFIX}gold`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({
    args,
    isGroup,
    prefix,
    remoteJid,
    sendReply,
    socket,
    webMessage,
  }) => {
    if (!isGroup) {
      throw new WarningError("A economia de gold só funciona em grupos!");
    }

    const sub = (args[0] || "").toLowerCase();

    if (["ajuda", "help", "comandos"].includes(sub)) {
      return sendReply(helpText(prefix));
    }

    if (["rank", "ranking", "top"].includes(sub)) {
      const ranking = getRanking(remoteJid).slice(0, 10);

      if (!ranking.length) {
        return sendReply(
          `🪙 Ninguém tem gold ainda! Mande mensagem, pesque e cuide do pet pra começar.`,
        );
      }

      const lines = ranking.map(
        (entry, index) =>
          `${MEDALS[index] || `*${index + 1}.*`} @${onlyNumbers(entry.player)} — 🪙 *${fmt(entry.gold)}*${entry.shielded ? " 🛡️" : ""}`,
      );

      return sendReply(
        `🏆 *TOP 10 — MAIS RICOS* 🏆\n\n${lines.join("\n")}`,
        ranking.map((entry) => entry.player),
      );
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    const account = getAccount(remoteJid, player);
    const shieldLine = account.shielded
      ? `🛡️ Escudo ativo por mais ${formatDuration(account.shieldUntil - Date.now())}`
      : `🛡️ Sem escudo (compre com *${prefix}escudo*)`;
    const streakLine = account.streak
      ? `🔥 Sequência de dias: ${account.streak}`
      : "";

    return sendReply(
      `🪙 *SEU GOLD* 🪙
@${onlyNumbers(player)}

💰 Saldo: *${fmt(account.gold)} gold*
${shieldLine}
${streakLine}

Veja tudo em *${prefix}gold ajuda*`,
      [player],
    );
  },
};
