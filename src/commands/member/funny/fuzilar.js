/**
 * /fuzilar: manda o pelotão de fuzilamento em alguém, de brincadeira.
 *
 * Os VIP_NUMBERS não podem ser fuzilados: as balas voltam em quem mandou.
 *
 * @author bot_marc
 */
import path from "node:path";
import { PREFIX } from "../../../config.js";
import { InvalidParameterError } from "../../../errors/index.js";
import {
  FUNNY_DIR,
  getMeterTarget,
  isVipTarget,
} from "../../../utils/funnyMeter.js";
import { getRandomNumber, onlyNumbers } from "../../../utils/index.js";

const GIF = path.resolve(FUNNY_DIR, "fuzilar.mp4");

const PHRASES = [
  "Preparar... apontar... FOGO! 💥",
  "O pelotão não errou nenhum tiro. 🎯",
  "Últimas palavras? Não deu tempo. ⚰️",
  "Virou peneira. 🕳️",
  "Nem o colete salvou. 🦺💥",
  "Descanse em paz (ou não). 🪦",
];

const pick = (list) => list[getRandomNumber(0, list.length - 1)];

export default {
  name: "fuzilar",
  description: "Manda o pelotão de fuzilamento em alguém (brincadeira).",
  commands: ["fuzilar", "fuzila", "fuzilamento"],
  usage: `${PREFIX}fuzilar @usuario`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async (props) => {
    const { args, isReply, sendGifFromFile, socket, userLid } = props;

    if (!args.length && !isReply) {
      throw new InvalidParameterError(
        "Você precisa mencionar ou responder alguém para fuzilar!",
      );
    }

    const { targetLid, targetJids } = getMeterTarget(props);
    const shooter = `@${onlyNumbers(userLid)}`;
    const target = `@${onlyNumbers(targetLid)}`;

    if (await isVipTarget(socket, targetJids)) {
      await sendGifFromFile(
        GIF,
        `🪖 *FUZILAMENTO* 🪖\n\n${shooter} tentou fuzilar ${target}...\n\n` +
          `mas as balas desviaram e voltaram! 🔄💥\n${shooter} foi fuzilado pelo próprio pelotão. ⚰️`,
        [userLid, targetLid],
      );

      return;
    }

    await sendGifFromFile(
      GIF,
      `🪖 *FUZILAMENTO* 🪖\n\n${shooter} mandou o pelotão em ${target}!\n\n${pick(PHRASES)}`,
      [userLid, targetLid],
    );
  },
};
