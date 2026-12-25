/**
 * /rankgay: sorteia 5 membros do grupo e monta um "top 5 mais gays",
 * de brincadeira, marcando cada um com uma porcentagem e uma frase.
 *
 * O bot e os VIP_NUMBERS (imunes no /gay) nunca entram no rank.
 *
 * @author bot_marc
 */
import path from "node:path";
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import { FUNNY_DIR, isVipTarget } from "../../../utils/funnyMeter.js";
import { getRandomNumber, onlyNumbers } from "../../../utils/index.js";

const TOP_SIZE = 5;
const GIF = path.resolve(FUNNY_DIR, "gay", "100.mp4");

const POSITIONS = ["👑", "🥈", "🥉", "4️⃣", "5️⃣"];

const PHRASES = [
  "o armário virou closet e tem glitter até no RG ✨",
  "sabe todas as coreografias da Anitta e jura que é só ritmo 💃",
  "dorme de conchinha com o parça \"porque tava frio\" 🛏️",
  "quase beijou o amigo na resenha e culpou a cerveja 🍺💋",
  "já foi visto no trio elétrico da Parada com leque na mão 🪭",
  "chama os amigos de \"amiga\" e acha que ninguém percebeu 💅",
  "abraça os brothers com um carinho um pouquinho demais 🫂",
  "tem playlist só de diva pop e ouve no talo no banho 🎤",
  "o radar apitou tão alto que quebrou 📡💥",
  "diz que é hétero, mas escondeu o rosto quando viu esse rank 🙈",
  "elogia o look dos amigos com detalhes demais 👀",
  "já pediu pro amigo passar protetor nas costas \"só pra ajudar\" 🧴",
];

const TITLES = [
  "🏳️‍🌈 *RANK GAY DO GRUPO* 🏳️‍🌈",
  "🌈 *TOP 5 MAIS GAYS DO GRUPO* 🌈",
  "🏳️‍🌈 *O GAYMETRO FEZ A VARREDURA* 🏳️‍🌈",
];

const ENDINGS = [
  "_O gaymetro não erra, só revela_ 🌈",
  "_Resultado auditado pela comissão do arco-íris_ 🏳️‍🌈",
  "_Quem reclamar vai pro primeiro lugar no próximo_ 😏",
];

function shuffle(list) {
  const copy = [...list];

  for (let i = copy.length - 1; i > 0; i--) {
    const j = getRandomNumber(0, i);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }

  return copy;
}

function pick(list) {
  return list[getRandomNumber(0, list.length - 1)];
}

/** "5575...:12@s.whatsapp.net" -> "5575..." */
function jidUser(jid) {
  return String(jid || "")
    .split("@")[0]
    .split(":")[0];
}

function participantJids(participant) {
  return [participant.id, participant.phoneNumber, participant.lid].filter(
    Boolean,
  );
}

/** Porcentagens decrescentes: o 1º lugar sempre é o mais alto. */
function rankPercentages(size) {
  const values = new Set();

  while (values.size < size) {
    values.add(getRandomNumber(70, 100));
  }

  return [...values].sort((a, b) => b - a);
}

export default {
  name: "rankgay",
  description: "Sorteia, de brincadeira, o top 5 mais gays do grupo.",
  commands: ["rankgay", "rank-gay", "topgay", "top-gay"],
  usage: `${PREFIX}rankgay`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ isGroup, getGroupParticipants, sendGifFromFile, socket }) => {
    if (!isGroup) {
      throw new WarningError("O rankgay só funciona em grupos!");
    }

    const botUsers = new Set(
      [socket.user?.id, socket.user?.lid].filter(Boolean).map(jidUser),
    );

    const participants = (await getGroupParticipants()).filter(
      (participant) =>
        !participantJids(participant).some((jid) => botUsers.has(jidUser(jid))),
    );

    const chosen = [];

    for (const participant of shuffle(participants)) {
      if (chosen.length >= TOP_SIZE) {
        break;
      }

      if (await isVipTarget(socket, participantJids(participant))) {
        continue;
      }

      chosen.push(participant.id);
    }

    if (chosen.length < 2) {
      throw new WarningError(
        "Esse grupo tem pouca gente pra fazer o rank! 🏳️‍🌈",
      );
    }

    const percentages = rankPercentages(chosen.length);
    const phrases = shuffle(PHRASES);

    const lines = chosen.map(
      (jid, index) =>
        `${POSITIONS[index]} @${onlyNumbers(jid)} — *${percentages[index]}%* gay\n` +
        `      ${phrases[index]}`,
    );

    await sendGifFromFile(
      GIF,
      `${pick(TITLES)}\n━━━━━━━━━━━━━\n${lines.join("\n\n")}\n━━━━━━━━━━━━━\n${pick(ENDINGS)}`,
      chosen,
    );
  },
};
