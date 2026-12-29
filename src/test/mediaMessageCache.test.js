import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import {
  rememberMessage,
  getRememberedContent,
  unwrapViewOnce,
  __clearMediaCache,
} from "../utils/mediaMessageCache.js";

function viewOnceImageMessage(id, { withKeys = true } = {}) {
  const imageMessage = withKeys
    ? { directPath: "/v/t62/abc", mediaKey: "k", mimetype: "image/jpeg" }
    : { mimetype: "image/jpeg" }; // cópia citada: sem url/directPath
  return {
    key: { remoteJid: "123@g.us", id },
    message: {
      viewOnceMessageV2: {
        message: { imageMessage },
      },
    },
  };
}

describe("mediaMessageCache", () => {
  beforeEach(() => __clearMediaCache());

  it("desembrulha visualização única v2", () => {
    const inner = unwrapViewOnce({
      viewOnceMessageV2: { message: { imageMessage: { directPath: "x" } } },
    });
    assert.ok(inner.imageMessage);
  });

  it("guarda a original de visualização única e recupera pelo stanzaId", () => {
    rememberMessage(viewOnceImageMessage("ABC123"));

    const content = getRememberedContent("123@g.us", "ABC123", "image");
    assert.ok(content, "deveria recuperar o conteúdo");
    assert.equal(content.directPath, "/v/t62/abc");
  });

  it("não guarda mensagem sem mídia baixável", () => {
    rememberMessage({
      key: { remoteJid: "123@g.us", id: "TXT" },
      message: { conversation: "oi" },
    });

    assert.equal(getRememberedContent("123@g.us", "TXT", "image"), null);
  });

  it("não guarda cópia citada sem url/directPath", () => {
    rememberMessage(viewOnceImageMessage("NOKEYS", { withKeys: false }));

    assert.equal(getRememberedContent("123@g.us", "NOKEYS", "image"), null);
  });

  it("retorna null para stanzaId desconhecido", () => {
    assert.equal(getRememberedContent("123@g.us", "nope", "image"), null);
  });
});
