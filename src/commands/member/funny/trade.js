/**
 * /trade <quantia> <meta> — daytrade estilo "crash".
 * Aposta a quantia e escolhe a meta de multiplicação (take-profit). O mercado
 * sobe até um ponto aleatório e despenca: se chegou na sua meta, você leva
 * aposta × meta; se despencou antes, perde. Sem meta, mostra como funciona.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import {
  TRADE_MAX_BET,
  TRADE_MAX_TARGET,
  TRADE_MIN_BET,
  TRADE_MIN_TARGET,
  TRADE_PER_HOUR,
  formatDuration,
  playTrade,
} from "../../../services/gold.js";
import { depositBanco } from "../../../services/banco.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");
const mult = (value) => `${value.toLocaleString("pt-BR")}x`;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const WIN_PHRASES = [
  "Sangue-frio de trader! 🧊",
  "Pegou o lucro e saiu voando. 🚀",
  "Comprou na baixa, vendeu na alta. 📈",
  "A banca chorou. 😭💸",
];

const LOSS_PHRASES = [
  "Segurou demais e o mercado virou pó. 💀",
  "Ganância cobra caro, parceiro. 🥲",
  "O gráfico te traiu. 📉",
  "Faltou pouco... ou faltou juízo? 😬",
];

function helpText() {
  const p = PREFIX;

  return [
    `📈 *DAYTRADE* 📉`,
    `Aposte gold e escolha a *meta* (o quanto quer multiplicar). O mercado sobe`,
    `até um ponto aleatório e *despenca*. Chegou na meta → leva *aposta × meta*.`,
    `Despencou antes → perde a aposta.`,
    ``,
    `*Como jogar:*`,
    `▢ ${p}trade <quantia> <meta>`,
    `   Ex.: ${p}trade 100 2      → aposta 100 mirando 2x (ganha 200)`,
    `   Ex.: ${p}trade 50 5       → aposta 50 mirando 5x (ganha 250)`,
    ``,
    `*A sacada (use a cabeça 🧠):*`,
    `• Meta baixa (${mult(TRADE_MIN_TARGET)}–2x): ganha quase sempre, lucro pequeno.`,
    `• Meta alta (até ${mult(TRADE_MAX_TARGET)}): raro, mas paga MUITO.`,
    `• O retorno médio é o mesmo em qualquer meta — o que muda é o *risco*.`,
    `• Segredo: metas pequenas e constantes + saber a hora de parar. 💡`,
    ``,
    `Aposta de ${fmt(TRADE_MIN_BET)} a ${fmt(TRADE_MAX_BET)} gold · meta de ${mult(TRADE_MIN_TARGET)} a ${mult(TRADE_MAX_TARGET)} · ${TRADE_PER_HOUR} trades por hora.`,
  ].join("\n");
}

export default {
  name: "trade",
  description: `Daytrade: aposta gold e tenta multiplicar até ${TRADE_MAX_TARGET}x (ou perde na hora).`,
  commands: ["trade", "daytrade", "bolsa", "mercado", "cripto"],
  usage: `${PREFIX}trade 100 2`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ fullArgs, isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("O daytrade só funciona em grupos!");
    }

    const words = (fullArgs || "").trim().split(/\s+/).filter(Boolean);

    // Sem argumentos (ou ajuda): explica o jogo.
    if (!words.length || ["ajuda", "help", "comandos"].includes(words[0].toLowerCase())) {
      return sendReply(helpText());
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    const [betArg, targetArg] = words;

    if (!betArg || !targetArg) {
      throw new WarningError(
        `📈 Diga a aposta e a meta! Ex.: *${prefix}trade 100 2* (aposta 100 mirando 2x).\nVeja tudo em *${prefix}trade ajuda*.`,
      );
    }

    const result = playTrade(remoteJid, player, betArg, targetArg);

    switch (result.outcome) {
      case "NOT_IN":
        throw new WarningError(
          `🪙 Você ainda não está na economia. Jogue *${prefix}peixe*, cuide do *${prefix}pet* ou use *${prefix}gold entrar* primeiro.`,
        );

      case "BAD_BET":
        throw new WarningError(`📈 Aposta inválida. Ex.: *${prefix}trade 100 2*`);

      case "BAD_TARGET":
        throw new WarningError(
          `🎯 A meta tem que ser de *${mult(result.min)}* a *${mult(result.max)}*. Ex.: *${prefix}trade 100 2*`,
        );

      case "TOO_LOW":
        throw new WarningError(`📈 A aposta mínima é *${fmt(result.min)} gold*.`);

      case "TOO_HIGH":
        throw new WarningError(`📈 A aposta máxima é *${fmt(result.max)} gold* por trade.`);

      case "NO_GOLD":
        throw new WarningError(
          `💸 Você quis apostar *${fmt(result.need)}* mas só tem *${fmt(result.have)} gold*.`,
        );

      case "COOLDOWN":
        throw new WarningError(
          `😮‍💨 Calma, lobo de Wall Street! Você já fez seus ${TRADE_PER_HOUR} trades da hora. Volte em ${formatDuration(result.waitMs)}.`,
        );

      case "WIN":
        return sendReply(
          `📈 *DAYTRADE* 📈
@${onlyNumbers(player)} apostou *${fmt(result.bet)} gold* mirando *${mult(result.target)}* 🎯
🚀 O mercado disparou até *${mult(result.crash)}*!
✅ Lucro travado em *${mult(result.target)}* — ${pick(WIN_PHRASES)}
💰 Recebeu *${fmt(result.payout)}* (lucro de *+${fmt(result.profit)}*)

🪙 Saldo: *${fmt(result.total)} gold* · 📊 Trades restantes nesta hora: *${result.tradesLeft}*`,
          [player],
        );

      case "LOSS":
        // Aposta perdida some do jogador e acumula no banco central (loteria).
        depositBanco(remoteJid, result.bet);
        return sendReply(
          `📉 *DAYTRADE* 📉
@${onlyNumbers(player)} apostou *${fmt(result.bet)} gold* mirando *${mult(result.target)}* 🎯
${result.crash <= 1 ? "💥 *CRASH INSTANTÂNEO* em 1.00x! O mercado virou pó na largada." : `💥 O mercado *DESPENCOU* em *${mult(result.crash)}* — antes da sua meta!`}
❌ ${pick(LOSS_PHRASES)} Perdeu *${fmt(result.bet)} gold*.

🪙 Saldo: *${fmt(result.total)} gold* · 📊 Trades restantes nesta hora: *${result.tradesLeft}*`,
          [player],
        );

      default:
        return;
    }
  },
};
