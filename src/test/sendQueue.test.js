import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { installSendQueue, isTransientSendError } from "../utils/sendQueue.js";

const fast = { gapMs: 1, backoffMs: 1, maxRetries: 4 };

describe("sendQueue: fila de envio", () => {
  it("detecta erro de limite de taxa como temporário", () => {
    assert.equal(isTransientSendError({ message: "rate-overlimit" }), true);
    assert.equal(isTransientSendError({ message: "Request timed out" }), true);
    assert.equal(isTransientSendError({ output: { statusCode: 429 } }), true);
    assert.equal(isTransientSendError({ message: "boom qualquer" }), false);
  });

  it("instala uma vez só (idempotente)", () => {
    const socket = { sendMessage: async () => "ok" };
    installSendQueue(socket, fast);
    const wrapped = socket.sendMessage;
    installSendQueue(socket, fast);
    assert.equal(socket.sendMessage, wrapped); // não re-envelopa
    assert.equal(socket.__sendQueueInstalled, true);
  });

  it("serializa e ordena os envios do MESMO chat", async () => {
    let active = 0;
    const order = [];
    const socket = {
      sendMessage: async (_jid, label) => {
        active++;
        assert.equal(active, 1, "dois envios do mesmo chat ao mesmo tempo");
        await new Promise((r) => setTimeout(r, 5));
        order.push(label);
        active--;
        return label;
      },
    };
    installSendQueue(socket, fast);

    await Promise.all([
      socket.sendMessage("grupo@x", "a"),
      socket.sendMessage("grupo@x", "b"),
      socket.sendMessage("grupo@x", "c"),
    ]);

    assert.deepEqual(order, ["a", "b", "c"]);
  });

  it("deixa chats diferentes correrem em paralelo", async () => {
    let active = 0;
    let maxActive = 0;
    const socket = {
      sendMessage: async (_jid, label) => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 10));
        active--;
        return label;
      },
    };
    installSendQueue(socket, fast);

    await Promise.all([
      socket.sendMessage("grupoA", "a"),
      socket.sendMessage("grupoB", "b"),
      socket.sendMessage("grupoC", "c"),
    ]);

    assert.ok(maxActive > 1, "chats diferentes deveriam rodar em paralelo");
  });

  it("repete quando dá rate-overlimit e no fim entrega", async () => {
    let calls = 0;
    const socket = {
      sendMessage: async () => {
        calls++;
        if (calls < 3) {
          throw { message: "rate-overlimit" };
        }
        return "enviado";
      },
    };
    installSendQueue(socket, fast);

    const result = await socket.sendMessage("x");
    assert.equal(result, "enviado");
    assert.equal(calls, 3); // falhou 2x, acertou na 3ª
  });

  it("erro de verdade não é repetido (sobe na hora)", async () => {
    let calls = 0;
    const socket = {
      sendMessage: async () => {
        calls++;
        throw new Error("erro real");
      },
    };
    installSendQueue(socket, fast);

    await assert.rejects(() => socket.sendMessage("x"), /erro real/);
    assert.equal(calls, 1); // não repetiu
  });

  it("um envio que falha não trava os próximos da fila", async () => {
    let calls = 0;
    const socket = {
      sendMessage: async (label) => {
        calls++;
        if (label === "ruim") throw new Error("falhou");
        return label;
      },
    };
    installSendQueue(socket, fast);

    await assert.rejects(() => socket.sendMessage("ruim"));
    const ok = await socket.sendMessage("bom");
    assert.equal(ok, "bom");
    assert.equal(calls, 2);
  });
});
