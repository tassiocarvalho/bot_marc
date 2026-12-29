/**
 * Motor do RPG do grupo (/rpg ou /r). ⚔️
 *
 * Persistência (sobrevive a reinícios), no mesmo padrão do /pet:
 *   database/rpg/<id-do-grupo>/<id-do-jogador>.json → ficha do jogador
 *
 * Regras de integridade:
 * - todo gold passa por services/gold.js (o RPG nunca escreve gold.json);
 * - cada operação é síncrona (lê, valida, grava, sem await no meio), então duas
 *   operações não se misturam no Node;
 * - a ficha é gravada de forma atômica (arquivo temporário + rename);
 * - HP regenera com o tempo, calculado na hora da leitura (sem timers).
 *
 * O ouro é por grupo, como o resto da economia. O pet do /pet é o mascote de
 * combate: dá bônus de ATK e DEF (metade se estiver com fome, sono, sujo ou triste).
 *
 * @author bot_marc
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addGold, getGold, hasShield, spendGold } from "./gold.js";
import { depositBanco } from "./banco.js";
import { isSleeping, loadPet, moodOf, needOf } from "./pet.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let rpgDir = process.env.RPG_DB_DIR || path.resolve(__dirname, "..", "..", "database", "rpg");

/** Usado nos testes para apontar para uma pasta temporária. */
export function setRpgDir(dir) {
  rpgDir = dir;
}

export const getRpgDir = () => rpgDir;

let random = Math.random;

