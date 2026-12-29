/**
 * /rpg (ou /r) — RPG do grupo: caçar, trabalhar, duelar, loja e ranking.
 * Tudo fica dentro deste comando: /r cacar, /r loja, /r atacar @fulano...
 *
 * O RPG vem desligado; um admin liga com /r ligar. Desligar não apaga nada.
 * Regras e dados ficam em services/rpg.js; figurinhas em services/rpg-art.js.
 *
 * @author bot_marc
 */
import fs from "node:fs";
import sharp from "sharp";
import { BOT_EMOJI, PREFIX } from "../../../config.js";
import { WarningError } from "../../../errors/index.js";
import { isAdmin } from "../../../middlewares/index.js";
import { getAccount } from "../../../services/gold.js";
import { SPECIES } from "../../../services/pet.js";
import {
  ARMORS,
  BOSS_CHANCE,
  BOSS_GOLD_MULT,
  BOSS_XP_MULT,
  COOLDOWNS,
  DAILY_LOSS_RATE,
  DEATH_ON_DEFEAT_CHANCE,
  HUNTS_FULL_PER_DAY,
  HUNT_TIRED_MULT,
  HUNT_ZONES,
  ITEMS,
  JOIN_MIN_GOLD,
  LOSS_PROTECTION,
  LOW_ENERGY_WARN,
  LOW_HP_WARN,
  MIN_HP_TO_FIGHT,
  NOVICE_MAX_LEVEL,
  PVE_GOLD_CAP,
  RAID_ENERGY_COST,
  RAID_PASS,
  RAID_PASS_PRICE,
  RAID_SELF_PER_DAY,
  REVIVE_FREE_HP,
  REVIVE_FREE_MS,
  REVIVE_POTION_HP,
  PVP_MAX_LEVEL_GAP,
  PVP_MAX_PER_TARGET,
  PVP_STEAL_CAP,
  PVP_STEAL_RATE,
  RARITIES,
  RODS,
  SELLABLES,
  WEAPONS,
  WORK_FIND_CHANCE,
  WORK_PLACES,
  attack,
  buy,
  cooldownsOf,
  eligibility,
  equip,
  fishingGoldMult,
  formatWait,
  getOrCreateHero,
  getRanking,
  hasHero,
  hunt,
  joinRaid,
  loadHero,
  rarityOdds,
  sell,
  startRaid,
  statsOf,
  canSticker,
  markSticker,
  useItem,
  work,
  xpToNext,
} from "../../../services/rpg.js";
import { buildHeroSvg, renderHeroSticker } from "../../../services/rpg-art.js";
import { addStickerMetadata } from "../../../services/sticker.js";
import {
  activateRpgGroup,
  deactivateRpgGroup,
  isActiveRpgGroup,
} from "../../../utils/database.js";
import { isGeneralAdmin } from "../../../utils/funnyMeter.js";
import { onlyNumbers } from "../../../utils/index.js";
import { getSenderPlayerId, getTargetPlayerId, splitWords } from "../../../utils/playerId.js";

const fmt = (value) => Math.floor(value).toLocaleString("pt-BR");
const at = (id) => `@${onlyNumbers(id)}`;
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const MEDALS = ["🥇", "🥈", "🥉"];
const pct = (value) => {
  const percent = value * 100;
  return `${percent.toLocaleString("pt-BR", { maximumFractionDigits: percent > 0 && percent < 0.1 ? 2 : 1 })}%`;
};

/** Subcomando digitado -> ação. Atalhos de uma letra para o celular. */
const SUBCOMMANDS = {
  ficha: "ficha", perfil: "ficha", status: "ficha", eu: "ficha",
  cacar: "cacar", caçar: "cacar", caca: "cacar", caça: "cacar", c: "cacar", hunt: "cacar",
  trabalhar: "trabalhar", trabalho: "trabalhar", trampo: "trabalhar", t: "trabalhar", work: "trabalhar",
  atacar: "atacar", ataque: "atacar", duelo: "atacar", duelar: "atacar", pvp: "atacar", a: "atacar",
  boss: "boss", raid: "boss", chefe: "boss", chefao: "boss", chefão: "boss", guilda: "boss",
  loja: "loja", l: "loja", shop: "loja",
  comprar: "comprar", compra: "comprar", buy: "comprar",
  usar: "usar", use: "usar", u: "usar", beber: "usar", tomar: "usar",
  equipar: "equipar", equipa: "equipar", eq: "equipar", trocar: "equipar",
  mochila: "mochila", m: "mochila", inventario: "mochila", inventário: "mochila", inv: "mochila", bolsa: "mochila",
  vender: "vender", venda: "vender", vende: "vender", v: "vender", sell: "vender",
  rank: "rank", ranking: "rank", top: "rank",
  lugares: "lugares", lugar: "lugares", mapa: "lugares", areas: "lugares", áreas: "lugares", zonas: "lugares", mundo: "lugares", onde: "lugares",
  entrar: "ficha", jogar: "ficha", começar: "ficha", comecar: "ficha",
  ajuda: "ajuda", help: "ajuda", h: "ajuda", comandos: "ajuda", "?": "ajuda",
  ligar: "ligar", ativar: "ligar", on: "ligar", "1": "ligar",
  desligar: "desligar", desativar: "desligar", off: "desligar", "0": "desligar",
};

const FAIL_HUNT = [
  "tropeçou numa raiz e caiu de cara 🌿",
  "foi pego de surpresa por trás 😵",
  "escorregou na lama na hora H 🫠",
];

// ───────────────────────── AJUDA ─────────────────────────
function helpMain(p) {
  return `⚔️ *RPG DO GRUPO* ⚔️
Cace monstros, junte gold, equipe seu herói e desafie a galera.
Seu pet do *${p}pet* luta do seu lado! 🐾

🎟️ *Para entrar:* ter um pet no *${p}pet* e pelo menos *${fmt(JOIN_MIN_GOLD)} gold*
(o gold não é cobrado, só precisa ter)

🚀 *Começando em 3 passos*
1️⃣ *${p}r entrar* — cria sua ficha de herói
2️⃣ *${p}r loja* — compre *adaga* e *couro*
3️⃣ *${p}r cacar* — sua primeira caçada

📋 *Comandos*
👤 *${p}r* — sua ficha · *${p}r @fulano* — espiar
🐗 *${p}r cacar [área]* — caça um monstro (gasta ❤️ vida e ⚡ energia)
💼 *${p}r trabalhar [lugar]* — renda garantida (gasta ⚡ energia)
🗺️ *${p}r lugares* — mapa de áreas e trabalhos
⚔️ *${p}r atacar @fulano* — duelo PvP (10 min)
🐉 *${p}r boss [área] @amigo* — raid do chefe (até 2, XP enorme)
🏪 *${p}r loja* · 🛒 *${p}r comprar espada*
🎒 *${p}r mochila* · 🧪 *${p}r usar pocao*
🔁 *${p}r equipar adaga* — troca de equipamento
🎣 *${p}peixe* — com vara, pesca *tesouros* · 💰 *${p}r vender tudo*
🏆 *${p}r rank* — os mais fortes do grupo

⚡ *Atalhos:* *${p}r c* caçar · *${p}r t* trabalhar · *${p}r a* atacar · *${p}r l* loja · *${p}r m* mochila · *${p}r v* vender

📚 *Ajuda detalhada*
• *${p}r ajuda lugares* — áreas de caça, chefes e trabalhos
• *${p}r ajuda combate* — como as lutas funcionam
• *${p}r ajuda raid* — raid do chefe em dupla (guilda)
• *${p}r ajuda loja* — armas, armaduras e itens
• *${p}r ajuda pet* — bônus do seu pet
• *${p}r ajuda pesca* — varas, tesouros e raridades
• *${p}r ajuda entrar* — requisitos para jogar
• *${p}r ajuda limites* — tempos, tetos e proteções
• *${p}r ajuda admin* — ligar/desligar no grupo`;
}

function helpCombat(p) {
  return `⚔️ *COMO O COMBATE FUNCIONA*

❤️ *Vida (HP)*
• Começa em 115 e cresce +15 por nível
• *Caçar* gasta vida (a luta machuca); *trabalhar* não
• Volta sozinha descansando: *20% do máximo a cada 30 min* (proporcional ao nível)
• 💤 Com seu pet dormindo no *${p}pet*, volta *2× mais rápido*
• Abaixo de ${Math.round(MIN_HP_TO_FIGHT * 100)}% você não caça; nocauteado (0) também não trabalha
• Poção de cura na hora (50% do HP): *${p}r usar pocao*

⚡ *Energia*
• *Caçar e trabalhar gastam energia* — é o que limita (não tem mais tempo de espera!)
• Volta sozinha descansando, igual à vida (2× com o pet dormindo)
• *Sem energia* o pet não caça nem trabalha
• Recarrega na hora: *${p}r usar energia* 🔋

🗡️ *Ataque e 🛡️ Defesa*
• Crescem com o nível, a arma, a armadura e o pet
• Cada golpe: ATK × sorte (85–115%) − 60% da DEF do outro
• 🏹 Arco: chance de *crítico* (×1,5)
• 🪄 Cajado: parte do dano é *mágica* e ignora defesa
• 🐉 Lâmina de Dragão: *ignora 10%* da defesa

🐗 *Caçada* (*${p}r cacar [área]*)
• Monstro da área escolhida, até 8 rodadas (mapa: *${p}r lugares*)
• Às vezes aparece o *chefe da área* 👑 (${BOSS_XP_MULT}× XP e baú garantido)
• Vitória: gold + XP · 5% de chance de *baú* 🎁
• Derrota: não perde gold, só HP
• Se o monstro aguentar as 8 rodadas, ele *foge*

☠️ *Morte e ressurreição*
• Toda derrota numa caçada tem *${Math.round(DEATH_ON_DEFEAT_CHANCE * 100)}% de chance* de *matar* seu pet
• Pet *morto* não caça, não trabalha e não duela
• Volta de dois jeitos: *${p}r usar reviver* 💗 (poção cara, pra não abusar) ou esperando *${formatWait(REVIVE_FREE_MS)}* pra ressuscitar sozinho com ${Math.round(REVIVE_FREE_HP * 100)}% do HP
• 💗 A *Poção de Ressuscitar* devolve ${Math.round(REVIVE_POTION_HP * 100)}% do HP na hora — guarde uma pra emergência!
• 🎁 Dá pra *achar poções* em baús de caçada e no expediente do trabalho

⚔️ *Duelo* (*${p}r atacar @fulano*)
• Até 6 rodadas; você bate primeiro
• Vence quem derrubar o outro ou terminar com mais HP (%)
• Vencedor leva *${Math.round(PVP_STEAL_RATE * 100)}% do gold* do perdedor (máx. ${fmt(PVP_STEAL_CAP)}) e +30 XP
• Se você perder, quem *você atacou* leva o seu gold!

✨ *Níveis* — XP p/ subir = 100 × nível^1,5
• Nv1→2: 100 · Nv2→3: 283 · Nv3→4: 520
• Nv4→5: 800 · Nv5→6: 1.118 · Nv6→7: 1.470
• Sobe mais rápido caçando em *áreas melhores* e usando 📜/📕 pergaminho de XP
• Ao subir de nível o HP enche 💚`;
}

