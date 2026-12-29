/**
 * /cassino — caça-níquel 777 com pote acumulado do grupo.
 *
 * @author bot_marc
 */
import { BOT_EMOJI, PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import {
  CASINO_EXTRA_SPIN_PRICE,
  CASINO_FEE,
  CASINO_MIN_BALANCE,
  CASINO_SEED,
  CASINO_SPINS_PER_WINDOW,
  buyCasinoSpins,
  extraSpins,
  getPool,
  spin,
  spinsLeft,
} from "../../../services/casino.js";
import {
  askCasinoBuyQuantity,
  casinoActionButtons,
  formatBuyNoGold,
  formatBuyResult,
} from "../../../services/casinoBuyFlow.js";
import { formatDuration } from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");
const DIV = "━━━━━━━━━━━━━";

export default {
  name: "cassino",
  description: `Caça-níquel 777: gire por ${CASINO_FEE} gold e tente levar o pote!`,
  commands: ["cassino", "casino", "slot", "777", "cacaniquel"],
  usage: `${PREFIX}cassino`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ fullArgs, isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("O cassino só funciona em grupos!");
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    // O framework não separa os args por espaço (só por / \ |), então divido aqui.
    const words = (fullArgs || "").trim().split(/\s+/).filter(Boolean);
    const sub = (words[0] || "").toLowerCase();

    // Linha "giros" mostrando os grátis da janela + os extras comprados.
    const spinsLine = (free, bonus) =>
      `🎟️ Giros: *${free}/${CASINO_SPINS_PER_WINDOW}* grátis (a cada 3h)${bonus ? ` + *${bonus}* extra(s) 🎫` : ""}`;

    // Igual ao sendReply (assina com o emoji e cita), mas com os botões do cassino.
    const sendCasinoReply = (text, mentions) =>
      socket.sendMessage(
        remoteJid,
        {
          text: `${BOT_EMOJI} ${text}`,
          footer: "🎰 Toque pra jogar de novo",
          buttons: casinoActionButtons(prefix),
          viewOnce: true,
          ...(mentions?.length ? { mentions } : {}),
        },
        { quoted: JSON.parse(JSON.stringify(webMessage)) },
      );

    // Comprar giros extras: /cassino comprar [qtd]. Sem o número (ou pelo botão),
    // o bot pergunta a quantidade e espera a resposta no chat.
    if (["comprar", "comprargiros", "giros", "giro", "buy", "comprar-giros"].includes(sub)) {
      const qtyArg = words.find((a) => /^\d+$/.test(a));

      if (!qtyArg) {
        await askCasinoBuyQuantity({ socket, remoteJid, webMessage, sendReply, player, prefix });
        return;
      }

      const bought = buyCasinoSpins(remoteJid, player, Number(qtyArg));
      if (bought.outcome === "NO_GOLD") {
        throw new WarningError(formatBuyNoGold(bought, prefix));
      }
      return sendCasinoReply(formatBuyResult(bought, prefix), [player]);
    }

    // Mostrar o pote e quantos giros ainda restam.
    if (["pote", "pool", "status", "info"].includes(sub)) {
      return sendCasinoReply(
        `🎰 *CASSINO 777* 🎰
${DIV}
💰 Pote atual: *${fmt(getPool(remoteJid))} gold*
${spinsLine(spinsLeft(remoteJid, player), extraSpins(remoteJid, player))}
💵 Taxa por giro: *${fmt(CASINO_FEE)} gold* (precisa ter acima de ${fmt(CASINO_MIN_BALANCE)})
🎫 Giro extra: *${fmt(CASINO_EXTRA_SPIN_PRICE)} gold* — *${prefix}cassino comprar [qtd]*
${DIV}
🏆 *Prêmios*
7️⃣7️⃣7️⃣ → pote inteiro 🤑
💲💲💲 → 50% do pote
😁😁😁 → 20% do pote
_(o pote nunca cai abaixo de ${fmt(CASINO_SEED)})_
${DIV}
Gire com *${prefix}cassino*! 🍀`,
      );
    }

    const result = spin(remoteJid, player);

    if (result.outcome === "LIMIT") {
      throw new WarningError(
        `🎰 Acabaram seus ${CASINO_SPINS_PER_WINDOW} giros grátis (eles voltam a cada 3h)! O próximo libera em ${formatDuration(result.waitMs)} ⏳\n🎫 Ou compre giros extras agora: *${prefix}cassino comprar* (${fmt(CASINO_EXTRA_SPIN_PRICE)} gold cada, ex.: *${prefix}cassino comprar 3*).`,
      );
    }

    if (result.outcome === "MIN_BALANCE") {
      throw new WarningError(
        `🎰 Pra jogar no cassino você precisa ter *acima de ${fmt(result.min)} gold*. Você tem *${fmt(result.have)}*.\nJunte mais com *${prefix}diario*, *${prefix}peixe* e *${prefix}pet*.`,
      );
    }

    if (result.outcome === "NO_GOLD") {
      throw new WarningError(
        `🎰 Cada giro custa *${fmt(result.need)} gold* e você só tem *${fmt(result.have)}*.\nJunte mais com *${prefix}diario*, *${prefix}peixe* e *${prefix}pet*.`,
      );
    }

    const reels = result.reels.join(" | ");

    if (result.outcome === "WIN") {
      const headline = {
        JACKPOT: `🎉🎉 *JACKPOT!!!* 🎉🎉\n@${onlyNumbers(player)} tirou *7️⃣7️⃣7️⃣* e levou o pote INTEIRO de *${fmt(result.prize)} gold*! 🤑💰`,
        PRIZE50: `💰 *PRÊMIO!* 💲💲💲\n@${onlyNumbers(player)} abocanhou *50% do pote* = *${fmt(result.prize)} gold*! 🥳`,
        PRIZE20: `😁 *GANHOU!* 😁😁😁\n@${onlyNumbers(player)} faturou *20% do pote* = *${fmt(result.prize)} gold*! 🎉`,
      }[result.tier];

      return sendCasinoReply(
        `🎰 ┃ ${reels} ┃ 🎰

${headline}

💰 Pote agora: *${fmt(result.pool)} gold*
${spinsLine(result.spinsLeft, result.bonusSpins)} · 🪙 Saldo: *${fmt(result.total)}*`,
        [player],
      );
    }

    // Derrota (inclui o "quase" com um par).
    const counts = {};
    for (const symbol of result.reels) counts[symbol] = (counts[symbol] || 0) + 1;
    const hasPair = Object.values(counts).some((n) => n === 2);
    const flavor = hasPair
      ? "😩 *QUASE!* Faltou um pro trio!"
      : "😬 Não foi dessa vez...";

    return sendCasinoReply(
      `🎰 ┃ ${reels} ┃ 🎰

${flavor}
💰 Pote acumulado: *${fmt(result.pool)} gold*
${spinsLine(result.spinsLeft, result.bonusSpins)} · 🪙 Saldo: *${fmt(result.total)}*`,
      [player],
    );
  },
};