/** Usado nos testes para deixar o sorteio previsível. */
export function setRandom(fn) {
  random = fn || Math.random;
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// ───────────────────────── AJUSTES DO JOGO ─────────────────────────
export const MAX_LEVEL = 50;

// Caçar e trabalhar NÃO têm mais cooldown de tempo: o que limita é a energia
// (gasta ao trabalhar/caçar) e a vida (gasta ao caçar). Só o duelo (atacar)
// mantém um tempo de espera, pra não virar spam de PvP.
export const COOLDOWNS = {
  atacar: 10 * MINUTE,
};

/** Caçadas por dia com recompensa cheia; depois, gold e XP caem 80%. */
export const HUNTS_FULL_PER_DAY = 30;
export const HUNT_TIRED_MULT = 0.2;
/** Teto de gold que o jogador tira de caçar + trabalhar por dia. */
export const PVE_GOLD_CAP = 300;
export const CHEST_CHANCE = 0.05;

/** HP volta 20% do máximo a cada 30 min (proporcional ao máximo de cada nível). */
export const HP_REGEN_FRACTION = 0.2;
export const HP_REGEN_PERIOD = 30 * MINUTE;
/** Sono reparador: enquanto o pet dorme no /pet, HP e energia voltam 2× mais rápido. */
export const SLEEP_REGEN_MULT = 2;
/** Abaixo disso (fração do HP máximo) não dá para caçar nem atacar. */
export const MIN_HP_TO_FIGHT = 0.1;

// ───────────────────────── ENERGIA ─────────────────────────
// Energia é o "fôlego" do herói/pet. Trabalhar e caçar gastam energia; ela
// volta sozinha com o tempo (descansando), igual ao HP, e 2× dormindo.
// Máximo fixo pra todos: a recuperação é proporcional (% do máximo por período),
// então todo nível recupera na mesma velocidade relativa.
export const MAX_ENERGY = 100;
export const ENERGY_REGEN_FRACTION = 0.2; // 20% a cada período
export const ENERGY_REGEN_PERIOD = 30 * MINUTE; // energia cheia em ~2h30
export const HUNT_ENERGY_COST = 10; // caçar gasta energia (além da vida)
export const WORK_ENERGY_COST = 15; // trabalhar gasta energia
/** Abaixo do custo da ação, não dá pra fazer (sem energia não luta nem trabalha). */

// ───────────────────────── MORTE E RESSUREIÇÃO ─────────────────────────
// Caçar é arriscado: ao ser DERROTADO numa caçada, o pet pode MORRER (azar).
// Morto, ele não caça, não trabalha e não duela até ser revivido. Reviver sai
// caro (poção de ressuscitar, que some do saldo e vai pro banco) OU de graça
// esperando um tempão — é o freio contra ficar caçando sem pensar.
export const DEATH_ON_DEFEAT_CHANCE = 0.3; // 30% das derrotas matam o pet
export const REVIVE_FREE_MS = 8 * HOUR; // revive sozinho depois disso (sem poção)
export const REVIVE_FREE_HP = 0.3; // revivido de graça volta com 30% do HP
export const REVIVE_POTION_HP = 0.5; // a poção revive com 50% do HP
/** HP/energia abaixo disso (fração) → o sistema avisa pra repor poção. */
export const LOW_HP_WARN = 0.25;
export const LOW_ENERGY_WARN = 0.2;

// PvP
export const PVP_STEAL_RATE = 0.03;
export const PVP_STEAL_CAP = 150;
export const PVP_XP = 30;
export const PVP_MAX_LEVEL_GAP = 5;
export const PVP_MAX_PER_TARGET = 3; // por 24h, contra o mesmo alvo
export const NOVICE_MAX_LEVEL = 3;
export const DAILY_LOSS_RATE = 0.25; // perde no máximo 25% do saldo por dia em ataques
export const LOSS_PROTECTION = 12 * HOUR;

/** Figurinha da ficha: no máximo uma a cada 10 min por jogador. */
export const STICKER_COOLDOWN = 10 * MINUTE;

// ───────────────────────── CATÁLOGO ─────────────────────────
export const WEAPONS = {
  adaga: { id: "adaga", name: "Adaga de Cobre", emoji: "🗡️", level: 1, price: 150, atk: 8 },
  espada: { id: "espada", name: "Espada de Ferro", emoji: "⚔️", level: 5, price: 600, atk: 22 },
  arco: { id: "arco", name: "Arco Recurvo", emoji: "🏹", level: 10, price: 1500, atk: 48, crit: 0.05 },
  cajado: { id: "cajado", name: "Cajado Elemental", emoji: "🪄", level: 15, price: 3500, atk: 75, magic: 0.1 },
  lamina: { id: "lamina", name: "Lâmina de Dragão", emoji: "🐉", level: 25, price: 8000, atk: 140, pierce: 0.1 },
  machado: { id: "machado", name: "Machado do Carrasco", emoji: "🪓", level: 30, price: 13000, atk: 185, pierce: 0.15 },
  gladio: { id: "gladio", name: "Gládio Relâmpago", emoji: "⚡", level: 35, price: 19000, atk: 235, crit: 0.1 },
  juizo: { id: "juizo", name: "Lâmina do Juízo Final", emoji: "☄️", level: 40, price: 28000, atk: 300, magic: 0.18, pierce: 0.12 },
};

export const ARMORS = {
  couro: { id: "couro", name: "Armadura de Couro", emoji: "🧥", level: 1, price: 120, def: 6 },
  malha: { id: "malha", name: "Cota de Malha", emoji: "⛓️", level: 5, price: 550, def: 18 },
  aco: { id: "aco", name: "Placas de Aço", emoji: "🛡️", level: 10, price: 1400, def: 40, hp: 50 },
  manto: { id: "manto", name: "Manto do Vazio", emoji: "🌌", level: 15, price: 3200, def: 65, hp: 100 },
  dragao: { id: "dragao", name: "Armadura de Dragão", emoji: "🐲", level: 25, price: 7500, def: 120, critResist: 0.25 },
  egide: { id: "egide", name: "Égide Rúnica", emoji: "🔰", level: 30, price: 12500, def: 160, hp: 160, critResist: 0.28 },
  colosso: { id: "colosso", name: "Carapaça do Colosso", emoji: "🪨", level: 35, price: 18500, def: 205, hp: 220, critResist: 0.32 },
  celestial: { id: "celestial", name: "Égide Celestial", emoji: "🌠", level: 40, price: 27000, def: 260, hp: 300, critResist: 0.38 },
};

export const ITEMS = {
  pocao: { id: "pocao", name: "Poção de Cura", emoji: "🧪", price: 60, healPct: 0.5, text: "cura 50% do HP na hora" },
  pocaomaior: { id: "pocaomaior", name: "Poção Maior", emoji: "⚗️", price: 180, healPct: 1, text: "cura 100% do HP (cheio)" },
  energia: { id: "energia", name: "Poção de Energia", emoji: "🔋", price: 80, energyPct: 0.5, text: "+50% de energia na hora" },
  reviver: { id: "reviver", name: "Poção de Ressuscitar", emoji: "💗", price: 500, revive: 0.5, text: "ressuscita o pet morto com 50% do HP (cara!)" },
  elixir: { id: "elixir", name: "Elixir de Fúria", emoji: "🔥", price: 250, buff: "furia", ms: 30 * MINUTE, text: "+20% ATK por 30 min" },
  berserk: { id: "berserk", name: "Tônico de Guerra", emoji: "🩸", price: 350, buff: "berserk", ms: 20 * MINUTE, text: "+50% ATK e +50% DEF por 20 min (ideal pra raid de chefe)" },
  pergaminho: { id: "pergaminho", name: "Pergaminho de Sabedoria", emoji: "📜", price: 400, buff: "sabedoria", ms: HOUR, text: "+50% XP por 1 h" },
  pergaminhoepico: { id: "pergaminhoepico", name: "Pergaminho Épico", emoji: "📕", price: 900, buff: "sabedoriaepica", ms: HOUR, text: "+100% XP por 1 h (não soma com o comum: vale o maior)" },
};

export const FURY_ATK_MULT = 1.2;
export const WISDOM_XP_MULT = 1.5;
export const EPIC_WISDOM_XP_MULT = 2; // pergaminho épico: +100% XP (não soma com o comum: vale o maior)
export const BERSERK_ATK_MULT = 1.5; // tônico de guerra: +50% ATK...
export const BERSERK_DEF_MULT = 1.5; // ...e +50% DEF (feito pra raid de chefe)

// ───────────────────────── ENTRADA NO RPG ─────────────────────────
/** Para criar a ficha: ter pet adotado no /pet e pelo menos este gold. */
export const JOIN_MIN_GOLD = 300;

// ───────────────────────── PESCA COM TESOUROS ─────────────────────────
/**
 * Varas de pesca. `chance` = chance de vir um tesouro junto com o /peixe;
 * `luck` multiplica o peso das raridades raro, épico e lendário;
 * `safe` = o quanto a vara corta o azar (puxar nada / gold negativo), de 0 a ~0,9:
 *   quanto melhor a vara, mais difícil pescar prejuízo ou voltar de mãos vazias;
 * `plays` = quantas pescarias por hora a vara libera (vara boa, mais fôlego).
 */
export const RODS = {
  bambu: { id: "bambu", name: "Vara de Bambu", emoji: "🎋", level: 1, price: 200, chance: 0.12, luck: 1.3, safe: 0.15, plays: 12 },
  carbono: { id: "carbono", name: "Vara de Carbono", emoji: "🎣", level: 5, price: 800, chance: 0.18, luck: 1.8, safe: 0.3, plays: 13 },
  mitica: { id: "mitica", name: "Vara Mítica", emoji: "🔱", level: 12, price: 3000, chance: 0.24, luck: 2.5, safe: 0.45, plays: 15 },
  lendaria: { id: "lendaria", name: "Vara Lendária", emoji: "🌟", level: 20, price: 7000, chance: 0.3, luck: 3.5, safe: 0.6, plays: 17 },
  abissal: { id: "abissal", name: "Vara Abissal", emoji: "🌊", level: 30, price: 14000, chance: 0.36, luck: 4.5, safe: 0.75, plays: 18 },
  divina: { id: "divina", name: "Vara Divina", emoji: "✨", level: 40, price: 30000, chance: 0.42, luck: 6, safe: 0.9, plays: 20 },
};

/** Sem vara: chance pequena, sorte normal, sem proteção e 10 pescarias/hora. */
export const NO_ROD = { chance: 0.06, luck: 1, safe: 0, plays: 10 };

/**
 * Bônus de OURO da pesca (/peixe) conforme a vara equipada. Multiplica só o
 * ganho (gold positivo); quanto melhor a vara, mais gold. Base/vara normal +20%;
 * as varas exclusivas do RPG turbinam de verdade: +40%, +60%, +80%, +100% e as
 * duas novas chegam a +120% e +150%.
 */
export const FISHING_GOLD_MULT = { base: 1.2, bambu: 1.4, carbono: 1.6, mitica: 1.8, lendaria: 2.0, abissal: 2.2, divina: 2.5 };

/** Multiplicador de gold da pesca para a vara dada (base se não tiver vara). */
export function fishingGoldMult(rodId) {
  return FISHING_GOLD_MULT[rodId] || FISHING_GOLD_MULT.base;
}

/**
 * Vantagens de pesca da vara para o /peixe: proteção contra azar (`safe`),
 * pescarias/hora liberadas (`plays`) e o multiplicador de ouro (`goldMult`).
 * Sem vara (ou fora do RPG): os valores da NO_ROD + ouro base.
 */
export function fishingPerks(rodId) {
  const rod = RODS[rodId] || NO_ROD;
  return { safe: rod.safe || 0, plays: rod.plays || NO_ROD.plays, goldMult: fishingGoldMult(rodId) };
}

export const RARITIES = {
  comum: { label: "Comum", emoji: "⚪", weight: 60, lucky: false },
  incomum: { label: "Incomum", emoji: "🟢", weight: 25, lucky: false },
  raro: { label: "Raro", emoji: "🔵", weight: 10, lucky: true },
  epico: { label: "Épico", emoji: "🟣", weight: 4, lucky: true },
  lendario: { label: "Lendário", emoji: "🟡", weight: 1, lucky: true },
};

/**
 * Tesouros do rio. Os com `sell` são bugigangas de revenda (/r vender); os com
 * `item` viram um item usável do RPG (poção, elixir, pergaminho). O `weight`
 * decide o quão provável é cada um DENTRO da sua raridade (padrão 1): itens úteis
 * (cura, mágicos) pesam mais pra virem mais; bugigangas valem mais gold na venda.
 */
export const TREASURES = {
  // ── Comuns: bugigangas + boa chance de uma cura simples. ──
  concha: { id: "concha", name: "Concha Brilhante", emoji: "🐚", rarity: "comum", sell: 60, weight: 3 },
  escama: { id: "escama", name: "Escama Prateada", emoji: "🪙", rarity: "comum", sell: 80, weight: 3 },
  garrafa: { id: "garrafa", name: "Garrafa com Mensagem", emoji: "🍾", rarity: "comum", sell: 50, weight: 3 },
  curacomum: { id: "curacomum", rarity: "comum", item: "pocao", weight: 5 },
  // ── Incomuns ──
  perola: { id: "perola", name: "Pérola", emoji: "⚪", rarity: "incomum", sell: 220, weight: 2 },
  ancora: { id: "ancora", name: "Âncora Antiga", emoji: "⚓", rarity: "incomum", sell: 280, weight: 2 },
  pocao: { id: "pocao", rarity: "incomum", item: "pocao", weight: 5 },
  // ── Raros: itens mágicos mais prováveis (poção maior e elixir). ──
  bussola: { id: "bussola", name: "Bússola do Capitão", emoji: "🧭", rarity: "raro", sell: 600, weight: 2 },
  pocaomaior: { id: "pocaomaior", rarity: "raro", item: "pocaomaior", weight: 4 },
  elixir: { id: "elixir", rarity: "raro", item: "elixir", weight: 4 },
  // ── Épicos: bugigangas valiosas + pergaminho de XP. ──
  coroa: { id: "coroa", name: "Coroa Afundada", emoji: "👑", rarity: "epico", sell: 1000, weight: 2 },
  tridente: { id: "tridente", name: "Tridente Quebrado", emoji: "🔱", rarity: "epico", sell: 1300, weight: 2 },
  pergaminho: { id: "pergaminho", rarity: "epico", item: "pergaminho", weight: 4 },
  // ── Lendários: revenda altíssima + raríssimo pergaminho épico (+100% XP). ──
  leviata: { id: "leviata", name: "Escama de Leviatã", emoji: "🐉", rarity: "lendario", sell: 2200, weight: 3 },
  kraken: { id: "kraken", name: "Baú do Kraken", emoji: "🧰", rarity: "lendario", sell: 3500, weight: 3 },
  pergaminhoepico: { id: "pergaminhoepico", rarity: "lendario", item: "pergaminhoepico", weight: 2 },
};

/** Só os tesouros de venda (os outros já são itens do catálogo). */
export const SELLABLES = Object.fromEntries(
  Object.values(TREASURES)
    .filter((treasure) => treasure.sell)
    .map((treasure) => [treasure.id, treasure]),
);

const ALIASES = {
  adaga: "adaga", adagadecobre: "adaga",
  espada: "espada", espadadeferro: "espada",
  arco: "arco", arcorecurvo: "arco",
  cajado: "cajado", cajadoelemental: "cajado",
  lamina: "lamina", laminadedragao: "lamina", laminadragao: "lamina",
  machado: "machado", machadodocarrasco: "machado", carrasco: "machado",
  gladio: "gladio", gladiorelampago: "gladio", relampago: "gladio",
  juizo: "juizo", laminadojuizofinal: "juizo", laminadojuizo: "juizo", juizofinal: "juizo",
  couro: "couro", armaduradecouro: "couro",
  malha: "malha", cota: "malha", cotademalha: "malha",
  aco: "aco", placas: "aco", placasdeaco: "aco",
  manto: "manto", mantodovazio: "manto",
  dragao: "dragao", armaduradedragao: "dragao", armaduradragao: "dragao",
  egide: "egide", egiderunica: "egide", runica: "egide",
  colosso: "colosso", carapacadocolosso: "colosso", carapaca: "colosso",
  celestial: "celestial", egidecelestial: "celestial", armaduracelestial: "celestial",
  pocao: "pocao", pocaomenor: "pocao", pocaodecura: "pocao", cura: "pocao", potion: "pocao",
  pocaomaior: "pocaomaior", maior: "pocaomaior",
  energia: "energia", pocaodeenergia: "energia", pocaoenergia: "energia", bateria: "energia", stamina: "energia",
  reviver: "reviver", ressuscitar: "reviver", revive: "reviver", ressuscitamento: "reviver", pocaoderessuscitar: "reviver", fenix: "reviver",
  elixir: "elixir", furia: "elixir", elixirdefuria: "elixir",
  berserk: "berserk", tonico: "berserk", tonicodeguerra: "berserk", guerra: "berserk", raiva: "berserk", forcaraid: "berserk",
  pergaminho: "pergaminho", sabedoria: "pergaminho", pergaminhodesabedoria: "pergaminho",
  pergaminhoepico: "pergaminhoepico", epico: "pergaminhoepico", pergaminhoepicodexp: "pergaminhoepico", sabedoriaepica: "pergaminhoepico", epic: "pergaminhoepico",
  passe: "passe", passederaid: "passe", passederaide: "passe", passedeboss: "passe", passeboss: "passe", passedechefe: "passe", passechefe: "passe", passes: "passe", passeraid: "passe", raidpass: "passe", bilhete: "passe",
  bambu: "bambu", varadebambu: "bambu", varabambu: "bambu", vara: "bambu",
  carbono: "carbono", varadecarbono: "carbono", varacarbono: "carbono",
  mitica: "mitica", varamitica: "mitica",
  lendaria: "lendaria", varalendaria: "lendaria",
  abissal: "abissal", varaabissal: "abissal",
  divina: "divina", varadivina: "divina",
  concha: "concha", conchabrilhante: "concha",
  escama: "escama", escamaprateada: "escama",
  garrafa: "garrafa", garrafacommensagem: "garrafa", mensagem: "garrafa",
  perola: "perola",
  ancora: "ancora", ancoraantiga: "ancora",
  bussola: "bussola", bussoladocapitao: "bussola",
  coroa: "coroa", coroaafundada: "coroa",
  tridente: "tridente", tridentequebrado: "tridente",
  leviata: "leviata", escamadeleviata: "leviata",
  kraken: "kraken", baudokraken: "kraken", bau: "kraken",
};

/** Monstros por faixa de nível. Os atributos escalam com o nível do caçador. */
/**
 * Áreas de caça. Cada uma libera num nível e tem monstros de nível fixo:
 * entrar cedo é arriscado (o monstro pode fugir ou te derrubar), mas rende
 * mais XP. Ficar numa área fácil é seguro e rende pouco.
 * Raramente aparece o CHEFE da área: mais forte, 3× XP, 2× gold e baú garantido.
 * `power` do chefe foi calibrado por simulação: com o melhor equipamento do nível,
 * quem acabou de liberar a área vence ~40–90% das vezes; 3 níveis depois, quase sempre.
 */
export const HUNT_ZONES = [
  {
    id: "floresta", name: "Floresta dos Sussurros", emoji: "🌲", min: 1, xp: 1,
    aliases: ["floresta", "sussurros"],
    intro: ["entrou na mata fechada", "seguiu os sussurros entre as árvores"],
    monsters: [
      { name: "Rato Gigante", emoji: "🐀", level: 1 },
      { name: "Slime Pegajoso", emoji: "🟢", level: 1 },
      { name: "Javali Selvagem", emoji: "🐗", level: 2 },
    ],
    boss: { name: "Rei Cogumelo", emoji: "🍄", level: 4, power: 1.15 },
  },
  {
    id: "caverna", name: "Caverna Escura", emoji: "🕳️", min: 3, xp: 1.2,
    aliases: ["caverna escura", "caverna", "escura"],
    intro: ["acendeu a tocha e desceu na caverna", "ouviu asas batendo no escuro"],
    monsters: [
      { name: "Morcego Vampiro", emoji: "🦇", level: 3 },
      { name: "Goblin Ladrão", emoji: "👺", level: 4 },
      { name: "Aranha das Sombras", emoji: "🕷️", level: 5 },
    ],
    boss: { name: "Chefe Goblin", emoji: "👺", level: 7, power: 0.9 },
  },
  {
    id: "proibida", name: "Caverna Proibida", emoji: "🚫", min: 6, xp: 1.4,
    aliases: ["caverna proibida", "proibida"],
    intro: ["ignorou a placa de PERIGO e entrou", "passou pelas correntes da entrada proibida"],
    monsters: [
      { name: "Lobo Cinzento", emoji: "🐺", level: 6 },
      { name: "Kobold Mineiro", emoji: "⛏️", level: 7 },
      { name: "Orc Batedor", emoji: "👹", level: 8 },
    ],
    boss: { name: "Lobisomem Alfa", emoji: "🐺", level: 10, power: 1.05 },
  },
  {
    id: "pantano", name: "Pântano Venenoso", emoji: "🐸", min: 9, xp: 1.6,
    aliases: ["pantano venenoso", "pantano", "venenoso", "brejo"],
    intro: ["afundou as botas na lama verde", "prendeu a respiração no ar venenoso"],
    monsters: [
      { name: "Sapo Gigante", emoji: "🐸", level: 9 },
      { name: "Bruxa do Pântano", emoji: "🧙‍♀️", level: 10 },
      { name: "Hidra Jovem", emoji: "🐍", level: 12 },
    ],
    boss: { name: "Crocodilo Ancestral", emoji: "🐊", level: 14, power: 0.95 },
  },
  {
    id: "vale", name: "Vale das Sombras", emoji: "🌑", min: 12, xp: 1.8,
    aliases: ["vale das sombras", "vale", "sombras"],
    intro: ["atravessou a névoa do vale", "sentiu o frio das sombras na nuca"],
    monsters: [
      { name: "Esqueleto Guerreiro", emoji: "💀", level: 12 },
      { name: "Espectro Uivante", emoji: "👻", level: 14 },
      { name: "Cavaleiro Sem Cabeça", emoji: "🏇", level: 16 },
    ],
    boss: { name: "Conde Vampiro", emoji: "🧛", level: 18, power: 1.1 },
  },
  {
    id: "deserto", name: "Deserto dos Reis Mortos", emoji: "🏜️", min: 16, xp: 2,
    aliases: ["deserto dos reis mortos", "deserto", "reis mortos", "piramide"],
    intro: ["entrou na pirâmide esquecida", "enfrentou a tempestade de areia"],
    monsters: [
      { name: "Escorpião Gigante", emoji: "🦂", level: 16 },
      { name: "Múmia Ancestral", emoji: "🧟", level: 18 },
      { name: "Serpente de Areia", emoji: "🐍", level: 20 },
    ],
    boss: { name: "Faraó Amaldiçoado", emoji: "⚱️", level: 22, power: 1.35 },
  },
  {
    id: "vulcao", name: "Montanha de Fogo", emoji: "🌋", min: 20, xp: 2.3,
    aliases: ["montanha de fogo", "montanha", "fogo", "vulcao", "lava"],
    intro: ["subiu a encosta fervendo", "pulou entre rios de lava"],
    monsters: [
      { name: "Salamandra de Brasa", emoji: "🦎", level: 20 },
      { name: "Golem de Magma", emoji: "🗿", level: 22 },
      { name: "Troll de Fogo", emoji: "🧌", level: 24 },
    ],
    boss: { name: "Fênix Sombria", emoji: "🔥", level: 27, power: 1.25 },
  },
  {
    id: "tundra", name: "Tundra Congelada", emoji: "❄️", min: 25, xp: 2.6,
    aliases: ["tundra congelada", "tundra", "gelo", "neve", "congelada"],
    intro: ["enfrentou a nevasca", "pisou no lago congelado"],
    monsters: [
      { name: "Lobo de Gelo", emoji: "🐺", level: 25 },
      { name: "Yeti Furioso", emoji: "🦍", level: 27 },
      { name: "Gigante de Gelo", emoji: "🧊", level: 29 },
    ],
    boss: { name: "Rainha do Gelo", emoji: "👸", level: 32, power: 1.35 },
  },
  {
    id: "dragao", name: "Caverna Escura do Dragão", emoji: "🐉", min: 30, xp: 3,
    aliases: ["caverna escura do dragao", "caverna do dragao", "dragao", "covil"],
    intro: ["entrou no covil cheio de ossos", "pisou num tesouro... e algo acordou"],
    monsters: [
      { name: "Wyvern", emoji: "🦎", level: 30 },
      { name: "Dragão Jovem", emoji: "🐲", level: 33 },
      { name: "Dragão Ancião", emoji: "🐉", level: 36 },
    ],
    boss: { name: "Dragão Negro Primordial", emoji: "🐉", level: 40, power: 1.2 },
  },
  {
    id: "cidadela", name: "Cidadela do Rei Demônio", emoji: "🏰", min: 38, xp: 3.5,
    aliases: ["cidadela do rei demonio", "cidadela", "rei demonio", "demonio", "inferno"],
    intro: ["cruzou o portão do inferno", "subiu a escadaria de ossos da cidadela"],
    monsters: [
      { name: "Demônio Guardião", emoji: "😈", level: 38 },
      { name: "Lich Imortal", emoji: "💀", level: 42 },
      { name: "Arquidemônio", emoji: "👿", level: 45 },
    ],
    boss: { name: "Rei Demônio", emoji: "👹", level: 50, power: 1.1 },
  },
];

/** Todos os monstros comuns (compatibilidade). */
export const MONSTERS = HUNT_ZONES.flatMap((zone) => zone.monsters);

export const BOSS_CHANCE = 0.07;
export const BOSS_HP_MULT = 1.5;
export const BOSS_XP_MULT = 3;
export const BOSS_GOLD_MULT = 2;

/**
 * Lugares de trabalho: renda segura a cada 30 min. Lugares melhores liberam
 * com o nível e dão bem mais XP (o gold sobe pouco: o teto do dia continua).
 */
export const WORK_PLACES = [
  {
    id: "mina", name: "Mina de Cobre", emoji: "⛏️", min: 1, xp: 10, gold: 1,
    aliases: ["mina de cobre", "mina", "cobre"],
    jobs: ["quebrou pedra o dia todo", "encheu três carrinhos de minério", "achou um veio de cobre"],
  },
  {
    id: "lavoura", name: "Lavoura do Vilarejo", emoji: "🌾", min: 4, xp: 20, gold: 1.05,
    aliases: ["lavoura do vilarejo", "lavoura", "fazenda", "roca", "vilarejo"],
    jobs: ["colheu um campo de trigo", "espantou os corvos da plantação", "ordenhou as vacas do vilarejo"],
  },
  {
    id: "porto", name: "Porto dos Pescadores", emoji: "⚓", min: 8, xp: 35, gold: 1.1,
    aliases: ["porto dos pescadores", "porto", "cais", "pescadores"],
    jobs: ["descarregou um navio mercante", "consertou redes de pesca", "vigiou o cais contra piratas"],
  },
  {
    id: "forja", name: "Forja dos Anões", emoji: "⚒️", min: 12, xp: 55, gold: 1.15,
    aliases: ["forja dos anoes", "forja", "ferreiro", "anoes"],
    jobs: ["forjou espadas com os anões", "temperou aço na água gelada", "afiou machados de guerra"],
  },
  {
    id: "biblioteca", name: "Biblioteca Arcana", emoji: "📚", min: 17, xp: 80, gold: 1.2,
    aliases: ["biblioteca arcana", "biblioteca", "arcana", "livros"],
    jobs: ["copiou grimórios proibidos", "organizou pergaminhos que flutuam", "traduziu runas antigas"],
  },
  {
    id: "castelo", name: "Castelo do Rei", emoji: "👑", min: 23, xp: 110, gold: 1.3,
    aliases: ["castelo do rei", "castelo", "rei", "guarda real"],
    jobs: ["fez a guarda real do trono", "escoltou a princesa pelo jardim", "treinou os cavaleiros do rei"],
  },
  {
    id: "conselho", name: "Conselho dos Magos", emoji: "🔮", min: 30, xp: 150, gold: 1.4,
    aliases: ["conselho dos magos", "conselho", "magos", "torre dos magos"],
    jobs: ["selou um portal instável", "ensinou feitiços aos aprendizes", "estudou uma profecia antiga"],
  },
  {
    id: "torre", name: "Torre Celestial", emoji: "🌌", min: 40, xp: 200, gold: 1.5,
    aliases: ["torre celestial", "torre", "celestial", "ceu"],
    jobs: ["guardou as estrelas do céu", "negociou com anjos da torre", "mapeou constelações perdidas"],
  },
];

/** Chance de achar um item enquanto trabalha. */
export const WORK_FIND_CHANCE = 0.06;

/** Acha a área/lugar pelo texto (nome, apelido ou número da lista). */
function findPlace(list, text) {
  const key = normalizeName(text);
  if (!key) return null;
  if (/^\d+$/.test(key)) return list[Number(key) - 1] || null;
  let best = null;
  let bestLen = 0;
  for (const place of list) {
    for (const alias of [place.id, ...place.aliases]) {
      const a = normalizeName(alias);
      if ((key === a || key.includes(a)) && a.length > bestLen) {
        best = place;
        bestLen = a.length;
      }
    }
  }
  return best;
}

export const findHuntZone = (text) => findPlace(HUNT_ZONES, text);
export const findWorkPlace = (text) => findPlace(WORK_PLACES, text);

/** Melhor lugar já liberado para o nível. */
const bestUnlocked = (list, level) => [...list].reverse().find((place) => level >= place.min) || list[0];

/** Áreas e lugares que liberam ao passar de `from` para `to`. */
export function unlockedBetween(from, to) {
  return {
    zones: HUNT_ZONES.filter((zone) => zone.min > from && zone.min <= to),
    places: WORK_PLACES.filter((place) => place.min > from && place.min <= to),
  };
}

// ───────────────────────── UTILITÁRIOS ─────────────────────────
const safeName = (id) => String(id).replace(/[^\w@.-]/g, "_");
const groupDir = (groupId) => path.join(rpgDir, safeName(groupId));
const heroFile = (groupId, playerId) => path.join(groupDir(groupId), `${safeName(playerId)}.json`);

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

function readJsonSafe(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

const randInt = (min, max) => min + Math.floor(random() * (max - min + 1));
const randRange = (min, max) => min + random() * (max - min);
const pick = (list) => list[Math.floor(random() * list.length)];

/** Sorteio ponderado: cada item vale `weight` (padrão 1). Favorece os de peso maior. */
function weightedPick(list) {
  const total = list.reduce((sum, item) => sum + (item.weight || 1), 0);
  let roll = random() * total;
  for (const item of list) {
    roll -= item.weight || 1;
    if (roll < 0) return item;
  }
  return list[list.length - 1];
}

const dayKey = (now) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(now));

/** Tira acento, espaço e símbolo: "Poção Maior" -> "pocaomaior". */
export function normalizeName(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/** Acha um item do catálogo pelo nome digitado. */
export function findCatalogItem(text) {
  const id = ALIASES[normalizeName(text)];
  if (!id) return null;
  if (id === RAID_PASS.id) return { kind: "passe", item: RAID_PASS };
  if (WEAPONS[id]) return { kind: "arma", item: WEAPONS[id] };
  if (ARMORS[id]) return { kind: "armadura", item: ARMORS[id] };
  if (RODS[id]) return { kind: "vara", item: RODS[id] };
  if (SELLABLES[id]) return { kind: "tesouro", item: SELLABLES[id] };
  return { kind: "item", item: ITEMS[id] };
}

/** Lista de equipamentos de cada tipo dentro de hero.owned. */
const OWNED_LIST = { arma: "armas", armadura: "armaduras", vara: "varas" };
/** Campo da ficha onde fica o equipamento ativo de cada tipo. */
const SLOT = { arma: "weapon", armadura: "armor", vara: "rod" };

/** XP para sair do nível atual: 100 × nível^1,5. */
export const xpToNext = (level) => Math.round(100 * Math.pow(level, 1.5));

export const baseAtk = (level) => 10 + 3 * level;
export const baseDef = (level) => 5 + 2 * level;

/** Atributos de um monstro para um caçador do nível dado. */
export function monsterStats(level) {
  return { atk: 7 + 4 * level, def: 3 + 3 * level, hp: 35 + 14 * level };
}

export function formatWait(ms) {
  const total = Math.max(1, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours) return `${hours}h ${String(minutes).padStart(2, "0")}min`;
  if (minutes) return seconds ? `${minutes} min ${seconds} s` : `${minutes} min`;
  return `${seconds} s`;
}

// ───────────────────────── FICHA ─────────────────────────
function freshHero(groupId, playerId, now) {
  return {
    grupo: groupId,
    jogador: playerId,
    level: 1,
    xp: 0,
    hp: 100 + 15,
    hpAt: now,
    energy: MAX_ENERGY,
    energyAt: now,
    dead: false,
    diedAt: 0,
    weapon: null,
    armor: null,
    rod: null,
    owned: { armas: [], armaduras: [], varas: [] },
    inventory: {},
    tesouros: {},
    buffs: {},
    cooldowns: {},
    daily: null,
    attackLog: [],
    protectedUntil: 0,
    novato: true,
    pvp: { vitorias: 0, derrotas: 0 },
    cacadas: 0,
    raidPasses: 0,
    stickerAt: 0,
    createdAt: now,
  };
}

export function hasHero(groupId, playerId) {
  return fs.existsSync(heroFile(groupId, playerId));
}

/** Completa campos de fichas criadas antes de uma novidade (ex.: varas). */
function migrate(hero) {
  hero.owned ??= {};
  hero.owned.armas ??= [];
  hero.owned.armaduras ??= [];
  hero.owned.varas ??= [];
  hero.rod ??= null;
  // Fichas criadas antes da energia: começam cheias (energyAt=0 → applyRegen enche).
  if (typeof hero.energy !== "number") hero.energy = MAX_ENERGY;
  if (typeof hero.energyAt !== "number") hero.energyAt = 0;
  // Morte: default seguro. diedAt=0 faz um morto "órfão" reviver na hora (nunca trava).
  if (typeof hero.dead !== "boolean") hero.dead = false;
  if (typeof hero.diedAt !== "number") hero.diedAt = 0;
  hero.inventory ??= {};
  hero.tesouros ??= {};
  hero.buffs ??= {};
  hero.cooldowns ??= {};
  hero.attackLog ??= [];
  hero.pvp ??= { vitorias: 0, derrotas: 0 };
  if (typeof hero.raidPasses !== "number") hero.raidPasses = 0;
  return hero;
}

/** Lê a ficha (sem criar) e aplica a regeneração de HP. */
export function loadHero(groupId, playerId, now = Date.now()) {
  const hero = readJsonSafe(heroFile(groupId, playerId));
  if (!hero) return null;
  return applyRegen(migrate(hero), now);
}

/**
 * Pode entrar no RPG? Precisa de pet adotado no /pet e de JOIN_MIN_GOLD de saldo.
 * (Só vale para criar a ficha: quem já joga continua jogando.)
 */
export function eligibility(groupId, playerId, now = Date.now()) {
  const hasPet = !!loadPet(groupId, playerId, now);
  const gold = getGold(groupId, playerId);
  return { ok: hasPet && gold >= JOIN_MIN_GOLD, hasPet, gold, minGold: JOIN_MIN_GOLD };
}

/**
 * Lê a ficha ou cria uma nova (primeiro comando do jogador), se a pessoa
 * cumprir os requisitos. Sem requisitos: { hero: null, blocked }.
 */
export function getOrCreateHero(groupId, playerId, now = Date.now()) {
  const existing = loadHero(groupId, playerId, now);
  if (existing) return { hero: existing, created: false, blocked: null };

  const check = eligibility(groupId, playerId, now);
  if (!check.ok) return { hero: null, created: false, blocked: check };

  const hero = freshHero(groupId, playerId, now);
  saveHero(hero);
  return { hero, created: true, blocked: null };
}

/** Resposta padrão de quem ainda não pode entrar. */
const notEligible = (blocked) => ({ outcome: "NOT_ELIGIBLE", ...blocked });

export function saveHero(hero) {
  writeJsonAtomic(heroFile(hero.grupo, hero.jogador), hero);
  return hero;
}

export function listHeroes(groupId) {
  const dir = groupDir(groupId);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".json") && !file.startsWith("_"))
    .map((file) => readJsonSafe(path.join(dir, file)))
    .filter(Boolean);
}

