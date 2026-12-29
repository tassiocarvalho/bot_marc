import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { addGold, buyShield, getGold, setGoldFile } from "../services/gold.js";
import { getBanco, setBancoFile } from "../services/banco.js";
import { adoptPet, loadPet, savePet, setPetsDir, wakeUp } from "../services/pet.js";
import {
  BERSERK_ATK_MULT,
  BERSERK_DEF_MULT,
  BOSS_XP_MULT,
  COOLDOWNS,
  DEATH_ON_DEFEAT_CHANCE,
  STICKER_COOLDOWN,
  canSticker,
  markSticker,
  EPIC_WISDOM_XP_MULT,
  RAID_INVITE_MS,
  RAID_XP_MULT,
  RAID_PASS,
  RAID_PASS_PRICE,
  RAID_SELF_PER_DAY,
  TREASURES,
  PET_RPG,
  PET_LEVELUP_RPG,
  petRpgReward,
  petLevelUpRpgReward,
  REVIVE_FREE_HP,
  REVIVE_FREE_MS,
  REVIVE_POTION_HP,
  clearPendingRaids,
  findHuntZone,
  fishingGoldMult,
  fishingPerks,
  ARMORS,
  joinRaid,
  startRaid,
  findWorkPlace,
  unlockedBetween,
  JOIN_MIN_GOLD,
  NO_ROD,
  PVE_GOLD_CAP,
  RARITIES,
  RODS,
  WEAPONS,
  attack,
  buy,
  eligibility,
  equip,
  getOrCreateHero,
  getRanking,
  hasHero,
  hunt,
  loadHero,
  petBonus,
  rarityOdds,
  rollFishingTreasure,
  saveHero,
  sell,
  setRandom,
  setRpgDir,
  statsOf,
  useItem,
  work,
  xpToNext,
} from "../services/rpg.js";
import { ARMOR_SVG, WEAPON_SVG, renderHeroSticker, visualHash } from "../services/rpg-art.js";

const G = "120363000000000000@g.us";
const A = "111@lid";
const B = "222@lid";
const C = "333@lid";
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
// Meio-dia em Brasília: o "dia" do jogo é estável.
const T = new Date("2026-06-02T15:00:00Z").getTime();

let tmp;

/** Jogador apto: pet adotado + gold. */
function ready(player, gold = 1000) {
  adoptPet({ groupId: G, ownerId: player, species: "gato", name: "Mingau", color: "laranja", now: T });
  addGold(G, player, gold);
}

/** Cria a ficha e ajusta campos à mão. */
function hero(player, changes = {}) {
  const { hero: h } = getOrCreateHero(G, player, T);
  Object.assign(h, changes);
  saveHero(h);
  return h;
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rpg-"));
  setGoldFile(path.join(tmp, "gold.json"));
  setBancoFile(path.join(tmp, "banco.json")); // loja deposita no banco: isola do real
  setPetsDir(path.join(tmp, "pets"));
  setRpgDir(path.join(tmp, "rpg"));
  setRandom(() => 0.5);
  clearPendingRaids();
});

