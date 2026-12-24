import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  BANCO_FLOOR,
  LOTTERY_FEES,
  LOTTERY_MAX_PICKS,
  LOTTERY_MIN_PICKS,
  LOTTERY_POOL,
  __forceDraw,
  depositBanco,
  enterLottery,
  getBanco,
  lotteryHistory,
  lotteryRanking,
  lotteryStatus,
  parsePicks,
  potentialPrizes,
  randomPicks,
  setBancoFile,
} from "../services/banco.js";
import { addGold, getGold, setGoldFile } from "../services/gold.js";

const G = "120363000000000000@g.us";
const A = "111@lid";
const B = "222@lid";
const C = "333@lid";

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

describe("banco: validação de palpites (6 a 8)", () => {
  it("aceita 6, 7 ou 8 distintos de 1 a 10 e recusa o resto", () => {
    assert.deepEqual(parsePicks(["1", "3", "5", "7", "8", "10"]), [1, 3, 5, 7, 8, 10]);
    assert.deepEqual(parsePicks(["1", "2", "3", "4", "5", "6", "7"]), [1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(parsePicks(["1", "2", "3", "4", "5", "6", "7", "8"]), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(parsePicks(["1", "2", "3", "4", "5"]), null); // só 5
    assert.equal(parsePicks(["1", "2", "3", "4", "5", "6", "7", "8", "9"]), null); // 9 (acima do teto)
    assert.equal(parsePicks(["1", "2", "3", "4", "5", "11"]), null); // fora do range
    assert.equal(parsePicks(["1", "1", "2", "3", "4", "5"]), null); // repetido -> <6
    assert.equal(parsePicks(["a", "2", "3", "4", "5", "6"]), null); // não-número
  });
});

describe("banco: loteria (entrada e taxa)", () => {
  it("cobra a taxa, registra e bloqueia a 2ª jogada no mesmo dia", () => {
    addGold(G, A, 300);
    const first = enterLottery(G, A, ["1", "2", "3", "4", "5", "6"], DAY1);
    assert.equal(first.outcome, "ENTERED");
    assert.equal(first.fee, LOTTERY_FEES[6]);
    assert.equal(getGold(G, A), 300 - LOTTERY_FEES[6]);
    assert.equal(getBanco(G), BANCO_FLOOR + LOTTERY_FEES[6]); // taxa foi pro banco

    const again = enterLottery(G, A, ["2", "3", "4", "5", "6", "7"], DAY1);
    assert.equal(again.outcome, "ALREADY");
    assert.equal(getGold(G, A), 300 - LOTTERY_FEES[6]); // não cobrou de novo
  });

  it("recusa quem não tem gold pra taxa e não registra", () => {
    addGold(G, A, 50);
    const r = enterLottery(G, A, ["1", "2", "3", "4", "5", "6"], DAY1);
    assert.equal(r.outcome, "NO_GOLD");
    assert.equal(r.have, 50);
    assert.equal(getGold(G, A), 50); // nada cobrado
    assert.equal(lotteryStatus(G, A, DAY1).ticketCount, 0);
  });

  it("8 números custa a taxa cara", () => {
    addGold(G, A, LOTTERY_FEES[8]);
    const r = enterLottery(G, A, ["1", "2", "3", "4", "5", "6", "7", "8"], DAY1);
    assert.equal(r.outcome, "ENTERED");
    assert.equal(r.fee, LOTTERY_FEES[8]);
    assert.equal(getGold(G, A), 0);
  });

  it("palpites errados retornam BAD_PICKS (pra recorrigir)", () => {
    addGold(G, A, 1000);
    assert.equal(enterLottery(G, A, ["1", "2", "3"], DAY1).outcome, "BAD_PICKS");
    assert.equal(enterLottery(G, A, ["1", "2", "3", "4", "5", "99"], DAY1).outcome, "BAD_PICKS");
  });
});

describe("banco: loteria (sorteio e divisão)", () => {
  it("jackpot (6 acertos) varre o banco e divide entre os ganhadores", () => {
    __forceDraw([1, 2, 3, 4, 5, 6]); // pré-define na abertura da rodada
    addGold(G, A, LOTTERY_FEES[6]);
    addGold(G, B, LOTTERY_FEES[6]);
    addGold(G, C, LOTTERY_FEES[6]);

    enterLottery(G, A, ["1", "2", "3", "4", "5", "6"], DAY1); // 6 acertos
    enterLottery(G, B, ["1", "2", "3", "4", "5", "6"], DAY1); // 6 acertos
    enterLottery(G, C, ["1", "2", "3", "4", "5", "7"], DAY1); // 5 acertos (não paga)
    depositBanco(G, 4000);

    // banco = 20000 + 3*100 (taxas) + 4000 = 24300
    const status = lotteryStatus(G, A, DAY2); // fecha a rodada do dia anterior
    assert.ok(status.resolved);
    assert.equal(status.resolved.winners.length, 2);
    assert.equal(getGold(G, A), Math.floor(24300 / 2)); // 12150
    assert.equal(getGold(G, B), 12150);
    assert.equal(getGold(G, C), 0); // jackpot varreu, 5 não paga
    assert.equal(getBanco(G), BANCO_FLOOR); // voltou ao piso
  });

  it("níveis 5 (30%) e 4 (10%) dividem entre os ganhadores de cada nível", () => {
    __forceDraw([1, 2, 3, 4, 5, 6]);
    addGold(G, A, LOTTERY_FEES[6]);
    addGold(G, B, LOTTERY_FEES[6]);
    addGold(G, C, LOTTERY_FEES[6]);

    enterLottery(G, A, ["1", "2", "3", "4", "5", "7"], DAY1); // 5 acertos
    enterLottery(G, B, ["1", "2", "3", "4", "5", "8"], DAY1); // 5 acertos
    enterLottery(G, C, ["1", "2", "3", "4", "7", "8"], DAY1); // 4 acertos

    // banco = 20000 + 300 = 20300
    lotteryStatus(G, A, DAY2);
    assert.equal(getGold(G, A), Math.floor(Math.floor(20300 * 0.3) / 2)); // 3045
    assert.equal(getGold(G, B), 3045);
    assert.equal(getGold(G, C), Math.floor(20300 * 0.1)); // 2030
    assert.equal(getBanco(G), BANCO_FLOOR); // piso mantido
  });

  it("ninguém acerta 4+: banco acumula e não paga nada", () => {
    __forceDraw([1, 2, 3, 4, 5, 6]);
    addGold(G, A, LOTTERY_FEES[6]);

    enterLottery(G, A, ["1", "2", "7", "8", "9", "10"], DAY1); // 2 acertos
    depositBanco(G, 1000);

    const status = lotteryStatus(G, B, DAY2);
    assert.ok(status.resolved);
    assert.equal(status.resolved.winners.length, 0);
    assert.equal(getGold(G, A), 0);
    assert.equal(getBanco(G), BANCO_FLOOR + LOTTERY_FEES[6] + 1000); // 21100
  });
});

describe("banco: histórico e ranking", () => {
  const DAY3 = DAY2 + 24 * 60 * 60 * 1000;

  it("guarda os sorteios no histórico, mais recentes primeiro", () => {
    // Rodada 1 (DIA1): A acerta os 6 (jackpot).
    __forceDraw([1, 2, 3, 4, 5, 6]);
    addGold(G, A, LOTTERY_FEES[6]);
    enterLottery(G, A, ["1", "2", "3", "4", "5", "6"], DAY1);

    // Rodada 2 (DIA2): abre ao jogar depois de fechar a 1ª; B acerta 5.
    __forceDraw([1, 2, 3, 4, 5, 6]);
    addGold(G, B, LOTTERY_FEES[6]);
    enterLottery(G, B, ["1", "2", "3", "4", "5", "7"], DAY2);

    // No DIA3 fecha a rodada 2 e consulta o histórico.
    const { history } = lotteryHistory(G, DAY3);
    assert.equal(history.length, 2);
    // Mais recente (dia 2) primeiro, dia 1 depois.
    assert.ok(history[0].day > history[1].day);
    assert.equal(history[1].winners[0].player, A);
    assert.equal(history[1].winners[0].hits, 6);
    assert.equal(history[0].winners[0].player, B);
    assert.equal(history[0].winners[0].hits, 5);
  });

  it("ranking soma o gold ganho e ordena do maior pro menor", () => {
    __forceDraw([1, 2, 3, 4, 5, 6]);
    addGold(G, A, LOTTERY_FEES[6]);
    enterLottery(G, A, ["1", "2", "3", "4", "5", "6"], DAY1); // jackpot dia 1

    __forceDraw([1, 2, 3, 4, 5, 6]);
    addGold(G, B, LOTTERY_FEES[6]);
    enterLottery(G, B, ["1", "2", "3", "4", "5", "7"], DAY2); // 5 acertos dia 2

    const { ranking } = lotteryRanking(G, DAY3);
    assert.equal(ranking.length, 2);
    assert.equal(ranking[0].player, A); // jackpot rendeu mais
    assert.equal(ranking[0].best, 6);
    assert.equal(ranking[0].wins, 1);
    assert.ok(ranking[0].gold > ranking[1].gold);
    assert.equal(ranking[1].player, B);
    assert.equal(ranking[1].best, 5);
  });

  it("surpresinha gera de 6 a 8 números distintos no range", () => {
    for (const asked of [undefined, 6, 7, 8, 99, 0]) {
      const picks = randomPicks(asked);
      assert.ok(picks.length >= LOTTERY_MIN_PICKS && picks.length <= LOTTERY_MAX_PICKS);
      assert.equal(new Set(picks).size, picks.length); // distintos
      assert.ok(picks.every((n) => n >= 1 && n <= LOTTERY_POOL));
      assert.ok(parsePicks(picks.map(String))); // é um palpite válido
    }
  });

  it("prêmio potencial: 6=tudo, 5=30%, 4=10%", () => {
    const p = potentialPrizes(20000);
    assert.equal(p[6], 20000);
    assert.equal(p[5], 6000);
    assert.equal(p[4], 2000);
  });
});
