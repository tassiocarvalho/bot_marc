import { BOT_EMOJI, PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import { addGold, enrollPlayer, getGold } from "../../../services/gold.js";
import { equippedRod, fishingPerks, rollFishingTreasure } from "../../../services/rpg.js";
import { addFishingCatch, isActiveRpgGroup } from "../../../utils/database.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

// Limite de pescarias por pessoa, por grupo, na última hora. Evita que alguém
// infle o rank mandando /peixe sem parar. Fica em memória (zera se o bot
// reinicia), que é suficiente para spam. O teto base é 10, mas uma vara boa
// libera mais pescarias/hora (até 20 com a Vara Divina).
const PLAYS_PER_HOUR = 10;
const WINDOW_IN_MILLISECONDS = 60 * 60 * 1000;
const playLog = new Map();

/**
 * Deixa pescar? Guarda os horários das últimas jogadas e descarta as que já
 * passaram de uma hora. Só registra a jogada quando ela é permitida.
 *
 * @param {string} key grupo + jogador
 * @param {number} maxPlays teto de pescarias/hora (varia com a vara)
 * @returns {{allowed: boolean, minutesLeft: number}}
 */
function registerPlay(key, maxPlays = PLAYS_PER_HOUR) {
  const now = Date.now();
  const recent = (playLog.get(key) || []).filter(
    (time) => now - time < WINDOW_IN_MILLISECONDS,
  );

  if (recent.length >= maxPlays) {
    const nextFreeAt = recent[0] + WINDOW_IN_MILLISECONDS;
    const minutesLeft = Math.max(1, Math.ceil((nextFreeAt - now) / 60000));

    playLog.set(key, recent);

    return { allowed: false, minutesLeft };
  }

  recent.push(now);
  playLog.set(key, recent);

  return { allowed: true, minutesLeft: 0 };
}

/**
 * Tudo que pode sair do rio. `chance` é o peso do sorteio (somam 100).
 * `emoji` é o bicho que aparece na "linha de fisgada" (sem GIF, só texto).
 * Resultados com `items` sorteiam um item e um peso entre `kg[0]` e
 * `kg[1]`; os sem `items` (ou com `bad`) são os fracassos.
 */
const CATCHES = [
  {
    chance: 22,
    emoji: "🥾",
    flop: "🎣〰️〰️🗑️  (puxou puro entulho)",
    title: "🗑️ *LIXO* 🗑️",
    gold: [2, 6],
    items: [
      { name: "uma bota velha", kg: [0.8, 2] },
      { name: "um pneu de bicicleta", kg: [1, 3] },
      { name: "um boleto vencido no seu nome", kg: [0.01, 0.05] },
      { name: "o carregador que sumiu lá de casa", kg: [0.05, 0.1] },
      { name: "uma sacola do Assaí", kg: [0.02, 0.1] },
      { name: "o chinelo da sua mãe (corre que ela tá vindo)", kg: [0.3, 0.6] },
    ],
    phrases: [
      "Parabéns, você limpou o rio. O meio ambiente agradece 🌎♻️",
      "Nem o peixe quis papo com você 😔",
      "Pescador de lixo profissional. Pede emprego na prefeitura 🧹",
    ],
  },
  {
    chance: 27,
    emoji: "🐟",
    title: "🐟 *COMUM* 🐟",
    gold: [18, 40],
    items: [
      { name: "um lambari", kg: [0.05, 0.3] },
      { name: "uma tilápia", kg: [0.5, 2] },
      { name: "uma sardinha", kg: [0.05, 0.2] },
      { name: "um bagrinho", kg: [0.2, 1] },
      { name: "um peixe-palhaço que jura que não é o Nemo", kg: [0.1, 0.3] },
    ],
    phrases: [
      "Dá pra um petisco. Pra janta não dá não 🍤",
      "Tira a foto de longe e com o braço esticado que parece maior 📸",
      "Humilde, mas é honesto. Vai pra panela 🍳",
    ],
  },
  {
    chance: 17,
    emoji: "🐠",
    title: "🐠 *RARO* 🐠",
    gold: [55, 110],
    items: [
      { name: "um tucunaré", kg: [3, 9] },
      { name: "um dourado", kg: [5, 20] },
      { name: "um tambaqui", kg: [8, 25] },
      { name: "um peixe-boi (não é peixe, mas ok)", kg: [200, 500] },
    ],
    phrases: [
      "CATCHIN DA BIG ONE 🎉 já pode postar no status",
      "Agora vai contar essa história em todo churrasco pelos próximos 10 anos 🍖",
      "Pescador de respeito. O rio te teme 😤",
    ],
  },
  {
    chance: 8,
    bad: true,
    emoji: "☠️",
    flop: "🎣〰️🤢☠️  (veio lixo tóxico)",
    title: "☠️ *AZAR* ☠️",
    gold: [-20, -2],
    items: [
      { name: "um pneu careca cheio de larva de mosquito" },
      { name: "uma geladeira velha que caiu no rio (e a conta de luz junto)" },
      { name: "um celular molhado que ainda tá te devendo PIX" },
      { name: "um sofá encharcado com um gato bravo em cima" },
      { name: "um carrinho de supermercado enferrujado" },
      { name: "uma sacola de lixo que vazou na sua mão 🤢" },
    ],
    phrases: [
      "Que nojo. Isso aí não vale nada e ainda te custou gold 🤮",
      "Pescou puro prejuízo. O rio te cobrou a limpeza 💸",
      "Azar puro: veio lixo tóxico e levou um naco do seu gold junto ☠️",
    ],
  },
  {
    chance: 8,
    emoji: "👋",
    flop: "🐟👋😵  *TAPA NA CARA!*",
    title: "👋 *FRACASSO* 👋",
    gold: [0, 0],
    phrases: [
      "O peixe pulou da água e te deu um *TAPA NA CARA* 🐟👋 Saiu humilhado e sem janta.",
      "Você puxou a linha e o peixe te deu uma *PEIXADA* na fuça 🐟💥 Respeita o rio.",
    ],
  },
  {
    chance: 7,
    emoji: "💦",
    flop: "🏊💦🌊  *SPLASH!*",
    title: "💦 *FRACASSO* 💦",
    gold: [0, 0],
    phrases: [
      "A vara puxou *VOCÊ* pra dentro do rio 💦 Agora é o peixe que tá pescando você.",
      "Escorregou e caiu na água 🌊 Os peixes tão rindo até agora.",
    ],
  },
  {
    chance: 7,
    emoji: "🦈",
    title: "🦈 *ÉPICO* 🦈",
    gold: [140, 260],
    items: [
      { name: "um tubarão-branco", kg: [600, 1500] },
      { name: "um tubarão-martelo", kg: [200, 450] },
      { name: "o tubarão do Instagram que vende curso de pescaria", kg: [80, 120] },
    ],
    phrases: [
      "Vamos precisar de um barco maior 🚤",
      "Ele te olhou nos olhos e pediu pra ser solto. Você recusou. Sigma 🗿",
    ],
  },
  {
    chance: 3,
    emoji: "🐉",
    title: "🐉 *LENDÁRIO* 🐉",
    gold: [320, 550],
    items: [
      { name: "o pirarucu ancestral do Rio Amazonas", kg: [1000, 3000] },
      { name: "a baleia que engoliu o Pinóquio", kg: [5000, 9000] },
      { name: "o peixe gigante que sua tia jura que viu na lagoa", kg: [2000, 6000] },
    ],
    phrases: [
      "Os pescadores mais velhos falavam dele em sussurros. Era real 😱",
      "O Ibama já tá a caminho 🚓 corre!",
    ],
  },
  {
    chance: 1,
    emoji: "🐳",
    title: "✨ *MÍTICO* ✨",
    gold: [850, 1400],
    items: [
      { name: "um cardume contratado pra te encarar 👀", kg: null },
      { name: "o peixe que te deve 50 reais 💸", kg: null },
      { name: "o rei dos mares, que te pediu desculpa por tudo", kg: null },
    ],
    phrases: [
      "Chance de 1%. Você é a pessoa mais sortuda (ou mais azarada) do grupo 🍀",
      "Ninguém vai acreditar. Nem você 🤯",
    ],
  },
];

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

/** Resultado "azarado": prejuízo (gold negativo) ou fracasso sem nada fisgado. */
function isUnlucky(option) {
  if (option.bad) return true;
  if (option.items) return false;
  const [min, max] = option.gold || [0, 0];
  return min <= 0 && max <= 0;
}

/**
 * Sorteia o que vem do rio. `safe` (0 a ~0,9) é a proteção da vara: corta o peso
 * dos resultados azarados (prejuízo / voltar de mãos vazias) e redistribui essa
 * chance pros resultados bons. Vara melhor = mais difícil pescar prejuízo.
 */
function drawCatch(safe = 0) {
  const factor = Math.max(0, 1 - safe);
  const entries = CATCHES.map((option) => ({
    option,
    weight: option.chance * (isUnlucky(option) ? factor : 1),
  }));
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);

  let roll = Math.random() * total;
  for (const entry of entries) {
    roll -= entry.weight;
    if (roll < 0) return entry.option;
  }

  return CATCHES[0];
}

