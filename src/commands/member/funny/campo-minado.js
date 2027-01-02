/**
 * /campominado: Campo Minado jogável dentro do próprio balão (só no Android).
 * /campominado <código>: guarda a partida copiada pelo botão "Salvar partida".
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { handleHtmlGame } from "../../../services/htmlGameSaves.js";

export default {
  name: "campo-minado",
  description:
    "Jogue Campo Minado dentro da conversa (só no WhatsApp do Android). Toque em Salvar partida e cole o código no chat para continuar depois.",
  commands: ["campo-minado", "minado", "campo", "mina"],
  usage: `${PREFIX}campominado ou ${PREFIX}campominado código`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: (props) =>
    // "/campo minado": a segunda palavra é parte do nome, não um código.
    handleHtmlGame("campo-minado", props.fullArgs.replace(/^\s*minado\b/i, ""), props),
};
