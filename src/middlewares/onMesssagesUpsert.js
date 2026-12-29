/**
 * Evento chamado quando uma mensagem
 * é enviada para o grupo do WhatsApp
 *
 * @author bot_marc
 */
import { DEVELOPER_MODE } from "../config.js";
import { badMacHandler } from "../utils/badMacHandler.js";
import { checkIfMemberIsMuted } from "../utils/database.js";
import { dynamicCommand } from "../utils/dynamicCommand.js";
import {
  GROUP_PARTICIPANT_ADD,
  GROUP_PARTICIPANT_LEAVE,
  isAddOrLeave,
  isAllowedPrivateChat,
  isAtLeastMinutesInPast,
  isGroup,
} from "../utils/index.js";
import { loadCommonFunctions } from "../utils/loadCommonFunctions.js";
import { errorLog, infoLog } from "../utils/logger.js";
import { handleRpsPrivateMessage } from "../services/rock-paper-scissors.js";
import { shouldBlockMessage } from "../services/subscription.js";
import { customMiddleware } from "./customMiddleware.js";
import { messageHandler } from "./messageHandler.js";
import { recordMessageEnvelope } from "../utils/messageEnvelopeRegistry.js";
import { rememberMessage } from "../utils/mediaMessageCache.js";
import { hasPaymentMessage } from "../utils/paymentMessage.js";
import { handleAfkReferences } from "./afkHandler.js";
import { onGroupParticipantsUpdate } from "./onGroupParticipantsUpdate.js";

const privadosBloqueados = new Set();

// O WhatsApp/baileys de vez em quando entrega a mesma mensagem duas vezes
// (reconexão no meio de um comando demorado, retry de descriptografia,
// "notify" seguido de "append"). Sem isso o comando roda de novo e sai
// figurinha/resposta duplicada. Guarda o id por alguns minutos.
const DUPLICATE_WINDOW_MS = 10 * 60_000;
const mensagensVistas = new Map();

function isDuplicateMessage(webMessage) {
  const { id, remoteJid } = webMessage?.key || {};

  // Só conta mensagem com conteúdo: a versão "ainda criptografada" chega sem
  // message e não pode bloquear a versão boa que vem depois.
  if (!id || !webMessage?.message) {
    return false;
  }

  const chave = `${remoteJid}|${id}`;
  const agora = Date.now();

  for (const [vista, quando] of mensagensVistas) {
    if (agora - quando < DUPLICATE_WINDOW_MS) break;
    mensagensVistas.delete(vista);
  }

  if (mensagensVistas.has(chave)) {
    return true;
  }

  mensagensVistas.set(chave, agora);
  return false;
}

export async function onMessagesUpsert({ socket, messages, startProcess }) {
  if (!messages.length) {
    return;
  }

  for (const webMessage of messages) {
    if (DEVELOPER_MODE) {
      infoLog(
        `\n\n⪨========== [ MENSAGEM RECEBIDA ] ==========⪩ \n\n${JSON.stringify(
          messages,
          null,
          2,
        )}`,
      );
    }

    try {
      const remoteJid = webMessage?.key?.remoteJid;
      const emGrupo = !!remoteJid && isGroup(remoteJid);

      // Guarda a mensagem original se tiver mídia (inclusive visualização
      // única): a cópia citada perde as chaves de download, então o /s numa
      // visualização única recupera a original daqui pelo stanzaId.
      rememberMessage(webMessage);

      // Jokenpo: a escolha secreta chega no privado e e aceita mesmo de
      // numeros fora do allowlist, mas so de quem esta numa partida.
      if (!emGrupo && (await handleRpsPrivateMessage(socket, webMessage))) {
        continue;
      }

      // Fora de grupo o bot so responde aos numeros de ALLOWED_PRIVATE_NUMBERS.
      // Lista vazia = nada passa no privado, que era o comportamento anterior.
      if (!emGrupo && !isAllowedPrivateChat(webMessage?.key)) {
        // Loga uma vez por JID: sem isso, quando o allowlist nao casa nao ha
        // como saber qual identificador o WhatsApp realmente mandou.
        if (!privadosBloqueados.has(remoteJid)) {
          privadosBloqueados.add(remoteJid);
          infoLog(
            `Mensagem privada bloqueada. remoteJid="${remoteJid}" remoteJidAlt="${
              webMessage?.key?.remoteJidAlt || "(nenhum)"
            }" — para liberar, adicione em ALLOWED_PRIVATE_NUMBERS.`,
          );
        }

        continue;
      }

      if (isDuplicateMessage(webMessage)) {
        infoLog(
          `Mensagem repetida ignorada: ${webMessage.key.id} em ${remoteJid}.`,
        );
        continue;
      }

      const timestamp = webMessage.messageTimestamp;

      // Registra o envelope (id -> autor/estado) de TODA mensagem de grupo,
      // para corroborar marcações de pagamento e impedir forja (banir inocente).
      if (emGrupo) {
        recordMessageEnvelope(webMessage, hasPaymentMessage(webMessage));
      }

      // Mensalidade vencida (passada a carência): o bot ignora tudo no
      // grupo, menos o /pagar e o /assinatura.
      if (emGrupo && (await shouldBlockMessage(socket, webMessage))) {
        continue;
      }

      if (webMessage?.message) {
        messageHandler(socket, webMessage);
      }

      if (isAtLeastMinutesInPast(timestamp)) {
        continue;
      }

      if (emGrupo && isAddOrLeave.includes(webMessage.messageStubType)) {
        let action = "";
        if (webMessage.messageStubType === GROUP_PARTICIPANT_ADD) {
          action = "add";
        } else if (webMessage.messageStubType === GROUP_PARTICIPANT_LEAVE) {
          action = "remove";
        }

        await customMiddleware({
          socket,
          webMessage,
          type: "participant",
          action,
          data: webMessage.messageStubParameters[0],
          commonFunctions: null,
        });

        await onGroupParticipantsUpdate({
          data: webMessage.messageStubParameters[0],
          remoteJid: webMessage.key.remoteJid,
          socket,
          action,
        });

        return;
      }
      if (
        emGrupo &&
        checkIfMemberIsMuted(
          webMessage?.key?.remoteJid,
          webMessage?.key?.participant?.replace(/:[0-9][0-9]|:[0-9]/g, ""),
        )
      ) {
        try {
          const { id, remoteJid, participant } = webMessage.key;

          const deleteKey = {
            remoteJid,
            fromMe: false,
            id,
            participant,
          };

          await socket.sendMessage(remoteJid, { delete: deleteKey });
        } catch (error) {
          errorLog(
            `Erro ao deletar mensagem de membro silenciado, provavelmente eu não sou administrador do grupo! ${error.message}`,
          );
        }

        return;
      }

      const commonFunctions = loadCommonFunctions({ socket, webMessage });

      if (!commonFunctions) {
        continue;
      }

      await customMiddleware({
        socket,
        webMessage,
        type: "message",
        commonFunctions,
      });

      await handleAfkReferences({ webMessage, commonFunctions });

      await dynamicCommand(commonFunctions, startProcess);
    } catch (error) {
      if (badMacHandler.handleError(error, "message-processing")) {
        continue;
      }

      if (badMacHandler.isSessionError(error)) {
        errorLog(`Erro de sessão ao processar mensagem: ${error.message}`);
        continue;
      }

      errorLog(
        `Erro ao processar mensagem: ${error.message} | Stack: ${error.stack}`,
      );

      continue;
    }
  }
}
