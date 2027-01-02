/**
 * Cartão HTML interativo dentro do balão do WhatsApp.
 *
 * Usa o formato (não documentado pela Meta) das respostas ricas da Meta AI.
 * Só o WhatsApp do Android desenha o cartão, e a página roda isolada: sem
 * internet, sem armazenamento e sem como avisar o bot. Ela precisa ter uma
 * altura fixa em px, senão o balão corta o conteúdo.
 *
 * @author bot_marc
 */
import { generateMessageIDV2 } from "baileys";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { ASSETS_DIR } from "../config.js";

export function buildHtmlCardMessage(html) {
  const unifiedResponse = {
    response_id: randomUUID(),
    sections: [
      {
        view_model: {
          primitive: {
            payload: html,
            trusted_sources: [],
            __typename: "GenAIaeacdsnwHtmlPrimitive",
          },
          __typename: "GenAISingleLayoutViewModel",
        },
      },
    ],
  };

  return {
    messageContextInfo: {
      deviceListMetadata: {},
      deviceListMetadataVersion: 2,
      botMetadata: {
        messageDisclaimerText: "",
        richResponseSourcesMetadata: { sources: [] },
      },
    },
    botForwardedMessage: {
      message: {
        richResponseMessage: {
          messageType: 1,
          submessages: [],
          unifiedResponse: { data: Buffer.from(JSON.stringify(unifiedResponse)) },
          contextInfo: {
            forwardingScore: 1,
            isForwarded: true,
            forwardedAiBotMessageInfo: { botJid: "0@bot" },
            forwardOrigin: 4,
          },
        },
      },
    },
  };
}

export async function sendHtmlCard(socket, remoteJid, html) {
  await socket.relayMessage(remoteJid, buildHtmlCardMessage(html), {
    messageId: generateMessageIDV2(socket.user?.id),
  });
}

/** Lê um jogo de assets/games (nome do arquivo sem ".html"). */
export function readHtmlGame(game) {
  return fs.readFile(path.resolve(ASSETS_DIR, "games", `${game}.html`), "utf8");
}

export async function sendHtmlGame(socket, remoteJid, game) {
  await sendHtmlCard(socket, remoteJid, await readHtmlGame(game));
}