export function maxHpOf(hero) {
  const armor = ARMORS[hero.armor];
  return 100 + 15 * hero.level + (armor?.hp || 0);
}

/** Energia máxima (fixa pra todos; a recuperação é proporcional). */
export function maxEnergyOf() {
  return MAX_ENERGY;
}

/** Janela [inicio, fim] do último sono do pet do dono do herói, ou null. */
function petSleepWindow(hero, now) {
  if (!hero.grupo || !hero.jogador) return null;
  let pet;
  try {
    pet = loadPet(hero.grupo, hero.jogador, now);
  } catch {
    return null;
  }
  if (!pet) return null;
  if (pet.ultimoSono?.inicio && pet.ultimoSono?.fim) return pet.ultimoSono;
  // Pet posto pra dormir antes desta versão: só se sabe quando acorda.
  if (pet.dormindoAte && isSleeping(pet, now)) return { inicio: 0, fim: pet.dormindoAte };
  return null;
}

/** Quanto de [from, to] o pet passou dormindo. */
function sleptBetween(window, from, to) {
  if (!window) return 0;
  return Math.max(0, Math.min(to, window.fim) - Math.max(from, window.inicio));
}

/** Quanto um recurso regenera de `fromTs` até `now` (com sono reparador 2×). */
function regenGain(window, fromTs, now, period, fraction, max) {
  const from = fromTs || now;
  const elapsed = Math.max(0, now - from);
  if (elapsed <= 0) return 0;
  const slept = sleptBetween(window, from, now);
  const effective = elapsed + slept * (SLEEP_REGEN_MULT - 1);
  return (effective / period) * fraction * max;
}

