import assert from "node:assert/strict";
import { describe, it } from "node:test";
import festa from "../commands/member/funny/festa.js";

function setup(remoteJid, { quoted, fail } = {}) {
  const calls = [];
  const track = (name) => async (emoji, key) => {
    if (fail) throw new Error("sem conexão");
    calls.push({ name, emoji, key });
  };

  return {
    calls,
    props: {
      socket: { user: { id: "999:1@s.whatsapp.net", lid: "888:1@lid" } },
      remoteJid,
      webMessage: {
        key: { remoteJid, id: "CMD", participant: "111@lid", fromMe: false },
        message: {
          extendedTextMessage: { text: "/festa", contextInfo: quoted },
        },
      },
      sendReact: track("sendReact"),
      rawReact: track("rawReact"),
    },
  };
}

describe("/festa", () => {
  it("sem resposta, reage no próprio comando sem deixar o ✅ sobrescrever", async () => {
    const { calls, props } = setup("a@g.us");
    await festa.handle(props);
    assert.deepEqual(calls, [
      { name: "sendReact", emoji: "🎉", key: undefined },
    ]);
  });

  it("respondendo, reage na mensagem respondida com o autor dela", async () => {
    const quoted = { stanzaId: "MSG", participant: "222@lid" };
    const { calls, props } = setup("b@g.us", { quoted });
    await festa.handle(props);
    assert.deepEqual(calls, [
      {
        name: "rawReact",
        emoji: "🎉",
        key: {
          remoteJid: "b@g.us",
          id: "MSG",
          participant: "222@lid",
          fromMe: false,
        },
      },
    ]);
  });

  it("reconhece quando a mensagem respondida é do bot", async () => {
    const quoted = { stanzaId: "MSG", participant: "888@lid" };
    const { calls, props } = setup("c@g.us", { quoted });
    await festa.handle(props);
    assert.equal(calls[0].key.fromMe, true);
  });

  it("segura repetição no mesmo grupo, sem travar os outros", async () => {
    const first = setup("d@g.us");
    await festa.handle(first.props);
    await assert.rejects(festa.handle(first.props), /Espere/);
    assert.equal(first.calls.length, 1);

    const other = setup("e@g.us");
    await festa.handle(other.props);
    assert.equal(other.calls.length, 1);
  });

  it("se o envio falhar, libera nova tentativa", async () => {
    await assert.rejects(
      festa.handle(setup("f@g.us", { fail: true }).props),
      /sem conexão/
    );
    const retry = setup("f@g.us");
    await festa.handle(retry.props);
    assert.equal(retry.calls.length, 1);
  });
});