function rollWeight([min, max]) {
  return min + Math.random() * (max - min);
}

function formatWeight(kg) {
  if (kg < 1) {
    return `${Math.round(kg * 1000)} g`;
  }

  return `${kg.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg`;
}

/**
 * "Linha de fisgada" em texto: a linha cresce (escala log) com o peso, então
 * peixe pesado vem com uma puxada LONGA — substitui o GIF sem pesar o chat.
 */
function reel(kg, emoji) {
  const length =
    kg == null
      ? 8
      : Math.max(2, Math.min(20, Math.round(Math.log10(kg + 1) * 6) + 2));

  return `🎣${"━".repeat(length)}${emoji}`;
}

/** Comentário engraçado do porte do bicho — quanto mais pesado, mais exagero. */
function weightTier(kg) {
  if (kg == null) return "📏 de um tamanho que nem a ciência explica";
  if (kg < 0.5) return "🤏 miudinho, cabe no bolso";
  if (kg < 2) return "🙂 dá pra um petisco";
  if (kg < 10) return "👍 tamanho honesto, serve a janta";
  if (kg < 50) return "😳 peixe GRANDE! segura firme";
  if (kg < 200) return "💪 PESADÃO! chama o parça pra ajudar a puxar";
  if (kg < 1000) return "🏋️ precisa de guincho pra tirar da água";
  if (kg < 5000) return "🚛 vai de caminhão... e reza pro Ibama não ver";
  return "🐋🚨 MONSTRO DOS MARES! isso nem devia existir";
}