function helpRaid(p) {
  return `🐉 *RAID DE CHEFE* (guilda de até 2)

Cada área tem um *chefe de raid*: o chefe da área, MUITO mais forte. Dá *XP enorme*, mas é osso — o ideal é ir em *dupla*.

🤝 *Como chamar um aliado*
1️⃣ *${p}r boss <área> @amigo* — abre a raid e convida a pessoa
2️⃣ O convidado manda *${p}r boss entrar* (em até 5 min)
3️⃣ Os dois atacam o chefe *juntos*!

🧍 *Solo também dá* (*${p}r boss <área>* sem marcar ninguém)
• Mas o chefe é brabo: sozinho é quase suicídio
• Pra aguentar: equipamento bom, nível alto e *buffs*

💪 *Buffs que salvam a raid*
• 🩸 *${p}r usar berserk* — +50% ATK e +50% DEF por 20 min
• 🔥 *${p}r usar elixir* — +20% ATK
• 📕 *${p}r usar pergaminhoepico* — +100% XP (dobra o ganho da raid!)

⚔️ *A luta*
• Gasta ⚡ ${RAID_ENERGY_COST} de energia · usa seu HP (pode morrer na derrota!)
• Vitória: *${5}× o XP* do chefe normal, gold e *baú garantido* pra cada um 🎁
• Derrota: ninguém leva nada e quem cair pode *morrer* — reviva com 💗

🛑 *Limite:* ${RAID_SELF_PER_DAY} raids *próprias grátis* por dia (sozinho ou abrindo convite).
• Só conta quando a *batalha acontece* (vitória, derrota ou morte) — convite que expira não conta.
• *Ser convidado por alguém não gasta* o seu limite: dá pra ajudar os parças à vontade.
• As grátis resetam à meia-noite de Brasília 🌙

🎟️ *Passe de Raid* (estilo Pokémon GO)
• Acabaram as ${RAID_SELF_PER_DAY} grátis? Compre passes e continue encarando chefes!
• *${p}r comprar passe* — 1 passe por ${fmt(RAID_PASS_PRICE)} gold · *${p}r comprar passe 5* pra levar 5
• Cada passe = *1 ataque de chefe a mais*. Fica guardado e *não expira*
• As grátis sempre vêm primeiro; os passes só são gastos depois delas

📜 Chefes de cada área: *${p}r lugares*`;
}

function helpShop(p) {
  const weapons = Object.values(WEAPONS)
    .map((w) => `${w.emoji} *${w.name}* — Nv${w.level} · ${fmt(w.price)} 🪙 · +${w.atk} ATK${w.crit ? " · crítico" : ""}${w.magic ? " · mágico" : ""}${w.pierce ? " · fura DEF" : ""}`)
    .join("\n");
  const armors = Object.values(ARMORS)
    .map((a) => `${a.emoji} *${a.name}* — Nv${a.level} · ${fmt(a.price)} 🪙 · +${a.def} DEF${a.hp ? ` · +${a.hp} HP` : ""}${a.critResist ? " · anti-crítico" : ""}`)
    .join("\n");
  const items = [
    ...Object.values(ITEMS).map((i) => `${i.emoji} *${i.name}* — ${fmt(i.price)} 🪙 · ${i.text}`),
    `${RAID_PASS.emoji} *${RAID_PASS.name}* — ${fmt(RAID_PASS.price)} 🪙 · ${RAID_PASS.text}`,
  ].join("\n");
  const rods = Object.values(RODS)
    .map((r) => {
      const bonus = `+${Math.round((fishingGoldMult(r.id) - 1) * 100)}% 🪙`;
      const safe = r.safe ? ` · 🛡️ -${Math.round(r.safe * 100)}% azar` : "";
      return `${r.emoji} *${r.name}* — Nv${r.level} · ${fmt(r.price)} 🪙 · ${pct(r.chance)} de tesouro · ${bonus} · ${r.plays || 10}/h${safe}`;
    })
    .join("\n");

  return `🏪 *LOJA DO RPG*
Pague com o gold do grupo (o mesmo do *${p}gold*).
💸 O gold gasto na loja vai pro *banco central* — vira prêmio da *${p}loteria*!

🗡️ *Armas*
${weapons}

🛡️ *Armaduras*
${armors}

🧪 *Itens*
${items}

🎣 *Varas de pesca*
${rods}

🛒 *Como comprar*
• *${p}r comprar espada* — compra e já equipa
• *${p}r comprar pocao 3* — itens em quantidade (até 20)
• *${p}r comprar passe 5* — passes de raid (ataque de chefe extra; veja *${p}r ajuda raid*)
• *${p}r equipar adaga* — volta para um equipamento que você já tem
• *${p}r usar cura 3* — usa em quantidade; cura e energia param quando enchem e *guardam o resto*
• *${p}r vender perola* · *${p}r vender tudo* — vende tesouros da pesca
💡 Equipamento não se perde e não precisa recomprar.
🛡️ Proteção contra ataque é o *${p}escudo* de sempre: ele também bloqueia duelos.`;
}

function helpPet(p) {
  return `🐾 *SEU PET NO RPG*
O pet que você adotou no *${p}pet* é seu parceiro de batalha!

📈 *Bônus*
• 🗡️ +2 ATK por nível do pet
• 🛡️ +1 DEF por nível do pet
• Ex.: pet Nv10 = *+20 ATK e +10 DEF*
• Vale sempre o nível *atual* do pet: subiu no *${p}pet*, subiu aqui na hora.

😿 *Pet mal cuidado rende metade*
Se ele estiver com fome, cansado, sujo ou triste, o bônus cai pela metade.
Cuide dele: *${p}pet comer*, *${p}pet brincar*, *${p}pet banho*...

🎁 *Cuidar do pet dá XP e ouro no RPG!*
Cada cuidado que rende pontos no *${p}pet* também te dá *XP* e um *ouro extra* no herói.
• 🌳 *${p}pet passear* — seu pet pode achar um *tesouro raro* (coroa, tridente, leviatã, baú do Kraken: 1k+ de venda)
• 🍗 *${p}pet comer* — seu pet pode trazer um *item bom* (poção, elixir, pergaminho de XP)
São *chances* — depende da sorte. Só vale pra quem joga RPG neste grupo.

💤 *Sono reparador*
Pôr o pet pra dormir (*${p}pet dormir*) *não* tira bônus nenhum.
E enquanto ele dorme, seu ❤️ HP volta *2× mais rápido*. Boa hora pra se recuperar de um duelo!

🎨 *Figurinha de herói*
Seu pet aparece vestindo sua armadura e segurando sua arma.
Ela muda quando você troca de equipamento, ativa o *${p}escudo*, sobe de nível ou vira o 1º do rank 🏆.
Sai na sua ficha (no máx. 1 a cada 10 min), ao subir de nível e ao vencer um duelo.

Ainda sem pet? *${p}pet adotar gato Mingau* 🐱 ou *${p}pet adotar cachorro Rex* 🐶`;
}

function helpLimits(p) {
  return `⏳ *TEMPOS, LIMITES E PROTEÇÕES*

⚡ *Energia e vida (não tem mais tempo de espera!)*
• 🐗 Caçar gasta ❤️ vida e ⚡ energia · 💼 Trabalhar gasta ⚡ energia
• Sem energia não faz nenhum dos dois; nocauteado (0 HP) não trabalha
• Vida e energia voltam sozinhas descansando (2× com o pet dormindo)
• Atalhos pra repor na hora: *${p}r usar pocao* ❤️ · *${p}r usar energia* ⚡
• ⚔️ Só o duelo tem tempo de espera: ${formatWait(COOLDOWNS.atacar)}

📅 *Por dia* (vira à meia-noite de Brasília)
• ${HUNTS_FULL_PER_DAY} caçadas com recompensa cheia; depois rendem ${Math.round(HUNT_TIRED_MULT * 100)}%
• Caçar + trabalhar rendem no máximo *${fmt(PVE_GOLD_CAP)} gold* por dia (depois disso, só XP)
• Máximo de ${PVP_MAX_PER_TARGET} duelos contra a *mesma pessoa* em 24h

🛡️ *Proteções*
• 🐣 Novatos (Nv1–${NOVICE_MAX_LEVEL}) não podem ser atacados. A proteção some no Nv${NOVICE_MAX_LEVEL + 1} ou quando você ataca alguém
• ⚖️ Só dá para duelar com quem estiver até ${PVP_MAX_LEVEL_GAP} níveis de diferença
• 💸 Ninguém perde mais de ${Math.round(DAILY_LOSS_RATE * 100)}% do gold por dia em duelos. Bateu o teto: ${formatWait(LOSS_PROTECTION)} de imunidade
• 🛡️ Quem está com *${p}escudo* ou *${p}escudodivino* não pode ser atacado`;
}