afterEach(() => {
  setRandom(null);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("rpg: entrada", () => {
  it("sem pet e sem gold não entra", () => {
    const check = eligibility(G, A, T);
    assert.equal(check.ok, false);
    assert.equal(check.hasPet, false);
    const result = hunt(G, A, T);
    assert.equal(result.outcome, "NOT_ELIGIBLE");
    assert.equal(hasHero(G, A), false);
  });

  it("com pet mas pouco gold não entra; com o mínimo entra e o gold não é cobrado", () => {
    adoptPet({ groupId: G, ownerId: A, species: "gato", name: "Mingau", color: "laranja", now: T });
    addGold(G, A, JOIN_MIN_GOLD - 1);
    assert.equal(getOrCreateHero(G, A, T).hero, null);

    addGold(G, A, 1);
    const { hero: h, created } = getOrCreateHero(G, A, T);
    assert.ok(h);
    assert.equal(created, true);
    assert.equal(getGold(G, A), JOIN_MIN_GOLD);
  });

  it("quem já joga continua jogando mesmo se o gold cair", () => {
    ready(A, JOIN_MIN_GOLD);
    hero(A);
    addGold(G, A, -JOIN_MIN_GOLD);
    assert.equal(work(G, A, T).outcome, "OK");
  });
});

describe("rpg: caçada e trabalho", () => {
  it("caçada vence, dá gold e XP, e caçar não tem mais cooldown (gasta energia)", () => {
    ready(A);
    const before = getGold(G, A);
    const result = hunt(G, A, T);
    assert.equal(result.outcome, "VICTORY");
    assert.ok(result.gold > 0);
    assert.equal(getGold(G, A), before + result.gold);
    assert.ok(result.energy < result.maxEnergy); // gastou energia
    // sem tempo de espera: caçar de novo na hora não dá COOLDOWN
    assert.notEqual(hunt(G, A, T + 1000).outcome, "COOLDOWN");
  });

  it("sem energia não caça nem trabalha; sem vida (KO) não trabalha", () => {
    ready(A);
    hero(A, { energy: 5, energyAt: T, hp: 9999, hpAt: T });
    assert.equal(hunt(G, A, T).outcome, "NO_ENERGY");
    assert.equal(work(G, A, T).outcome, "NO_ENERGY");

    hero(A, { energy: 100, energyAt: T, hp: 0, hpAt: T });
    assert.equal(work(G, A, T).outcome, "TOO_WEAK");
    assert.equal(hunt(G, A, T).outcome, "TOO_WEAK"); // sem vida também não caça
  });

  it("a energia volta sozinha com o tempo", () => {
    ready(A);
    hero(A, { energy: 0, energyAt: T });
    // 30 min depois: +20% do máximo = 20 de energia
    const h = loadHero(G, A, T + 30 * MIN);
    assert.equal(Math.round(h.energy), 20);
  });

  it("teto diário de gold em PvE", () => {
    ready(A);
    // Começa o dia perto do teto: o turno seguinte só pode render o que falta.
    hero(A, { daily: { day: "2026-06-02", hunts: 0, pveGold: PVE_GOLD_CAP - 5, lost: 0, startGold: null } });
    const first = work(G, A, T);
    assert.equal(first.gold, 5);
    assert.equal(first.capped, true);
    assert.equal(work(G, A, T + 30 * MIN).gold, 0);
    // No dia seguinte o teto zera.
    assert.ok(work(G, A, T + DAY).gold > 0);
  });

  it("fraco demais não caça", () => {
    ready(A);
    hero(A, { hp: 1, hpAt: T });
    assert.equal(hunt(G, A, T).outcome, "TOO_WEAK");
  });

  it("subir de nível enche o HP", () => {
    ready(A);
    hero(A, { xp: xpToNext(1) - 1, hp: 50, hpAt: T });
    const result = work(G, A, T);
    assert.equal(result.levelsUp, 1);
    const h = loadHero(G, A, T);
    assert.equal(h.level, 2);
    assert.equal(Math.floor(h.hp), 100 + 15 * 2);
  });
});

describe("rpg: morte e ressurreição", () => {
  // HP baixinho (passa a trava de 10%) contra o monstro garante a derrota;
  // com random constante a rolagem de morte fica previsível.
  const frail = { hp: 12, hpAt: T, energy: 100, energyAt: T };

  it("derrota com azar (random<30%) mata o pet; sem azar só desmaia", () => {
    assert.ok(DEATH_ON_DEFEAT_CHANCE > 0.1 && DEATH_ON_DEFEAT_CHANCE < 0.5);
    ready(A);
    // random=0.1 < 30%: morre
    setRandom(() => 0.1);
    hero(A, frail);
    const dead = hunt(G, A, T, "floresta");
    assert.equal(dead.outcome, "DEFEAT");
    assert.equal(dead.died, true);
    assert.equal(dead.reviveMs, REVIVE_FREE_MS);
    assert.equal(loadHero(G, A, T).dead, true);

    // random=0.5 >= 30%: só desmaia, não morre
    setRandom(() => 0.5);
    hero(A, { ...frail, dead: false, diedAt: 0 });
    const faint = hunt(G, A, T, "floresta");
    assert.equal(faint.outcome, "DEFEAT");
    assert.equal(faint.died, false);
    assert.equal(loadHero(G, A, T).dead, false);
  });

  it("pet morto não caça, não trabalha e não duela", () => {
    ready(A);
    ready(B);
    hero(B, { level: 6, novato: false });
    hero(A, { level: 6, novato: false, dead: true, diedAt: T });
    assert.equal(hunt(G, A, T).outcome, "DEAD");
    assert.equal(work(G, A, T).outcome, "DEAD");
    assert.equal(attack(G, A, B, T).outcome, "DEAD");
  });

  it("poção de ressuscitar volta o pet morto com 50% do HP", () => {
    ready(A);
    const max = statsOf(hero(A), T).maxHp;
    hero(A, { dead: true, diedAt: T, inventory: { reviver: 1 } });
    const used = useItem(G, A, "reviver", 1, T);
    assert.equal(used.outcome, "USED");
    assert.equal(used.hp, Math.round(max * REVIVE_POTION_HP));
    assert.equal(loadHero(G, A, T).dead, false);
  });

  it("ressuscitar não funciona em pet vivo; poção comum não funciona em morto", () => {
    ready(A);
    hero(A, { inventory: { reviver: 1, pocao: 1 } });
    assert.equal(useItem(G, A, "reviver", 1, T).outcome, "NOT_DEAD");
    hero(A, { dead: true, diedAt: T, inventory: { reviver: 1, pocao: 1 } });
    assert.equal(useItem(G, A, "pocao", 1, T).outcome, "DEAD_USE");
  });

  it("o pet morto ressuscita sozinho depois do prazo", () => {
    ready(A);
    const max = statsOf(hero(A), T).maxHp;
    hero(A, { dead: true, diedAt: T, hp: 0, hpAt: T });
    // antes do prazo continua morto
    assert.equal(loadHero(G, A, T + REVIVE_FREE_MS - MIN).dead, true);
    // passado o prazo, volta com ~30% do HP
    const revived = loadHero(G, A, T + REVIVE_FREE_MS);
    assert.equal(revived.dead, false);
    assert.equal(Math.round(revived.hp), Math.round(max * REVIVE_FREE_HP));
  });
});

describe("rpg: duelo", () => {
  beforeEach(() => {
    ready(A);
    ready(B);
  });

  it("não ataca a si mesmo, novato nem quem não joga", () => {
    hero(A, { level: 6, novato: false });
    assert.equal(attack(G, A, A, T).outcome, "SELF");
    assert.equal(attack(G, A, C, T).outcome, "TARGET_NOT_PLAYING");
    hero(B, { level: 2 });
    assert.equal(attack(G, A, B, T).outcome, "TARGET_NOVICE");
  });

  it("bloqueia diferença de nível e escudo", () => {
    hero(A, { level: 12, novato: false });
    hero(B, { level: 5, novato: false });
    assert.equal(attack(G, A, B, T).outcome, "LEVEL_GAP");

    hero(B, { level: 10 });
    buyShield(G, B, T);
    assert.equal(attack(G, A, B, T).outcome, "TARGET_SHIELDED");
  });

  it("vencedor leva até 3% (máx. 150) e há limite de 3 duelos no mesmo alvo", () => {
    hero(A, { level: 10, novato: false, weapon: "arco", armor: "aco" });
    hero(B, { level: 8, novato: false });
    const bBefore = getGold(G, B);

    const first = attack(G, A, B, T);
    assert.equal(first.outcome, "WIN");
    assert.ok(first.stolen <= Math.min(Math.floor(bBefore * 0.03), 150));
    assert.equal(getGold(G, B), bBefore - first.stolen);

    // Recupera o HP do alvo entre os duelos para testar só o limite.
    for (let i = 1; i < 3; i++) {
      hero(B, { hp: 500, hpAt: T + i * COOLDOWNS.atacar });
      attack(G, A, B, T + i * COOLDOWNS.atacar);
    }
    hero(B, { hp: 500, hpAt: T + 3 * COOLDOWNS.atacar });
    assert.equal(attack(G, A, B, T + 3 * COOLDOWNS.atacar).outcome, "TARGET_LIMIT");
    assert.notEqual(attack(G, A, B, T + DAY + 1).outcome, "TARGET_LIMIT");
  });

  it("ninguém perde mais de 25% do gold por dia e ganha imunidade", () => {
    addGold(G, B, 9000); // 10.000 no total
    hero(A, { level: 10, novato: false, weapon: "lamina", armor: "dragao" });
    hero(B, { level: 9, novato: false });
    const start = getGold(G, B);

    let lost = 0;
    for (let i = 0; i < 40; i++) {
      const now = T + i * COOLDOWNS.atacar;
      hero(B, { hp: 1000, hpAt: now, protectedUntil: loadHero(G, B, now).protectedUntil });
      hero(A, { attackLog: [], hp: 1000, hpAt: now });
      const result = attack(G, A, B, now);
      if (result.outcome === "TARGET_PROTECTED") break;
      lost += result.stolen || 0;
    }
    assert.ok(lost <= Math.floor(start * 0.25));
    assert.ok(loadHero(G, B, T).protectedUntil > T);
  });
});

describe("rpg: loja, mochila e pet", () => {
  it("compra equipa, cobra, e respeita nível e saldo", () => {
    ready(A, 700);
    hero(A);
    const before = getGold(G, A);
    assert.equal(buy(G, A, "adaga", 1, T).outcome, "BOUGHT");
    assert.equal(getGold(G, A), before - WEAPONS.adaga.price);
    assert.equal(loadHero(G, A, T).weapon, "adaga");
    assert.equal(buy(G, A, "adaga", 1, T).outcome, "ALREADY_OWNED");
    assert.equal(buy(G, A, "espada", 1, T).outcome, "LOW_LEVEL");
    assert.equal(buy(G, A, "pocao maior", 20, T).outcome, "NO_GOLD");
    assert.equal(buy(G, A, "nada disso", 1, T).outcome, "UNKNOWN");
    assert.equal(buy(G, A, "perola", 1, T).outcome, "NOT_FOR_SALE");
  });

  it("o gold gasto na loja vai pro banco central", () => {
    ready(A, 700);
    hero(A);
    const bankBefore = getBanco(G);
    assert.equal(buy(G, A, "adaga", 1, T).outcome, "BOUGHT");
    assert.equal(getBanco(G), bankBefore + WEAPONS.adaga.price);
  });

  it("poção de energia recarrega e não é gasta com energia cheia", () => {
    ready(A);
    hero(A);
    buy(G, A, "energia", 2, T);
    assert.equal(useItem(G, A, "energia", 1, T).outcome, "FULL_ENERGY");
    hero(A, { energy: 10, energyAt: T });
    const used = useItem(G, A, "energia", 1, T);
    assert.equal(used.outcome, "USED");
    assert.equal(used.energy, 60); // 10 + 50% de 100
  });

  it("poção cura e não é gasta com HP cheio", () => {
    ready(A);
    hero(A);
    buy(G, A, "pocao", 2, T);
    assert.equal(useItem(G, A, "pocao", 1, T).outcome, "FULL_HP");
    hero(A, { hp: 10, hpAt: T });
    const used = useItem(G, A, "Poção de Cura", 1, T);
    assert.equal(used.outcome, "USED");
    // cura 50% do HP máximo (nível 1 = 115): 10 + round(57,5) = 68
    assert.equal(used.hp, 68);
    assert.equal(used.left, 1);
  });

  it("usar em quantidade: cura para de usar quando enche e guarda o resto", () => {
    ready(A);
    hero(A);
    buy(G, A, "pocao", 3, T); // cada uma cura 50% (58 de 115)
    hero(A, { hp: 10, hpAt: T }); // 2 poções enchem; a 3ª seria desperdício
    const used = useItem(G, A, "cura", 3, T);
    assert.equal(used.outcome, "USED");
    assert.equal(used.used, 2); // só 2 foram suficientes
    assert.equal(used.enough, true); // parou cedo
    assert.equal(used.hp, used.maxHp); // HP cheio
    assert.equal(used.left, 1); // 1 ficou guardada
  });

  it("usar em quantidade: buff empilha o tempo e usa tudo que foi pedido", () => {
    ready(A);
    hero(A);
    buy(G, A, "elixir", 3, T);
    const used = useItem(G, A, "elixir", 2, T);
    assert.equal(used.used, 2);
    assert.equal(used.enough, false); // buff não desperdiça: usa os 2
    assert.equal(used.left, 1);
    assert.equal(used.buffUntil, T + 2 * 30 * MIN); // 2× 30 min empilhados
  });

  it("elixir aumenta o ATK por 30 min", () => {
    ready(A);
    hero(A);
    const atk = statsOf(loadHero(G, A, T), T).atk;
    buy(G, A, "elixir", 1, T);
    useItem(G, A, "elixir", 1, T);
    assert.ok(statsOf(loadHero(G, A, T), T).atk > atk);
    assert.equal(statsOf(loadHero(G, A, T + 31 * MIN), T + 31 * MIN).atk, atk);
  });

  it("equipar só o que tem", () => {
    ready(A);
    hero(A);
    assert.equal(equip(G, A, "couro", T).outcome, "NOT_OWNED");
    buy(G, A, "couro", 1, T);
    assert.equal(equip(G, A, "couro", T).outcome, "EQUIPPED");
  });

  it("pet triste rende metade do bônus", () => {
    ready(A);
    const pet = loadPet(G, A, T);
    pet.nivel = 10;
    savePet(pet);
    assert.deepEqual([petBonus(G, A, T).atk, petBonus(G, A, T).def], [20, 10]);
    pet.status.felicidade = 5;
    savePet(pet);
    const weak = petBonus(G, A, T);
    assert.equal(weak.weak, true);
    assert.deepEqual([weak.atk, weak.def], [10, 5]);
  });

  it("pet dormindo mantém o bônus cheio; fome continua cortando", () => {
    ready(A);
    const pet = loadPet(G, A, T);
    pet.nivel = 10;
    pet.status.energia = 5;
    savePet(pet);
    // Acordado e sem energia: cansado, rende metade.
    assert.equal(petBonus(G, A, T).need, "sono");
    assert.equal(petBonus(G, A, T).atk, 10);
    // Posto pra dormir: bônus cheio e marcado como dormindo.
    pet.dormindoAte = T + 2 * HOUR;
    pet.ultimoSono = { inicio: T, fim: T + 2 * HOUR };
    savePet(pet);
    const asleep = petBonus(G, A, T + MIN);
    assert.equal(asleep.sleeping, true);
    assert.equal(asleep.weak, false);
    assert.deepEqual([asleep.atk, asleep.def], [20, 10]);
    // Dormindo mas com fome: a fome ainda corta.
    pet.status.fome = 5;
    savePet(pet);
    const hungry = petBonus(G, A, T + MIN);
    assert.equal(hungry.need, "fome");
    assert.equal(hungry.atk, 10);
  });

  it("sono reparador: HP volta 2× mais rápido só enquanto o pet dorme", () => {
    ready(A);
    ready(B);
    const max = statsOf(hero(A), T).maxHp;
    hero(A, { hp: 0, hpAt: T });
    hero(B, { hp: 0, hpAt: T });
    const pet = loadPet(G, A, T);
    pet.dormindoAte = T + 30 * MIN;
    pet.ultimoSono = { inicio: T, fim: T + 30 * MIN };
    savePet(pet);
    // 1 h depois: 30 min dormindo (conta 2×) + 30 min acordado = 60% do máximo.
    assert.equal(Math.round(loadHero(G, A, T + HOUR).hp), Math.round(max * 0.6));
    // Sem pet dormindo: 40%.
    assert.equal(Math.round(loadHero(G, B, T + HOUR).hp), Math.round(max * 0.4));
  });

  it("acordar o pet antes da hora encerra o sono reparador", () => {
    ready(A);
    const max = statsOf(hero(A), T).maxHp;
    hero(A, { hp: 0, hpAt: T });
    const pet = loadPet(G, A, T);
    pet.dormindoAte = T + 4 * HOUR;
    pet.ultimoSono = { inicio: T, fim: T + 4 * HOUR };
    savePet(pet);
    assert.equal(wakeUp(G, A, T + 30 * MIN).error, undefined);
    // 30 min dormindo (2×) + 30 min acordado = 60%, não 80%.
    assert.equal(Math.round(loadHero(G, A, T + HOUR).hp), Math.round(max * 0.6));
  });

  it("tempo de espera para lutar cai pela metade com o pet dormindo", () => {
    ready(A);
    hero(A, { hp: 0, hpAt: T });
    const awake = hunt(G, A, T);
    assert.equal(awake.outcome, "TOO_WEAK");
    const pet = loadPet(G, A, T);
    pet.dormindoAte = T + 4 * HOUR;
    pet.ultimoSono = { inicio: T, fim: T + 4 * HOUR };
    savePet(pet);
    const asleep = hunt(G, A, T);
    assert.equal(asleep.outcome, "TOO_WEAK");
    assert.equal(asleep.regenMs, Math.ceil(awake.regenMs / 2));
  });

  it("ranking ordena por poder", () => {
    ready(A);
    ready(B);
    hero(A, { level: 3 });
    hero(B, { level: 7 });
    assert.equal(getRanking(G, T)[0].hero.jogador, B);
  });
});

describe("rpg: buffs novos (berserk e pergaminho épico)", () => {
  it("berserk aumenta ATK e DEF", () => {
    ready(A);
    const base = statsOf(hero(A), T);
    hero(A, { buffs: { berserk: T + 10 * MIN } });
    const buffed = statsOf(loadHero(G, A, T), T);
    assert.equal(buffed.atk, Math.round(base.atk * BERSERK_ATK_MULT));
    assert.equal(buffed.def, Math.round(base.def * BERSERK_DEF_MULT));
    assert.equal(buffed.berserk, true);
  });

  it("pergaminho épico dobra o XP; vale o maior (não soma com o comum)", () => {
    ready(A);
    hero(A, { buffs: { sabedoriaepica: T + HOUR } });
    const epic = work(G, A, T); // mina: 10 XP base
    assert.equal(epic.xp, Math.round(10 * EPIC_WISDOM_XP_MULT)); // 20
    // comum + épico ativos ao mesmo tempo: vale o épico (2×), não 2,5× nem 3×
    hero(A, { buffs: { sabedoria: T + HOUR, sabedoriaepica: T + HOUR }, energy: 100, energyAt: T });
    const both = work(G, A, T + 30 * MIN);
    assert.equal(both.xp, Math.round(10 * EPIC_WISDOM_XP_MULT));
  });
});

describe("rpg: raid de chefe (co-op)", () => {
  const strong = { level: 12, novato: false, weapon: "lamina", armor: "dragao" };

  it("convite: abre, só o convidado entra, e some depois de usado/expirado", () => {
    ready(A);
    ready(B);
    ready(C);
    hero(A, strong);
    hero(B, strong);
    hero(C, strong);

    const opened = startRaid(G, A, T, "floresta", B);
    assert.equal(opened.outcome, "OPENED");
    assert.equal(opened.invitedId, B);

    // quem não foi convidado não entra
    assert.equal(joinRaid(G, C, T).outcome, "NOT_INVITED");
    // o próprio host não "entra" no próprio convite
    assert.equal(joinRaid(G, A, T).outcome, "CANT_JOIN_OWN");

    // o convidado entra e a raid dispara com os 2
    const fired = joinRaid(G, B, T);
    assert.ok(["VICTORY", "DEFEAT"].includes(fired.outcome));
    assert.equal(fired.heroes.length, 2);
    assert.equal(fired.solo, false);

    // o convite some depois de usado
    assert.equal(joinRaid(G, B, T).outcome, "NO_RAID");
  });

  it("convite expira em 5 min", () => {
    ready(A);
    ready(B);
    hero(A, strong);
    hero(B, strong);
    startRaid(G, A, T, "floresta", B);
    assert.equal(joinRaid(G, B, T + RAID_INVITE_MS + 1).outcome, "NO_RAID");
  });

  it("dupla forte vence o chefe de raid e cada um leva XP enorme", () => {
    ready(A);
    ready(B);
    hero(A, strong);
    hero(B, strong);
    startRaid(G, A, T, "floresta", B);
    const win = joinRaid(G, B, T);
    assert.equal(win.outcome, "VICTORY");
    // XP = XP do chefe normal × RAID_XP_MULT (floresta: boss Nv4, zone.xp 1)
    const expected = Math.round((15 + 4 * 4) * 1 * BOSS_XP_MULT * RAID_XP_MULT);
    for (const h of win.heroes) {
      assert.equal(h.xp, expected);
      assert.ok(h.chest); // baú garantido
      assert.ok(h.energy < h.maxEnergy); // gastou energia
    }
  });

  it("solo fraco perde (e aprende que precisa de aliado)", () => {
    ready(A);
    hero(A, { level: 1, energy: 100, energyAt: T });
    const solo = startRaid(G, A, T, "floresta");
    assert.equal(solo.solo, true);
    assert.equal(solo.outcome, "DEFEAT");
    assert.equal(solo.heroes.length, 1);
  });

  it("limite de 5 raids próprias por dia; ser convidado não conta", () => {
    ready(A);
    ready(B);
    hero(B, strong);

    // 5 raids próprias (solo) — cada batalha conta, ganhando ou perdendo
    for (let i = 1; i <= 5; i++) {
      hero(A, { ...strong, energy: 100, energyAt: T, hp: 9999, hpAt: T });
      const r = startRaid(G, A, T, "floresta");
      assert.ok(["VICTORY", "DEFEAT"].includes(r.outcome));
      assert.equal(r.raidsUsed, i);
    }

    // a 6ª é bloqueada: nem solo, nem abrindo convite
    hero(A, { ...strong, energy: 100, energyAt: T, hp: 9999, hpAt: T });
    assert.equal(startRaid(G, A, T, "floresta").outcome, "RAID_LIMIT");
    assert.equal(startRaid(G, A, T, "floresta", B).outcome, "RAID_LIMIT");

    // mas A ainda pode ser CONVIDADO por B — não gasta o limite de A
    hero(B, { ...strong, energy: 100, energyAt: T, hp: 9999, hpAt: T });
    assert.equal(startRaid(G, B, T, "floresta", A).outcome, "OPENED");
    hero(A, { ...strong, energy: 100, energyAt: T, hp: 9999, hpAt: T });
    const joined = joinRaid(G, A, T);
    assert.ok(["VICTORY", "DEFEAT"].includes(joined.outcome));
    assert.equal(loadHero(G, A, T).daily.raids, 5); // A continua em 5
    assert.equal(loadHero(G, B, T).daily.raids, 1); // só o anfitrião B gastou 1
  });

  it("convite que expira não conta no limite", () => {
    ready(A);
    ready(B);
    hero(A, strong);
    hero(B, strong);
    startRaid(G, A, T, "floresta", B); // só abriu o convite
    joinRaid(G, B, T + RAID_INVITE_MS + 1); // expirou, ninguém lutou
    assert.equal(loadHero(G, A, T).daily?.raids || 0, 0); // nada foi gasto
  });

  it("passe de raid: comprado deixa atacar além das 5 grátis e é consumido", () => {
    ready(A);
    addGold(G, A, 5000);
    hero(A, { ...strong, energy: 100, energyAt: T, hp: 9999, hpAt: T });

    // compra 2 passes na loja
    const bought = buy(G, A, "passe", 2, T);
    assert.equal(bought.outcome, "BOUGHT");
    assert.equal(bought.kind, "passe");
    assert.equal(bought.passes, 2);
    assert.equal(bought.price, RAID_PASS_PRICE * 2);
    assert.equal(loadHero(G, A, T).raidPasses, 2);

    // gasta as 5 grátis — passes ficam intactos (hero() não mexe em raidPasses)
    for (let i = 1; i <= RAID_SELF_PER_DAY; i++) {
      hero(A, { energy: 100, energyAt: T, hp: 9999, hpAt: T });
      const r = startRaid(G, A, T, "floresta");
      assert.ok(["VICTORY", "DEFEAT"].includes(r.outcome));
    }
    assert.equal(loadHero(G, A, T).daily.raids, RAID_SELF_PER_DAY);
    assert.equal(loadHero(G, A, T).raidPasses, 2);

    // a 6ª usa um passe (as grátis não passam de 5)
    hero(A, { energy: 100, energyAt: T, hp: 9999, hpAt: T });
    const sixth = startRaid(G, A, T, "floresta");
    assert.ok(["VICTORY", "DEFEAT"].includes(sixth.outcome));
    assert.equal(sixth.raidsUsed, RAID_SELF_PER_DAY); // grátis travadas em 5
    assert.equal(sixth.passesLeft, 1);
    assert.equal(loadHero(G, A, T).raidPasses, 1);

    // a 7ª gasta o último passe
    hero(A, { energy: 100, energyAt: T, hp: 9999, hpAt: T });
    startRaid(G, A, T, "floresta");
    assert.equal(loadHero(G, A, T).raidPasses, 0);

    // a 8ª é bloqueada: sem grátis e sem passe
    hero(A, { energy: 100, energyAt: T, hp: 9999, hpAt: T });
    const blocked = startRaid(G, A, T, "floresta");
    assert.equal(blocked.outcome, "RAID_LIMIT");
    assert.equal(blocked.passes, 0);
  });
});

describe("rpg: pesca de tesouros", () => {
  it("vara melhora a chance e as raridades somam a chance da vara", () => {
    const none = rarityOdds(null);
    const best = rarityOdds("lendaria");
    const sum = (odds) => Object.values(odds).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum(none) - NO_ROD.chance) < 1e-9);
    assert.ok(Math.abs(sum(best) - RODS.lendaria.chance) < 1e-9);
    assert.ok(best.lendario > none.lendario * 5);
    assert.equal(Object.keys(best).length, Object.keys(RARITIES).length);
  });

  it("só quem joga RPG pesca tesouro; tesouro vai pra mochila e é vendido", () => {
    setRandom(() => 0); // sempre sorteia tesouro, raridade comum, primeiro da lista
    assert.equal(rollFishingTreasure(G, A, T), null);

    ready(A);
    hero(A);
    const treasure = rollFishingTreasure(G, A, T);
    assert.ok(treasure);
    assert.equal(treasure.rarity, "comum");
    assert.equal(loadHero(G, A, T).tesouros[treasure.id], 1);

    const before = getGold(G, A);
    const sold = sell(G, A, "tudo", 1, T);
    assert.equal(sold.outcome, "SOLD");
    assert.equal(getGold(G, A), before + treasure.sell);
    assert.equal(sell(G, A, "tudo", 1, T).outcome, "NOTHING");
    assert.equal(sell(G, A, "adaga", 1, T).outcome, "NOT_SELLABLE");
  });

  it("dá pra pescar poção de cura já num tesouro comum", () => {
    ready(A);
    hero(A);
    // sequência: passa no sorteio de "veio tesouro?", cai em comum e, dentro
    // do comum, o sorteio ponderado mira na cura (último peso do grupo).
    const seq = [0.01, 0.1, 0.95];
    let i = 0;
    setRandom(() => seq[i++ % seq.length]);
    const t = rollFishingTreasure(G, A, T);
    assert.ok(t);
    assert.equal(t.rarity, "comum");
    assert.equal(t.usable, true); // é a cura, não uma bugiganga
    assert.equal(loadHero(G, A, T).inventory.pocao, 1);
  });

  it("bugigangas de revenda valem bem mais (revender compensa)", () => {
    // cura disponível já no comum (mais fácil de vir cura)
    const comuns = Object.values(TREASURES).filter((t) => t.rarity === "comum");
    assert.ok(comuns.some((t) => t.item === "pocao"));
    // preços de revenda subiram bastante (chega em 500~2500 nos melhores)
    assert.ok(TREASURES.concha.sell >= 40);
    assert.ok(TREASURES.coroa.sell >= 500);
    assert.ok(TREASURES.kraken.sell >= 1000);
  });

  it("bônus de ouro da pesca sobe com a vara (vara normal +20%, até +100%)", () => {
    assert.equal(fishingGoldMult(null), 1.2);
    assert.equal(fishingGoldMult("bambu"), 1.4);
    assert.equal(fishingGoldMult("carbono"), 1.6);
    assert.equal(fishingGoldMult("mitica"), 1.8);
    assert.equal(fishingGoldMult("lendaria"), 2.0);
  });

  it("varas se compram e equipam como equipamento", () => {
    ready(A, 5000);
    hero(A, { level: 12 });
    assert.equal(buy(G, A, "vara mitica", 1, T).outcome, "BOUGHT");
    assert.equal(loadHero(G, A, T).rod, "mitica");
    assert.equal(buy(G, A, "lendaria", 1, T).outcome, "LOW_LEVEL");
  });
});

