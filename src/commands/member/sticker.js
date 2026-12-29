/**
 * Desenvolvido por: bot_marc
 * Implementação dos metadados feita por: bot_marc
 *
 * @author bot_marc
 */
import { PREFIX } from "../../config.js";
import { InvalidParameterError, WarningError } from "../../errors/index.js";
import { createSticker } from "../../services/sticker.js";
import { isUnavailableViewOnce } from "../../utils/index.js";

export default {
  name: "sticker",
  description:
    "Cria figurinhas de imagem, gif ou vídeo (vídeo longo usa os primeiros 10 segundos).",
  commands: ["f", "s", "sticker", "fig"],
  usage: `${PREFIX}sticker (marque ou responda uma imagem/gif/vídeo)`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async (paramsHandler) => {
    const { isImage, isVideo, sendWaitReact, sendSuccessReact, webMessage } =
      paramsHandler;

    if (!isImage && !isVideo) {
      throw new InvalidParameterError(
        `Você precisa marcar ou responder a uma imagem/gif/vídeo!`
      );
    }

    // Visualização única: o WhatsApp não entrega a mídia pro bot (chega
    // "unavailable"), então não dá pra baixar. Avisa rápido em vez de tentar
    // baixar 3x e falhar com erro técnico.
    if (isUnavailableViewOnce(webMessage)) {
      throw new WarningError(
        "Isso é de *visualização única* e o WhatsApp não libera a mídia dela pro bot, então não consigo transformar em figurinha. 😕\n\nPeça pra reenviarem como foto/vídeo *normal* que eu faço na hora!"
      );
    }

    await sendWaitReact();
    await createSticker(paramsHandler);
    await sendSuccessReact();
  },
};
