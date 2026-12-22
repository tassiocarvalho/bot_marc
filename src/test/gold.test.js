import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  DAILY_BASE,
  DAILY_STREAK_STEP,
  DONATE_MIN_BALANCE,
  GIFT_JACKPOT_MULT,
  GIFT_MIN,
  ROB_CAP,
  ROB_FINE_MAX,
  ROB_FINE_MIN,
  SHIELD_COST,
  addGold,
  buyShield,
  claimDailyGift,
  claimMessageDaily,
  donateGold,
  getGold,
  getRanking,
  hasShield,
  robPlayer,
  setGoldFile,
} from "../services/gold.js";

const G = "120363000000000000@g.us";
const A = "111@lid";
const B = "222@lid";
const DAY = 24 * 60 * 60 * 1000;
// Meio-dia UTC: o dia em America/Sao_Paulo é estável.
const T = new Date("2025-06-02T15:00:00Z").getTime();

let tmpFile;

beforeEach(() => {
  tmpFile = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), "gold-")),
    "gold.json",
  );
  setGoldFile(tmpFile);
});

afterEach(() => {
  fs.rmSync(path.dirname(tmpFile), { recursive: true, force: true });
});

describe("gold: ganhos", () => {
  it("daily da 1ª mensagem: 1x por dia, com sequência", () => {
    const first = claimMessageDaily(G, A, T);
    assert.equal(first.earned, DAILY_BASE);
    assert.equal(first.streak, 1);

    assert.equal(claimMessageDaily(G, A, T), null, "2ª vez no mesmo dia");

    const next = claimMessageDaily(G, A, T + DAY);
    assert.equal(next.streak, 2);
    assert.equal(next.earned, DAILY_BASE + DAILY_STREAK_STEP);

    const skipped = claimMessageDaily(G, A, T + 3 * DAY);
    assert.equal(skipped.streak, 1, "pular um dia zera a sequência");
  });

  it("addGold nunca deixa o saldo negativo", () => {
    addGold(G, A, 100);
    assert.equal(getGold(G, A), 100);
    addGold(G, A, -1000);
    assert.equal(getGold(G, A), 0);
  });

  it("presente diário: 1x por dia, com jackpot", () => {
    const real = Math.random;
    Math.random = () => 0;
    try {
      const gift = claimDailyGift(G, A, T);
      assert.equal(gift.jackpot, true);
      assert.equal(gift.earned, GIFT_MIN * GIFT_JACKPOT_MULT);
      assert.deepEqual(claimDailyGift(G, A, T), { error: "ALREADY" });
    } finally {
      Math.random = real;
    }
  });
});

describe("gold: escudo", () => {
  it("compra, cobra o gold e expira", () => {
    addGold(G, A, 1000);
    const result = buyShield(G, A, T);
    assert.equal(result.cost, SHIELD_COST);
    assert.equal(getGold(G, A), 1000 - SHIELD_COST);
    assert.equal(hasShield(G, A, T), true);
    assert.equal(hasShield(G, A, T + 100 * 60 * 60 * 1000), false);
  });

  it("sem gold suficiente não compra", () => {
    const result = buyShield(G, A, T);
    assert.equal(result.error, "NO_GOLD");
  });
});

