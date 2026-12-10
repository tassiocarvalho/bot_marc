import { PREFIX } from "../../config.js";
import { InvalidParameterError } from "../../errors/index.js";

export default {
  name: "hide-tag",
  description: "Este comando marcará todos do grupo",
  commands: ["hide-tag", "hidetag", "hidtag", "hide", "to-tag", "marcar", "marca", "tag-all", "todos"],
  usage: `${PREFIX}hidetag motivo

ou

${PREFIX}hidetag (respondendo a mensagem que quer divulgar)`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({
    fullArgs,
    replyText,
    socket,
    remoteJid,
    sendReact,
  }) => {
    const message = (fullArgs || replyText || "").trim();

    if (!message) {
      throw new InvalidParameterError(
        "Escreva a mensagem ou responda a mensagem que quer divulgar!",
      );
    }

    const { participants } = await socket.groupMetadata(remoteJid);
    const mentions = participants.map(({ id }) => id);

    await sendReact("📢");

    // Só a mensagem, sem "Marcando todos" nem o emoji do bot: a marcação vai
    // escondida nas mentions, então todos são notificados mesmo assim.
    await socket.sendMessage(remoteJid, { text: message, mentions });
  },
};
