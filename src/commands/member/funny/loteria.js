/**
 * /loteria — loteria diária do grupo, bancada pelo Banco Central.
 *
 *   /loteria                 mostra o banco acumulado, a rodada de hoje e como jogar
 *   /loteria ajuda           tutorial completo (passo a passo, taxas, prêmios)
 *   /loteria 1 3 5 7 8 10    registra seu bilhete do dia (6 a 8 números de 1 a 10)
 *
 * Paga uma taxa pra participar (mais números = mais chance e taxa mais cara).
 * 1 jogada por dia. Os 6 números já ficam pré-definidos (secretos) na abertura;
 * o sorteio sai no FECHAMENTO do dia. Ganhadores do mesmo nº de acertos dividem.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import {
  BANCO_FLOOR,
  HISTORY_MAX,
  LOTTERY_DRAW,
  LOTTERY_FEES,
  LOTTERY_MAX_PICKS,
  LOTTERY_MIN_PICKS,
  LOTTERY_POOL,
  enterLottery,
  lotteryHistory,
  lotteryRanking,
  lotteryStatus,
  potentialPrizes,
  randomPicks,
} from "../../../services/banco.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

const fmt = (value) => value.toLocaleString("pt-BR");
const nums = (list) => list.join(" · ");
const MEDALS = ["🥇", "🥈", "🥉"];
const DIV = "━━━━━━━━━━━━━";

/** Gold compacto pro histórico: 50000 → "50k", 1500000 → "1.5M". */
const short = (value) => {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(value);
};

/** Linha com o prêmio potencial de hoje em cada faixa de acerto. */
const prizesLine = (prizes) =>
  `🏆 Prêmio hoje: 6 acertos=*${fmt(prizes[6])}* · 5=*${fmt(prizes[5])}* · 4=*${fmt(prizes[4])}*`;

/** Histórico dos últimos sorteios (mais recentes primeiro) + menções. */
function formatHistory(history) {
  if (!history.length) {
    return { text: "📜 Ainda não teve nenhum sorteio fechado por aqui. Jogue com *loteria*! 🍀", mentions: [] };
  }

  const mentions = new Set();
  const lines = history.map((r) => {
    const head = `📅 *${r.day}* — 🔢 ${nums(r.numbers)} · 🎟️${r.totalTickets}`;
    if (!r.winners.length) {
      return `${head}\n   😴 ninguém acertou 4+ (acumulou)`;
    }
    const who = r.winners
      .map((w) => {
        mentions.add(w.player);
        return `@${onlyNumbers(w.player)}(${w.hits}) +${short(w.prize)}`;
      })
      .join(" · ");
    return `${head}\n   🏆 ${who}`;
  });

  return {
    text: `📜 *HISTÓRICO DA LOTERIA* (últimos ${history.length})\n${DIV}\n${lines.join("\n")}`,
    mentions: [...mentions],
  };
}

/** Ranking de sortudos (quem mais ganhou gold) + menções. */
function formatRanking(ranking) {
  if (!ranking.length) {
    return { text: "🍀 Ninguém ganhou na loteria ainda. Seja o primeiro! 🎰", mentions: [] };
  }

  const lines = ranking.map((e, i) => {
    const medal = MEDALS[i] || `${i + 1}️⃣`;
    return `${medal} @${onlyNumbers(e.player)} — *${fmt(e.gold)}* gold · ${e.wins} prêmio(s) · melhor: ${e.best} acertos`;
  });

  return {
    text: `🍀 *RANKING DA LOTERIA — os sortudos* 🍀\n${DIV}\n${lines.join("\n")}`,
    mentions: ranking.map((e) => e.player),
  };
}

/** Linha com a tabela de taxas por quantidade de números. */
const feeLines = (prefix) =>
  Object.entries(LOTTERY_FEES)
    .map(([count, fee], index) => {
      const extra =
        index === 0
          ? " (padrão)"
          : Number(count) === LOTTERY_MAX_PICKS
            ? " (mais chance, bem cara!)"
            : "";
      return `   • ${count} números → *${fmt(fee)} gold*${extra}`;
    })
    .join("\n");