function helpFishing(p) {
  const odds = (rodId) => {
    const o = rarityOdds(rodId);
    return Object.keys(RARITIES).map((id) => `${RARITIES[id].emoji}${pct(o[id])}`).join(" ");
  };
  const goldBonus = (rodId) => `+${Math.round((fishingGoldMult(rodId) - 1) * 100)}% 🪙`;
  const rods = Object.values(RODS)
    .map((r) => {
      const perks = `${r.plays || 10}/h${r.safe ? ` · 🛡️ -${Math.round(r.safe * 100)}% azar` : ""}`;
      return `${r.emoji} *${r.name}* · Nv${r.level} · ${fmt(r.price)} 🪙 · ${goldBonus(r.id)} · ${perks}\n   ${odds(r.id)}`;
    })
    .join("\n");
  const treasures = Object.keys(RARITIES)
    .map((rarity) => {
      const list = Object.values(SELLABLES).filter((t) => t.rarity === rarity);
      const usable = { comum: "🧪 Poção de Cura", incomum: "🧪 Poção de Cura", raro: "⚗️ Poção Maior, 🔥 Elixir", epico: "📜 Pergaminho", lendario: "📕 Pergaminho Épico" }[rarity];
      const sellText = list.map((t) => `${t.emoji} ${t.name} (${fmt(t.sell)})`).join(", ");
      return `${RARITIES[rarity].emoji} *${RARITIES[rarity].label}:* ${sellText}${usable ? ` · ${usable}` : ""}`;
    })
    .join("\n");

  return `🎣 *PESCA DE TESOUROS*
Quem joga RPG pode fisgar um *tesouro* junto com o peixe no *${p}peixe*!
A vara ainda *turbina o ouro* da pescaria: quanto melhor, mais gold 🪙, mais
pescarias por hora e *menos azar* (difícil puxar nada ou tomar prejuízo).

🎣 *Varas* (*${p}r comprar mitica*) — tesouro · ouro · pescarias/h · anti-azar:
🚫 *Sem vara* · ${odds(null)} · ${goldBonus(null)}
${rods}

💎 *Tesouros* (valor de venda em gold)
${treasures}

💰 *Vender:* *${p}r vender perola 2* · *${p}r vender tudo*
🧪 Poções, elixir e pergaminho vão direto para a mochila (*${p}r usar*).
🔁 Troque de vara com *${p}r equipar bambu*.`;
}

function helpJoin(p) {
  return `🎟️ *COMO ENTRAR NO RPG*

Para criar sua ficha de herói você precisa:
🐾 *Ter um pet adotado* no grupo: *${p}pet adotar gato Mingau*
🪙 *Ter pelo menos ${fmt(JOIN_MIN_GOLD)} gold* (veja em *${p}gold*)

💡 O gold *não é cobrado*: é só para mostrar que você já joga no grupo.
💸 Juntar gold: *${p}diario*, *${p}peixe*, *${p}pet* e conversar no grupo.

Cumpriu tudo? Mande *${p}r entrar* e boa caçada! 🐗`;
}

function helpPlaces(p) {
  return `🗺️ *ÁREAS DE CAÇA E LUGARES DE TRABALHO*

🐗 *Caçar numa área:* *${p}r cacar vale das sombras* (ou *${p}r c 5*)
• Cada área libera num nível e tem monstros de nível fixo
• Área acima do seu nível de conforto = *mais XP*, mas o monstro pode fugir ou te derrubar
• Área fácil = seguro, porém rende pouco
• Sem dizer a área, você caça na *última que usou* (ou na melhor liberada)

👑 *Chefes*
• ${pct(BOSS_CHANCE)} de chance de aparecer o *chefe da área*
• Mais forte e com mais vida, mas dá *${BOSS_XP_MULT}× XP*, *${BOSS_GOLD_MULT}× gold* e *baú garantido* 🎁

💼 *Trabalhar num lugar:* *${p}r trabalhar forja* (ou *${p}r t 4*)
• Lugares melhores liberam com o nível e dão *bem mais XP*
• Trabalho é seguro: nunca perde ❤️ HP, mas gasta ⚡ energia
• ${pct(WORK_FIND_CHANCE)} de chance de achar um item no expediente

📅 O teto de ${fmt(PVE_GOLD_CAP)} gold/dia em PvE continua valendo. Depois dele, só XP.
📜 Veja a lista completa com o que você já liberou: *${p}r lugares*`;
}

function placesText(level, p) {
  const zoneLine = (zone, i) => {
    const open = level >= zone.min;
    const lvls = zone.monsters.map((m) => m.level);
    return `${open ? "✅" : "🔒"} *${i + 1}. ${zone.emoji} ${zone.name}* — Nv${zone.min}+ · ✨ ${zone.xp.toLocaleString("pt-BR")}× XP
   Monstros Nv${Math.min(...lvls)}–${Math.max(...lvls)} · 👑 ${zone.boss.emoji} ${zone.boss.name}`;
  };
  const placeLine = (place, i) => {
    const open = level >= place.min;
    return `${open ? "✅" : "🔒"} *${i + 1}. ${place.emoji} ${place.name}* — Nv${place.min}+ · ✨ ${place.xp} XP`;
  };
  return `🗺️ *MAPA DO REINO* (você: Nv.${level})

🐗 *ÁREAS DE CAÇA* — *${p}r c <nome ou número>*
${HUNT_ZONES.map(zoneLine).join("\n")}

💼 *LUGARES DE TRABALHO* — *${p}r t <nome ou número>*
${WORK_PLACES.map(placeLine).join("\n")}

💡 Ex.: *${p}r c caverna proibida* · *${p}r t 3*
📚 Regras e chefes: *${p}r ajuda lugares*`;
}

function helpAdmin(p) {
  return `🛠️ *RPG — ADMINS DO GRUPO*

• *${p}r ligar* — liga o RPG neste grupo
• *${p}r desligar* — desliga o RPG neste grupo

📦 Desligar *não apaga nada*: nível, itens, equipamentos e gold continuam salvos. Ao ligar de novo, todo mundo continua de onde parou.
🔕 Com o RPG desligado, o bot só avisa que ele está desligado.
👮 Só admins do grupo (ou o dono do bot) podem ligar e desligar.`;
}

const HELP_TOPICS = {
  lugares: helpPlaces, lugar: helpPlaces, mapa: helpPlaces, areas: helpPlaces, áreas: helpPlaces, area: helpPlaces, área: helpPlaces, zonas: helpPlaces, chefe: helpPlaces, chefes: helpPlaces, trabalho: helpPlaces,
  combate: helpCombat, luta: helpCombat, cacar: helpCombat, caçar: helpCombat, atacar: helpCombat, duelo: helpCombat, hp: helpCombat, vida: helpCombat, nivel: helpCombat, nível: helpCombat,
  raid: helpRaid, boss: helpRaid, guilda: helpRaid, chefao: helpRaid, chefão: helpRaid, raide: helpRaid,
  loja: helpShop, comprar: helpShop, itens: helpShop, armas: helpShop, armaduras: helpShop, usar: helpShop, equipar: helpShop, mochila: helpShop,
  pet: helpPet, mascote: helpPet, figurinha: helpPet, figurinhas: helpPet,
  limites: helpLimits, limite: helpLimits, regras: helpLimits, tempo: helpLimits, protecao: helpLimits, proteção: helpLimits, trabalhar: helpPlaces,
  admin: helpAdmin, ligar: helpAdmin, desligar: helpAdmin,
  pesca: helpFishing, pescar: helpFishing, peixe: helpFishing, vara: helpFishing, varas: helpFishing, tesouro: helpFishing, tesouros: helpFishing, vender: helpFishing,
  entrar: helpJoin, requisitos: helpJoin, requisito: helpJoin, comecar: helpJoin, começar: helpJoin, jogar: helpJoin,
};

// ───────────────────────── TEXTOS ─────────────────────────
/** Divisória padrão dos "cards" do RPG (deixa tudo em bloquinhos). */
const DIV = "━━━━━━━━━━━━━";

/** Barra visual de 10 casas (XP, vida, energia...). */
function bar(value, max) {
  const filled = Math.max(0, Math.min(10, Math.round((value / Math.max(1, max)) * 10)));
  return "▰".repeat(filled) + "▱".repeat(10 - filled);
}
const xpBar = (xp, need) => bar(xp, need);

function levelUpLine(levelsUp, level, unlocked, p) {
  if (!levelsUp) return "";
  let text = `\n🎉 *SUBIU DE NÍVEL!* Agora é *Nv.${level}* (HP cheio 💚)`;
  for (const zone of unlocked?.zones || []) text += `\n🗺️ Nova área de caça: *${zone.emoji} ${zone.name}* → *${p}r c ${zone.aliases[0]}*`;
  for (const place of unlocked?.places || []) text += `\n💼 Novo trabalho: *${place.emoji} ${place.name}* → *${p}r t ${place.aliases[0]}*`;
  return text;
}

const bestFor = (list, level) => [...list].reverse().find((item) => level >= item.min) || list[0];
const zoneOf = (hero) => {
  const zone = HUNT_ZONES.find((z) => z.id === hero.lastZone && hero.level >= z.min) || bestFor(HUNT_ZONES, hero.level);
  return `${zone.emoji} ${zone.name}`;
};
const placeOf = (hero) => {
  const place = WORK_PLACES.find((w) => w.id === hero.lastWork && hero.level >= w.min) || bestFor(WORK_PLACES, hero.level);
  return `${place.emoji} ${place.name}`;
};