describe("rpg: figurinhas", () => {
  const options = {
    pet: { especie: "gato", cor: "laranja", nivel: 10, nome: "Mingau" },
    weapon: "espada",
    armor: "malha",
    shield: false,
    divine: false,
    champion: false,
    pose: "normal",
    heroLevel: 6,
  };

  it("hash muda só quando o visual muda", () => {
    assert.equal(visualHash(options), visualHash({ ...options }));
    assert.notEqual(visualHash(options), visualHash({ ...options, weapon: "arco" }));
    assert.notEqual(visualHash(options), visualHash({ ...options, pose: "ataque" }));
  });

  it("o cooldown da figurinha só é consumido quando ela realmente envia", () => {
    ready(A);
    hero(A);
    assert.equal(canSticker(G, A, T), true);
    // envio falhou (ex.: rate-overlimit): não marca → continua podendo
    assert.equal(canSticker(G, A, T), true);
    // envio deu certo: marca o horário e entra no cooldown de 10 min
    markSticker(G, A, T);
    assert.equal(canSticker(G, A, T), false);
    assert.equal(canSticker(G, A, T + STICKER_COOLDOWN), true);
  });

  it("renderiza WebP e reaproveita o cache", async () => {
    const first = await renderHeroSticker(options);
    assert.equal(first.cached, false);
    assert.equal(first.buffer.subarray(8, 12).toString(), "WEBP");
    const second = await renderHeroSticker(options);
    assert.equal(second.cached, true);
  });
});