/** Anúncio do sorteio fechado + LIDs a mencionar. */
function formatResult(result) {
  if (!result) return { text: "", mentions: [] };

  const header =
    `🎰 *RESULTADO DA LOTERIA — dia ${result.day}* 🎰\n` +
    `🔢 Números sorteados: *${nums(result.numbers)}*\n` +
    `🎟️ ${result.totalTickets} bilhete(s) na rodada`;

  const byHits = { 6: [], 5: [], 4: [] };
  for (const w of result.winners) byHits[w.hits]?.push(w);

  const tierLine = (hits, label) => {
    const list = byHits[hits];
    if (!list.length) return `${label}: ninguém 😕`;
    return (
      `${label}:\n` +
      list.map((w) => `   🏆 @${onlyNumbers(w.player)} — +*${fmt(w.prize)}* gold`).join("\n")
    );
  };

  const body = [
    tierLine(6, "✅ *6 acertos* (leva tudo)"),
    tierLine(5, "✅ *5 acertos* (30%)"),
    tierLine(4, "✅ *4 acertos* (10%)"),
  ].join("\n");

  const footer = result.totalPaid
    ? `\n💸 Pago: *${fmt(result.totalPaid)}* gold · 🏦 Banco agora: *${fmt(result.bankAfter)}*`
    : `\n😴 Ninguém acertou 4+ — o banco *acumulou*! 🏦 Agora: *${fmt(result.bankAfter)}*`;

  return {
    text: `${header}\n${DIV}\n${body}\n${DIV}${footer}`,
    mentions: result.winners.map((w) => w.player),
  };
}

/** Tutorial completo da loteria. */
function fullHelp(prefix) {
  return [
    `🎟️ *LOTERIA DO GRUPO — como funciona* 🎰`,
    ``,
    `Tem um *Banco Central* no grupo que acumula todo gold perdido no *${prefix}trade*`,
    `e no *${prefix}cassino*, mais as taxas de entrada. Esse dinheiro vira o prêmio.`,
    `O banco nunca fica abaixo de *${fmt(BANCO_FLOOR)} gold* (o piso).`,
    ``,
    `*Passo a passo pra jogar:*`,
    `1️⃣ Escolha de *${LOTTERY_MIN_PICKS} a ${LOTTERY_MAX_PICKS} números* de *1 a ${LOTTERY_POOL}* (sem repetir).`,
    `2️⃣ Mande: *${prefix}loteria <seus números>*`,
    `    Ex.: *${prefix}loteria 1 3 5 7 8 10*`,
    `3️⃣ Você paga uma *taxa* pra entrar (vai pro banco):`,
    feeLines(prefix),
    `4️⃣ É *1 jogada por dia*. Quanto mais números escolhe, mais chance de acertar.`,
    ``,
    `*O sorteio:*`,
    `• Os *${LOTTERY_DRAW} números* já ficam definidos (em segredo) quando a rodada abre.`,
    `• O resultado sai no *fechamento do dia* — quando alguém abre a loteria depois`,
    `  da virada. O sistema confere os acertos e anuncia os ganhadores.`,
    ``,
    `*Prêmios (sobre o que tem no banco):*`,
    `🥇 *${LOTTERY_DRAW} acertos* → leva *TUDO* (banco volta pro piso)`,
    `🥈 *5 acertos* → *30%*`,
    `🥉 *4 acertos* → *10%*`,
    `❌ menos de 4 → nada`,
    `👥 Empatou no mesmo nível? O prêmio é *dividido* igual entre eles.`,
    `⚠️ Se alguém acerta ${LOTTERY_DRAW}, varre o banco — nesse dia 5 e 4 não pagam.`,
    ``,
    `*Outros comandos:*`,
    `🎲 *${prefix}loteria surpresa* — o bot sorteia seus números (ou *surpresa 8*)`,
    `📜 *${prefix}loteria historico* — os últimos ${HISTORY_MAX} sorteios e ganhadores`,
    `🍀 *${prefix}loteria ranking* — quem mais ganhou gold na loteria`,
  ].join("\n");
}