/** Quanto falta para o pet morto reviver sozinho (0 se já pode / não está morto). */
function reviveLeft(hero, now) {
  if (!hero.dead) return 0;
  return Math.max(0, (hero.diedAt || 0) + REVIVE_FREE_MS - now);
}

function applyRegen(hero, now) {
  // Revivição natural: passado o tempo, o pet volta sozinho com pouco HP.
  // (diedAt=0 de ficha antiga revive na hora — nunca deixa ninguém travado.)
  if (hero.dead && now - (hero.diedAt || 0) >= REVIVE_FREE_MS) {
    hero.dead = false;
    hero.diedAt = 0;
    hero.hp = maxHpOf(hero) * REVIVE_FREE_HP;
    hero.hpAt = now;
  }

  // A janela de sono do pet vale para HP e energia (sono reparador em ambos).
  const window = petSleepWindow(hero, now);

  const maxHp = maxHpOf(hero);
  hero.hp = Math.min(
    maxHp,
    (hero.hp ?? maxHp) + regenGain(window, hero.hpAt, now, HP_REGEN_PERIOD, HP_REGEN_FRACTION, maxHp),
  );
  hero.hpAt = now;

  const maxEn = maxEnergyOf(hero);
  hero.energy = Math.min(
    maxEn,
    (hero.energy ?? maxEn) + regenGain(window, hero.energyAt, now, ENERGY_REGEN_PERIOD, ENERGY_REGEN_FRACTION, maxEn),
  );
  hero.energyAt = now;

  return hero;
}

function ensureDaily(hero, now) {
  const day = dayKey(now);
  if (!hero.daily || hero.daily.day !== day) {
    hero.daily = { day, hunts: 0, pveGold: 0, lost: 0, startGold: null };
  }
  return hero.daily;
}

const buffActive = (hero, buff, now) => (hero.buffs?.[buff] || 0) > now;

/** Multiplicador de XP dos pergaminhos: vale o maior ativo (não soma). */
function xpMult(hero, now) {
  if (buffActive(hero, "sabedoriaepica", now)) return EPIC_WISDOM_XP_MULT;
  if (buffActive(hero, "sabedoria", now)) return WISDOM_XP_MULT;
  return 1;
}

/**
 * Bônus do pet do /pet: sempre o nível atual dele, Nv×2 ATK e Nv DEF.
 * Metade se ele tiver uma necessidade (fome, cansaço, sujo, triste).
 * Dormir não corta nada: pet dormindo é "sono reparador" (HP 2× mais rápido).
 */
export function petBonus(groupId, playerId, now = Date.now()) {
  const pet = loadPet(groupId, playerId, now);
  if (!pet) return { pet: null, atk: 0, def: 0, weak: false, sleeping: false, need: null };
  const mood = moodOf(pet, now);
  const need = needOf(pet, now);
  const weak = Boolean(need);
  const sleeping = isSleeping(pet, now);
  const factor = weak ? 0.5 : 1;
  return {
    pet,
    mood,
    need,
    weak,
    sleeping,
    sleepUntil: sleeping ? pet.dormindoAte : null,
    atk: Math.floor(pet.nivel * 2 * factor),
    def: Math.floor(pet.nivel * factor),
  };
}

/** Atributos completos para combate e exibição. */
export function statsOf(hero, now = Date.now()) {
  const weapon = WEAPONS[hero.weapon] || null;
  const armor = ARMORS[hero.armor] || null;
  const pet = petBonus(hero.grupo, hero.jogador, now);
  const fury = buffActive(hero, "furia", now);
  const berserk = buffActive(hero, "berserk", now);

  const atkRaw = baseAtk(hero.level) + (weapon?.atk || 0) + pet.atk;
  const atk = Math.round(atkRaw * (fury ? FURY_ATK_MULT : 1) * (berserk ? BERSERK_ATK_MULT : 1));
  const defRaw = baseDef(hero.level) + (armor?.def || 0) + pet.def;
  const def = Math.round(defRaw * (berserk ? BERSERK_DEF_MULT : 1));

  return {
    atk,
    def,
    maxHp: maxHpOf(hero),
    hp: Math.floor(hero.hp),
    energy: Math.floor(hero.energy ?? MAX_ENERGY),
    maxEnergy: maxEnergyOf(hero),
    crit: weapon?.crit || 0,
    magic: weapon?.magic || 0,
    pierce: weapon?.pierce || 0,
    critResist: armor?.critResist || 0,
    weapon,
    armor,
    pet,
    fury,
    berserk,
    wisdom: buffActive(hero, "sabedoria", now),
    wisdomEpic: buffActive(hero, "sabedoriaepica", now),
  };
}

/** Pontuação do /r rank: Nível×100 + ATK + DEF (sem buffs temporários). */
export function powerOf(hero, now = Date.now()) {
  const weapon = WEAPONS[hero.weapon];
  const armor = ARMORS[hero.armor];
  const pet = petBonus(hero.grupo, hero.jogador, now);
  const atk = baseAtk(hero.level) + (weapon?.atk || 0) + pet.atk;
  const def = baseDef(hero.level) + (armor?.def || 0) + pet.def;
  return hero.level * 100 + atk + def;
}

export function getRanking(groupId, now = Date.now()) {
  return listHeroes(groupId)
    .map((hero) => ({ hero, power: powerOf(hero, now) }))
    .sort((a, b) => b.power - a.power || b.hero.xp - a.hero.xp);
}

function cooldownLeft(hero, command, now) {
  return Math.max(0, (hero.cooldowns?.[command] || 0) - now);
}

/** Soma XP, sobe de nível (HP enche ao subir). */
function gainXp(hero, amount) {
  const before = hero.level;
  hero.xp += Math.max(0, Math.round(amount));
  while (hero.level < MAX_LEVEL && hero.xp >= xpToNext(hero.level)) {
    hero.xp -= xpToNext(hero.level);
    hero.level += 1;
  }
  if (hero.level >= MAX_LEVEL) hero.xp = Math.min(hero.xp, xpToNext(MAX_LEVEL) - 1);
  if (hero.level > before) {
    hero.hp = maxHpOf(hero);
    if (hero.level > NOVICE_MAX_LEVEL) hero.novato = false;
  }
  return hero.level - before;
}

// ───────────────────────── COMBATE ─────────────────────────
/** Um golpe: (ATK × 0,85–1,15) − (DEF × 0,85–1,15 × 0,6), mínimo 1. */
function strike(attacker, defender) {
  const off = attacker.atk * randRange(0.85, 1.15);
  const defense = defender.def * (1 - (attacker.pierce || 0)) * randRange(0.85, 1.15);
  let damage = Math.max(1, off - defense * 0.6);

  // Dano mágico (cajado): uma parte do ATK que ignora a defesa.
  if (attacker.magic) damage += attacker.atk * attacker.magic;

  let crit = false;
  if (attacker.crit && random() < attacker.crit) {
    crit = true;
    damage *= 1.5 * (1 - (defender.critResist || 0));
  }

  return { damage: Math.max(1, Math.round(damage)), crit };
}