describe("gold: roubo", () => {
  it("não deixa roubar a si mesmo", () => {
    assert.equal(robPlayer(G, A, A, T).outcome, "SELF");
  });

  it("escudo do alvo bloqueia o roubo (quando não quebra)", () => {
    const real = Math.random;
    Math.random = () => 0.9; // >= SHIELD_BREAK_CHANCE: escudo aguenta
    try {
      addGold(G, A, 1000);
      buyShield(G, A, T);
      addGold(G, B, 1000);
      assert.equal(robPlayer(G, B, A, T).outcome, "SHIELDED");
    } finally {
      Math.random = real;
    }
  });

  it("o escudo pode quebrar: absorve o ataque, some e gasta um roubo", () => {
    const real = Math.random;
    Math.random = () => 0; // < SHIELD_BREAK_CHANCE: estilhaça
    try {
      addGold(G, A, 1000);
      buyShield(G, A, T);
      addGold(G, B, 1000);

      const broke = robPlayer(G, B, A, T);
      assert.equal(broke.outcome, "SHIELD_BROKEN");
      assert.equal(broke.robsLeft, 2, "quebrar gasta 1 dos 3 roubos");
      assert.equal(hasShield(G, A, T), false, "escudo some após quebrar");

      // Com o escudo destruído, o próximo ataque já passa.
      assert.equal(robPlayer(G, "333@lid", A, T).outcome, "SUCCESS");
    } finally {
      Math.random = real;
    }
  });

  it("sucesso transfere gold (até o teto); alvo NÃO fica protegido (todos atacam)", () => {
    const real = Math.random;
    Math.random = () => 0;
    try {
      addGold(G, B, 1000);
      const before = getGold(G, B);
      const result = robPlayer(G, A, B, T);
      assert.equal(result.outcome, "SUCCESS");
      assert.ok(result.stolen >= 1 && result.stolen <= ROB_CAP);
      assert.equal(getGold(G, B), before - result.stolen);
      assert.equal(getGold(G, A), result.stolen);
      assert.equal(result.robsLeft, 2, "gastou 1 dos 3 roubos");

      // Sem proteção por alvo: outro ladrão rouba o mesmo alvo no mesmo instante.
      assert.equal(robPlayer(G, "333@lid", B, T).outcome, "SUCCESS");
    } finally {
      Math.random = real;
    }
  });

  it("ladrão pode roubar 3x na janela; o 4º entra em cooldown", () => {
    const real = Math.random;
    Math.random = () => 0;
    try {
      for (const t of ["t1@lid", "t2@lid", "t3@lid", "t4@lid"]) {
        addGold(G, t, 1000);
      }
      assert.equal(robPlayer(G, A, "t1@lid", T).outcome, "SUCCESS");
      assert.equal(robPlayer(G, A, "t2@lid", T).outcome, "SUCCESS");
      const third = robPlayer(G, A, "t3@lid", T);
      assert.equal(third.outcome, "SUCCESS");
      assert.equal(third.robsLeft, 0);
      // 4º roubo dentro da janela: barrado.
      assert.equal(robPlayer(G, A, "t4@lid", T).outcome, "COOLDOWN");
    } finally {
      Math.random = real;
    }
  });

  it("a falha gasta um roubo, mas não protege o alvo", () => {
    const real = Math.random;
    Math.random = () => 0.99; // falha
    try {
      addGold(G, A, 200);
      addGold(G, B, 200);
      const result = robPlayer(G, A, B, T);
      assert.equal(result.outcome, "FAIL");
      assert.equal(result.robsLeft, 2, "falha gasta 1 dos 3");
      // Outro ladrão ainda pode atacar o mesmo alvo.
      assert.notEqual(robPlayer(G, "333@lid", B, T).outcome, "SHIELDED");
      assert.ok(["SUCCESS", "FAIL"].includes(robPlayer(G, "444@lid", B, T).outcome));
    } finally {
      Math.random = real;
    }
  });

  it("o escudo continua sendo a única defesa (enquanto aguenta)", () => {
    const real = Math.random;
    Math.random = () => 0.9; // escudo não quebra
    try {
      addGold(G, A, SHIELD_COST + 100);
      buyShield(G, A, T);
      addGold(G, B, 1000);
      assert.equal(robPlayer(G, B, A, T).outcome, "SHIELDED");
    } finally {
      Math.random = real;
    }
  });

  it("falha paga multa ao alvo", () => {
    const real = Math.random;
    Math.random = () => 0.99;
    try {
      addGold(G, A, 200);
      addGold(G, B, 200);
      const result = robPlayer(G, A, B, T);
      assert.equal(result.outcome, "FAIL");
      assert.ok(result.fine >= ROB_FINE_MIN && result.fine <= ROB_FINE_MAX);
      assert.equal(getGold(G, A), 200 - result.fine);
      assert.equal(getGold(G, B), 200 + result.fine);
    } finally {
      Math.random = real;
    }
  });

  it("não vale roubar alvo pobre demais", () => {
    addGold(G, A, 500);
    addGold(G, B, 5);
    assert.equal(robPlayer(G, A, B, T).outcome, "TOO_POOR");
  });
});

describe("gold: doação", () => {
  it("só doa quem tem acima do mínimo", () => {
    addGold(G, A, DONATE_MIN_BALANCE); // exatamente no limite: não pode
    assert.equal(donateGold(G, A, B, 10).outcome, "TOO_LOW");
  });

  it("transfere o gold e é zero-soma", () => {
    addGold(G, A, 300);
    addGold(G, B, 50);
    const result = donateGold(G, A, B, 120);
    assert.equal(result.outcome, "OK");
    assert.equal(getGold(G, A), 180);
    assert.equal(getGold(G, B), 170);
  });

  it("não doa mais do que tem, nem pra si mesmo, nem valor inválido", () => {
    addGold(G, A, 300);
    assert.equal(donateGold(G, A, B, 99999).outcome, "NO_GOLD");
    assert.equal(donateGold(G, A, A, 10).outcome, "SELF");
    assert.equal(donateGold(G, A, B, 0).outcome, "BAD_AMOUNT");
    assert.equal(donateGold(G, A, B, -5).outcome, "BAD_AMOUNT");
  });
});

describe("gold: ranking", () => {
  it("ordena do mais rico ao mais pobre e ignora saldo zero", () => {
    addGold(G, A, 300);
    addGold(G, B, 800);
    addGold(G, "000@lid", 0);

    const ranking = getRanking(G);
    assert.deepEqual(
      ranking.map((entry) => entry.player),
      [B, A],
    );
  });
});