describe("rpg: áreas de caça, chefes e lugares de trabalho", () => {
  const strong = { weapon: "lamina", armor: "dragao", novato: false };

  it("acha a área e o lugar pelo nome, apelido ou número", () => {
    assert.equal(findHuntZone("caverna escura do dragão").id, "dragao");
    assert.equal(findHuntZone("caverna").id, "caverna");
    assert.equal(findHuntZone("na caverna proibida").id, "proibida");
    assert.equal(findHuntZone("3").id, "proibida");
    assert.equal(findHuntZone("vale das sombras").id, "vale");
    assert.equal(findHuntZone("lugar nenhum"), null);
    assert.equal(findWorkPlace("castelo do rei").id, "castelo");
    assert.equal(findWorkPlace("ferreiro").id, "forja");
    assert.equal(findWorkPlace("2").id, "lavoura");
  });

  it("área acima do nível fica trancada; nome errado avisa", () => {
    ready(A);
    const locked = hunt(G, A, T, "vale das sombras");
    assert.equal(locked.outcome, "ZONE_LOCKED");
    assert.equal(locked.zone.min, 12);
    assert.equal(hunt(G, A, T, "marte").outcome, "UNKNOWN_ZONE");
    assert.equal(work(G, A, T, "castelo").outcome, "PLACE_LOCKED");
    assert.equal(work(G, A, T, "lua").outcome, "UNKNOWN_PLACE");
  });

  it("sem área caça na melhor liberada e depois lembra a escolhida", () => {
    ready(A);
    hero(A, { level: 12, ...strong });
    assert.equal(hunt(G, A, T).zone.id, "vale");
    assert.equal(hunt(G, A, T + 5 * MIN, "proibida").zone.id, "proibida");
    assert.equal(hunt(G, A, T + 10 * MIN).zone.id, "proibida");
  });

  it("área mais difícil dá mais XP", () => {
    ready(A);
    hero(A, { level: 12, ...strong, hp: 9999, hpAt: T });
    const easy = hunt(G, A, T, "floresta");
    hero(A, { hp: 9999, hpAt: T + 5 * MIN });
    const hard = hunt(G, A, T + 5 * MIN, "proibida");
    assert.equal(easy.outcome, "VICTORY");
    assert.equal(hard.outcome, "VICTORY");
    assert.ok(hard.xp > easy.xp * 2);
  });

  it("chefe da área: 3× XP e baú garantido", () => {
    ready(A);
    hero(A, { level: 12, ...strong });
    setRandom(() => 0.01);
    const result = hunt(G, A, T, "floresta");
    assert.equal(result.boss, true);
    assert.equal(result.outcome, "VICTORY");
    assert.equal(result.monster.name, "Rei Cogumelo");
    assert.equal(result.xp, Math.round((15 + 4 * 4) * BOSS_XP_MULT));
    assert.ok(result.chest);
  });

  it("lugar de trabalho melhor dá mais XP e fica lembrado", () => {
    ready(A);
    hero(A, { level: 12 });
    const forge = work(G, A, T, "forja");
    assert.equal(forge.place.id, "forja");
    assert.equal(forge.xp, 55);
    const again = work(G, A, T + 30 * MIN);
    assert.equal(again.place.id, "forja");
    const mine = work(G, A, T + 60 * MIN, "mina");
    assert.equal(mine.xp, 10);
  });

  it("subir de nível avisa as áreas e lugares liberados", () => {
    assert.deepEqual(unlockedBetween(5, 6).zones.map((z) => z.id), ["proibida"]);
    assert.deepEqual(unlockedBetween(3, 4).places.map((w) => w.id), ["lavoura"]);
    ready(A);
    hero(A, { level: 2, xp: xpToNext(2) - 1 });
    const result = hunt(G, A, T);
    assert.equal(result.outcome, "VICTORY");
    assert.equal(result.level, 3);
    assert.deepEqual(result.unlocked.zones.map((z) => z.id), ["caverna"]);
  });
});

