/**
 * /investir <quantia> — põe gold no banco (sai do saldo líquido, some do rank e
 * dos ladrões, e rende juros por dia). Sem quantia, mostra a situação do banco.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import {
  INVEST_DAILY_RATE,
  INVEST_MIN,
  INVEST_YIELD_CAP,
  formatDuration,
  getGold,
  getInvestment,
  investGold,
} from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");
const pct = (rate) => `${(rate * 100).toLocaleString("pt-BR")}%`;
const DIV = "━━━━━━━━━━━━━";

export default {
  name: "investir",
  description: `Investe gold no banco e rende ${pct(INVEST_DAILY_RATE)} ao dia (saca só após 1 dia).`,
  commands: ["investir", "investimento", "banco", "aplicar"],
  usage: `${PREFIX}investir 500`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ fullArgs, isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("O investimento só funciona em grupos!");
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    const words = (fullArgs || "").trim().split(/\s+/).filter(Boolean);
    const amountArg = words.find((word) => /^\d+$/.test(word));

    // ───────── SEM QUANTIA: mostra a situação do banco ─────────
    if (!amountArg) {
      const info = getInvestment(remoteJid, player);
      const liquid = getGold(remoteJid, player);

      if (info.principal <= 0) {
        throw new WarningError(
          `🏦 Seu banco está vazio.
Invista com *${prefix}investir <quantia>* (mín. ${fmt(INVEST_MIN)} gold) e renda *${pct(INVEST_DAILY_RATE)} ao dia*! 📈
O gold investido some do ranking e ninguém te rouba — e dá pra sacar a qualquer hora.`,
        );
      }

      const lockLine = info.locked
        ? `🔒 Saque liberado em ${formatDuration(info.unlockAt - Date.now())}`
        : `🔓 Saque liberado! Use *${prefix}sacar <quantia>* ou *${prefix}sacar tudo*`;

      return sendReply(
        `🏦 *SEU BANCO* 🏦
👤 @${onlyNumbers(player)}
${DIV}
📈 Investido: *${fmt(info.principal)} gold* (rende ${pct(INVEST_DAILY_RATE)}/dia)
💵 Rendimento por dia: *~${fmt(info.dailyYield)} gold*
⏳ Próximo rendimento em ${formatDuration(info.nextInterestAt - Date.now())}
${lockLine}
${DIV}
💰 Saldo livre: *${fmt(liquid)} gold*`,
        [player],
      );
    }

    // ───────── COM QUANTIA: deposita ─────────
    const result = investGold(remoteJid, player, amountArg);

    if (result.outcome === "TOO_LOW") {
      throw new WarningError(
        `🏦 O depósito mínimo é *${fmt(result.min)} gold* (abaixo disso o juro arredonda pra zero).`,
      );
    }

    if (result.outcome === "NO_GOLD") {
      throw new WarningError(
        `💸 Você não tem tudo isso livre! Seu saldo é *${fmt(result.have)} gold*.`,
      );
    }

    if (result.outcome === "BAD_AMOUNT") {
      throw new WarningError(`🏦 Diga uma quantia válida. Ex.: *${prefix}investir 500*`);
    }

    return sendReply(
      `🏦 *INVESTIMENTO FEITO!* 📈
@${onlyNumbers(player)} aplicou *${fmt(result.invested)} gold* no banco.
Rende *${pct(INVEST_DAILY_RATE)} ao dia* (sobre os primeiros ${fmt(INVEST_YIELD_CAP)}), some do ranking e fica a salvo de roubo. 🛡️
🔓 Pode sacar a qualquer hora.

🏦 No banco: *${fmt(result.principal)} gold* · 💰 Livre: *${fmt(result.liquid)} gold*`,
      [player],
    );
  },
};