/** Luta por rodadas. Quem começa bate primeiro. Retorna o HP final de cada lado. */
function fight(first, second, maxRounds) {
  let hpA = first.hp;
  let hpB = second.hp;
  let crits = 0;
  let rounds = 0;

  for (let round = 1; round <= maxRounds; round++) {
    rounds = round;
    const hitA = strike(first, second);
    hpB -= hitA.damage;
    if (hitA.crit) crits += 1;
    if (hpB <= 0) break;

    const hitB = strike(second, first);
    hpA -= hitB.damage;
    if (hpA <= 0) break;
  }

  return { hpA: Math.max(0, hpA), hpB: Math.max(0, hpB), rounds, crits };
}

function pveGoldRoom(daily) {
  return Math.max(0, PVE_GOLD_CAP - daily.pveGold);
}

function rollChest() {
  if (random() >= CHEST_CHANCE) return null;
  return rollChestItem();
}

/** Sorteia o item de um baú. */
function rollChestItem() {
  const roll = random();
  if (roll < 0.6) return "pocao";
  if (roll < 0.85) return "pocaomaior";
  return "elixir";
}

/**
 * /r cacar [área] — enfrenta um monstro da área escolhida.
 * Sem área: a última usada (se ainda vale) ou a melhor já liberada.
 */
export function hunt(groupId, playerId, now = Date.now(), zoneText = "") {
  const { hero, blocked } = getOrCreateHero(groupId, playerId, now);
  if (!hero) return notEligible(blocked);
  if (hero.dead) return { outcome: "DEAD", reviveMs: reviveLeft(hero, now) };

  let zone;
  if (zoneText) {
    zone = findHuntZone(zoneText);
    if (!zone) return { outcome: "UNKNOWN_ZONE", text: zoneText };
    if (hero.level < zone.min) return { outcome: "ZONE_LOCKED", zone, level: hero.level };
  } else {
    const last = HUNT_ZONES.find((z) => z.id === hero.lastZone);
    zone = last && hero.level >= last.min ? last : bestUnlocked(HUNT_ZONES, hero.level);
  }

  const stats = statsOf(hero, now);
  if (stats.hp < stats.maxHp * MIN_HP_TO_FIGHT) {
    return { outcome: "TOO_WEAK", hp: stats.hp, maxHp: stats.maxHp, regenMs: msToFightHp(hero, now) };
  }
  if ((hero.energy ?? MAX_ENERGY) < HUNT_ENERGY_COST) {
    return {
      outcome: "NO_ENERGY",
      energy: Math.floor(hero.energy ?? 0),
      maxEnergy: maxEnergyOf(hero),
      regenMs: msToEnergy(hero, HUNT_ENERGY_COST, now),
    };
  }

  // Caçar cansa: gasta energia (a vida é gasta no combate logo abaixo).
  hero.energy = Math.max(0, (hero.energy ?? MAX_ENERGY) - HUNT_ENERGY_COST);
  hero.energyAt = now;

  hero.lastZone = zone.id;
  const isBoss = random() < BOSS_CHANCE;
  const monster = isBoss ? zone.boss : pick(zone.monsters);
  const mStats = monsterStats(monster.level);
  if (isBoss) {
    // Cada chefe tem um fator de força calibrado para ser um desafio no nível da área.
    const power = monster.power || 1;
    mStats.atk = Math.round(mStats.atk * power);
    mStats.def = Math.round(mStats.def * power);
    mStats.hp = Math.round(mStats.hp * BOSS_HP_MULT * power);
  }

  const result = fight(
    { atk: stats.atk, def: stats.def, hp: stats.hp, crit: stats.crit, magic: stats.magic, pierce: stats.pierce },
    { atk: mStats.atk, def: mStats.def, hp: mStats.hp, critResist: 0 },
    8,
  );

  hero.hp = result.hpA;
  hero.hpAt = now;

  const daily = ensureDaily(hero, now);
  const base = {
    monster, zone, boss: isBoss,
    hp: Math.floor(hero.hp), maxHp: stats.maxHp,
    energy: Math.floor(hero.energy), maxEnergy: maxEnergyOf(hero),
    crits: result.crits,
  };

  if (result.hpA <= 0) {
    // Derrota: às vezes o pet não só desmaia — ele morre (azar).
    const died = random() < DEATH_ON_DEFEAT_CHANCE;
    if (died) {
      hero.dead = true;
      hero.diedAt = now;
    }
    saveHero(hero);
    return { ...base, outcome: "DEFEAT", died, reviveMs: died ? REVIVE_FREE_MS : 0 };
  }

  if (result.hpB > 0) {
    saveHero(hero);
    return { ...base, outcome: "ESCAPED" };
  }

  daily.hunts += 1;
  hero.cacadas = (hero.cacadas || 0) + 1;
  const tired = daily.hunts > HUNTS_FULL_PER_DAY;
  const tiredMult = tired ? HUNT_TIRED_MULT : 1;

  const goldRoll = Math.min(40, randInt(5, 12) + monster.level) * (isBoss ? BOSS_GOLD_MULT : 1);
  const gold = Math.min(pveGoldRoom(daily), Math.round(goldRoll * tiredMult));
  const xp = Math.round(
    (15 + 4 * monster.level) * zone.xp * (isBoss ? BOSS_XP_MULT : 1) * tiredMult * xpMult(hero, now),
  );

  daily.pveGold += gold;
  const levelBefore = hero.level;
  const levelsUp = gainXp(hero, xp);
  const chest = isBoss ? rollChestItem() : rollChest();
  if (chest) hero.inventory[chest] = (hero.inventory[chest] || 0) + 1;

  saveHero(hero);
  const total = gold > 0 ? addGold(groupId, playerId, gold) : getGold(groupId, playerId);

  return {
    ...base,
    outcome: "VICTORY",
    hp: Math.floor(hero.hp),
    maxHp: maxHpOf(hero),
    gold,
    xp,
    total,
    tired,
    capped: pveGoldRoom(daily) === 0,
    chest: chest ? ITEMS[chest] : null,
    levelsUp,
    level: hero.level,
    unlocked: unlockedBetween(levelBefore, hero.level),
  };
}

/**
 * /r trabalhar [lugar] — renda estável a cada 30 min.
 * Sem lugar: o último usado (se ainda vale) ou o melhor já liberado.
 */
export function work(groupId, playerId, now = Date.now(), placeText = "") {
  const { hero, blocked } = getOrCreateHero(groupId, playerId, now);
  if (!hero) return notEligible(blocked);
  if (hero.dead) return { outcome: "DEAD", reviveMs: reviveLeft(hero, now) };

  let place;
  if (placeText) {
    place = findWorkPlace(placeText);
    if (!place) return { outcome: "UNKNOWN_PLACE", text: placeText };
    if (hero.level < place.min) return { outcome: "PLACE_LOCKED", place, level: hero.level };
  } else {
    const last = WORK_PLACES.find((w) => w.id === hero.lastWork);
    place = last && hero.level >= last.min ? last : bestUnlocked(WORK_PLACES, hero.level);
  }

  // Sem vida (nocauteado) não trabalha; precisa se curar/descansar antes.
  if (hero.hp < 1) {
    return { outcome: "TOO_WEAK", hp: Math.floor(hero.hp), maxHp: maxHpOf(hero), regenMs: msToFightHp(hero, now) };
  }
  // Sem energia não trabalha.
  if ((hero.energy ?? MAX_ENERGY) < WORK_ENERGY_COST) {
    return {
      outcome: "NO_ENERGY",
      energy: Math.floor(hero.energy ?? 0),
      maxEnergy: maxEnergyOf(hero),
      regenMs: msToEnergy(hero, WORK_ENERGY_COST, now),
    };
  }

  hero.energy = Math.max(0, (hero.energy ?? MAX_ENERGY) - WORK_ENERGY_COST);
  hero.energyAt = now;

  hero.lastWork = place.id;
  const daily = ensureDaily(hero, now);
  const roll = Math.round((3 * hero.level + randInt(5, 15)) * place.gold);
  const gold = Math.min(pveGoldRoom(daily), roll);
  const xp = Math.round(place.xp * xpMult(hero, now));

  daily.pveGold += gold;
  const levelBefore = hero.level;
  const levelsUp = gainXp(hero, xp);
  const found = random() < WORK_FIND_CHANCE ? rollChestItem() : null;
  if (found) hero.inventory[found] = (hero.inventory[found] || 0) + 1;
  saveHero(hero);

  const total = gold > 0 ? addGold(groupId, playerId, gold) : getGold(groupId, playerId);
  return {
    outcome: "OK",
    place,
    job: pick(place.jobs),
    gold,
    xp,
    total,
    hp: Math.floor(hero.hp),
    maxHp: maxHpOf(hero),
    energy: Math.floor(hero.energy),
    maxEnergy: maxEnergyOf(hero),
    capped: pveGoldRoom(daily) === 0,
    found: found ? ITEMS[found] : null,
    levelsUp,
    level: hero.level,
    unlocked: unlockedBetween(levelBefore, hero.level),
  };
}

// ───────────────────────── RAID DE CHEFE (co-op até 2) ─────────────────────────
// Cada área tem um "chefe de raid": o chefe normal da área, MUITO mais forte.
// Sozinho dá pra tentar (bem difícil); o ideal é convidar 1 aliado (guilda de 2).
// Recompensa de XP enorme. Convida-se marcando @fulano; o convidado entra com
// "/r boss entrar" dentro de alguns minutos e os dois atacam juntos.
export const RAID_MAX_HEROES = 2;
export const RAID_INVITE_MS = 5 * MINUTE;
export const RAID_ENERGY_COST = 20;
export const RAID_MAX_ROUNDS = 14;
export const RAID_BOSS_HP_MULT = 3; // além do chefe normal da área
export const RAID_BOSS_POWER_MULT = 1.4; // ATK/DEF a mais
export const RAID_XP_MULT = 5; // vs o chefe normal da caçada
export const RAID_GOLD_MULT = 3;
export const RAID_DEATH_ON_DEFEAT_CHANCE = 0.4; // derrota na raid mata mais que a caça comum
export const RAID_SELF_PER_DAY = 5; // raids PRÓPRIAS GRÁTIS por dia (solo + como anfitrião). Ser convidado não conta.
export const RAID_PASS_PRICE = 500; // preço de 1 passe de raid extra (além dos grátis do dia)
export const RAID_PASS_MAX_BUY = 20; // quantos passes dá pra comprar de uma vez

/** Passe de raid: ataque extra de chefe além dos grátis do dia (estilo Pokémon GO). */
export const RAID_PASS = {
  id: "passe",
  name: "Passe de Raid",
  emoji: "🎟️",
  price: RAID_PASS_PRICE,
  text: `1 ataque de chefe a mais, além dos ${RAID_SELF_PER_DAY} grátis do dia (não expira)`,
};

const pendingRaids = new Map(); // groupId -> { zoneId, hostId, invitedId, createdAt, expiresAt }

/** Limpa convites de raid pendentes (usado em testes). */
export function clearPendingRaids() {
  pendingRaids.clear();
}

/** Atributos do chefe de raid de uma área (bem mais forte que o chefe comum). */
export function raidBossStats(zone) {
  const boss = zone.boss;
  const power = boss.power || 1;
  const base = monsterStats(boss.level);
  return {
    atk: Math.round(base.atk * power * RAID_BOSS_POWER_MULT),
    def: Math.round(base.def * power * RAID_BOSS_POWER_MULT),
    hp: Math.round(base.hp * BOSS_HP_MULT * power * RAID_BOSS_HP_MULT),
    critResist: 0.1,
  };
}

