/**
 * /2048: jogo 2048 jogável dentro do próprio balão (só no Android).
 * /2048 <código>: guarda a partida copiada pelo botão "Salvar partida".
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { InvalidParameterError } from "../../../errors/index.js";
import { read2048Code, send2048 } from "../../../services/game2048.js";
import { save2048 } from "../../../utils/database.js";
import { errorLog } from "../../../utils/logger.js";
import { getSenderPlayerId } from "../../../utils/playerId.js";

export default {
  name: "2048",
  description:
    "Jogue 2048 dentro da conversa (só no WhatsApp do Android). Toque em Salvar partida e cole o código no chat para continuar depois.",
  commands: ["2048"],
  usage: `${PREFIX}2048 ou ${PREFIX}2048 código`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({
    socket,
    remoteJid,
    webMessage,
    fullArgs,
    prefix,
    isGroup,
    userLid,
    reactionState,
    deleteMessage,
    sendText,
  }) => {
    // No privado não há participante: o próprio chat identifica a pessoa.
    const playerId = (await getSenderPlayerId(socket, webMessage)) ?? remoteJid;

    if (!fullArgs.trim()) {
      await send2048({
        socket,
        remoteJid,
        playerId,
        prefix,
        name: webMessage.pushName,
      });
      return;
    }

    const { save, error } = read2048Code(playerId, fullArgs);
    if (error === "invalid") {
      throw new InvalidParameterError(
        "Esse código não está certo. Toque em *Salvar partida* no jogo e cole o código inteiro.",
      );
    }

    const saved = save && save2048(playerId, save);

    // No grupo o código some do chat (se o bot for admin) e a resposta vai
    // solta, com menção: citar a mensagem mostraria o código de novo.
    let mention = "";
    if (isGroup) {
      mention = `@${userLid.split("@")[0]} `;
      if (reactionState) reactionState.reacted = true; // sem ✅ em mensagem apagada
      await deleteMessage(webMessage.key).catch((err) =>
        errorLog(`/2048: não consegui apagar o código: ${err.message}`),
      );
    }

    await sendText(
      saved
        ? `${mention}*partida salva!*\nPontos: ${saved.score}\nRecorde: ${saved.best}\n\nMande ${prefix}2048 para continuar de onde parou.`
        : `${mention}esse código é do jogo de outra pessoa. Mande ${prefix}2048 para jogar e salvar o seu.`,
      isGroup ? [userLid] : undefined,
    );
  },
};
