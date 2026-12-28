import assert from "node:assert";
import { describe, it, afterEach } from "node:test";
import {
  attachWatchdog,
  markActivity,
  watchdogShouldReconnect,
  __getWatchdogState,
  WATCHDOG_IDLE_MS,
} from "../utils/connectionWatchdog.js";

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeSocket() {
  const handlers = {};
  return {
    ended: null,
    ev: {
      on: (name, fn) => {
        (handlers[name] ||= []).push(fn);
      },
    },
    emit: (name) => (handlers[name] || []).forEach((fn) => fn()),
    end(error) {
      this.ended = error;
    },
  };
}

function stopWatchdog() {
  const state = __getWatchdogState();
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
  }
  state.socket = null;
  state.reconnecting = false;
}

describe("watchdog: decisão pura", () => {
  it("não reconecta abaixo do limite", () => {
    assert.equal(watchdogShouldReconnect(1000, { thresholdMs: 5000 }), false);
  });

  it("reconecta quando passa do limite", () => {
    assert.equal(watchdogShouldReconnect(6000, { thresholdMs: 5000 }), true);
  });

  it("reconecta exatamente no limite", () => {
    assert.equal(watchdogShouldReconnect(5000, { thresholdMs: 5000 }), true);
  });

  it("nunca reconecta se já está reconectando", () => {
    assert.equal(
      watchdogShouldReconnect(999999, { thresholdMs: 5000, reconnecting: true }),
      false,
    );
  });

  it("tem um limite padrão de vários minutos", () => {
    assert.ok(WATCHDOG_IDLE_MS >= 5 * 60_000);
  });
});

describe("watchdog: comportamento no socket", () => {
  afterEach(() => stopWatchdog());

  it("força o encerramento do socket quando fica ocioso", async () => {
    const socket = fakeSocket();
    stopWatchdog();
    attachWatchdog(socket, { thresholdMs: 30, checkMs: 15, cooldownMs: 50 });

    await delay(90);

    assert.ok(socket.ended instanceof Error, "deveria ter chamado socket.end");
  });

  it("não encerra enquanto chegam eventos", async () => {
    const socket = fakeSocket();
    stopWatchdog();
    attachWatchdog(socket, { thresholdMs: 120, checkMs: 15, cooldownMs: 50 });

    const bumping = setInterval(() => socket.emit("messages.upsert"), 10);
    await delay(90);
    clearInterval(bumping);

    assert.equal(socket.ended, null, "não deveria encerrar com tráfego ativo");
  });

  it("markActivity reinicia o relógio de ociosidade", async () => {
    const socket = fakeSocket();
    stopWatchdog();
    attachWatchdog(socket, { thresholdMs: 60, checkMs: 15, cooldownMs: 50 });

    // mantém vivo por markActivity direto (sem evento do socket)
    const bumping = setInterval(() => markActivity(), 20);
    await delay(90);
    clearInterval(bumping);

    assert.equal(socket.ended, null);
  });
});
