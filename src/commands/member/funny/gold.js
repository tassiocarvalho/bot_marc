/**
 * /gold — vê seu saldo de gold, o escudo e o resumo da economia do grupo.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import {
  DIVINE_SHIELD_COST,
  DIVINE_SHIELD_HOURS,
  ROB_CAP,
  SHIELD_COST,
  SHIELD_HOURS,
  claimMessageDaily,
  enrollPlayer,
  formatDuration,
  getAccount,
  getInvestment,
  getRanking,
  leaveEconomy,
} from "../../../services/gold.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

const MEDALS = ["🥇", "🥈", "🥉"];
const fmt = (value) => value.toLocaleString("pt-BR");
const DIV = "━━━━━━━━━━━━━";

function helpText(prefix) {
  return `🪙 *GOLD DO GRUPO* 🪙
Acumule gold e vire o mais rico do grupo!

💰 *${prefix}gold* — seu saldo e escudo
🎁 *${prefix}diario* — presente do dia (1x por dia)
🎰 *${prefix}cassino* — caça-níquel 777 (pote do grupo)
📈 *${prefix}trade* — daytrade: aposta e tenta multiplicar (ou perde na hora)
🎟️ *${prefix}loteria* — loteria diária do grupo (banco acumula o que se perde no trade/cassino)
🛡️ *${prefix}escudo* — protege de roubo (${fmt(SHIELD_COST)} gold / ${SHIELD_HOURS}h; pode quebrar)
✨ *${prefix}escudodivino* — escudo INQUEBRÁVEL (${fmt(DIVINE_SHIELD_COST)} gold / ${DIVINE_SHIELD_HOURS}h)
🦹 *${prefix}roubar @fulano* — tenta roubar o gold de alguém
🎁 *${prefix}doar @fulano 50* — doa gold (precisa ter acima de 100)
🏆 *${prefix}rankgold* — top 10 mais ricos

🏦 *${prefix}investir 500* — guarda gold no banco (rende por dia, a salvo de roubo)
💸 *${prefix}sacar tudo* — resgata o que está no banco (na hora)
🏹 *${prefix}lanca* — compra/usa lança pra estourar escudo alheio
🦹 *${prefix}maisroubo* — compra +1 roubo
🚪 *${prefix}gold entrar* / *${prefix}gold sair* — entra ou sai da economia

*Como ganhar gold:*
• 1ª mensagem do dia (só pra quem participa! quanto mais dias seguidos, mais 🔥)
• Presente diário no *${prefix}diario*
• Pescando no *${prefix}peixe* (quanto mais raro, mais gold)
• Cuidando do seu *${prefix}pet*

*Participar:* quem entrou no grupo não ganha gold só mandando mensagem. Jogue *${prefix}peixe*, cuide do *${prefix}pet* ou use *${prefix}gold entrar* pra começar. Pra sair (e zerar seu gold): *${prefix}gold sair*.

*Roubo:* dá certo nem sempre, leva até ${fmt(ROB_CAP)} gold de uma vez, e quem falha paga multa pro alvo. Tenha escudo pra se proteger (mas ele pode quebrar!) 🛡️`;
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

    if (["entrar", "participar", "join", "começar", "comecar", "start"].includes(sub)) {
      const player = await getSenderPlayerId(socket, webMessage);
      if (!player) return;

      const { already } = enrollPlayer(remoteJid, player);

      if (already) {
        const account = getAccount(remoteJid, player);
        return sendReply(
          `😎 @${onlyNumbers(player)}, você já tá no mundo do gold!\n💰 Saldo: *${fmt(account.gold)} gold*`,
          [player],
        );
      }

      // Bônus de boas-vindas: já abre a sequência do ganho diário por mensagem.
      const daily = claimMessageDaily(remoteJid, player);
      const welcome = daily
        ? `\n🎁 Bônus de boas-vindas: *+${daily.earned} gold*! (sequência iniciada 🔥)`
        : "";

      return sendReply(
        `🎉 *BEM-VINDO AO MUNDO DO GOLD!* 🪙
@${onlyNumbers(player)} agora participa da economia do grupo.
A partir de agora você ganha gold mandando sua 1ª mensagem do dia, pescando, cuidando do pet e muito mais.${welcome}

Veja tudo em *${prefix}gold ajuda*`,
        [player],
      );
    }

    if (["sair", "leave", "parar", "cancelar"].includes(sub)) {
      const player = await getSenderPlayerId(socket, webMessage);
      if (!player) return;

      const { wasIn, had, invested } = leaveEconomy(remoteJid, player);

      if (!wasIn) {
        throw new WarningError(
          `🤷 Você nem está no mundo do gold ainda. Entre com *${prefix}gold entrar*!`,
        );
      }

      const bankNote = invested
        ? ` (incluindo *${fmt(invested)} gold* que estavam no banco!)`
        : "";

      return sendReply(
        `👋 *VOCÊ SAIU DO MUNDO DO GOLD* 🪙
@${onlyNumbers(player)}, seus *${fmt(had + invested)} gold* foram zerados${bankNote} e seus itens (escudo, lanças, roubos extras) sumiram.
Você para de ganhar gold automático por mensagem. Pra voltar: *${prefix}peixe*, *${prefix}pet* ou *${prefix}gold entrar*.`,
        [player],
      );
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
          `${MEDALS[index] || `*${index + 1}.*`} @${onlyNumbers(entry.player)} — 🪙 *${fmt(entry.gold)}*${entry.divineShielded ? " ✨🛡️" : entry.shielded ? " 🛡️" : ""}`,
      );

      return sendReply(
        `🏆 *TOP 10 — MAIS RICOS* 🏆\n${DIV}\n${lines.join("\n")}`,
        ranking.map((entry) => entry.player),
      );
    }

    const player = await getSenderPlayerId(socket, webMessage);
    if (!player) return;

    const account = getAccount(remoteJid, player);

    if (!account.joined) {
      return sendReply(
        `🪙 *MUNDO DO GOLD* 🪙
@${onlyNumbers(player)}, você ainda *não participa* da economia do grupo, então não ganha gold só mandando mensagem.

Pra entrar: jogue *${prefix}peixe*, cuide do *${prefix}pet* ou use *${prefix}gold entrar*.`,
        [player],
      );
    }

    let shieldLine;
    if (account.divineShielded) {
      shieldLine = `✨🛡️ *Escudo DIVINO* ativo por mais ${formatDuration(account.divineShieldUntil - Date.now())} (inquebrável!)`;
    } else if (account.shielded) {
      shieldLine = `🛡️ Escudo ativo por mais ${formatDuration(account.shieldUntil - Date.now())}${account.shieldFragile ? " ⚠️ (fragilizado!)" : ""}`;
    } else {
      shieldLine = `🛡️ Sem escudo (compre com *${prefix}escudo* ou *${prefix}escudodivino*)`;
    }
    const bank = getInvestment(remoteJid, player);

    // Carteira: saldo + banco.
    const walletLines = [`💰 Saldo: *${fmt(account.gold)} gold*`];
    if (bank.principal) {
      walletLines.push(
        `🏦 No banco: *${fmt(bank.principal)} gold* ${bank.locked ? `🔒 (saca em ${formatDuration(bank.unlockAt - Date.now())})` : "🔓 (saque liberado)"}`,
      );
    }

    // Status: escudo, sequência e arsenal.
    const statusLines = [shieldLine];
    if (account.streak) statusLines.push(`🔥 Sequência de dias: ${account.streak}`);
    if (account.lancas) statusLines.push(`🏹 ${account.lancas} lança(s)`);
    if (account.extraRobs) statusLines.push(`🦹 ${account.extraRobs} roubo(s) extra`);

    return sendReply(
      `🪙 *SEU GOLD* 🪙
👤 @${onlyNumbers(player)}
${DIV}
${walletLines.join("\n")}
${DIV}
${statusLines.join("\n")}
${DIV}
📚 Veja tudo em *${prefix}gold ajuda*`,
      [player],
    );
  },
};
