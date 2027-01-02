import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import command from "../commands/member/funny/2048.js";
import { sign } from "../services/game2048.js";

const BODY = "b100000000000000-fa0-fa0";
const SAVE = { g: [2048, 2, ...Array(14).fill(0)], score: 19800, best: 19800 };

function setup({ group = "1@g.us", player, prefix = "/", name = "Ana" } = {}) {
  const replies = [];
  const cards = [];
  const run = (fullArgs = "") =>
    command.handle({
      fullArgs,
      prefix,
      remoteJid: group,
      webMessage: { key: { participant: player }, pushName: name },
      sendReply: async (text) => replies.push(text),
      socket: {
        user: { id: "999:1@s.whatsapp.net" },
        relayMessage: async (_jid, message) => {
          const { data } =
            message.botForwardedMessage.message.richResponseMessage.unifiedResponse;
          cards.push(JSON.parse(data).sections[0].view_model.primitive.payload);
        },
      },
    });
  /** Pede o jogo e devolve o que o bot pôs no cartão. */
  const open = async () => {
    await run();
    return JSON.parse(/const BOT = (.*);/.exec(cards.at(-1))[1]);
  };
  /** Código que o cartão desta pessoa geraria. */
  const code = async (body = BODY) => `${body}-${sign((await open()).key, body)}`;
  return { run, open, code, replies, cards };
}

const newPlayer = () => `teste-${randomUUID()}@lid`;

describe("partida salva do /2048", () => {
  it("salva e reabre a partida da pessoa em qualquer grupo", async () => {
    const player = newPlayer();
    const game = setup({ player });
    assert.equal((await game.open()).saved, null);

    await game.run(` ${(await game.code()).toUpperCase()} `);
    assert.match(game.replies[0], /Pontos: 19800/);
    assert.deepEqual((await setup({ player, group: "2@g.us" }).open()).saved, SAVE);
  });

  it("recusa o código de outra pessoa, sem mexer em ninguém", async () => {
    const owner = setup({ player: newPlayer() });
    const thief = setup({ player: newPlayer() });
    const stolen = await owner.code();
    await owner.run(stolen);

    await assert.rejects(thief.run(stolen), /outra pessoa/); // nunca jogou
    await thief.open();
    await assert.rejects(thief.run(stolen), /outra pessoa/); // já tem chave própria

    assert.equal(thief.replies.length, 0);
    assert.equal((await thief.open()).saved, null);
    assert.deepEqual((await owner.open()).saved, SAVE);
  });

  it("recusa código alterado, cortado ou impossível", async () => {
    const game = setup({ player: newPlayer() });
    const good = await game.code();
    await game.run(good);
    for (const bad of [
      good.replace("b1", "b2"),
      good.replace("-fa0-", "-fa1-"),
      good.slice(0, -1),
      await game.code("1100000000000000-zz-zz"), // pontos impossíveis
      await game.code("0000000000000000-0-0"), // tabuleiro vazio
      await game.code("b100000000000000-fa0-1"), // recorde menor que os pontos
      "oi",
    ]) {
      await assert.rejects(game.run(bad), /não está certo/, bad);
    }
    assert.deepEqual((await game.open()).saved, SAVE);
  });

  it("o recorde não diminui", async () => {
    const game = setup({ player: newPlayer() });
    await game.run(await game.code());
    await game.run(await game.code("2100000000000000-4-4"));
    const { saved } = await game.open();
    assert.deepEqual([saved.score, saved.best], [4, 19800]);
  });

  it("nome e prefixo entram só como texto", async () => {
    const name = '</script>"$&';
    const game = setup({ player: newPlayer(), prefix: "$", name });
    const bot = await game.open();
    assert.equal(bot.owner, name);
    assert.equal(bot.command, "$2048");
    assert.equal(game.cards[0].split("</script>").length, 2);
  });

  it("no privado identifica a pessoa pelo chat", async () => {
    const game = setup({ group: newPlayer() });
    await game.run(await game.code());
    assert.deepEqual((await game.open()).saved, SAVE);
  });
});