export default {
  name: "peixe",
  description: "Joga a vara no rio e vê o que vem: de bota velha a peixe mítico.",
  commands: ["peixe", "pescar", "pesca"],
  usage: `${PREFIX}peixe`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({
    fullArgs,
    isGroup,
    prefix,
    remoteJid,
    sendReact,
    sendReply,
    socket,
    userLid,
    webMessage,
  }) => {
    // ID canônico (mesmo usado no pet e no gold), com queda para o userLid.
    const player = (await getSenderPlayerId(socket, webMessage)) || userLid;

    // Trava de dono (igual ao pet): o botão leva um marcador #<dono>. Se QUEM
    // TOCOU não for o dono do cartão, não pesca — só avisa de quem é o cartão.
    const cardOwnerToken = (fullArgs || "")
      .trim()
      .split(/\s+/)
      .find((word) => word.startsWith("#"));
    if (cardOwnerToken) {
      const cardOwner = cardOwnerToken.slice(1);
      if (cardOwner && cardOwner !== player) {
        return sendReply(
          `🎣 Essa pescaria é do @${onlyNumbers(cardOwner)}! Jogue a sua vara com *${prefix}peixe* 🐟`,
          [cardOwner],
        );
      }
    }

    // Igual ao sendReply, mas com o botão "Pescar de novo" travado pro dono.
    const sendPescaReply = (text, mentions) =>
      socket.sendMessage(
        remoteJid,
        {
          text: `${BOT_EMOJI} ${text}`,
          footer: "🎣 Toque pra pescar de novo",
          buttons: [
            {
              buttonId: `${prefix}peixe #${player}`,
              buttonText: { displayText: "🎣 Pescar de novo" },
            },
          ],
          viewOnce: true,
          ...(mentions?.length ? { mentions } : {}),
        },
        { quoted: JSON.parse(JSON.stringify(webMessage)) },
      );

    // Vara equipada (só onde o RPG está ligado) — define o bônus de ouro, a
    // proteção contra azar e quantas pescarias/hora a pessoa tem direito.
    const rod = isGroup && isActiveRpgGroup(remoteJid) ? equippedRod(remoteJid, player) : null;
    const perks = fishingPerks(rod?.id ?? null);
    const goldMult = perks.goldMult;

    // O limite vale só em grupo (onde existe rank); no pv é livre. Pescar é de
    // graça: é uma das portas de entrada pra começar a ganhar gold.
    if (isGroup) {
      const { allowed, minutesLeft } = registerPlay(`${remoteJid}:${player}`, perks.plays);

      if (!allowed) {
        throw new WarningError(
          `🎣 Calma, pescador! Você já pescou ${perks.plays} vezes nesta última hora. Descanse a vara e volte em ${minutesLeft} min.`,
        );
      }

      // Jogar peixe coloca a pessoa na economia de gold (passa a ganhar o
      // bônus automático por mensagem do dia).
      enrollPlayer(remoteJid, player);
    }

    // Reage na mensagem do pescador. O WhatsApp só aceita 1 emoji por reação,
    // e o 🎣 já é uma vara com o peixe fisgado.
    await sendReact("🎣");

    // Vara melhor corta o azar: menos chance de puxar nada ou tomar prejuízo.
    const result = drawCatch(perks.safe);
    const mention = `@${onlyNumbers(userLid)}`;

    let visual;
    let body;
    let caught = null;

    if (result.bad) {
      // Azar: veio lixo ruim. Não conta como peixe (não entra no peso do
      // rank) e ainda tira um pouco de gold logo abaixo.
      const item = pick(result.items);

      caught = { kg: 0, name: null };
      visual = result.flop;
      body = `${mention} jogou a vara e puxou *${item.name}*...\n\n${pick(result.phrases)}`;
    } else if (result.items) {
      const item = pick(result.items);
      const kg = item.kg ? rollWeight(item.kg) : null;
      const weight = kg !== null ? formatWeight(kg) : "peso incalculável";

      caught = { kg, name: item.name };
      visual = reel(kg, result.emoji);
      body = `${mention} jogou a vara e fisgou *${item.name}*!\n⚖️ ${weight} · ${weightTier(kg)}\n\n${pick(result.phrases)}`;
    } else {
      // Fracasso (tapa/caiu): conta a tentativa, mas não fisgou nada.
      caught = { kg: 0, name: null };
      visual = result.flop;
      body = `${mention} jogou a vara e...\n\n${pick(result.phrases)}`;
    }

    // Gold pela raridade do que veio (só em grupo, onde há economia).
    let goldEarned = 0;
    if (isGroup) {
      addFishingCatch(remoteJid, player, caught);

      const [min, max] = result.gold || [0, 0];
      if (min !== 0 || max !== 0) {
        let delta = min + Math.floor(Math.random() * (max - min + 1));
        // O bônus da vara multiplica só o GANHO (gold positivo), nunca a perda.
        if (delta > 0) delta = Math.max(1, Math.round(delta * goldMult));
        if (delta !== 0) {
          // addGold trava em zero, então a perda real nunca deixa negativo.
          const before = getGold(remoteJid, player);
          const after = addGold(remoteJid, player, delta);
          goldEarned = after - before;
        }
      }
    }

    // RPG: quem joga pode fisgar um tesouro junto (a vara melhora a chance).
    let treasureLine = "";
    if (isGroup && !result.bad && result.items && isActiveRpgGroup(remoteJid)) {
      const treasure = rollFishingTreasure(remoteJid, player);
      if (treasure) {
        const how = treasure.usable
          ? `foi pra mochila (*${prefix || PREFIX}r usar*)`
          : `vale ${treasure.sell} gold (*${prefix || PREFIX}r vender ${treasure.id}*)`;
        treasureLine = `\n\n🎁 *TESOURO!* Junto veio ${treasure.emoji} *${treasure.name}*\n${treasure.rarityEmoji} ${treasure.rarityLabel} · ${how}`;
      }
    }

    const goldLine =
      goldEarned > 0
        ? `\n🪙 +${goldEarned} gold`
        : goldEarned < 0
          ? `\n🪙 ${goldEarned} gold`
          : "";

    // Mostra qual vara o pescador está usando e o bônus de ouro dela (só com o
    // RPG ligado). Sem vara comprada, a "Vara Padrão"; com vara equipada, o nome.
    let rodLine = "";
    if (rod) {
      const bonusPct = Math.round((goldMult - 1) * 100);
      const extras = [`+${bonusPct}% 🪙`, `${perks.plays}/h`];
      if (perks.safe > 0) extras.push(`🛡️ -${Math.round(perks.safe * 100)}% azar`);
      rodLine = `🎣 Sua vara: ${rod.emoji} *${rod.name}* · ${extras.join(" · ")}\n`;
    }

    await sendPescaReply(
      `🎣 *PESCARIA* 🎣\n${result.title}\n${rodLine}\n${visual}\n\n${body}${goldLine}${treasureLine}`,
      [userLid],
    );
  },
};
