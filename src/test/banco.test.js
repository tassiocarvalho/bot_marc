import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  BANCO_FLOOR,
  __forceDraw,
  depositBanco,
  enterLottery,
  getBanco,
  lotteryStatus,
  parsePicks,
  setBancoFile,
} from "../services/banco.js";
import { getGold, setGoldFile } from "../services/gold.js";

const G = "120363000000000000@g.us";
const A = "111@lid";
const B = "222@lid";
const C = "333@lid";
const D = "444@lid";

// Dois dias diferentes em America/Sao_Paulo (24h de distância).
const DAY1 = new Date("2025-06-10T15:00:00Z").getTime();
const DAY2 = DAY1 + 24 * 60 * 60 * 1000;

let bancoTmp;
let goldTmp;

beforeEach(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "banco-"));
  bancoTmp = path.join(dir, "banco.json");
  goldTmp = path.join(dir, "gold.json");
  setBancoFile(bancoTmp);
  setGoldFile(goldTmp);
  __forceDraw(null);
});

afterEach(() => {
  __forceDraw(null);
  fs.rmSync(path.dirname(bancoTmp), { recursive: true, force: true });
});

describe("banco: depósito e piso", () => {
  it("começa no piso e acumula o que foi perdido", () => {
    assert.equal(getBanco(G), BANCO_FLOOR);
    depositBanco(G, 500);
    depositBanco(G, 1500);
    assert.equal(getBanco(G), BANCO_FLOOR + 2000);
  });

  it("ignora depósito inválido e nunca fica abaixo do piso", () => {
    depositBanco(G, -100);
    depositBanco(G, 0);
    depositBanco(G, "abc");
    assert.equal(getBanco(G), BANCO_FLOOR);
  });
});

describe("banco: validação de palpites", () => {
  it("aceita 6 distintos de 1 a 10 e recusa o resto", () => {
    assert.deepEqual(parsePicks(["1", "3", "5", "7", "8", "10"]), [1, 3, 5, 7, 8, 10]);
    assert.equal(parsePicks(["1", "2", "3", "4", "5"]), null); // só 5
    assert.equal(parsePicks(["1", "2", "3", "4", "5", "11"]), null); // fora do range
    assert.equal(parsePicks(["1", "1", "2", "3", "4", "5"]), null); // repetido -> <6
    assert.equal(parsePicks(["a", "2", "3", "4", "5", "6"]), null); // não-número
  });
});

describe("banco: loteria (entrada)", () => {
  it("registra bilhete e bloqueia a 2ª jogada no mesmo dia", () => {
    const first = enterLottery(G, A, ["1", "2", "3", "4", "5", "6"], DAY1);
    assert.equal(first.outcome, "ENTERED");
    assert.deepEqual(first.picks, [1, 2, 3, 4, 5, 6]);
    assert.equal(first.ticketCount, 1);

    const again = enterLottery(G, A, ["2", "3", "4", "5", "6", "7"], DAY1);
    assert.equal(again.outcome, "ALREADY");
    assert.deepEqual(again.yourPicks, [1, 2, 3, 4, 5, 6]);

    const bad = enterLottery(G, B, ["1", "2", "3"], DAY1);
    assert.equal(bad.outcome, "BAD_PICKS");

    const status = lotteryStatus(G, A, DAY1);
    assert.equal(status.played, true);
    assert.equal(status.ticketCount, 1);
  });
});

describe("banco: loteria (sorteio e divisão)", () => {
  it("jackpot (6 acertos) varre o banco e divide entre os ganhadores", () => {
    enterLottery(G, A, ["1", "2", "3", "4", "5", "6"], DAY1); // 6 acertos
    enterLottery(G, B, ["1", "2", "3", "4", "5", "6"], DAY1); // 6 acertos
    enterLottery(G, C, ["1", "2", "3", "4", "5", "7"], DAY1); // 5 acertos (não paga)
    depositBanco(G, 4000); // banco = 24000

    __forceDraw([1, 2, 3, 4, 5, 6]);
    const r = enterLottery(G, D, ["2", "4", "6", "8", "9", "10"], DAY2);

    assert.ok(r.resolved, "deveria ter fechado a rodada do dia anterior");
    assert.equal(r.resolved.numbers.length, 6);
    assert.equal(r.resolved.winners.length, 2); // só os de 6 acertos
    assert.equal(getGold(G, A), 12000); // 24000 / 2
    assert.equal(getGold(G, B), 12000);
    assert.equal(getGold(G, C), 0); // jackpot varreu, 5 não paga
    assert.equal(getBanco(G), BANCO_FLOOR); // voltou ao piso
  });

  it("níveis 5 (30%) e 4 (10%) dividem entre os ganhadores de cada nível", () => {
    enterLottery(G, A, ["1", "2", "3", "4", "5", "7"], DAY1); // 5 acertos
    enterLottery(G, B, ["1", "2", "3", "4", "5", "8"], DAY1); // 5 acertos
    enterLottery(G, C, ["1", "2", "3", "4", "7", "8"], DAY1); // 4 acertos
    // banco no piso (20000)

    __forceDraw([1, 2, 3, 4, 5, 6]);
    const r = enterLottery(G, D, ["3", "5", "7", "8", "9", "10"], DAY2);

    assert.ok(r.resolved);
    // 30% de 20000 = 6000, dividido por 2 (A e B) = 3000 cada
    assert.equal(getGold(G, A), 3000);
    assert.equal(getGold(G, B), 3000);
    // 10% de 20000 = 2000 para C
    assert.equal(getGold(G, C), 2000);
    assert.equal(getBanco(G), BANCO_FLOOR); // piso mantido
  });

  it("ninguém acerta 4+: banco acumula e não paga nada", () => {
    enterLottery(G, A, ["1", "2", "7", "8", "9", "10"], DAY1); // 2 acertos
    depositBanco(G, 1000);

    __forceDraw([1, 2, 3, 4, 5, 6]);
    const r = enterLottery(G, B, ["1", "2", "3", "4", "5", "6"], DAY2);

    assert.ok(r.resolved);
    assert.equal(r.resolved.winners.length, 0);
    assert.equal(getGold(G, A), 0);
    assert.equal(getBanco(G), BANCO_FLOOR + 1000); // seguiu acumulado
  });
});
