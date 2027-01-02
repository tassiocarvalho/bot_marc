/**
 * /2048: jogo 2048 jogável dentro do próprio balão (só no Android).
 * /2048 <código>: guarda a partida copiada pelo botão "Salvar partida".
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { handleHtmlGame } from "../../../services/htmlGameSaves.js";

export default {
  name: "2048",
  description:
    "Jogue 2048 dentro da conversa (só no WhatsApp do Android). Toque em Salvar partida e cole o código no chat para continuar depois.",
  commands: ["2048"],
  usage: `${PREFIX}2048 ou ${PREFIX}2048 código`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: (props) => handleHtmlGame("2048", props.fullArgs, props),
};