describe("rpg: equipamento e varas de alto nível", () => {
  it("tem armas, armaduras e varas novas de nível 30, 35 e 40", () => {
    assert.ok(WEAPONS.machado && WEAPONS.machado.level === 30);
    assert.ok(WEAPONS.gladio && WEAPONS.gladio.level === 35);
    assert.ok(WEAPONS.juizo && WEAPONS.juizo.level === 40);
    assert.ok(ARMORS.egide && ARMORS.egide.level === 30);
    assert.ok(ARMORS.colosso && ARMORS.colosso.level === 35);
    assert.ok(ARMORS.celestial && ARMORS.celestial.level === 40);
    assert.ok(RODS.abissal && RODS.abissal.level === 30);
    assert.ok(RODS.divina && RODS.divina.level === 40);
  });

  it("a arma de nível 40 exige o nível e, com ele, equipa e soma ATK", () => {
    ready(A, 40000);
    hero(A, { level: 39 });
    assert.equal(buy(G, A, "juizo", 1, T).outcome, "LOW_LEVEL");

    hero(A, { level: 40 });
    const bought = buy(G, A, "juizo", 1, T);
    assert.equal(bought.outcome, "BOUGHT");
    assert.equal(loadHero(G, A, T).weapon, "juizo");
    assert.ok(statsOf(loadHero(G, A, T), T).atk >= 300);
  });

  it("toda arma e armadura da loja tem arte na figurinha de herói", () => {
    for (const id of Object.keys(WEAPONS)) {
      assert.ok(WEAPON_SVG[id], `arma sem arte na figurinha: ${id}`);
    }
    for (const id of Object.keys(ARMORS)) {
      assert.ok(ARMOR_SVG[id], `armadura sem arte na figurinha: ${id}`);
    }
  });

  it("as varas novas dão +120% e +150% de ouro e liberam mais pescarias/hora", () => {
    assert.equal(fishingGoldMult("abissal"), 2.2);
    assert.equal(fishingGoldMult("divina"), 2.5);
    assert.deepEqual(fishingPerks("divina"), { safe: 0.9, plays: 20, goldMult: 2.5 });
    assert.deepEqual(fishingPerks("abissal"), { safe: 0.75, plays: 18, goldMult: 2.2 });
    // Sem vara: proteção zero, 10 pescarias/hora e ouro base.
    assert.deepEqual(fishingPerks(null), { safe: 0, plays: NO_ROD.plays, goldMult: fishingGoldMult(null) });
  });
});