/** Avisos do sistema sobre o estado do pet (morto, machucado, sem fôlego). */
function petAlert(stats, p, dead = false) {
  if (dead) {
    return `\n💀 Seu pet está *MORTO*! Reviva com *${p}r usar reviver* (poção cara) ou espere ele voltar sozinho.`;
  }
  const parts = [];
  if (stats.hp <= stats.maxHp * LOW_HP_WARN) {
    parts.push(`🤕 Seu pet está *machucado* (❤️ ${fmt(stats.hp)}/${fmt(stats.maxHp)}) — cure com *${p}r usar pocao* ou descanse`);
  }
  if (stats.energy <= stats.maxEnergy * LOW_ENERGY_WARN) {
    parts.push(`😮‍💨 Seu pet está *sem fôlego* (⚡ ${fmt(stats.energy)}/${fmt(stats.maxEnergy)}) — descanse ou *${p}r usar energia*`);
  }
  return parts.length ? `\n${parts.join("\n")}` : "";
}

function fichaText(hero, playerId, now, p) {
  const stats = statsOf(hero, now);
  const account = getAccount(hero.grupo, playerId, now);
  const cds = cooldownsOf(hero, now);
  const need = xpToNext(hero.level);
  const ready = (ms) => (ms > 0 ? formatWait(ms) : "pronto ✅");
  const full = stats.energy >= stats.maxEnergy;

  // Equipamento (um por linha, indentado).
  const gear = [
    stats.weapon ? `   ⚔️ ${stats.weapon.name}` : "   🖐️ _sem arma_",
    stats.armor ? `   🛡️ ${stats.armor.name}` : "   👕 _sem armadura_",
    RODS[hero.rod] ? `   ${RODS[hero.rod].emoji} ${RODS[hero.rod].name}` : "   🎣 _Vara Padrão_",
  ].join("\n");

  // Pet.
  let petBlock = `   _Sem pet — adote no *${p}pet* pra ganhar bônus_`;
  if (stats.pet.pet) {
    const sp = SPECIES[stats.pet.pet.especie];
    const NEED_LABEL = { fome: "com fome", sono: "cansado", sujo: "sujo", triste: "triste" };
    petBlock = `   ${sp?.emoji || ""} *${stats.pet.pet.nome}* Nv.${stats.pet.pet.nivel} · +${stats.pet.atk}🗡️ +${stats.pet.def}🛡️`;
    if (stats.pet.weak) petBlock += `\n   😿 ${NEED_LABEL[stats.pet.need] || "precisando de você"}: rendendo metade`;
    if (stats.pet.sleeping) {
      petBlock += `\n   💤 Sono reparador: ❤️ volta 2× (mais ${formatWait(stats.pet.sleepUntil - now)})`;
    }
  }

  // Efeitos ativos.
  const buffs = [];
  if (stats.fury) buffs.push(`🔥 Fúria (${formatWait(hero.buffs.furia - now)})`);
  if (stats.berserk) buffs.push(`🩸 Berserk (${formatWait(hero.buffs.berserk - now)})`);
  if (stats.wisdomEpic) buffs.push(`📕 Sabedoria Épica (${formatWait(hero.buffs.sabedoriaepica - now)})`);
  else if (stats.wisdom) buffs.push(`📜 Sabedoria (${formatWait(hero.buffs.sabedoria - now)})`);
  if ((hero.protectedUntil || 0) > now) buffs.push(`🛡️ Imune a duelos (${formatWait(hero.protectedUntil - now)})`);
  if (account.divineShielded) buffs.push("✨ Escudo divino");
  else if (account.shielded) buffs.push("🛡️ Escudo");
  if (hero.novato && hero.level <= NOVICE_MAX_LEVEL) buffs.push("🐣 Novato (protegido)");
  const buffBlock = buffs.length ? `\n${DIV}\n✨ *Efeitos:* ${buffs.join(" · ")}` : "";

  const alert = petAlert(stats, p, hero.dead);
  const alertBlock = alert ? `\n${DIV}${alert}` : "";

  return `⚔️ *FICHA DE HERÓI*
👤 ${at(playerId)}
🏅 Nível *${hero.level}*  ·  🏆 ${hero.pvp.vitorias}V / ${hero.pvp.derrotas}D
${DIV}
✨ XP      ${xpBar(hero.xp, need)}  ${fmt(hero.xp)}/${fmt(need)}
❤️ Vida    ${bar(stats.hp, stats.maxHp)}  ${fmt(stats.hp)}/${fmt(stats.maxHp)}
⚡ Energia ${bar(stats.energy, stats.maxEnergy)}  ${fmt(stats.energy)}/${fmt(stats.maxEnergy)}${full ? "" : " 💤"}
${DIV}
🗡️ Ataque *${fmt(stats.atk)}*   ·   🛡️ Defesa *${fmt(stats.def)}*
🪙 *${fmt(account.gold)}* gold
${DIV}
🎒 *Equipamento*
${gear}
${DIV}
🐾 *Pet de batalha*
${petBlock}
${DIV}
🗺️ Caça: _${zoneOf(hero)}_
💼 Trabalho: _${placeOf(hero)}_
⚔️ Duelo: ${ready(cds.atacar)}${hero.raidPasses ? `\n🎟️ Passes de raid: *${fmt(hero.raidPasses)}*` : ""}${buffBlock}${alertBlock}`;
}

function shopText(category, hero, p) {
  const owned = (list, id) => hero?.owned?.[list]?.includes(id);
  const line = (item, list, extra) => {
    const status = owned(list, item.id) ? "✅" : hero && hero.level < item.level ? "🔒" : "🛒";
    return `${status} ${item.emoji} *${item.name}* · Nv${item.level} · ${fmt(item.price)} 🪙 · ${extra}`;
  };

  const weapons = () =>
    `🗡️ *ARMAS*\n${Object.values(WEAPONS).map((w) => line(w, "armas", `+${w.atk} ATK`)).join("\n")}`;
  const armors = () =>
    `🛡️ *ARMADURAS*\n${Object.values(ARMORS).map((a) => line(a, "armaduras", `+${a.def} DEF${a.hp ? ` +${a.hp} HP` : ""}`)).join("\n")}`;
  const items = () => {
    const list = Object.values(ITEMS).map((i) => `🛒 ${i.emoji} *${i.name}* · ${fmt(i.price)} 🪙 · ${i.text}`);
    list.push(`🛒 ${RAID_PASS.emoji} *${RAID_PASS.name}* · ${fmt(RAID_PASS.price)} 🪙 · ${RAID_PASS.text}`);
    return `🧪 *ITENS*\n${list.join("\n")}`;
  };
  const rods = () =>
    `🎣 *VARAS DE PESCA*\n${Object.values(RODS).map((r) => line(r, "varas", `${pct(r.chance)} de tesouro`)).join("\n")}`;

  const footer = `\n${DIV}\n🛒 *${p}r comprar <nome>* · ✅ já tem · 🔒 nível baixo\n📚 Detalhes: *${p}r ajuda loja*`;

  if (category.startsWith("arma") && !category.startsWith("armad")) return `🏪 *LOJA*\n${DIV}\n${weapons()}${footer}`;
  if (category.startsWith("armad")) return `🏪 *LOJA*\n${DIV}\n${armors()}${footer}`;
  if (category.startsWith("ite") || category.startsWith("poc") || category.startsWith("con")) return `🏪 *LOJA*\n${DIV}\n${items()}${footer}`;
  if (category.startsWith("var") || category.startsWith("pesc")) return `🏪 *LOJA*\n${DIV}\n${rods()}${footer}\n🎣 Chances e tesouros: *${p}r ajuda pesca*`;
  return `🏪 *LOJA DO RPG*\n${DIV}\n${weapons()}\n${DIV}\n${armors()}\n${DIV}\n${items()}\n${DIV}\n${rods()}${footer}`;
}

function backpackText(hero, playerId, p) {
  // Cada categoria vira um bloquinho: cabeçalho + itens indentados (um por linha).
  const block = (icon, title, lines, empty) =>
    `${icon} *${title}*\n${lines.length ? lines.map((l) => `   ${l}`).join("\n") : `   _${empty}_`}`;

  const eq = (equipped) => (equipped ? " ✅ _equipada_" : "");
  const weapons = hero.owned.armas.map((id) => `${WEAPONS[id].emoji} ${WEAPONS[id].name}${eq(hero.weapon === id)}`);
  const armors = hero.owned.armaduras.map((id) => `${ARMORS[id].emoji} ${ARMORS[id].name}${eq(hero.armor === id)}`);
  const rods = hero.owned.varas.map((id) => `${RODS[id].emoji} ${RODS[id].name}${eq(hero.rod === id)}`);
  const items = Object.entries(hero.inventory || {}).map(([id, qty]) => `${ITEMS[id]?.emoji || "📦"} ${ITEMS[id]?.name || id} ×*${qty}*`);
  const treasures = Object.entries(hero.tesouros || {}).map(([id, qty]) => `${SELLABLES[id]?.emoji || "💎"} ${SELLABLES[id]?.name || id} ×*${qty}*`);
  const treasureValue = Object.entries(hero.tesouros || {}).reduce((sum, [id, qty]) => sum + (SELLABLES[id]?.sell || 0) * qty, 0);
  const treasureTitle = treasures.length ? `Tesouros · vale ${fmt(treasureValue)} 🪙` : "Tesouros";

  return `🎒 *MOCHILA*
👤 ${at(playerId)}
${DIV}
${block("🗡️", "Armas", weapons, "nenhuma arma")}
${block("🛡️", "Armaduras", armors, "nenhuma armadura")}
${block("🎣", "Varas", rods, "nenhuma vara")}
${block("🧪", "Itens", items, "nenhum item")}
${block("💎", treasureTitle, treasures, "nenhum tesouro")}${hero.raidPasses ? `\n🎟️ *Passes de raid:* ${fmt(hero.raidPasses)} _(ataque de chefe extra)_` : ""}
${DIV}
💡 *${p}r usar pocao* · *${p}r equipar <nome>* · *${p}r vender tudo*`;
}

