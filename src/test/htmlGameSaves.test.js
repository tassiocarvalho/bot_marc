import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import game2048 from "../commands/member/funny/2048.js";
import minesweeper from "../commands/member/funny/campo-minado.js";
import { sign } from "../services/htmlGameSaves.js";

const BODY = "b100000000000000-fa0-fa0";
const SAVE = { g: [2048, 2, ...Array(14).fill(0)], score: 19800, best: 19800 };

function setup({ group = "1@g.us", player, prefix = "/", name = "Ana", canDelete = true, command = game2048 } = {}) {
  const replies = [];
  const mentions = [];
  const deleted = [];
  const reactionState = { reacted: false };
  const cards = [];
  const run = (fullArgs = "") =>
    command.handle({
      fullArgs,
      prefix,
      remoteJid: group,
      webMessage: { key: { id: fullArgs, participant: player }, pushName: name },
      isGroup: group.endsWith("@g.us"),
      userLid: player,
      reactionState,
      deleteMessage: async (key) => {
        if (!canDelete) throw new Error("não é admin");
        deleted.push(key.id);
      },
      sendText: async (text, mentioned) => {
        replies.push(text);
        mentions.push(mentioned);
      },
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
  return { run, open, code, replies, mentions, deleted, reactionState, cards };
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

    await thief.run(stolen); // nunca jogou
    await thief.open();
    await thief.run(stolen); // já tem chave própria

    assert.equal(thief.replies.length, 2);
    for (const reply of thief.replies) assert.match(reply, /outra pessoa/);
    assert.deepEqual(thief.deleted, [stolen, stolen]);
    assert.equal((await thief.open()).saved, null);
    assert.deepEqual((await owner.open()).saved, SAVE);
  });

  it("apaga o código e responde solto, mencionando a pessoa", async () => {
    const player = newPlayer();
    const game = setup({ player });
    const good = await game.code();
    await game.run(good);
    assert.deepEqual(game.deleted, [good]);
    assert.deepEqual(game.mentions, [[player]]);
    assert.ok(game.replies[0].startsWith(`@${player.split("@")[0]} `));
    assert.ok(!game.replies[0].includes(good));
    assert.equal(game.reactionState.reacted, true);
  });

  it("sem poder apagar, salva e responde do mesmo jeito", async () => {
    const game = setup({ player: newPlayer(), canDelete: false });
    await game.run(await game.code());
    assert.match(game.replies[0], /partida salva/);
    assert.deepEqual((await game.open()).saved, SAVE);
  });

  it("jogo do zero no cartão de outro vale para quem jogou, uma vez só", async () => {
    const owner = setup({ player: newPlayer() });
    const guest = setup({ player: newPlayer() });
    const thief = setup({ player: newPlayer() });
    await owner.run(await owner.code("2100000000000000-4-4"));

    const fresh = await owner.code(`${BODY}-nabc`);
    await guest.run(fresh);
    assert.match(guest.replies[0], /partida salva/);
    assert.deepEqual((await guest.open()).saved, SAVE);

    for (const other of [thief, owner]) {
      await other.run(fresh); // copiado do chat depois de enviado
      assert.match(other.replies.at(-1), /outra pessoa/);
    }
    assert.equal((await thief.open()).saved, null);
    assert.equal((await owner.open()).saved.score, 4);

    await guest.run(fresh); // quem enviou pode repetir
    assert.match(guest.replies.at(-1), /partida salva/);
  });

  it("tirar a marca de jogo novo ou inventar uma invalida o código", async () => {
    const game = setup({ player: newPlayer() });
    const fresh = await game.code(`${BODY}-nabc`);
    const plain = await game.code();
    await assert.rejects(game.run(fresh.replace("-nabc", "")), /não está certo/);
    await assert.rejects(game.run(fresh.replace("-nabc", "-nabd")), /não está certo/);
    await assert.rejects(game.run(plain.replace(BODY, `${BODY}-nabc`)), /não está certo/);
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
    assert.equal(game.deleted.length, 0); // no privado não dá para apagar
    assert.ok(!game.replies[0].includes("@"));
  });
});

describe("partida salva do /campominado", () => {
  // 10 minas nas casas 0 a 9 (a primeira com bandeira), a última aberta.
  const BOARD = "4111111111" + "0".repeat(61) + "2";
  const encode = (board) =>
    board.replace(/../g, (pair) => (pair[0] * 5 + Number(pair[1])).toString(36));
  const PLAYING = `0${encode(BOARD)}-16-0-0-0`;
  const setupMines = (options = {}) =>
    setup({ player: newPlayer(), command: minesweeper, ...options });

  it("salva o campo, apaga o código e reabre igual", async () => {
    const game = setupMines();
    const code = await game.code(PLAYING);
    await game.run(code);
    assert.deepEqual(game.deleted, [code]);
    assert.match(game.replies[0], /Nível: Fácil\nTempo: 42s/);

    const bot = await game.open();
    assert.equal(bot.command, "/campominado");
    assert.deepEqual(bot.saved, { level: 0, board: BOARD, seconds: 42, best: [0, 0, 0] });
  });

  it("recusa o código de outra pessoa e o de outro jogo", async () => {
    const owner = setupMines();
    const thief = setupMines();
    await thief.run(await owner.code(PLAYING));
    assert.match(thief.replies[0], /outra pessoa/);
    assert.equal((await thief.open()).saved, null);

    await assert.rejects(owner.run(await owner.code(BODY)), /não está certo/);
  });

  it("campo começado do zero no cartão de outro vale para quem jogou", async () => {
    const owner = setupMines();
    const guest = setupMines();
    const code = await owner.code(`${PLAYING}-n0z9`);
    await guest.run(code);
    assert.equal((await guest.open()).saved.board, BOARD);
    await owner.run(code);
    assert.match(owner.replies[0], /outra pessoa/);
  });

  it("recusa campo impossível", async () => {
    const game = setupMines();
    for (const board of [
      "0" + BOARD.slice(1), // mina a menos
      BOARD.slice(0, -1) + "0", // nada aberto
      "1".repeat(10) + "2".repeat(62), // já vencido
    ]) {
      await assert.rejects(game.run(await game.code(`0${encode(board)}-1-0-0-0`)), /não está certo/);
    }
    await assert.rejects(game.run(await game.code("3-0-0-0-0")), /não está certo/);
  });

  it("guarda só os recordes e fica com o menor tempo de cada nível", async () => {
    const game = setupMines();
    await game.run(await game.code("0-0-u-0-5")); // 30s, nenhum, 5s
    await game.run(await game.code("1-0-14-k-0")); // 40s, 20s, nenhum
    const { saved } = await game.open();
    assert.deepEqual(saved, { level: 1, board: null, seconds: 0, best: [30, 20, 5] });
    assert.match(game.replies[1], /Melhor no Fácil: 30s\nMelhor no Médio: 20s\nMelhor no Difícil: 5s/);
  });

  it('"/campo minado" abre o jogo em vez de ler como código', async () => {
    const game = setupMines();
    await game.run("minado");
    assert.equal(game.cards.length, 1);
  });
});
