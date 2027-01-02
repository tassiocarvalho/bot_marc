import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { proto } from "baileys";
import { findCommandImport } from "../utils/index.js";

const html = fs.readFileSync(
  new URL("../../assets/games/2048.html", import.meta.url),
  "utf8",
);

describe("/2048", () => {
  it("é encontrado pelo despachante e envia o jogo no chat do pedido", async () => {
    const { type, command } = await findCommandImport("2048");
    assert.equal(type, "member");

    const sent = [];
    await command.handle({
      remoteJid: "1@g.us",
      socket: {
        user: { id: "999:1@s.whatsapp.net" },
        relayMessage: async (...args) => sent.push(args),
      },
    });

    assert.equal(sent.length, 1);
    const [jid, message, { messageId }] = sent[0];
    assert.equal(jid, "1@g.us");
    assert.ok(messageId);

    const decoded = proto.Message.decode(proto.Message.encode(message).finish());
    const { unifiedResponse } =
      decoded.botForwardedMessage.message.richResponseMessage;
    const { sections } = JSON.parse(
      Buffer.from(unifiedResponse.data).toString("utf8"),
    );
    assert.equal(sections[0].view_model.primitive.payload, html);
  });

  it("o cartão é autossuficiente e leva o crédito", () => {
    assert.doesNotMatch(html, /https?:\/\//);
    assert.match(html, /Desenvolvido por T\.C Rodrigues/);
  });
});
