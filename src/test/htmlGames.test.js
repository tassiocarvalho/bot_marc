import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import { proto } from "baileys";
import { findCommandImport, formatCommand } from "../utils/index.js";

const GAMES = {
  2048: ["2048"],
  "campo-minado": ["campominado", "campo-minado", "minado", "campo", "mina"],
};

for (const [game, aliases] of Object.entries(GAMES)) {
  const html = fs.readFileSync(
    new URL(`../../assets/games/${game}.html`, import.meta.url),
    "utf8",
  );

  describe(`jogo ${game}`, () => {
    for (const alias of aliases) {
      it(`/${alias} envia o jogo no chat do pedido`, async () => {
        const { type, command } = await findCommandImport(formatCommand(alias));
        assert.equal(type, "member");
        assert.equal(command.name, game);

        const sent = [];
        await command.handle({
          remoteJid: "1@g.us",
          prefix: "/",
          fullArgs: "",
          webMessage: { key: { participant: "sem-partida@lid" } },
          socket: {
            user: { id: "999:1@s.whatsapp.net" },
            relayMessage: async (...args) => sent.push(args),
          },
        });

        assert.equal(sent.length, 1);
        const [jid, message, { messageId }] = sent[0];
        assert.equal(jid, "1@g.us");
        assert.ok(messageId);

        const decoded = proto.Message.decode(
          proto.Message.encode(message).finish(),
        );
        const { unifiedResponse } =
          decoded.botForwardedMessage.message.richResponseMessage;
        const { sections } = JSON.parse(
          Buffer.from(unifiedResponse.data).toString("utf8"),
        );
        // O jogo recebe os dados de quem pediu; o resto do jogo não muda.
        const withoutBot = (page) => page.replace(/const BOT = .*;/, "");
        assert.equal(
          withoutBot(sections[0].view_model.primitive.payload),
          withoutBot(html),
        );
      });
    }

    it("o cartão é autossuficiente, ajusta a altura e leva o crédito", () => {
      assert.doesNotMatch(html, /https?:\/\//);
      assert.match(html, /AndroidBridge\.updateSize/);
      assert.match(html, /Desenvolvido por T\.C Rodrigues/);
    });
  });
}