/** Rodapé com as raids próprias usadas hoje (só o anfitrião/solo gasta). */
function raidTally(result, p) {
  if (typeof result.raidsUsed !== "number") return "";
  const host = result.solo ? "Você" : `O anfitrião (${at(result.heroes[0].id)})`;
  const passes = result.passesLeft || 0;
  if (result.raidsUsed >= result.raidsMax) {
    if (passes > 0) {
      return `\n\n🎟️ ${host} já usou as *${result.raidsMax} raids grátis* de hoje — agora no modo passe: *${passes} passe(s)* restante(s).`;
    }
    return `\n\n🛑 ${host} esgotou as *${result.raidsMax} raids grátis* de hoje e ficou sem passes. Compre mais em *${p}r comprar passe* ou entre *por convite* (as grátis resetam à meia-noite 🌙).`;
  }
  const passLine = passes > 0 ? ` · 🎟️ ${passes} passe(s) guardado(s)` : "";
  return `\n\n🐉 Raids grátis de hoje: *${result.raidsUsed}/${result.raidsMax}*${passLine} (ser convidado não conta).`;
}

/** Texto do resultado de uma raid de chefe (1 ou 2 heróis). */
function raidResultText(result, p) {
  const boss = result.boss;
  const head = `👑 ${boss.emoji} *${boss.name}* (Nv${boss.level}) — ${result.zone.emoji} _${result.zone.name}_`;

  if (result.outcome === "VICTORY") {
    const lines = [
      `🐉 *CHEFE DE RAID DERROTADO!* 🎉`,
      head,
      `🏆 Caiu em ${result.rounds} rodada(s)${result.crits ? ` com ${result.crits} golpe(s) crítico(s) 💥` : ""}!`,
    ];
    for (const h of result.heroes) {
      lines.push(`\n${at(h.id)}`);
      lines.push(`🪙 +${fmt(h.gold)} gold · ✨ +${fmt(h.xp)} XP · ❤️ ${fmt(h.hp)}/${fmt(h.maxHp)} · ⚡ ${fmt(h.energy)}/${fmt(h.maxEnergy)}`);
      if (h.chest) lines.push(`🎁 Baú: *${h.chest.emoji} ${h.chest.name}*!`);
      if (h.capped) lines.push(`📅 Teto de ${fmt(PVE_GOLD_CAP)} gold do dia atingido (agora só XP).`);
      const lvl = levelUpLine(h.levelsUp, h.level, h.unlocked, p);
      if (lvl) lines.push(lvl.replace(/^\n/, ""));
    }
    return lines.join("\n") + raidTally(result, p);
  }

  // DERROTA
  const lines = [`🐉 *A RAID FRACASSOU!*`, `${head} aguentou o tranco e venceu. 💀`];
  for (const h of result.heroes) {
    if (h.died) {
      lines.push(`☠️ ${at(h.id)} *morreu* na batalha! Reviva com *${p}r usar reviver* 💗 ou espere *${formatWait(h.reviveMs)}*.`);
    } else {
      lines.push(`❤️ ${at(h.id)} ${fmt(h.hp)}/${fmt(h.maxHp)}`);
    }
  }
  const zoneAlias = result.zone.aliases?.[0] || result.zone.name;
  if (result.solo) {
    lines.push(
      `\n💡 Sozinho o chefe de raid é quase impossível! Pra vencer:\n• 🤝 Chame um aliado: *${p}r boss ${zoneAlias} @amigo* (até 2 heróis)\n• 🩸 Antes da luta: *${p}r usar berserk* (+ATK/+DEF) e 🔥 *${p}r usar elixir*\n• ⚔️ Melhore arma e armadura na *${p}r loja* e suba de nível caçando`,
    );
  } else {
    lines.push(`\n💡 Tentem de novo com 🩸 *${p}r usar berserk*, 🔥 elixir e equipamento melhor na *${p}r loja*!`);
  }
  return lines.join("\n") + raidTally(result, p);
}