function pickRaidZone(hero, zoneText) {
  if (zoneText) {
    const zone = findHuntZone(zoneText);
    if (!zone) return { error: { outcome: "UNKNOWN_ZONE", text: zoneText } };
    if (hero.level < zone.min) return { error: { outcome: "ZONE_LOCKED", zone, level: hero.level } };
    return { zone };
  }
  const last = HUNT_ZONES.find((z) => z.id === hero.lastZone);
  const zone = last && hero.level >= last.min ? last : bestUnlocked(HUNT_ZONES, hero.level);
  return { zone };
}

/** Raids PRÓPRIAS GRÁTIS (solo/anfitrião) já feitas hoje — ser convidado não entra aqui. */
function raidsToday(hero, now) {
  if (!hero.daily || hero.daily.day !== dayKey(now)) return 0;
  return hero.daily.raids || 0;
}

/**
 * Quantas raids próprias o herói ainda pode iniciar agora: as grátis que sobraram
 * do dia + os passes comprados na loja. Primeiro gasta as grátis, depois os passes.
 */
function raidAllowance(hero, now) {
  const used = raidsToday(hero, now);
  const freeLeft = Math.max(0, RAID_SELF_PER_DAY - used);
  const passes = hero.raidPasses || 0;
  return { used, freeLeft, passes, canRaid: freeLeft > 0 || passes > 0 };
}

/** O herói está pronto pra uma raid agora? (vivo, com HP e energia) */
function raidReady(hero, now) {
  if (hero.dead) return { outcome: "DEAD", reviveMs: reviveLeft(hero, now) };
  const stats = statsOf(hero, now);
  if (stats.hp < stats.maxHp * MIN_HP_TO_FIGHT) {
    return { outcome: "TOO_WEAK", hp: stats.hp, maxHp: stats.maxHp, regenMs: msToFightHp(hero, now) };
  }
  if ((hero.energy ?? MAX_ENERGY) < RAID_ENERGY_COST) {
    return {
      outcome: "NO_ENERGY",
      energy: Math.floor(hero.energy ?? 0),
      maxEnergy: maxEnergyOf(hero),
      regenMs: msToEnergy(hero, RAID_ENERGY_COST, now),
    };
  }
  return null;
}

/**
 * /r boss [área] [@fulano] — encara o chefe de raid da área.
 * Com convidado: abre o convite (OPENED); o convidado aceita com /r boss entrar.
 * Sem convidado: luta solo na hora (bem mais difícil).
 */
export function startRaid(groupId, hostId, now = Date.now(), zoneText = "", invitedId = null) {
  const { hero, blocked } = getOrCreateHero(groupId, hostId, now);
  if (!hero) return notEligible(blocked);
  const picked = pickRaidZone(hero, zoneText);
  if (picked.error) return picked.error;
  const zone = picked.zone;

  const notReady = raidReady(hero, now);
  if (notReady) return notReady;

  // Limite de raids próprias por dia (solo + como anfitrião). Ser convidado não conta.
  // Acabaram as grátis? Ainda dá pra ir com um passe de raid comprado na loja.
  const allow = raidAllowance(hero, now);
  if (!allow.canRaid) {
    return { outcome: "RAID_LIMIT", used: allow.used, max: RAID_SELF_PER_DAY, passes: allow.passes };
  }

  if (invitedId && invitedId !== hostId) {
    pendingRaids.set(groupId, { zoneId: zone.id, hostId, invitedId, createdAt: now, expiresAt: now + RAID_INVITE_MS });
    return { outcome: "OPENED", zone, boss: zone.boss, invitedId, expiresMs: RAID_INVITE_MS };
  }

  return resolveRaid(groupId, [hostId], zone, now);
}

/** /r boss entrar — o convidado aceita e a raid dispara com os 2 heróis juntos. */
export function joinRaid(groupId, joinerId, now = Date.now()) {
  const raid = pendingRaids.get(groupId);
  if (!raid || raid.expiresAt <= now) {
    pendingRaids.delete(groupId);
    return { outcome: "NO_RAID" };
  }
  if (joinerId === raid.hostId) return { outcome: "CANT_JOIN_OWN" };
  if (raid.invitedId && raid.invitedId !== joinerId) return { outcome: "NOT_INVITED", hostId: raid.hostId };

  const { hero, blocked } = getOrCreateHero(groupId, joinerId, now);
  if (!hero) return notEligible(blocked);
  const notReady = raidReady(hero, now);
  if (notReady) return notReady;

  // O anfitrião pode ter batido o limite depois de abrir o convite: anula.
  const host = loadHero(groupId, raid.hostId, now);
  if (host && !raidAllowance(host, now).canRaid) {
    pendingRaids.delete(groupId);
    return { outcome: "HOST_DONE", hostId: raid.hostId };
  }

  const zone = HUNT_ZONES.find((z) => z.id === raid.zoneId);
  pendingRaids.delete(groupId);
  return resolveRaid(groupId, [raid.hostId, joinerId], zone, now);
}

/** Resolve o combate da raid (1 ou 2 heróis) contra o chefe e aplica recompensas. */
function resolveRaid(groupId, heroIds, zone, now) {
  const boss = zone.boss;
  const bossStats = raidBossStats(zone);
  let bossHp = bossStats.hp;

  const parts = heroIds.map((id) => {
    const hero = loadHero(groupId, id, now);
    const stats = statsOf(hero, now);
    hero.energy = Math.max(0, (hero.energy ?? MAX_ENERGY) - RAID_ENERGY_COST);
    hero.energyAt = now;
    return { id, hero, stats, hp: stats.hp, crits: 0 };
  });

  let rounds = 0;
  for (let r = 1; r <= RAID_MAX_ROUNDS; r += 1) {
    rounds = r;
    for (const p of parts) {
      if (p.hp <= 0) continue;
      const hit = strike(
        { atk: p.stats.atk, def: p.stats.def, crit: p.stats.crit, magic: p.stats.magic, pierce: p.stats.pierce },
        bossStats,
      );
      bossHp -= hit.damage;
      if (hit.crit) p.crits += 1;
      if (bossHp <= 0) break;
    }
    if (bossHp <= 0) break;
    const alive = parts.filter((p) => p.hp > 0);
    if (!alive.length) break;
    // O chefe bate em quem está com mais HP (espalha o dano entre os dois).
    const target = alive.reduce((a, b) => (b.hp > a.hp ? b : a));
    const hit = strike(bossStats, { def: target.stats.def, critResist: target.stats.critResist });
    target.hp -= hit.damage;
  }

  const win = bossHp <= 0;
  const totalCrits = parts.reduce((sum, p) => sum + p.crits, 0);

  const heroes = parts.map((p, index) => {
    p.hero.hp = Math.max(0, p.hp);
    p.hero.hpAt = now;
    // Só o iniciador (anfitrião/solo) gasta uma raid — o convidado não.
    // Primeiro gasta as grátis do dia; esgotadas, consome um passe comprado.
    if (index === 0) {
      const d = ensureDaily(p.hero, now);
      if ((d.raids || 0) < RAID_SELF_PER_DAY) {
        d.raids = (d.raids || 0) + 1;
      } else {
        p.hero.raidPasses = Math.max(0, (p.hero.raidPasses || 0) - 1);
      }
    }
    const out = {
      id: p.id,
      maxHp: p.stats.maxHp,
      energy: Math.floor(p.hero.energy),
      maxEnergy: maxEnergyOf(p.hero),
      raidsUsed: index === 0 ? p.hero.daily.raids : undefined,
      passesLeft: index === 0 ? (p.hero.raidPasses || 0) : undefined,
    };

    if (win) {
      const daily = ensureDaily(p.hero, now);
      const baseXp = (15 + 4 * boss.level) * zone.xp * BOSS_XP_MULT;
      const xp = Math.round(baseXp * RAID_XP_MULT * xpMult(p.hero, now));
      const goldRoll = Math.min(40, randInt(5, 12) + boss.level) * BOSS_GOLD_MULT * RAID_GOLD_MULT;
      const gold = Math.min(pveGoldRoom(daily), Math.round(goldRoll));
      daily.pveGold += gold;
      daily.hunts += 1;
      p.hero.cacadas = (p.hero.cacadas || 0) + 1;
      const levelBefore = p.hero.level;
      const levelsUp = gainXp(p.hero, xp);
      const chest = rollChestItem(); // baú garantido na raid
      if (chest) p.hero.inventory[chest] = (p.hero.inventory[chest] || 0) + 1;
      saveHero(p.hero);
      const total = gold > 0 ? addGold(groupId, p.id, gold) : getGold(groupId, p.id);
      Object.assign(out, {
        hp: Math.floor(p.hero.hp),
        gold,
        xp,
        total,
        capped: pveGoldRoom(daily) === 0,
        chest: chest ? ITEMS[chest] : null,
        levelsUp,
        level: p.hero.level,
        unlocked: unlockedBetween(levelBefore, p.hero.level),
        crits: p.crits,
      });
    } else {
      // Derrota: quem caiu (0 HP) pode morrer — azar maior que na caça comum.
      const died = p.hero.hp < 1 && random() < RAID_DEATH_ON_DEFEAT_CHANCE;
      if (died) {
        p.hero.dead = true;
        p.hero.diedAt = now;
      }
      saveHero(p.hero);
      Object.assign(out, { hp: Math.floor(p.hero.hp), died, reviveMs: died ? REVIVE_FREE_MS : 0 });
    }
    return out;
  });

  return {
    outcome: win ? "VICTORY" : "DEFEAT",
    solo: heroIds.length === 1,
    zone,
    boss,
    bossMaxHp: bossStats.hp,
    rounds,
    crits: totalCrits,
    heroes,
    raidsUsed: heroes[0].raidsUsed, // raids grátis do anfitrião hoje (depois desta)
    raidsMax: RAID_SELF_PER_DAY,
    passesLeft: heroes[0].passesLeft, // passes de raid que o anfitrião ainda tem
  };
}

/** Quanto tempo até o HP voltar ao mínimo para lutar. */
function msToFightHp(hero, now = Date.now()) {
  const max = maxHpOf(hero);
  const missing = max * MIN_HP_TO_FIGHT - hero.hp;
  if (missing <= 0) return 0;
  const normal = (missing / (max * HP_REGEN_FRACTION)) * HP_REGEN_PERIOD;
  // Se o pet está dormindo agora, esse trecho rende em dobro.
  const window = petSleepWindow(hero, now);
  const sleepLeft = window ? Math.max(0, window.fim - Math.max(now, window.inicio)) : 0;
  if (sleepLeft * SLEEP_REGEN_MULT >= normal) return Math.ceil(normal / SLEEP_REGEN_MULT);
  return Math.ceil(normal - sleepLeft * (SLEEP_REGEN_MULT - 1));
}

/** Quanto tempo até a energia chegar em `need` (considera o sono reparador). */
function msToEnergy(hero, need, now = Date.now()) {
  const max = maxEnergyOf(hero);
  const missing = need - (hero.energy ?? max);
  if (missing <= 0) return 0;
  const normal = (missing / (max * ENERGY_REGEN_FRACTION)) * ENERGY_REGEN_PERIOD;
  const window = petSleepWindow(hero, now);
  const sleepLeft = window ? Math.max(0, window.fim - Math.max(now, window.inicio)) : 0;
  if (sleepLeft * SLEEP_REGEN_MULT >= normal) return Math.ceil(normal / SLEEP_REGEN_MULT);
  return Math.ceil(normal - sleepLeft * (SLEEP_REGEN_MULT - 1));
}

