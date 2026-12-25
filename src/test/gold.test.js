import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  DAILY_BASE,
  DAILY_STREAK_STEP,
  DIVINE_SHIELD_COST,
  DONATE_MIN_BALANCE,
  EXTRA_ROB_COST,
  INVEST_DAILY_RATE,
  INVEST_MIN,
  INVEST_YIELD_CAP,
  GIFT_JACKPOT_MULT,
  GIFT_MIN,
  LANCA_COST,
  ROB_CAP,
  ROB_FINE_MAX,
  ROB_FINE_MIN,
  SHIELD_COST,
  TRADE_MAX_TARGET,
  TRADE_MIN_BET,
  TRADE_PER_HOUR,
  addGold,
  buyDivineShield,
  buyExtraRob,
  buyLanca,
  buyShield,
  getAccount,
  claimDailyGift,
  claimMessageDaily,
  donateGold,
  enrollPlayer,
  getGold,
  getInvestment,
  getRanking,
  hasShield,
  investGold,
  isInEconomy,
  leaveEconomy,
  parseTradeTarget,
  playTrade,
  robPlayer,
  setGoldFile,
  useLanca,
  withdrawInvestment,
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
    enrollPlayer(G, A); // só participantes ganham o diário automático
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

describe("gold: entrar/sair da economia", () => {
  it("quem não participa não ganha gold automático por mensagem", () => {
    assert.equal(isInEconomy(G, A), false);
    assert.equal(claimMessageDaily(G, A, T), null, "sem participar, não ganha");
    assert.equal(getGold(G, A), 0);
  });

  it("entrar habilita o ganho automático por mensagem", () => {
    const { already } = enrollPlayer(G, A);
    assert.equal(already, false);
    assert.equal(isInEconomy(G, A), true);

    const daily = claimMessageDaily(G, A, T);
    assert.equal(daily.earned, DAILY_BASE);

    // Entrar de novo acusa que já participava.
    assert.equal(enrollPlayer(G, A).already, true);
  });

  it("jogar (ganhar gold via addGold) coloca na economia de forma durável", () => {
    addGold(G, A, 50);
    assert.equal(isInEconomy(G, A), true);
    // Mesmo roubada até zerar, continua participando.
    addGold(G, A, -999);
    assert.equal(getGold(G, A), 0);
    assert.equal(isInEconomy(G, A), true);
    assert.ok(claimMessageDaily(G, A, T), "ainda ganha o diário");
  });

  it("sair zera o gold e os itens, e tira da economia", () => {
    addGold(G, A, 500);
    buyShield(G, A, T);
    assert.equal(isInEconomy(G, A), true);

    const result = leaveEconomy(G, A);
    assert.equal(result.wasIn, true);
    assert.equal(result.had, 500 - SHIELD_COST);
    assert.equal(getGold(G, A), 0);
    assert.equal(hasShield(G, A, T), false);
    assert.equal(isInEconomy(G, A), false);
    // Depois de sair, volta a não ganhar gold automático.
    assert.equal(claimMessageDaily(G, A, T), null);
  });

  it("sair de quem nunca entrou não faz nada", () => {
    const result = leaveEconomy(G, A);
    assert.equal(result.wasIn, false);
    assert.equal(result.had, 0);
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

describe("gold: lança", () => {
  it("compra cobra o gold e acumula no arsenal; sem gold não compra", () => {
    assert.equal(buyLanca(G, A, T).error, "NO_GOLD");
    addGold(G, A, LANCA_COST + 10);
    const result = buyLanca(G, A, T);
    assert.equal(result.cost, LANCA_COST);
    assert.equal(result.lancas, 1);
    assert.equal(getGold(G, A), 10);
  });

  it("só pode ser usada em quem tem escudo, e precisa ter lança", () => {
    addGold(G, B, 1000); // B sem escudo
    assert.equal(useLanca(G, A, B, T).outcome, "NO_LANCA");

    addGold(G, A, LANCA_COST);
    buyLanca(G, A, T);
    assert.equal(useLanca(G, A, B, T).outcome, "NO_SHIELD");
  });

  it("quebra o escudo e rouba (consome a lança)", () => {
    const real = Math.random;
    Math.random = () => 0; // quebra (0<0.8) e rouba (0<0.7)
    try {
      addGold(G, B, 1000);
      buyShield(G, B, T);
      addGold(G, A, LANCA_COST);
      buyLanca(G, A, T);

      const result = useLanca(G, A, B, T);
      assert.equal(result.outcome, "BROKE_ROBBED");
      assert.ok(result.stolen >= 1);
      assert.equal(result.lancasLeft, 0);
      assert.equal(hasShield(G, B, T), false, "escudo foi quebrado");
    } finally {
      Math.random = real;
    }
  });

  it("quebra mas o alvo defende o ouro (quebrou, não roubou)", () => {
    const real = Math.random;
    const seq = [0, 0.99]; // quebra (0<0.8), mas falha o roubo (0.99>=0.7)
    let i = 0;
    Math.random = () => seq[i++] ?? 0.99;
    try {
      addGold(G, B, 1000);
      buyShield(G, B, T);
      const targetGold = getGold(G, B); // já descontou o escudo
      addGold(G, A, LANCA_COST);
      buyLanca(G, A, T);

      const result = useLanca(G, A, B, T);
      assert.equal(result.outcome, "BROKE_NO_ROB");
      assert.equal(hasShield(G, B, T), false, "mesmo sem roubar, o escudo quebra");
      assert.equal(getGold(G, B), targetGold, "o alvo não perdeu gold no roubo");
    } finally {
      Math.random = real;
    }
  });

  it("quando não quebra, fragiliza o escudo por 30min (roubo normal fica mais fácil)", () => {
    const real = Math.random;
    Math.random = () => 0.9; // 0.9 >= 0.8: não quebra
    try {
      addGold(G, B, 1000);
      buyShield(G, B, T);
      addGold(G, A, LANCA_COST);
      buyLanca(G, A, T);

      const lanca = useLanca(G, A, B, T);
      assert.equal(lanca.outcome, "FRAGILE");
      assert.equal(hasShield(G, B, T), true, "o escudo continua de pé, só fragilizado");

      // Escudo fragilizado: um roubo normal com sorte média (0.5) já estoura
      // (passa de 25% pra 60%).
      Math.random = () => 0.5;
      addGold(G, "333@lid", 1000);
      assert.equal(robPlayer(G, "333@lid", B, T).outcome, "SHIELD_BROKEN");
    } finally {
      Math.random = real;
    }
  });
});

describe("gold: roubo extra comprado", () => {
  it("+1 roubo deixa o ladrão dar um 4º roubo na mesma janela", () => {
    const real = Math.random;
    Math.random = () => 0;
    try {
      for (const t of ["t1@lid", "t2@lid", "t3@lid", "t4@lid", "t5@lid"]) {
        addGold(G, t, 1000);
      }
      addGold(G, A, EXTRA_ROB_COST);
      assert.equal(buyExtraRob(G, A, T).extraRobs, 1);

      // 3 grátis + 1 comprado = 4 roubos; o 5º entra em cooldown.
      assert.equal(robPlayer(G, A, "t1@lid", T).outcome, "SUCCESS");
      assert.equal(robPlayer(G, A, "t2@lid", T).outcome, "SUCCESS");
      assert.equal(robPlayer(G, A, "t3@lid", T).outcome, "SUCCESS");
      const fourth = robPlayer(G, A, "t4@lid", T);
      assert.equal(fourth.outcome, "SUCCESS", "o 4º usa o roubo comprado");
      assert.equal(robPlayer(G, A, "t5@lid", T).outcome, "COOLDOWN");
    } finally {
      Math.random = real;
    }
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

describe("gold: escudo divino", () => {
  it("compra: debita o custo e fica inquebrável", () => {
    addGold(G, A, DIVINE_SHIELD_COST + 100);
    const result = buyDivineShield(G, A, T);
    assert.equal(result.cost, DIVINE_SHIELD_COST);
    assert.equal(result.total, 100);
    assert.ok(getAccount(G, A, T).divineShielded);
    assert.ok(hasShield(G, A, T));
  });

  it("sem gold suficiente não compra", () => {
    addGold(G, A, DIVINE_SHIELD_COST - 1);
    assert.equal(buyDivineShield(G, A, T).error, "NO_GOLD");
  });

  it("não empilha enquanto ativo", () => {
    addGold(G, A, DIVINE_SHIELD_COST * 3);
    buyDivineShield(G, A, T);
    assert.equal(buyDivineShield(G, A, T).error, "ACTIVE");
    assert.equal(getGold(G, A), DIVINE_SHIELD_COST * 2);
  });

  it("roubo bate na parede divina sem gastar roubo", () => {
    addGold(G, A, DIVINE_SHIELD_COST);
    addGold(G, B, 1000);
    buyDivineShield(G, A, T);
    const orig = Math.random;
    Math.random = () => 0; // forçaria quebra de escudo normal, mas divino não quebra
    try {
      const result = robPlayer(G, B, A, T);
      assert.equal(result.outcome, "SHIELDED");
      assert.equal(result.divine, true);
    } finally {
      Math.random = orig;
    }
    assert.equal(getGold(G, A), 0); // nada foi roubado
  });

  it("lança não fura o escudo divino e não é consumida", () => {
    addGold(G, A, DIVINE_SHIELD_COST);
    addGold(G, B, LANCA_COST + 500);
    buyDivineShield(G, A, T);
    buyLanca(G, B, T);
    const result = useLanca(G, B, A, T);
    assert.equal(result.outcome, "DIVINE");
    assert.equal(getAccount(G, B, T).lancas, 1); // guardou a lança
  });
});

describe("gold: investimento", () => {
  it("investir tira do saldo líquido e some do ranking", () => {
    addGold(G, A, 1000);
    addGold(G, B, 300);
    const result = investGold(G, A, 800, T);
    assert.equal(result.outcome, "OK");
    assert.equal(result.invested, 800);
    assert.equal(getGold(G, A), 200); // só o líquido fica
    assert.equal(result.principal, 800);

    // o ranking só conta o líquido: A (200) fica atrás de B (300)
    const ranking = getRanking(G);
    assert.deepEqual(ranking.map((e) => e.player), [B, A]);
  });

  it("gold investido não pode ser roubado (só o líquido)", () => {
    addGold(G, A, 1000);
    addGold(G, B, 500);
    investGold(G, A, 950, T); // A fica com 50 líquido, 950 no banco
    const orig = Math.random;
    Math.random = () => 0; // sucesso garantido e % mínimo
    try {
      const result = robPlayer(G, B, A, T);
      // só dá pra levar uma fração dos 50 líquidos, nunca os 950 do banco
      assert.equal(result.outcome, "SUCCESS");
      assert.ok(result.stolen <= 50, `roubou ${result.stolen}, devia ser <= 50`);
    } finally {
      Math.random = orig;
    }
    assert.equal(getInvestment(G, A, T).principal, 950); // banco intacto
  });

  it("depósito mínimo e saldo insuficiente", () => {
    addGold(G, A, 1000);
    assert.equal(investGold(G, A, INVEST_MIN - 1, T).outcome, "TOO_LOW");
    assert.equal(investGold(G, A, 5000, T).outcome, "NO_GOLD");
  });

  it("saca na hora (trava de 24h desligada) e não re-tranca", () => {
    addGold(G, A, 1000);
    investGold(G, A, 500, T);

    // sem trava: dá pra sacar logo depois de investir
    const ok = withdrawInvestment(G, A, 100, T + 1000);
    assert.equal(ok.outcome, "OK");
    assert.equal(ok.withdrawn, 100);
    assert.equal(getGold(G, A), 600); // 500 líquido + 100 sacado

    // não re-tranca: outro saque em seguida também passa
    const ok2 = withdrawInvestment(G, A, 50, T + 2000);
    assert.equal(ok2.outcome, "OK");
    assert.equal(ok2.withdrawn, 50);
    assert.equal(getGold(G, A), 650);
  });

  it("rende juros compostos por dia (com teto de rendimento)", () => {
    addGold(G, A, 1000);
    investGold(G, A, 1000, T);

    // depois de 1 dia: +2% de 1000 = 1020
    let info = getInvestment(G, A, T + DAY);
    assert.equal(info.principal, 1000 + Math.floor(1000 * INVEST_DAILY_RATE));

    // depois de +1 dia: compõe sobre 1020
    const afterOne = info.principal;
    info = getInvestment(G, A, T + 2 * DAY);
    assert.equal(info.principal, afterOne + Math.floor(afterOne * INVEST_DAILY_RATE));
  });

  it("o teto limita o rendimento dos muito ricos", () => {
    addGold(G, A, INVEST_YIELD_CAP * 2);
    investGold(G, A, INVEST_YIELD_CAP * 2, T);
    const info = getInvestment(G, A, T + DAY);
    // rende só sobre o teto, não sobre o total
    assert.equal(info.dailyYield, Math.floor(INVEST_YIELD_CAP * INVEST_DAILY_RATE));
    assert.equal(
      info.principal,
      INVEST_YIELD_CAP * 2 + Math.floor(INVEST_YIELD_CAP * INVEST_DAILY_RATE),
    );
  });

  it("sacar tudo esvazia o banco", () => {
    addGold(G, A, 1000);
    investGold(G, A, 700, T);
    const ok = withdrawInvestment(G, A, "tudo", T + DAY + 1);
    assert.equal(ok.outcome, "OK");
    assert.equal(ok.principal, 0);
    assert.equal(getInvestment(G, A, T + DAY + 1).principal, 0);
  });

  it("sair da economia zera o banco também", () => {
    addGold(G, A, 1000);
    investGold(G, A, 600, T);
    const { had, invested } = leaveEconomy(G, A);
    assert.equal(had, 400); // líquido
    assert.equal(invested, 600); // banco
    assert.equal(getGold(G, A), 0);
    assert.equal(getInvestment(G, A).principal, 0);
  });
});

describe("gold: daytrade (crash)", () => {
  it("parseTradeTarget aceita 3, 3x, 2,5", () => {
    assert.equal(parseTradeTarget("3"), 3);
    assert.equal(parseTradeTarget("3x"), 3);
    assert.equal(parseTradeTarget("2,5"), 2.5);
    assert.equal(parseTradeTarget("abc"), null);
  });

  it("vitória: mercado chega na meta e paga aposta × meta", () => {
    addGold(G, A, 1000);
    const orig = Math.random;
    Math.random = () => 0.5; // não é crash instantâneo; crash = 1.2/(1-0.5) = 2.40 (com boost)
    try {
      const r = playTrade(G, A, 100, 2, T);
      assert.equal(r.outcome, "WIN");
      assert.equal(r.crash, 2.4);
      assert.equal(r.payout, 200);
      assert.equal(r.profit, 100);
      assert.equal(r.total, 1100); // 1000 - 100 + 200
    } finally {
      Math.random = orig;
    }
  });

  it("derrota: mercado despenca antes da meta", () => {
    addGold(G, A, 1000);
    const orig = Math.random;
    Math.random = () => 0.5; // crash = 2.40 (com boost)
    try {
      const r = playTrade(G, A, 100, 3, T); // mira 3x, só chegou em 2.4x
      assert.equal(r.outcome, "LOSS");
      assert.equal(r.profit, -100);
      assert.equal(r.total, 900);
    } finally {
      Math.random = orig;
    }
  });

  it("crash instantâneo (1.00x) faz perder", () => {
    addGold(G, A, 1000);
    const orig = Math.random;
    Math.random = () => 0.01; // < edge (0.05) => crash instantâneo
    try {
      const r = playTrade(G, A, 100, 2, T);
      assert.equal(r.outcome, "LOSS");
      assert.equal(r.crash, 1);
      assert.equal(r.total, 900);
    } finally {
      Math.random = orig;
    }
  });

  it("limita a TRADE_PER_HOUR por hora", () => {
    addGold(G, A, 100000);
    const orig = Math.random;
    Math.random = () => 0.5;
    try {
      for (let i = 0; i < TRADE_PER_HOUR; i++) {
        assert.equal(playTrade(G, A, 100, 1.5, T).outcome, "WIN");
      }
      assert.equal(playTrade(G, A, 100, 1.5, T).outcome, "COOLDOWN");
    } finally {
      Math.random = orig;
    }
  });

  it("recusa aposta sem gold, meta fora do limite e quem não participa", () => {
    // não participa
    assert.equal(playTrade(G, "999@lid", 100, 2, T).outcome, "NOT_IN");

    addGold(G, A, 50);
    assert.equal(playTrade(G, A, 100, 2, T).outcome, "NO_GOLD"); // tem 50, quis 100
    assert.equal(playTrade(G, A, TRADE_MIN_BET, TRADE_MAX_TARGET + 1, T).outcome, "BAD_TARGET");
    assert.equal(playTrade(G, A, TRADE_MIN_BET, 1, T).outcome, "BAD_TARGET"); // abaixo do mínimo
  });
});