// ───────────────────────── COMANDO ─────────────────────────
export default {
  name: "rpg",
  description: "RPG do grupo: cace, trabalhe, duele, compre equipamentos e suba no rank!",
  commands: ["rpg", "r"],
  usage: `${PREFIX}r ajuda`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async ({
    fullArgs,
    isGroup,
    prefix,
    remoteJid,
    sendReply,
    sendStickerFromFile,
    socket,
    userLid,
    webMessage,
  }) => {
    if (!isGroup) {
      throw new WarningError("O RPG só funciona em grupos! ⚔️");
    }

    const playerId = await getSenderPlayerId(socket, webMessage);
    if (!playerId) return;

    const p = prefix || PREFIX;
    const words = splitWords(fullArgs);
    const typed = (words[0] || "").toLowerCase();
    const hasMention = typed.startsWith("@");
    const sub = hasMention ? "ficha" : SUBCOMMANDS[typed] || (typed ? null : "ficha");
    const now = Date.now();

    const canManage = async () => {
      const key = webMessage?.key || {};
      if (await isAdmin({ remoteJid, userLid, socket })) return true;
      return isGeneralAdmin(
        socket,
        [userLid, key.participant, key.participantAlt].filter((jid) => jid && !String(jid).endsWith("@g.us")),
      );
    };

    // ── ligar / desligar (admin) ──
    if (sub === "ligar" || sub === "desligar") {
      if (!(await canManage())) {
        throw new WarningError("👮 Só admins do grupo podem ligar ou desligar o RPG.");
      }
      if (sub === "ligar") {
        activateRpgGroup(remoteJid);
        return sendReply(
          `⚔️ *RPG LIGADO!* ⚔️\nQue comecem as caçadas! Todo mundo pode jogar agora.\n🚀 Comece com *${p}r cacar* · Tudo em *${p}r ajuda*`,
        );
      }
      deactivateRpgGroup(remoteJid);
      return sendReply(`💤 RPG desligado neste grupo.\nNada foi apagado: ao ligar de novo, todos continuam de onde pararam.`);
    }

    const active = isActiveRpgGroup(remoteJid);

    // ── ajuda (funciona mesmo desligado) ──
    if (sub === "ajuda") {
      const topic = HELP_TOPICS[(words[1] || "").toLowerCase()];
      const text = topic ? topic(p) : helpMain(p);
      const off = active ? "" : `\n\n💤 _O RPG está desligado neste grupo. Um admin liga com *${p}r ligar*._`;
      return sendReply(text + off);
    }

    if (!active) {
      return sendReply(`💤 O RPG está desligado neste grupo. Um admin pode ligar com *${p}r ligar*.\n📚 Veja como funciona: *${p}r ajuda*`);
    }

    if (!sub) {
      throw new WarningError(`🤔 Não conheço *${p}r ${typed}*. Veja os comandos em *${p}r ajuda*`);
    }

    // ── requisitos para entrar (pet adotado + gold mínimo) ──
    const requirementsText = (check) => {
      const petLine = check.hasPet ? "✅ Pet adotado" : `❌ Pet adotado → *${p}pet adotar gato Mingau*`;
      const goldLine =
        check.gold >= check.minGold
          ? `✅ ${fmt(check.minGold)} gold (você tem ${fmt(check.gold)})`
          : `❌ ${fmt(check.minGold)} gold → você tem *${fmt(check.gold)}* (faltam ${fmt(check.minGold - check.gold)})`;
      return `🎟️ *Você ainda não pode entrar no RPG, ${at(playerId)}!*
${petLine}
${goldLine}
💡 O gold não é cobrado. Junte com *${p}diario*, *${p}peixe* e *${p}pet* · Mais em *${p}r ajuda entrar*`;
    };

    const NEEDS_HERO = ["cacar", "trabalhar", "atacar", "boss", "comprar", "equipar", "usar", "mochila", "vender"];
    if (NEEDS_HERO.includes(sub) && !hasHero(remoteJid, playerId)) {
      const check = eligibility(remoteJid, playerId, now);
      if (!check.ok) return sendReply(requirementsText(check), [playerId]);
    }

    // ── figurinhas ──
    // Retorna true só quando a figurinha REALMENTE foi enviada (pra quem chama
    // decidir se consome o cooldown de 10 min da ficha).
    const sendHeroSticker = async (id, pose) => {
      const hero = loadHero(remoteJid, id, Date.now());
      if (!hero) return false;
      const stats = statsOf(hero, Date.now());
      if (!stats.pet.pet) return false;

      const account = getAccount(remoteJid, id);
      const champion = getRanking(remoteJid)[0]?.hero.jogador === id;
      let file = null;
      try {
        const { buffer } = await renderHeroSticker({
          pet: stats.pet.pet,
          weapon: hero.weapon,
          armor: hero.armor,
          shield: account.shielded,
          divine: account.divineShielded,
          champion,
          pose,
          heroLevel: hero.level,
        });
        file = await addStickerMetadata(buffer, {
          username: `⚔️ ${stats.pet.pet.nome} · Herói Nv.${hero.level}`,
          botName: `${BOT_EMOJI} RPG do grupo`,
        });
        await sendStickerFromFile(file);
        return true;
      } catch (error) {
        // Figurinha é enfeite: se falhar (ex.: rate-overlimit), o texto sai igual.
        console.error("[rpg] figurinha falhou:", error?.message || error);
        return false;
      } finally {
        if (file && fs.existsSync(file)) fs.unlinkSync(file);
      }
    };

    // Manda a figurinha da ficha respeitando o cooldown, mas só CONSOME o slot
    // se o envio der certo (envio falho não deixa a pessoa 10 min sem figurinha).
    const sendFichaSticker = async (id) => {
      if (!canSticker(remoteJid, id, now)) return;
      if (await sendHeroSticker(id, "normal")) markSticker(remoteJid, id, now);
    };

    const welcome = (created) =>
      created ? `🎊 *Bem-vindo ao RPG, ${at(playerId)}!* Sua ficha foi criada.\n` : "";

    switch (sub) {
      // ── ficha ──
      case "ficha": {
        let targetId = playerId;
        if (hasMention || words[0]) {
          const target = await getTargetPlayerId(socket, webMessage, words[0]);
          if (target) targetId = target;
        }

        if (targetId !== playerId) {
          const other = loadHero(remoteJid, targetId, now);
          if (!other) throw new WarningError(`${at(targetId)} ainda não joga RPG. Chama pra *${p}r entrar*! 🐗`);
          await sendFichaSticker(targetId);
          return sendReply(`🔎 ${fichaText(other, targetId, now, p)}`, [targetId]);
        }

        const { hero, created, blocked } = getOrCreateHero(remoteJid, playerId, now);
        if (!hero) return sendReply(requirementsText(blocked), [playerId]);
        await sendFichaSticker(playerId);
        const tip = created
          ? `\n\n🚀 Próximos passos: *${p}r loja* (compre adaga e couro) e *${p}r cacar*\n📚 Tudo em *${p}r ajuda*`
          : "";
        return sendReply(welcome(created) + fichaText(hero, playerId, now, p) + tip, [playerId]);
      }

      // ── caçar ──
      case "cacar": {
        const result = hunt(remoteJid, playerId, now, words.slice(1).join(" "));
        if (result.outcome === "NOT_ELIGIBLE") return sendReply(requirementsText(result), [playerId]);
        if (result.outcome === "DEAD") {
          throw new WarningError(
            `💀 Seu pet está *morto* e não pode caçar!\nReviva com *${p}r usar reviver* 💗 ou espere *${formatWait(result.reviveMs)}* pra ele voltar sozinho.`,
          );
        }
        if (result.outcome === "UNKNOWN_ZONE") {
          throw new WarningError(`🗺️ Não achei a área *${result.text}*. Veja o mapa em *${p}r lugares*`);
        }
        if (result.outcome === "ZONE_LOCKED") {
          throw new WarningError(
            `🔒 *${result.zone.emoji} ${result.zone.name}* libera no *Nv${result.zone.min}* (você é Nv${result.level}).\nVeja onde já pode caçar: *${p}r lugares*`,
          );
        }

        if (result.outcome === "NO_ENERGY") {
          throw new WarningError(
            `😮‍💨 Seu pet está *sem energia* pra caçar (⚡ ${fmt(result.energy)}/${fmt(result.maxEnergy)}).\nDescanse (a energia volta sozinha, *${formatWait(result.regenMs)}*) ou use *${p}r usar energia*.`,
          );
        }
        if (result.outcome === "TOO_WEAK") {
          throw new WarningError(
            `🤕 Você está fraco demais pra caçar (❤️ ${fmt(result.hp)}/${fmt(result.maxHp)}).\nUse *${p}r usar pocao* ou espere *${formatWait(result.regenMs)}*.`,
          );
        }

        const m = `${result.boss ? "👑 o chefe " : ""}${result.monster.emoji} *${result.monster.name}* (Nv${result.monster.level})`;
        const where = `${result.zone.emoji} _${result.zone.name}_ — ${at(playerId)} ${pick(result.zone.intro)}...`;
        const bossAlert = result.boss ? `\n🚨 *O CHEFE DA ÁREA APARECEU!* 🚨` : "";
        if (result.outcome === "DEFEAT") {
          if (result.died) {
            return sendReply(
              `${where}${bossAlert}\n☠️ *SEU PET MORREU!* ${m} foi forte demais e derrubou seu herói de vez.\n💀 Pra voltar à luta: *${p}r usar reviver* 💗 (poção cara) ou espere *${formatWait(result.reviveMs)}* pra ele ressuscitar sozinho.\n💡 Gold intacto. Equipamento melhor evita tragédias: *${p}r loja*`,
              [playerId],
            );
          }
          return sendReply(
            `${where}${bossAlert}\n💀 *DERROTA!* Enfrentou ${m} e ${pick(FAIL_HUNT)}\n❤️ ${fmt(result.hp)}/${fmt(result.maxHp)} · Gold intacto. Descanse ou use *${p}r usar pocao*\n💡 Equipamento melhor ajuda: *${p}r loja*${petAlert(result, p)}`,
            [playerId],
          );
        }
        if (result.outcome === "ESCAPED") {
          return sendReply(
            `${where}${bossAlert}\n💨 ${m} aguentou o tranco e *fugiu*!\n❤️ ${fmt(result.hp)}/${fmt(result.maxHp)} · Sem recompensa desta vez.\n💡 Mais ATK resolve: *${p}r loja armas*`,
            [playerId],
          );
        }

        const lines = [
          `${where}${bossAlert}`,
          `${result.boss ? "👑 *CHEFE DERROTADO!*" : "🐗 *VITÓRIA!*"} Derrotou ${m}${result.crits ? " com golpe crítico 💥" : ""}`,
          `🪙 +${fmt(result.gold)} gold · ✨ +${fmt(result.xp)} XP · ❤️ ${fmt(result.hp)}/${fmt(result.maxHp)} · ⚡ ${fmt(result.energy)}/${fmt(result.maxEnergy)}`,
        ];
        if (result.chest) lines.push(`🎁 Achou um baú: *${result.chest.emoji} ${result.chest.name}*!`);
        if (result.tired) lines.push(`😮‍💨 Já passou de ${HUNTS_FULL_PER_DAY} caçadas hoje: recompensa reduzida.`);
        else if (result.capped) lines.push(`📅 Bateu o teto de ${fmt(PVE_GOLD_CAP)} gold do dia em PvE. Agora só XP.`);

        if (result.levelsUp || result.boss) await sendHeroSticker(playerId, "vitoria");
        return sendReply(
          lines.join("\n") + levelUpLine(result.levelsUp, result.level, result.unlocked, p) + petAlert(result, p),
          [playerId],
        );
      }

      // ── trabalhar ──
      case "trabalhar": {
        const result = work(remoteJid, playerId, now, words.slice(1).join(" "));
        if (result.outcome === "NOT_ELIGIBLE") return sendReply(requirementsText(result), [playerId]);
        if (result.outcome === "DEAD") {
          throw new WarningError(
            `💀 Seu pet está *morto* e não pode trabalhar!\nReviva com *${p}r usar reviver* 💗 ou espere *${formatWait(result.reviveMs)}* pra ele voltar sozinho.`,
          );
        }
        if (result.outcome === "UNKNOWN_PLACE") {
          throw new WarningError(`🗺️ Não achei o lugar *${result.text}*. Veja o mapa em *${p}r lugares*`);
        }
        if (result.outcome === "PLACE_LOCKED") {
          throw new WarningError(
            `🔒 *${result.place.emoji} ${result.place.name}* libera no *Nv${result.place.min}* (você é Nv${result.level}).\nVeja onde já pode trabalhar: *${p}r lugares*`,
          );
        }
        if (result.outcome === "NO_ENERGY") {
          throw new WarningError(
            `😮‍💨 Seu pet está *sem energia* pra trabalhar (⚡ ${fmt(result.energy)}/${fmt(result.maxEnergy)}).\nDescanse (volta sozinha, *${formatWait(result.regenMs)}*) ou use *${p}r usar energia*.`,
          );
        }
        if (result.outcome === "TOO_WEAK") {
          throw new WarningError(
            `🤕 Você está nocauteado (❤️ ${fmt(result.hp)}/${fmt(result.maxHp)}) e não consegue trabalhar.\nUse *${p}r usar pocao* ou descanse *${formatWait(result.regenMs)}*.`,
          );
        }
        const lines = [
          `${result.place.emoji} _${result.place.name}_ — ${at(playerId)} ${result.job}`,
          `🪙 +${fmt(result.gold)} gold · ✨ +${fmt(result.xp)} XP · ⚡ ${fmt(result.energy)}/${fmt(result.maxEnergy)} · Saldo: ${fmt(result.total)}`,
        ];
        if (result.found) lines.push(`🎁 Achou no expediente: *${result.found.emoji} ${result.found.name}*!`);
        if (result.capped) lines.push(`📅 Teto de ${fmt(PVE_GOLD_CAP)} gold do dia em PvE atingido.`);
        if (result.levelsUp) await sendHeroSticker(playerId, "vitoria");
        return sendReply(
          lines.join("\n") + levelUpLine(result.levelsUp, result.level, result.unlocked, p) + petAlert(result, p),
          [playerId],
        );
      }

      // ── mapa ──
      case "lugares": {
        const own = loadHero(remoteJid, playerId, now);
        return sendReply(placesText(own?.level || 1, p));
      }

      // ── atacar ──
      case "atacar": {
        const targetId = await getTargetPlayerId(socket, webMessage, words[1]);
        if (!targetId) {
          throw new WarningError(`⚔️ Marque quem você quer desafiar! Ex.: *${p}r atacar @fulano* (ou responda a mensagem da pessoa).`);
        }

        const result = attack(remoteJid, playerId, targetId, now);
        if (result.outcome === "NOT_ELIGIBLE") return sendReply(requirementsText(result), [playerId]);
        const t = at(targetId);

        switch (result.outcome) {
          case "DEAD":
            throw new WarningError(
              `💀 Seu pet está *morto* e não pode duelar!\nReviva com *${p}r usar reviver* 💗 ou espere *${formatWait(result.reviveMs)}* pra ele voltar sozinho.`,
            );
          case "SELF":
            throw new WarningError("🤨 Você não pode duelar consigo mesmo!");
          case "TARGET_NOT_PLAYING":
            throw new WarningError(`${t} ainda não joga RPG. Chama pra *${p}r entrar*! 🐗`);
          case "COOLDOWN":
            throw new WarningError(`⏳ Recuperando o fôlego! Próximo duelo em *${formatWait(result.waitMs)}*.`);
          case "TOO_WEAK":
            throw new WarningError(`🤕 Você está fraco demais pra duelar (❤️ ${fmt(result.hp)}/${fmt(result.maxHp)}). Use *${p}r usar pocao* ou espere *${formatWait(result.regenMs)}*.`);
          case "TARGET_NOVICE":
            throw new WarningError(`🐣 ${t} é novato (Nv${result.level}) e está protegido até o Nv${NOVICE_MAX_LEVEL + 1}.`);
          case "LEVEL_GAP":
            throw new WarningError(`⚖️ Diferença de nível grande demais (você Nv${result.myLevel}, ${t} Nv${result.targetLevel}). Máximo: ${PVP_MAX_LEVEL_GAP}.`);
          case "TARGET_PROTECTED":
            throw new WarningError(`🛡️ ${t} já perdeu demais hoje e está imune a duelos por *${formatWait(result.waitMs)}*.`);
          case "TARGET_SHIELDED":
            throw new WarningError(`🛡️ ${t} está com escudo ativo. Duelo bloqueado!`);
          case "TARGET_KO":
            throw new WarningError(`😵 ${t} está nocauteado. Deixa ele se recuperar!`);
          case "TARGET_LIMIT":
            throw new WarningError(`🔁 Você já duelou ${PVP_MAX_PER_TARGET}x com ${t} nas últimas 24h. Libera em *${formatWait(result.waitMs)}*.`);
          default:
            break;
        }

        const winner = at(result.winnerId);
        const loser = at(result.loserId);
        const crit = result.crits ? " 💥 com crítico" : "";
        const lines = [
          result.outcome === "WIN"
            ? `⚔️ *DUELO!* ${at(playerId)} desafiou ${t} e *VENCEU*${crit}! 🏆`
            : `⚔️ *DUELO!* ${at(playerId)} desafiou ${t} e *PERDEU*! 😵 O feitiço virou contra o feiticeiro`,
          `🪙 ${winner} levou *${fmt(result.stolen)} gold* de ${loser} · ✨ +${result.xp} XP`,
          `❤️ ${at(playerId)} ${fmt(result.attackerHp)}/${fmt(result.attackerMaxHp)} · ${t} ${fmt(result.targetHp)}/${fmt(result.targetMaxHp)}`,
        ];
        if (result.loserProtected) lines.push(`🛡️ ${loser} bateu o teto de perdas do dia: imune por ${formatWait(LOSS_PROTECTION)}.`);

        await sendHeroSticker(result.winnerId, result.levelsUp ? "vitoria" : "ataque");
        return sendReply(
          lines.join("\n") + (result.levelsUp ? `\n🎉 ${winner} *subiu para Nv.${result.winnerLevel}*!` : ""),
          [playerId, targetId],
        );
      }

      // ── raid de chefe (co-op até 2) ──
      case "boss": {
        const second = (words[1] || "").toLowerCase();

        // /r boss entrar — aceitar um convite aberto pra você.
        if (["entrar", "aceitar", "aceito", "bora", "vou", "join", "aceita", "topo"].includes(second)) {
          const result = joinRaid(remoteJid, playerId, now);
          switch (result.outcome) {
            case "NO_RAID":
              throw new WarningError(`🐉 Não há nenhuma raid de chefe aberta agora. Abra uma com *${p}r boss <área> @aliado*`);
            case "CANT_JOIN_OWN":
              throw new WarningError("🤨 Você abriu essa raid! Espere o aliado que você convidou aceitar.");
            case "NOT_INVITED":
              throw new WarningError(`✋ Essa raid foi aberta para outra pessoa. Peça pra ${at(result.hostId)} te convidar, ou abra a sua: *${p}r boss <área> @amigo*`);
            case "HOST_DONE":
              throw new WarningError(`⌛ Essa raid caiu: ${at(result.hostId)} ficou sem raids (as ${RAID_SELF_PER_DAY} grátis e os passes). Abra a sua: *${p}r boss <área> @amigo*`);
            case "NOT_ELIGIBLE":
              return sendReply(requirementsText(result), [playerId]);
            case "DEAD":
              throw new WarningError(`💀 Seu pet está *morto* e não pode entrar na raid! Reviva com *${p}r usar reviver* 💗 ou espere *${formatWait(result.reviveMs)}*.`);
            case "NO_ENERGY":
              throw new WarningError(`😮‍💨 Sem energia pra raid (⚡ ${fmt(result.energy)}/${fmt(result.maxEnergy)}). Precisa de ${RAID_ENERGY_COST}. Descanse ou *${p}r usar energia*.`);
            case "TOO_WEAK":
              throw new WarningError(`🤕 Fraco demais pra raid (❤️ ${fmt(result.hp)}/${fmt(result.maxHp)}). Use *${p}r usar pocao* ou espere *${formatWait(result.regenMs)}*.`);
            default:
              for (const h of result.heroes) {
                if (h.levelsUp || result.outcome === "VICTORY") await sendHeroSticker(h.id, result.outcome === "VICTORY" ? "vitoria" : "ataque");
              }
              return sendReply(raidResultText(result, p), result.heroes.map((h) => h.id));
          }
        }

        // /r boss [área] [@fulano] — abrir convite ou lutar solo.
        const mentionWord = words.slice(1).find((w) => w.startsWith("@"));
        const target = await getTargetPlayerId(socket, webMessage, mentionWord);
        const invitedId = target && target !== playerId ? target : null;
        const zoneText = words.slice(1).filter((w) => !w.startsWith("@")).join(" ");

        const result = startRaid(remoteJid, playerId, now, zoneText, invitedId);
        switch (result.outcome) {
          case "NOT_ELIGIBLE":
            return sendReply(requirementsText(result), [playerId]);
          case "RAID_LIMIT":
            throw new WarningError(`🛑 Você já usou suas *${result.max} raids grátis* de hoje (sozinho ou abrindo convite) e está *sem passes*!\n🎟️ Compre mais ataques de chefe: *${p}r comprar passe* (${fmt(RAID_PASS_PRICE)} gold cada, pode comprar vários: *${p}r comprar passe 3*).\n🤝 Ou entre em raids pra onde *te convidarem* (não gasta nada). As grátis resetam à meia-noite 🌙.`);
          case "DEAD":
            throw new WarningError(`💀 Seu pet está *morto* e não pode encarar o chefe! Reviva com *${p}r usar reviver* 💗 ou espere *${formatWait(result.reviveMs)}*.`);
          case "UNKNOWN_ZONE":
            throw new WarningError(`🗺️ Não achei a área *${result.text}*. Veja o mapa em *${p}r lugares*`);
          case "ZONE_LOCKED":
            throw new WarningError(`🔒 *${result.zone.emoji} ${result.zone.name}* libera no *Nv${result.zone.min}* (você é Nv${result.level}).\nVeja onde já pode caçar: *${p}r lugares*`);
          case "NO_ENERGY":
            throw new WarningError(`😮‍💨 Sem energia pra raid (⚡ ${fmt(result.energy)}/${fmt(result.maxEnergy)}). Precisa de ${RAID_ENERGY_COST}. Descanse ou *${p}r usar energia*.`);
          case "TOO_WEAK":
            throw new WarningError(`🤕 Fraco demais pra raid (❤️ ${fmt(result.hp)}/${fmt(result.maxHp)}). Use *${p}r usar pocao* ou espere *${formatWait(result.regenMs)}*.`);
          case "OPENED": {
            const boss = result.boss;
            return sendReply(
              `🐉 *RAID DE CHEFE!* ${at(playerId)} vai encarar o chefe 👑 ${boss.emoji} *${boss.name}* (Nv${boss.level}) em *${result.zone.emoji} ${result.zone.name}*!\n🤝 Convidou ${at(result.invitedId)} — aceite com *${p}r boss entrar* em até *${formatWait(result.expiresMs)}*.\n⚠️ O chefe de raid é MUITO forte: só juntos (máx. 2) dá conta fácil.\n💪 Dica: antes da luta usem 🩸 *${p}r usar berserk* e 📕 *${p}r usar pergaminhoepico* (XP em dobro)!`,
              [playerId, result.invitedId],
            );
          }
          default: {
            // Resultado solo (VICTORY/DEFEAT) na hora.
            if (result.outcome === "VICTORY") {
              for (const h of result.heroes) await sendHeroSticker(h.id, "vitoria");
            }
            return sendReply(raidResultText(result, p), result.heroes.map((h) => h.id));
          }
        }
      }

      // ── loja ──
      case "loja": {
        const hero = loadHero(remoteJid, playerId, now);
        return sendReply(shopText((words[1] || "").toLowerCase(), hero, p));
      }

      case "comprar": {
        const rest = words.slice(1);
        if (!rest.length) throw new WarningError(`🛒 O que você quer comprar? Ex.: *${p}r comprar adaga* · Veja a *${p}r loja*`);
        let qty = 1;
        if (rest.length > 1 && /^\d+$/.test(rest[rest.length - 1])) qty = Number(rest.pop());

        const result = buy(remoteJid, playerId, rest.join(" "), qty, now);
        switch (result.outcome) {
          case "UNKNOWN":
            throw new WarningError(`🤔 Não achei *${rest.join(" ")}* na loja. Veja os nomes em *${p}r loja*`);
          case "NOT_FOR_SALE":
            throw new WarningError(`🎣 ${result.item.emoji} *${result.item.name}* não se compra: só se pesca no *${p}peixe*! Veja *${p}r ajuda pesca*`);
          case "NOT_ELIGIBLE":
            return sendReply(requirementsText(result), [playerId]);
          case "ALREADY_OWNED":
            throw new WarningError(`✅ Você já tem ${result.item.emoji} *${result.item.name}*. Para usar: *${p}r equipar ${result.item.id}*`);
          case "LOW_LEVEL":
            throw new WarningError(`🔒 ${result.item.emoji} *${result.item.name}* exige Nv${result.item.level} (você é Nv${result.level}). Cace mais! 🐗`);
          case "NO_GOLD":
            throw new WarningError(`💸 Falta gold! Custa *${fmt(result.price)}* e você tem *${fmt(result.have)}*.\n💡 Ganhe com *${p}r cacar* e *${p}r trabalhar*`);
          default: {
            const what =
              result.kind === "item" || result.kind === "passe"
                ? `${result.qty}× ${result.item.emoji} *${result.item.name}*`
                : `${result.item.emoji} *${result.item.name}* (já equipada)`;
            const next =
              result.kind === "passe"
                ? `\n🎟️ Agora você tem *${result.passes} passe(s)* — cada um vale 1 ataque de chefe além dos ${RAID_SELF_PER_DAY} grátis do dia. Encare com *${p}r boss <área>*`
                : result.kind === "item"
                  ? `\n💡 Use com *${p}r usar ${result.item.id}*`
                  : result.kind === "vara"
                    ? `\n🎣 Agora pesque com *${p}peixe* e veja o que vem! Chances: *${p}r ajuda pesca*`
                    : "";
            return sendReply(`🛍️ ${at(playerId)} comprou ${what} por *${fmt(result.price)} gold*.\n🪙 Saldo: ${fmt(result.total)}${next}`, [playerId]);
          }
        }
      }

      case "equipar": {
        const name = words.slice(1).join(" ");
        if (!name) throw new WarningError(`🔁 Ex.: *${p}r equipar adaga* · Veja o que você tem em *${p}r mochila*`);
        const result = equip(remoteJid, playerId, name, now);
        if (result.outcome === "UNKNOWN") throw new WarningError(`🤔 *${name}* não é arma, armadura nem vara. Veja *${p}r mochila*`);
        if (result.outcome === "NOT_ELIGIBLE") return sendReply(requirementsText(result), [playerId]);
        if (result.outcome === "NOT_OWNED") throw new WarningError(`🛒 Você ainda não tem ${result.item.emoji} *${result.item.name}*. Compre: *${p}r comprar ${result.item.id}*`);
        return sendReply(`🔁 Equipado: ${result.item.emoji} *${result.item.name}*`);
      }

      case "usar": {
        const rest = words.slice(1);
        if (!rest.length) throw new WarningError(`🧪 Ex.: *${p}r usar pocao* · *${p}r usar cura 3* · Veja seus itens em *${p}r mochila*`);
        let qty = 1;
        if (rest.length > 1 && /^\d+$/.test(rest[rest.length - 1])) qty = Number(rest.pop());
        const name = rest.join(" ");
        const result = useItem(remoteJid, playerId, name, qty, now);
        if (result.outcome === "TREASURE") throw new WarningError(`💎 ${result.item.emoji} *${result.item.name}* é tesouro: venda com *${p}r vender ${result.item.id}*`);
        if (result.outcome === "UNKNOWN") throw new WarningError(`🤔 *${name}* não é um item usável. Itens: pocao, pocaomaior, energia, reviver, elixir, berserk, pergaminho, pergaminhoepico`);
        if (result.outcome === "NOT_ELIGIBLE") return sendReply(requirementsText(result), [playerId]);
        if (result.outcome === "NONE") throw new WarningError(`🎒 Você não tem ${result.item.emoji} *${result.item.name}*. Compre: *${p}r comprar ${result.item.id}*`);
        if (result.outcome === "NOT_DEAD") throw new WarningError(`💗 Seu pet está *vivo*! Guarde a *${result.item.name}* para uma emergência de verdade.`);
        if (result.outcome === "DEAD_USE") throw new WarningError(`💀 Seu pet está *morto* — ${result.item.emoji} *${result.item.name}* não funciona nele. Use *${p}r usar reviver* 💗 pra ressuscitar primeiro.`);
        if (result.outcome === "FULL_HP") throw new WarningError("💚 Seu HP já está cheio! Guarde a poção para depois.");
        if (result.outcome === "FULL_ENERGY") throw new WarningError("🔋 Sua energia já está cheia! Guarde a poção para depois.");
        const effect = result.item.revive
          ? `💗 *Ressuscitado!* ❤️ HP: ${fmt(result.hp)}/${fmt(result.maxHp)}`
          : result.item.healPct || result.item.heal
            ? `❤️ HP: ${fmt(result.hp)}/${fmt(result.maxHp)}`
            : result.item.energyPct
              ? `⚡ Energia: ${fmt(result.energy)}/${fmt(result.maxEnergy)}`
              : `⏳ Ativo por ${formatWait(result.buffUntil - now)}`;
        const times = result.used > 1 ? ` ×${result.used}` : "";
        const enough = result.enough
          ? `\n✅ Só precisou de *${result.used}* — guardei o resto pra não desperdiçar.`
          : "";
        return sendReply(`${result.item.emoji} ${at(playerId)} usou *${result.item.name}*${times}! ${effect}${enough}\n🎒 Restam: ${result.left}`, [playerId]);
      }

      case "vender": {
        const rest = words.slice(1);
        if (!rest.length) throw new WarningError(`💰 Ex.: *${p}r vender perola* · *${p}r vender tudo* · Veja seus tesouros em *${p}r mochila*`);
        let qty = 1;
        if (rest.length > 1 && /^\d+$/.test(rest[rest.length - 1])) qty = Number(rest.pop());

        const result = sell(remoteJid, playerId, rest.join(" "), qty, now);
        switch (result.outcome) {
          case "NOT_ELIGIBLE":
            return sendReply(requirementsText(result), [playerId]);
          case "NOTHING":
            throw new WarningError(`🎒 Você não tem tesouros para vender. Pesque com *${p}peixe*! 🎣`);
          case "UNKNOWN":
            throw new WarningError(`🤔 Não conheço *${rest.join(" ")}*. Veja seus tesouros em *${p}r mochila*`);
          case "NOT_SELLABLE":
            throw new WarningError(`🚫 A loja só compra *tesouros da pesca*. ${result.item.emoji} *${result.item.name}* não se vende.`);
          case "NONE":
            throw new WarningError(`🎒 Você não tem ${result.item.emoji} *${result.item.name}*.`);
          default: {
            const list = result.sold.map(({ item, qty: n }) => `${n}× ${item.emoji} ${item.name}`).join(", ");
            return sendReply(`💰 ${at(playerId)} vendeu ${list} por *${fmt(result.gold)} gold*!\n🪙 Saldo: ${fmt(result.total)}`, [playerId]);
          }
        }
      }

      case "mochila": {
        const { hero, blocked } = getOrCreateHero(remoteJid, playerId, now);
        if (!hero) return sendReply(requirementsText(blocked), [playerId]);
        return sendReply(backpackText(hero, playerId, p), [playerId]);
      }

      case "rank": {
        const ranking = getRanking(remoteJid, now);
        if (!ranking.length) return sendReply(`🏆 Ninguém joga RPG ainda! Seja o primeiro: *${p}r cacar* 🐗`);

        // Pódio visual: top 3 em carrossel, com a figurinha do herói em cada card.
        const top3 = ranking.slice(0, 3);
        let podiumSent = false;
        try {
          const cards = [];
          for (let i = 0; i < top3.length; i++) {
            const { hero, power } = top3[i];
            const stats = statsOf(hero, now);
            if (!stats.pet.pet) throw new Error("herói sem arte");

            const account = getAccount(remoteJid, hero.jogador, now);
            const image = await sharp(
              Buffer.from(
                buildHeroSvg({
                  pet: stats.pet.pet,
                  weapon: hero.weapon,
                  armor: hero.armor,
                  shield: account.shielded,
                  divine: account.divineShielded,
                  champion: i === 0,
                  pose: i === 0 ? "vitoria" : "normal",
                  heroLevel: hero.level,
                }),
              ),
            )
              .resize(512, 512)
              .png()
              .toBuffer();

            cards.push({
              title: `${MEDALS[i]} ${stats.pet.pet.nome} · Nv.${hero.level}`,
              image,
              caption: `👤 @${onlyNumbers(hero.jogador)}\n💪 Poder *${fmt(power)}* · 🏆 ${hero.pvp.vitorias}V`,
              mentions: [hero.jogador],
              buttons: [
                {
                  name: "quick_reply",
                  buttonParamsJson: JSON.stringify({ display_text: "⚔️ Meu RPG", id: `${p}r` }),
                },
              ],
            });
          }

          await socket.sendMessage(
            remoteJid,
            {
              text: "🏆 *PÓDIO DO RPG* 🏆",
              footer: "💪 Poder = Nível×100 + ATK + DEF",
              cards,
              mentions: top3.map(({ hero }) => hero.jogador),
              viewOnce: true,
            },
            { quoted: JSON.parse(JSON.stringify(webMessage)) },
          );
          podiumSent = true;
        } catch (error) {
          console.error("[rpg] carrossel do rank falhou:", error?.message || error);
        }

        // Carrossel não saiu (arte falhou/WhatsApp recusou): manda o rank em texto.
        if (!podiumSent) {
          const lines = ranking
            .slice(0, 10)
            .map(
              ({ hero, power }, index) =>
                `${MEDALS[index] || `*${index + 1}.*`} ${at(hero.jogador)} · Nv.${hero.level} · 💪 ${fmt(power)} · 🏆 ${hero.pvp.vitorias}V`,
            );
          return sendReply(
            `🏆 *RANKING DO RPG* 🏆\n${DIV}\n${lines.join("\n")}\n${DIV}\n💪 _Poder = Nível×100 + ATK + DEF_`,
            ranking.slice(0, 10).map(({ hero }) => hero.jogador),
          );
        }

        // Pódio saiu: completa com o 4º em diante, pra não perder o resto do rank.
        if (ranking.length > 3) {
          const rest = ranking
            .slice(3, 10)
            .map(
              ({ hero, power }, index) =>
                `*${index + 4}.* ${at(hero.jogador)} · Nv.${hero.level} · 💪 ${fmt(power)} · 🏆 ${hero.pvp.vitorias}V`,
            );
          return sendReply(`📋 *Resto do rank:*\n${rest.join("\n")}`, ranking.slice(3, 10).map(({ hero }) => hero.jogador));
        }

        return;
      }

      default:
        return sendReply(helpMain(p));
    }
  },
};