describe("rpg: recompensa por cuidar do pet (pet ↔ RPG)", () => {
  it("quem não joga RPG não ganha recompensa (null)", () => {
    ready(A); // tem pet e gold, mas sem ficha de herói
    assert.equal(petRpgReward(G, A, "brincar", 1, T), null);
  });

  it("quem joga RPG ganha XP no herói e um ouro extra", () => {
    ready(A);
    hero(A);
    setRandom(() => 0); // randInt pega o mínimo
    const before = getGold(G, A);
    // carinho não tem chance de tesouro/item: testa só o XP/ouro base.
    const reward = petRpgReward(G, A, "carinho", 1, T);
    assert.equal(reward.xp, PET_RPG.xpMin);
    assert.equal(reward.bonusGold, PET_RPG.goldMin);
    assert.equal(reward.total, before + PET_RPG.goldMin);
    assert.equal(loadHero(G, A, T).xp, PET_RPG.xpMin);
    assert.equal(reward.treasure, null);
    assert.equal(reward.item, null);
  });

  it("passear pode achar um tesouro raro (1k+) na sorte", () => {
    ready(A);
    hero(A);
    setRandom(() => 0); // força a chance e o 1º do pool (coroa)
    const reward = petRpgReward(G, A, "passear", 1, T);
    assert.ok(reward.treasure);
    assert.equal(reward.treasure.id, "coroa");
    assert.ok(reward.treasure.sell >= 1000);
    assert.equal(loadHero(G, A, T).tesouros.coroa, 1);
  });

  it("comer pode trazer um item bom na sorte", () => {
    ready(A);
    hero(A);
    setRandom(() => 0); // força a chance e o 1º do pool (poção)
    const reward = petRpgReward(G, A, "comer", 1, T);
    assert.ok(reward.item);
    assert.equal(reward.item.id, "pocao");
    assert.equal(loadHero(G, A, T).inventory.pocao, 1);
  });

  it("sem sorte, cuidar do pet dá XP/ouro mas nada de tesouro nem item", () => {
    ready(A);
    hero(A);
    setRandom(() => 0.99); // nunca passa na chance de tesouro/item
    const passeio = petRpgReward(G, A, "passear", 1, T);
    assert.equal(passeio.treasure, null);
    const comida = petRpgReward(G, A, "comer", 1, T);
    assert.equal(comida.item, null);
  });

  it("banho também pode achar tesouro e brincar também pode trazer item", () => {
    ready(A);
    hero(A);
    setRandom(() => 0); // força todas as chances e o 1º do pool
    const banho = petRpgReward(G, A, "banho", 1, T);
    assert.ok(banho.treasure, "banho deveria poder achar tesouro");
    const brincar = petRpgReward(G, A, "brincar", 1, T);
    assert.ok(brincar.item, "brincar deveria poder trazer item");
  });

  it("pet upar dá XP e ouro GRANDES pro herói (quem joga RPG)", () => {
    ready(A);
    hero(A);
    setRandom(() => 0); // randInt pega o mínimo de ouro
    const before = getGold(G, A);
    const reward = petLevelUpRpgReward(G, A, 4, 1, T);
    assert.ok(reward, "deveria recompensar quem tem ficha");
    assert.equal(reward.xp, PET_LEVELUP_RPG.xpPerLevel + PET_LEVELUP_RPG.xpPerPetLevel * 4);
    assert.equal(reward.gold, PET_LEVELUP_RPG.goldMin + PET_LEVELUP_RPG.goldPerPetLevel * 4);
    assert.equal(reward.total, before + reward.gold);
    // dois níveis de uma vez dão mais XP que um só
    const um = PET_LEVELUP_RPG.xpPerLevel * 1 + PET_LEVELUP_RPG.xpPerPetLevel * 4;
    const dois = PET_LEVELUP_RPG.xpPerLevel * 2 + PET_LEVELUP_RPG.xpPerPetLevel * 4;
    assert.ok(dois > um);
  });

  it("quem não joga RPG não ganha o prêmio de upar o pet (null)", () => {
    ready(A); // tem pet/gold, mas sem ficha de herói
    assert.equal(petLevelUpRpgReward(G, A, 3, 1, T), null);
  });
});