/** /r atacar @alguém — duelo PvP valendo gold e XP. */
export function attack(groupId, attackerId, targetId, now = Date.now()) {
  if (!targetId) return { outcome: "NO_TARGET" };
  if (attackerId === targetId) return { outcome: "SELF" };

  const { hero, blocked } = getOrCreateHero(groupId, attackerId, now);
  if (!hero) return notEligible(blocked);
  if (hero.dead) return { outcome: "DEAD", reviveMs: reviveLeft(hero, now) };
  const target = loadHero(groupId, targetId, now);
  if (!target) return { outcome: "TARGET_NOT_PLAYING" };

  const wait = cooldownLeft(hero, "atacar", now);
  if (wait > 0) return { outcome: "COOLDOWN", waitMs: wait };

  const aStats = statsOf(hero, now);
  if (aStats.hp < aStats.maxHp * MIN_HP_TO_FIGHT) {
    return { outcome: "TOO_WEAK", hp: aStats.hp, maxHp: aStats.maxHp, regenMs: msToFightHp(hero, now) };
  }

  if (target.novato && target.level <= NOVICE_MAX_LEVEL) {
    return { outcome: "TARGET_NOVICE", level: target.level };
  }

  if (Math.abs(hero.level - target.level) > PVP_MAX_LEVEL_GAP) {
    return { outcome: "LEVEL_GAP", myLevel: hero.level, targetLevel: target.level };
  }

  if ((target.protectedUntil || 0) > now) {
    return { outcome: "TARGET_PROTECTED", waitMs: target.protectedUntil - now };
  }

  if (hasShield(groupId, targetId, now)) {
    return { outcome: "TARGET_SHIELDED" };
  }

  const tStats = statsOf(target, now);
  if (tStats.hp < 1) return { outcome: "TARGET_KO" };

  hero.attackLog = (hero.attackLog || []).filter((entry) => now - entry.at < DAY);
  const onTarget = hero.attackLog.filter((entry) => entry.target === targetId);
  if (onTarget.length >= PVP_MAX_PER_TARGET) {
    const oldest = Math.min(...onTarget.map((entry) => entry.at));
    return { outcome: "TARGET_LIMIT", waitMs: oldest + DAY - now };
  }

  const result = fight(
    { atk: aStats.atk, def: aStats.def, hp: aStats.hp, crit: aStats.crit, magic: aStats.magic, pierce: aStats.pierce, critResist: aStats.critResist },
    { atk: tStats.atk, def: tStats.def, hp: tStats.hp, crit: tStats.crit, magic: tStats.magic, pierce: tStats.pierce, critResist: tStats.critResist },
    6,
  );

  // Quem zerou o outro vence; se ninguém caiu, vence quem ficou com mais HP (%).
  let attackerWins;
  if (result.hpB <= 0) attackerWins = true;
  else if (result.hpA <= 0) attackerWins = false;
  else attackerWins = result.hpA / aStats.maxHp > result.hpB / tStats.maxHp;

  hero.hp = result.hpA;
  hero.hpAt = now;
  target.hp = result.hpB;
  target.hpAt = now;
  hero.cooldowns.atacar = now + COOLDOWNS.atacar;
  hero.attackLog.push({ target: targetId, at: now });
  // Atacar alguém encerra a proteção de novato de quem atacou.
  hero.novato = false;

  const winner = attackerWins ? hero : target;
  const loser = attackerWins ? target : hero;
  const winnerId = winner.jogador;
  const loserId = loser.jogador;

  // Teto diário de perda do perdedor (25% do saldo que tinha na 1ª perda do dia).
  const loserDaily = ensureDaily(loser, now);
  const loserGold = getGold(groupId, loserId);
  if (loserDaily.startGold === null) loserDaily.startGold = loserGold;
  const capLeft = Math.max(0, Math.floor(loserDaily.startGold * DAILY_LOSS_RATE) - loserDaily.lost);
  const stolen = Math.min(Math.floor(loserGold * PVP_STEAL_RATE), PVP_STEAL_CAP, capLeft);

  loserDaily.lost += stolen;
  let protectedNow = false;
  if (loserDaily.startGold > 0 && loserDaily.lost >= Math.floor(loserDaily.startGold * DAILY_LOSS_RATE)) {
    loser.protectedUntil = now + LOSS_PROTECTION;
    protectedNow = true;
  }

  winner.pvp.vitorias += 1;
  loser.pvp.derrotas += 1;
  const levelsUp = gainXp(winner, PVP_XP);

  saveHero(hero);
  saveHero(target);

  if (stolen > 0) {
    const paid = spendGold(groupId, loserId, stolen);
    if (paid.ok) addGold(groupId, winnerId, stolen);
  }

  return {
    outcome: attackerWins ? "WIN" : "LOSS",
    winnerId,
    loserId,
    stolen,
    xp: PVP_XP,
    levelsUp,
    winnerLevel: winner.level,
    rounds: result.rounds,
    crits: result.crits,
    attackerHp: Math.floor(hero.hp),
    attackerMaxHp: maxHpOf(hero),
    targetHp: Math.floor(target.hp),
    targetMaxHp: maxHpOf(target),
    winnerGold: getGold(groupId, winnerId),
    loserGold: getGold(groupId, loserId),
    loserProtected: protectedNow,
  };
}

// ───────────────────────── LOJA E MOCHILA ─────────────────────────
/** /r comprar <item> — compra e (se for equipamento ou vara) já equipa. */
export function buy(groupId, playerId, text, quantity = 1, now = Date.now()) {
  const found = findCatalogItem(text);
  if (!found) return { outcome: "UNKNOWN" };
  if (found.kind === "tesouro") return { outcome: "NOT_FOR_SALE", item: found.item };

  const { hero, blocked } = getOrCreateHero(groupId, playerId, now);
  if (!hero) return notEligible(blocked);
  const { kind, item } = found;

  if (kind === "item") {
    const qty = Math.max(1, Math.min(20, Math.floor(Number(quantity) || 1)));
    const price = item.price * qty;
    const paid = spendGold(groupId, playerId, price);
    if (!paid.ok) return { outcome: "NO_GOLD", price, have: paid.have, item, kind };
    depositBanco(groupId, price); // o gold da loja vai pro banco central
    hero.inventory[item.id] = (hero.inventory[item.id] || 0) + qty;
    saveHero(hero);
    return { outcome: "BOUGHT", item, kind, qty, price, total: paid.total };
  }

  // Passe de raid: ataque de chefe extra (estilo Pokémon GO). Fica guardado, não expira.
  if (kind === "passe") {
    const qty = Math.max(1, Math.min(RAID_PASS_MAX_BUY, Math.floor(Number(quantity) || 1)));
    const price = item.price * qty;
    const paid = spendGold(groupId, playerId, price);
    if (!paid.ok) return { outcome: "NO_GOLD", price, have: paid.have, item, kind };
    depositBanco(groupId, price); // o gold da loja vai pro banco central
    hero.raidPasses = (hero.raidPasses || 0) + qty;
    saveHero(hero);
    return { outcome: "BOUGHT", item, kind, qty, price, total: paid.total, passes: hero.raidPasses };
  }

  const list = OWNED_LIST[kind];
  if (hero.owned[list].includes(item.id)) return { outcome: "ALREADY_OWNED", item, kind };
  if (hero.level < item.level) return { outcome: "LOW_LEVEL", item, kind, level: hero.level };

  const paid = spendGold(groupId, playerId, item.price);
  if (!paid.ok) return { outcome: "NO_GOLD", price: item.price, have: paid.have, item, kind };
  depositBanco(groupId, item.price); // o gold da loja vai pro banco central

  hero.owned[list].push(item.id);
  hero[SLOT[kind]] = item.id;
  hero.hp = Math.min(hero.hp, maxHpOf(hero));
  saveHero(hero);
  return { outcome: "BOUGHT", item, kind, qty: 1, price: item.price, total: paid.total };
}

/** /r equipar <item> — troca entre equipamentos e varas que você já tem. */
export function equip(groupId, playerId, text, now = Date.now()) {
  const found = findCatalogItem(text);
  if (!found || !OWNED_LIST[found.kind]) return { outcome: "UNKNOWN" };

  const { hero, blocked } = getOrCreateHero(groupId, playerId, now);
  if (!hero) return notEligible(blocked);
  const list = OWNED_LIST[found.kind];
  if (!hero.owned[list].includes(found.item.id)) return { outcome: "NOT_OWNED", item: found.item };

  hero[SLOT[found.kind]] = found.item.id;
  hero.hp = Math.min(hero.hp, maxHpOf(hero));
  saveHero(hero);
  return { outcome: "EQUIPPED", item: found.item, kind: found.kind };
}

/**
 * /r usar <item> [qtd] — poção cura/energia, ressuscitar, elixir e pergaminho.
 * Com quantidade, cura e energia param cedo: usam só o necessário pra encher e
 * guardam o resto (nunca desperdiça). Buffs empilham o tempo (usam tudo que foi
 * pedido). Ressuscitar basta uma. `quantity` é limitado ao que há na mochila (e a 20).
 */
export function useItem(groupId, playerId, text, quantity = 1, now = Date.now()) {
  const found = findCatalogItem(text);
  if (found?.kind === "tesouro") return { outcome: "TREASURE", item: found.item };
  if (!found || found.kind !== "item") return { outcome: "UNKNOWN" };

  const { hero, blocked } = getOrCreateHero(groupId, playerId, now);
  if (!hero) return notEligible(blocked);
  const { item } = found;
  const have = hero.inventory[item.id] || 0;
  if (!have) return { outcome: "NONE", item };

  // Ressuscitar só funciona em pet morto; poção normal não funciona em morto.
  if (item.revive && !hero.dead) return { outcome: "NOT_DEAD", item };
  if (hero.dead && !item.revive) return { outcome: "DEAD_USE", item };

  const max = maxHpOf(hero);
  const maxEn = maxEnergyOf(hero);
  const heals = item.healPct || item.heal;
  if (heals && hero.hp >= max) return { outcome: "FULL_HP", item };
  if (item.energyPct && (hero.energy ?? maxEn) >= maxEn) return { outcome: "FULL_ENERGY", item };

  const requested = Math.max(1, Math.min(20, Math.floor(Number(quantity) || 1)));
  const want = Math.min(requested, have); // não dá pra usar mais do que se tem

  let used = 0;
  if (item.revive) {
    // Uma basta: o pet volta vivo e o resto fica guardado.
    hero.dead = false;
    hero.diedAt = 0;
    hero.hp = Math.round(max * item.revive);
    hero.hpAt = now;
    used = 1;
  } else if (heals) {
    // Cura: usa só até encher o HP; o excedente fica na mochila.
    const gain = item.healPct ? Math.round(max * item.healPct) : item.heal;
    while (used < want && hero.hp < max) {
      hero.hp = Math.min(max, hero.hp + gain);
      used += 1;
    }
    hero.hpAt = now;
  } else if (item.energyPct) {
    // Energia: usa só até encher; o excedente fica guardado.
    const gain = Math.round(maxEn * item.energyPct);
    let energy = hero.energy ?? maxEn;
    while (used < want && energy < maxEn) {
      energy = Math.min(maxEn, energy + gain);
      used += 1;
    }
    hero.energy = energy;
    hero.energyAt = now;
  } else if (item.buff) {
    // Buffs empilham o tempo: não há desperdício, usa tudo que foi pedido.
    for (let i = 0; i < want; i += 1) {
      const from = Math.max(now, hero.buffs[item.buff] || 0);
      hero.buffs[item.buff] = from + item.ms;
      used += 1;
    }
  }

  hero.inventory[item.id] = have - used;
  if (hero.inventory[item.id] <= 0) delete hero.inventory[item.id];
  saveHero(hero);

  return {
    outcome: "USED",
    item,
    used,
    requested,
    enough: used < want, // parou cedo porque já encheu antes de usar tudo
    hp: Math.floor(hero.hp),
    maxHp: max,
    energy: Math.floor(hero.energy ?? maxEn),
    maxEnergy: maxEn,
    buffUntil: item.buff ? hero.buffs[item.buff] : 0,
    left: hero.inventory[item.id] || 0,
  };
}