export default {
  name: "loteria",
  description: "Loteria diária do grupo, bancada pelo Banco Central (dinheiro perdido no trade/cassino).",
  commands: ["loteria", "loto", "megasena", "sorteio"],
  usage: `${PREFIX}loteria 1 3 5 7 8 10`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ fullArgs, isGroup, prefix, remoteJid, sendReply, socket, webMessage }) => {
    if (!isGroup) {
      throw new WarningError("A loteria só funciona em grupos!");
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    const words = (fullArgs || "").trim().split(/\s+/).filter(Boolean);
    const first = (words[0] || "").toLowerCase();

    // Tutorial completo.
    if (["ajuda", "help", "comandos", "tutorial"].includes(first)) {
      const status = lotteryStatus(remoteJid, player);
      const resolved = formatResult(status.resolved);
      const prefixText = resolved.text ? `${resolved.text}\n\n` : "";
      return sendReply(`${prefixText}${fullHelp(prefix)}`, resolved.mentions);
    }

    // Histórico dos últimos sorteios.
    if (["historico", "histórico", "historia", "resultados", "ultimos", "últimos"].includes(first)) {
      const { history, resolved } = lotteryHistory(remoteJid);
      const resolvedBlock = formatResult(resolved);
      const hist = formatHistory(history);
      const prefixText = resolvedBlock.text ? `${resolvedBlock.text}\n\n` : "";
      return sendReply(`${prefixText}${hist.text}`, [
        ...resolvedBlock.mentions,
        ...hist.mentions,
      ]);
    }

    // Ranking de sortudos.
    if (["ranking", "sortudos", "top", "rank"].includes(first)) {
      const { ranking, resolved } = lotteryRanking(remoteJid);
      const resolvedBlock = formatResult(resolved);
      const rank = formatRanking(ranking);
      const prefixText = resolvedBlock.text ? `${resolvedBlock.text}\n\n` : "";
      return sendReply(`${prefixText}${rank.text}`, [
        ...resolvedBlock.mentions,
        ...rank.mentions,
      ]);
    }

    // Surpresinha: o bot sorteia os números pra você (padrão 6; "surpresa 8").
    let surprisePicks = null;
    if (["surpresa", "surpresinha", "aleatorio", "aleatório", "random"].includes(first)) {
      surprisePicks = randomPicks(Number.parseInt(words[1], 10) || LOTTERY_MIN_PICKS);
    }

    // Sem números: status da rodada + resumo de como jogar.
    if (!words.length) {
      const status = lotteryStatus(remoteJid, player);
      const resolved = formatResult(status.resolved);
      const prefixText = resolved.text ? `${resolved.text}\n\n` : "";

      const you = status.played
        ? `✅ Você já jogou hoje: *${nums(status.yourPicks)}*`
        : `🎟️ Você ainda não jogou hoje.`;

      return sendReply(
        `${prefixText}🏦 *BANCO CENTRAL & LOTERIA* 🎰\n` +
          `${DIV}\n` +
          `💰 Acumulado no banco: *${fmt(status.balance)}* gold\n` +
          `${prizesLine(status.prizes)}\n` +
          `${you}\n` +
          `📊 ${status.ticketCount} bilhete(s) na rodada de hoje.\n` +
          `${DIV}\n` +
          `*Jogar* — escolha de ${LOTTERY_MIN_PICKS} a ${LOTTERY_MAX_PICKS} números de 1 a ${LOTTERY_POOL}:\n` +
          `▢ *${prefix}loteria 1 3 5 7 8 10*\n` +
          `🎲 Sem ideia? *${prefix}loteria surpresa* (o bot escolhe)\n` +
          `ℹ️ Taxa: ${Object.entries(LOTTERY_FEES).map(([c, f]) => `${c}=${fmt(f)}`).join(" · ")} gold\n` +
          `📜 *${prefix}loteria historico* · 🍀 *${prefix}loteria ranking* · 📖 *${prefix}loteria ajuda*`,
        resolved.mentions,
      );
    }

    const tokens = surprisePicks ? surprisePicks.map(String) : words;
    const result = enterLottery(remoteJid, player, tokens);
    const resolvedBlock = formatResult(result.resolved);
    const prefixText = resolvedBlock.text ? `${resolvedBlock.text}\n\n` : "";

    switch (result.outcome) {
      case "BAD_PICKS":
        throw new WarningError(
          `🎰 Números inválidos! Escolha de *${LOTTERY_MIN_PICKS} a ${LOTTERY_MAX_PICKS} números diferentes de 1 a ${LOTTERY_POOL}*, separados por espaço.\n` +
            `Ex.: *${prefix}loteria 1 3 5 7 8 10*\n` +
            `Tente de novo com os números certos. 🙂`,
        );

      case "NO_GOLD":
        return sendReply(
          `${prefixText}💸 A taxa pra *${result.picks.length} números* é *${fmt(result.fee)} gold*, mas você só tem *${fmt(result.have)}*.\n` +
            `Escolha menos números (taxa menor) ou junte mais gold. Veja *${prefix}loteria ajuda*.`,
          resolvedBlock.mentions,
        );

      case "ALREADY":
        return sendReply(
          `${prefixText}📌 Você já jogou hoje! Seus números: *${nums(result.yourPicks)}*.\n` +
            `🏦 Banco central: *${fmt(result.balance)}* gold\n` +
            `🗓️ Volte amanhã pro próximo sorteio.`,
          resolvedBlock.mentions,
        );

      case "ENTERED":
        return sendReply(
          `${prefixText}🎟️ *BILHETE REGISTRADO!* 🍀\n` +
            `${surprisePicks ? "🎲 Surpresinha! " : ""}Seus números (${result.picks.length}): *${nums(result.picks)}*\n` +
            `💸 Taxa paga: *${fmt(result.fee)} gold* (foi pro banco)\n` +
            `🏦 Banco central: *${fmt(result.balance)}* gold\n` +
            `${prizesLine(potentialPrizes(result.balance))}\n` +
            `📊 ${result.ticketCount} bilhete(s) na rodada de hoje.\n` +
            `🗓️ O sorteio sai no fechamento do dia. Boa sorte!`,
          resolvedBlock.mentions,
        );

      default:
        return;
    }
  },
};
