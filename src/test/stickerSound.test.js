import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import { isLink } from "../middlewares/index.js";
import {
  askForSound,
  handleSoundReply,
  parseSoundRequest,
} from "../services/stickerSound.js";
import { getPrefix } from "../utils/database.js";
import { loadCommonFunctions } from "../utils/loadCommonFunctions.js";

const GROUP = "120363000000000000@g.us";
const OWNER = "111@lid";
const prefix = getPrefix(GROUP);

const key = (participant, id = "MSG") => ({
  remoteJid: GROUP,
  id,
  participant,
});

const reply = (text, participant = OWNER, stanzaId = "Q1") => ({
  key: key(participant),
  message: {
    extendedTextMessage: {
      text,
      contextInfo: { stanzaId, quotedMessage: { conversation: "pergunta" } },
    },
  },
});

/** Só registra os envios; "1:05" sozinho falha antes de baixar qualquer coisa. */
function createProps(webMessage, sent = []) {
  const record = (name) => async (text) => {
    sent.push([name, text]);
    return { key: { id: "Q1" } };
  };

  return {
    ...loadCommonFunctions({ socket: {}, webMessage }),
    socket: {},
    webMessage,
    sendReact: record("react"),
    sendReply: record("reply"),
    sendWaitReact: record("wait"),
    sendSuccessReact: record("success"),
    sendWarningReply: record("warning"),
    sendErrorReply: record("error"),
  };
}

const ask = () =>
  askForSound(
    createProps({ key: key(OWNER), message: { imageMessage: {} } }),
  );

describe("trecho da música no /fsom", () => {
  const cases = [
    ["evidências", "evidências", 0, 10],
    ["evidências 1:05", "evidências", 65, 10],
    ["evidências 1:05-1:10", "evidências", 65, 5],
    ["evidências 1:05 - 1:10", "evidências", 65, 5],
    ["evidências 1:05 até 2:00", "evidências", 65, 10],
    ["evidências | 1:05", "evidências", 65, 10],
    ["https://youtu.be/abc 1:00:05", "https://youtu.be/abc", 3605, 10],
    ["blink 182", "blink 182", 0, 10],
    ["4:44 jay z", "4:44 jay z", 0, 10],
  ];

  for (const [text, query, start, duration] of cases) {
    it(text, () => {
      assert.deepEqual(parseSoundRequest(text), { query, start, duration });
    });
  }

  it("recusa tempo sem música e fim antes do começo", () => {
    assert.throws(() => parseSoundRequest("1:05"), /nome da música/);
    assert.throws(() => parseSoundRequest("evidências 1:10-1:05"), /depois/);
  });

  it("o tempo não é confundido com link pelo anti-link", () => {
    assert.equal(isLink(`${prefix}fsom evidências 1:05-1:10`), false);
  });
});

describe("resposta à pergunta do /fsom", () => {
  afterEach(() => mock.timers.reset());

  it("só vale para quem pediu e só respondendo a pergunta", async () => {
    await ask();

    const ignored = [
      reply("1:05", "222@lid"),
      reply("1:05", OWNER, "OUTRA"),
      reply(`${prefix}menu`),
      { key: key(OWNER), message: { conversation: "1:05" } },
    ];

    for (const message of ignored) {
      assert.equal(await handleSoundReply(createProps(message)), false);
    }
  });

  it("depois de um erro, dá para responder de novo", async () => {
    await ask();

    for (const text of ["1:05", `${prefix}fsom 1:05`]) {
      const sent = [];

      assert.equal(await handleSoundReply(createProps(reply(text), sent)), true);
      assert.equal(sent.at(-1)[0], "warning");
      assert.match(sent.at(-1)[1], /nome da música[\s\S]*de novo/);
    }
  });

  it("áudio sem responder só vale para quem pediu, no prazo", async () => {
    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    await ask();

    const audio = (participant, contextInfo) => ({
      key: key(participant),
      message: { audioMessage: { ptt: true, ...(contextInfo && { contextInfo }) } },
    });

    // Áudio de outra pessoa, ou respondendo outra mensagem, segue normal.
    assert.equal(await handleSoundReply(createProps(audio("222@lid"))), false);
    assert.equal(
      await handleSoundReply(
        createProps(audio(OWNER, { stanzaId: "OUTRA", quotedMessage: {} })),
      ),
      false,
    );

    // Fora do prazo, áudio solto não é tomado pelo /fsom (pode ser conversa).
    mock.timers.tick(4 * 60_000);
    assert.equal(await handleSoundReply(createProps(audio(OWNER))), false);
  });

  it("avisa quando o pedido expirou", async () => {
    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    await ask();
    mock.timers.tick(4 * 60_000);

    const sent = [];
    assert.equal(
      await handleSoundReply(createProps(reply("evidências"), sent)),
      true,
    );
    assert.match(sent[0][1], /expirou/);
  });
});
