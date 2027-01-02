/**
 * Desenvolvido por: bot_marc
 *
 * Reage com 🎉. O efeito de tela cheia e a vibração são do próprio WhatsApp:
 * ele toca para quem está com o chat aberto e a mensagem reagida visível.
 *
 * @author bot_marc
 */
import { PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";

const PARTY_EMOJI = "🎉";
const COOLDOWN_MS = 20_000;

const lastPartyByChat = new Map();

const jidUser = (jid) => String(jid || "").split("@")[0].split(":")[0];

/** Chave da mensagem respondida ou, sem resposta, a do próprio comando. */
function getTargetKey({ socket, remoteJid, webMessage }) {
  const quoted = Object.values(webMessage.message || {}).find(
    (content) => content?.contextInfo?.stanzaId
  )?.contextInfo;

  if (!quoted) return webMessage.key;

  const botIds = [socket?.user?.id, socket?.user?.lid].map(jidUser);

  return {
    remoteJid,
    id: quoted.stanzaId,
    participant: quoted.participant,
    fromMe: botIds.includes(jidUser(quoted.participant)),
  };
}

export default {
  name: "festa",
  description: "Solta o efeito de festa 🎉 do WhatsApp em uma mensagem",
  commands: ["festa", "confete"],
  usage: `${PREFIX}festa (ou responda uma mensagem com ${PREFIX}festa)`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({ socket, remoteJid, webMessage, rawReact, sendReact }) => {
    const now = Date.now();
    const remaining =
      (lastPartyByChat.get(remoteJid) ?? -Infinity) + COOLDOWN_MS - now;

    if (remaining > 0) {
      throw new WarningError(
        `A festa acabou de rolar! Espere ${Math.ceil(remaining / 1000)}s.`
      );
    }

    // Marca antes do envio para dois pedidos juntos não passarem.
    lastPartyByChat.set(remoteJid, now);

    const key = getTargetKey({ socket, remoteJid, webMessage });

    try {
      if (key.id === webMessage.key.id) {
        // sendReact evita que o ✅ automático apague o 🎉.
        await sendReact(PARTY_EMOJI);
      } else {
        // rawReact deixa o ✅ automático sair na mensagem do comando.
        await rawReact(PARTY_EMOJI, key);
      }
    } catch (error) {
      lastPartyByChat.delete(remoteJid);
      throw error;
    }
  },
};
