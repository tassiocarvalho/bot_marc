import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { addGold, getGold, setGoldFile } from "../services/gold.js";
import { getBanco, setBancoFile } from "../services/banco.js";
import {
  CASINO_EXTRA_SPIN_PRICE,
  CASINO_SEED,
  CASINO_SPINS_PER_WINDOW,
  buyCasinoSpins,
  extraSpins,
  getPool,
  setCasinoFile,
  spin,
  spinsLeft,
} from "../services/casino.js";

const G = "120363000000000000@g.us";
const A = "111@lid";
const T = new Date("2026-06-02T15:00:00Z").getTime();

let tmp;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "casino-"));
  setGoldFile(path.join(tmp, "gold.json"));
  setBancoFile(path.join(tmp, "banco.json"));
  setCasinoFile(path.join(tmp, "casino.json"));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("cassino: pote e giros", () => {
  it("o pote começa no piso de 10000", () => {
    assert.equal(CASINO_SEED, 10000);
    assert.equal(getPool(G), 10000);
  });

  it("comprar giros extras: metade no pote, metade no banco, e fica guardado", () => {
    addGold(G, A, 10000);
    const bancoBefore = getBanco(G);
    const poolBefore = getPool(G);
    const price = CASINO_EXTRA_SPIN_PRICE * 3;
    const toPool = Math.floor(price / 2);
    const toBanco = price - toPool;

    const bought = buyCasinoSpins(G, A, 3, T);
    assert.equal(bought.outcome, "BOUGHT");
    assert.equal(bought.qty, 3);
    assert.equal(bought.price, price);
    assert.equal(bought.toPool, toPool);
    assert.equal(bought.toBanco, toBanco);
    assert.equal(bought.bonusSpins, 3);
    assert.equal(extraSpins(G, A), 3);
    assert.equal(getGold(G, A), 10000 - price);
    assert.equal(getBanco(G), bancoBefore + toBanco);
    assert.equal(getPool(G), poolBefore + toPool); // metade engordou o pote
  });

  it("sem gold não compra giro extra", () => {
    addGold(G, A, 100);
    const bought = buyCasinoSpins(G, A, 1, T);
    assert.equal(bought.outcome, "NO_GOLD");
    assert.equal(extraSpins(G, A), 0);
  });

  it("giros extras deixam jogar além dos 5 grátis da hora", () => {
    addGold(G, A, 50000);

    // gasta os 5 grátis
    for (let i = 0; i < CASINO_SPINS_PER_WINDOW; i++) {
      const r = spin(G, A, T);
      assert.ok(["WIN", "LOSS"].includes(r.outcome), `giro grátis ${i}: ${r.outcome}`);
    }
    assert.equal(spinsLeft(G, A, T), 0);

    // sem extras: bloqueia
    assert.equal(spin(G, A, T).outcome, "LIMIT");

    // compra 2 e volta a jogar (não é mais LIMIT)
    buyCasinoSpins(G, A, 2, T);
    const sixth = spin(G, A, T);
    assert.ok(["WIN", "LOSS"].includes(sixth.outcome), `com extra: ${sixth.outcome}`);
    assert.equal(sixth.spinsLeft, 0); // grátis continuam zerados
    assert.equal(sixth.bonusSpins, 1); // gastou 1 dos 2 extras
    assert.equal(extraSpins(G, A), 1);

    // gasta o último extra e bloqueia de novo
    spin(G, A, T);
    assert.equal(extraSpins(G, A), 0);
    assert.equal(spin(G, A, T).outcome, "LIMIT");
  });
});