/**
 * /r vender <tesouro> [qtd] ou /r vender tudo — troca tesouros da pesca por gold.
 * Só tesouros são vendidos (comprar e revender item da loja não dá lucro).
 */
export function sell(groupId, playerId, text, quantity = 1, now = Date.now()) {
  const hero = loadHero(groupId, playerId, now);
  if (!hero) return notEligible(eligibility(groupId, playerId, now));

  const all = normalizeName(text) === "tudo";
  let sold = [];

  if (all) {
    sold = Object.entries(hero.tesouros)
      .filter(([id, qty]) => SELLABLES[id] && qty > 0)
      .map(([id, qty]) => ({ item: SELLABLES[id], qty }));
    if (!sold.length) return { outcome: "NOTHING" };
  } else {
    const found = findCatalogItem(text);
    if (!found) return { outcome: "UNKNOWN" };
    if (found.kind !== "tesouro") return { outcome: "NOT_SELLABLE", item: found.item, kind: found.kind };
    const have = hero.tesouros[found.item.id] || 0;
    if (!have) return { outcome: "NONE", item: found.item };
    const qty = Math.max(1, Math.min(have, Math.floor(Number(quantity) || 1)));
    sold = [{ item: found.item, qty }];
  }

  let gold = 0;
  for (const { item, qty } of sold) {
    hero.tesouros[item.id] -= qty;
    if (hero.tesouros[item.id] <= 0) delete hero.tesouros[item.id];
    gold += item.sell * qty;
  }
  saveHero(hero);
  const total = addGold(groupId, playerId, gold);
  return { outcome: "SOLD", sold, gold, total };
}

// ───────────────────────── PESCA ─────────────────────────
/** Sorteia a raridade, puxando para cima conforme a sorte da vara. */
function rollRarity(luck) {
  const entries = Object.entries(RARITIES).map(([id, r]) => [id, r.weight * (r.lucky ? luck : 1)]);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [id, weight] of entries) {
    roll -= weight;
    if (roll < 0) return id;
  }
  return "comum";
}

/** Chance de cada raridade com uma vara (para a ajuda/loja). */
export function rarityOdds(rodId) {
  const rod = RODS[rodId] || NO_ROD;
  const entries = Object.entries(RARITIES).map(([id, r]) => [id, r.weight * (r.lucky ? rod.luck : 1)]);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  return Object.fromEntries(entries.map(([id, weight]) => [id, (weight / total) * rod.chance]));
}

/**
 * Chamado pelo /peixe: quem joga RPG pode fisgar um tesouro junto com o peixe.
 * Devolve null se não veio nada (ou se a pessoa não joga RPG).
 */
export function rollFishingTreasure(groupId, playerId, now = Date.now()) {
  const hero = loadHero(groupId, playerId, now);
  if (!hero) return null;

  const rod = RODS[hero.rod] || NO_ROD;
  if (random() >= rod.chance) return null;

  const rarity = rollRarity(rod.luck);
  const treasure = weightedPick(Object.values(TREASURES).filter((t) => t.rarity === rarity));

  if (treasure.item) {
    hero.inventory[treasure.item] = (hero.inventory[treasure.item] || 0) + 1;
  } else {
    hero.tesouros[treasure.id] = (hero.tesouros[treasure.id] || 0) + 1;
  }
  saveHero(hero);

  const shown = treasure.item ? ITEMS[treasure.item] : treasure;
  return {
    id: treasure.id,
    name: shown.name,
    emoji: shown.emoji,
    rarity,
    rarityLabel: RARITIES[rarity].label,
    rarityEmoji: RARITIES[rarity].emoji,
    sell: treasure.sell || 0,
    usable: !!treasure.item,
    rod: RODS[hero.rod] || null,
  };
}

/**
 * Vara equipada do jogador, para mostrar no /peixe. Se ele não equipou
 * nenhuma, devolve a "Vara Padrão" (a de mão mesmo). null = não joga RPG.
 */
export function equippedRod(groupId, playerId, now = Date.now()) {
  const hero = loadHero(groupId, playerId, now);
  if (!hero) return null;
  const rod = RODS[hero.rod];
  return rod
    ? { id: rod.id, name: rod.name, emoji: rod.emoji, custom: true }
    : { id: null, name: "Vara Padrão", emoji: "🎣", custom: false };
}

// ───────────────────────── PET ↔ RPG ─────────────────────────
/** Recompensa do RPG por cuidar do pet (/pet). Só pra quem já joga RPG. */
export const PET_RPG = {
  xpMin: 20, // XP mínimo pro herói por cuidado
  xpMax: 45, // XP máximo
  goldMin: 20, // ouro extra mínimo pra quem tem pet
  goldMax: 60, // ouro extra máximo
  treasureChance: 0.35, // /pet passear: achar tesouro raro (1k+)
  treasureChanceBath: 0.2, // /pet banho: às vezes acha tesouro também
  itemChance: 0.35, // /pet comer: ganhar item bom
  itemChancePlay: 0.22, // /pet brincar: às vezes traz um item também
};

// Tesouros caros (1k+) que o pet pode achar no passeio — mais valioso = mais raro.
const PET_TREASURE_POOL = [
  { id: "coroa", weight: 10 },
  { id: "tridente", weight: 7 },
  { id: "leviata", weight: 3 },
  { id: "kraken", weight: 1 },
];
// Itens bons que o pet pode trazer ao comer — a cura é a mais comum.
const PET_ITEM_POOL = [
  { id: "pocao", weight: 10 },
  { id: "pocaomaior", weight: 5 },
  { id: "elixir", weight: 4 },
  { id: "pergaminho", weight: 2 },
];

/**
 * Cuidou do pet no /pet e joga RPG? Ganha XP no herói, um ouro extra e, por
 * sorte, um tesouro raro (no passeio) ou um item bom (ao comer). Quem não tem
 * ficha de herói recebe null (o pet funciona normal, sem os extras do RPG).
 *
 * @param {string} action ação de cuidado: comer, passear, brincar, carinho, banho, dormir
 * @param {number} petLevel nível atual do pet (dá um tico a mais de XP)
 */
export function petRpgReward(groupId, playerId, action, petLevel = 1, now = Date.now()) {
  const hero = loadHero(groupId, playerId, now);
  if (!hero) return null;

  const xp = randInt(PET_RPG.xpMin, PET_RPG.xpMax) + Math.floor((petLevel || 1) / 2);
  const levelBefore = hero.level;
  const levelsUp = gainXp(hero, xp);

  // Passeio acha tesouro mais fácil; banho também pode achar (mais raro).
  const treasureChance =
    action === "passear" ? PET_RPG.treasureChance : action === "banho" ? PET_RPG.treasureChanceBath : 0;
  let treasure = null;
  if (treasureChance && random() < treasureChance) {
    const chosen = weightedPick(PET_TREASURE_POOL);
    const t = TREASURES[chosen.id];
    hero.tesouros[t.id] = (hero.tesouros[t.id] || 0) + 1;
    treasure = { id: t.id, name: t.name, emoji: t.emoji, sell: t.sell };
  }

  // Comer traz item bom; brincar também pode trazer (mais raro).
  const itemChance =
    action === "comer" ? PET_RPG.itemChance : action === "brincar" ? PET_RPG.itemChancePlay : 0;
  let item = null;
  if (itemChance && random() < itemChance) {
    const chosen = weightedPick(PET_ITEM_POOL);
    const i = ITEMS[chosen.id];
    hero.inventory[i.id] = (hero.inventory[i.id] || 0) + 1;
    item = { id: i.id, name: i.name, emoji: i.emoji };
  }

  saveHero(hero);

  // Ouro extra pra quem tem pet (fora do teto de PvE: é recompensa de cuidado).
  const bonusGold = randInt(PET_RPG.goldMin, PET_RPG.goldMax);
  const total = addGold(groupId, playerId, bonusGold);

  return {
    xp,
    bonusGold,
    total,
    levelsUp,
    level: hero.level,
    unlocked: unlockedBetween(levelBefore, hero.level),
    treasure,
    item,
  };
}

/** Prêmio GRANDE do RPG quando o pet sobe de nível: muito XP e muito ouro pro herói. */
export const PET_LEVELUP_RPG = {
  xpPerLevel: 90, // XP no herói por nível que o pet subiu
  xpPerPetLevel: 12, // + um tico por nível atual do pet
  goldMin: 150, // ouro base mínimo
  goldMax: 400, // ouro base máximo
  goldPerPetLevel: 50, // + ouro por nível atual do pet
};

/**
 * Pet subiu de nível e o dono joga RPG? O herói comemora junto: ganha muito XP
 * e muito ouro (fora do teto de PvE). Quem não tem ficha recebe null.
 *
 * @param {number} petLevel  nível que o pet alcançou
 * @param {number} levelsGained quantos níveis subiu de uma vez (>=1)
 */
export function petLevelUpRpgReward(groupId, playerId, petLevel = 1, levelsGained = 1, now = Date.now()) {
  const hero = loadHero(groupId, playerId, now);
  if (!hero) return null;

  const levels = Math.max(1, levelsGained);
  const xp = PET_LEVELUP_RPG.xpPerLevel * levels + PET_LEVELUP_RPG.xpPerPetLevel * (petLevel || 1);
  const levelBefore = hero.level;
  const levelsUp = gainXp(hero, xp);
  saveHero(hero);

  const gold =
    randInt(PET_LEVELUP_RPG.goldMin, PET_LEVELUP_RPG.goldMax) + PET_LEVELUP_RPG.goldPerPetLevel * (petLevel || 1);
  const total = addGold(groupId, playerId, gold);

  return {
    xp,
    gold,
    total,
    levelsUp,
    level: hero.level,
    unlocked: unlockedBetween(levelBefore, hero.level),
  };
}

/** A figurinha da ficha pode sair agora? (só checa, NÃO consome o cooldown) */
export function canSticker(groupId, playerId, now = Date.now()) {
  const hero = loadHero(groupId, playerId, now);
  if (!hero) return false;
  return now - (hero.stickerAt || 0) >= STICKER_COOLDOWN;
}

/** Marca que a figurinha saiu agora. Chamar só DEPOIS de enviar com sucesso,
 * senão um envio que falhou (ex.: rate-overlimit do WhatsApp) gastaria o
 * cooldown de 10 min e a pessoa ficaria sem figurinha sem nunca ter recebido. */
export function markSticker(groupId, playerId, now = Date.now()) {
  const hero = loadHero(groupId, playerId, now);
  if (!hero) return;
  hero.stickerAt = now;
  saveHero(hero);
}

/** Tempo que falta em cada comando, para a ficha. */
export function cooldownsOf(hero, now = Date.now()) {
  return Object.fromEntries(
    Object.keys(COOLDOWNS).map((command) => [command, cooldownLeft(hero, command, now)]),
  );
}

export const PVE_LIMITS = { HUNTS_FULL_PER_DAY, PVE_GOLD_CAP };

/** Resumo do dia (para a ajuda de limites). */
export function dailyOf(hero, now = Date.now()) {
  const day = dayKey(now);
  if (!hero.daily || hero.daily.day !== day) return { hunts: 0, pveGold: 0 };
  return { hunts: hero.daily.hunts, pveGold: hero.daily.pveGold };
}
