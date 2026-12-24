# RPG do grupo (/rpg ou /r) — o que está implementado

Versão viável do "Documento de Requisitos: RPG Interativo para Bot do WhatsApp", adaptada ao bot_marc.
O documento original continua como visão de produto; **este arquivo descreve o que existe no código**.

## Arquivos

| Arquivo | Papel |
|---|---|
| `src/services/rpg.js` | Motor: ficha, combate, loja, limites, pesca de tesouros, gravação em JSON |
| `src/services/rpg-art.js` | Figurinhas do herói (SVG em camadas sobre o pet + sharp → WebP 512×512, com cache) |
| `src/commands/member/funny/rpg.js` | Comando `/rpg` / `/r` com todos os subcomandos e as ajudas |
| `src/commands/member/funny/peixe.js` | `/peixe` agora pode trazer um tesouro para quem joga RPG |
| `src/services/pet-art.js` | `buildPetSvg` aceita camadas extras (`background`, `behind`, `front`, `overlay`, `tagText`) |
| `src/utils/database.js` | `activateRpgGroup`, `deactivateRpgGroup`, `isActiveRpgGroup` (`database/rpg-groups.json`) |
| `src/test/rpg.test.js` | Testes do motor, da pesca e das figurinhas |

## Decisões em relação ao documento original

- **JavaScript + JSON**, sem banco SQL. Ficha em `database/rpg/<grupo>/<jogador>.json`, gravação atômica (tmp + rename).
- **Gold por grupo**, sempre via `services/gold.js` (o RPG nunca escreve `gold.json`).
- Cada operação é síncrona (lê, valida, grava sem `await` no meio): não há mistura de operações no Node.
- **Tudo dentro de `/r`**: nada de comandos soltos que possam colidir com outros.
- **Não duplica** o que já existe: proteção contra duelo é o `/escudo`/`/escudodivino`; diária é o `/diario`; ranking de gold é o `/rankgold`.
- **O pet do `/pet` é o mascote de combate**: +2 ATK e +1 DEF por nível, sempre pelo nível atual dele; metade se estiver com fome, cansado (energia baixa e acordado), sujo ou triste. Dormir pelo `/pet dormir` não corta o bônus.
- **Valores calibrados para a economia real** (presente diário 20–120, escudo 200, teto de roubo 500).
- **RPG desligado por padrão**; admin liga com `/r ligar`. Desligar não apaga nada.

## Requisitos para entrar

- Ter **pet adotado** no `/pet` do grupo.
- Ter **pelo menos 300 gold** (`JOIN_MIN_GOLD`). O gold **não é cobrado**.
- Vale só para criar a ficha: quem já joga continua jogando.

## Comandos (`/r <subcomando>`)

| Comando | Atalho | O que faz |
|---|---|---|
| `/r` · `/r entrar` · `/r @fulano` | | ficha (cria se cumprir os requisitos) / espiar |
| `/r cacar [área]` | `c` | caça na área escolhida (nome ou número); sem área, a última usada (5 min) |
| `/r trabalhar [lugar]` | `t` | renda garantida no lugar escolhido (30 min) |
| `/r lugares` | | mapa: áreas de caça e lugares de trabalho, com o que já liberou |
| `/r atacar @fulano` | `a` | duelo PvP (10 min) |
| `/r loja [armas/armaduras/itens/varas]` | `l` | loja |
| `/r comprar <item> [qtd]` | | compra (equipamento e vara já equipam) |
| `/r equipar <item>` | | troca entre o que você já tem |
| `/r usar <item>` | `u` | poção, elixir, pergaminho |
| `/r mochila` | `m` | equipamentos, itens e tesouros |
| `/r vender <tesouro> [qtd]` · `/r vender tudo` | `v` | vende tesouros da pesca |
| `/r rank` | | top 10 por poder (Nível×100 + ATK + DEF) |
| `/r ajuda [lugares/combate/loja/pet/pesca/entrar/limites/admin]` | | ajuda geral e sub-ajudas |
| `/r ligar` · `/r desligar` | | (admin do grupo ou dono do bot) |

## Regras principais

- HP: `100 + 15×nível` (+ armadura); regenera 20% do máximo a cada 30 min (2× enquanto o pet dorme no `/pet`, o "sono reparador"); abaixo de 10% não luta.
- XP para subir: `100 × nível^1,5`; subir de nível enche o HP. Nível máximo 50.
- Golpe: `ATK×(0,85–1,15) − DEF×(0,85–1,15)×0,6`, mínimo 1. Arco: crítico 5% (×1,5). Cajado: 10% do ATK como dano mágico. Lâmina: ignora 10% da DEF. Armadura de Dragão: −25% no crítico recebido.
- Caçada: até 8 rodadas contra um monstro **da área** (nível fixo do monstro, não do herói); vitória dá `min(40, 5–12 + nível do monstro)` gold e `(15 + 4×nível do monstro) × multiplicador da área` XP; 5% de baú (consumível). Derrota só tira HP.
- Chefe da área: 7% de chance; vida ×1,5; 3× XP, 2× gold e baú garantido.
- Trabalho: `(3×nível + 5–15) × multiplicador do lugar` gold e o XP fixo do lugar; 6% de achar um item.

### Áreas de caça

| # | Área | Libera | Monstros (Nv) | XP | Chefe (Nv) |
|---|---|---|---|---|---|
| 1 | 🌲 Floresta dos Sussurros | 1 | Rato 1, Slime 1, Javali 2 | 1× | Rei Cogumelo 4 |
| 2 | 🕳️ Caverna Escura | 3 | Morcego 3, Goblin 4, Aranha 5 | 1,2× | Chefe Goblin 7 |
| 3 | 🚫 Caverna Proibida | 6 | Lobo 6, Kobold 7, Orc 8 | 1,4× | Lobisomem Alfa 10 |
| 4 | 🐸 Pântano Venenoso | 9 | Sapo 9, Bruxa 10, Hidra 12 | 1,6× | Crocodilo Ancestral 14 |
| 5 | 🌑 Vale das Sombras | 12 | Esqueleto 12, Espectro 14, Cavaleiro Sem Cabeça 16 | 1,8× | Conde Vampiro 18 |
| 6 | 🏜️ Deserto dos Reis Mortos | 16 | Escorpião 16, Múmia 18, Serpente 20 | 2× | Faraó Amaldiçoado 22 |
| 7 | 🌋 Montanha de Fogo | 20 | Salamandra 20, Golem de Magma 22, Troll 24 | 2,3× | Fênix Sombria 27 |
| 8 | ❄️ Tundra Congelada | 25 | Lobo de Gelo 25, Yeti 27, Gigante 29 | 2,6× | Rainha do Gelo 32 |
| 9 | 🐉 Caverna Escura do Dragão | 30 | Wyvern 30, Dragão Jovem 33, Dragão Ancião 36 | 3× | Dragão Negro Primordial 40 |
| 10 | 🏰 Cidadela do Rei Demônio | 38 | Demônio 38, Lich 42, Arquidemônio 45 | 3,5× | Rei Demônio 50 |

### Lugares de trabalho

| # | Lugar | Libera | XP | Gold |
|---|---|---|---|---|
| 1 | ⛏️ Mina de Cobre | 1 | 10 | 1× |
| 2 | 🌾 Lavoura do Vilarejo | 4 | 20 | 1,05× |
| 3 | ⚓ Porto dos Pescadores | 8 | 35 | 1,1× |
| 4 | ⚒️ Forja dos Anões | 12 | 55 | 1,15× |
| 5 | 📚 Biblioteca Arcana | 17 | 80 | 1,2× |
| 6 | 👑 Castelo do Rei | 23 | 110 | 1,3× |
| 7 | 🔮 Conselho dos Magos | 30 | 150 | 1,4× |
| 8 | 🌌 Torre Celestial | 40 | 200 | 1,5× |
- **Teto PvE: 300 gold/dia** (caçar + trabalhar). Depois de 30 caçadas, recompensa a 20%.
- Duelo: até 6 rodadas; vencedor leva `min(3% do gold do perdedor, 150)` + 30 XP; quem ataca e perde paga ao atacado.
- Proteções: novato (Nv1–3) imune até o Nv4 ou até atacar; diferença máxima de 5 níveis; 3 duelos por alvo em 24h; ninguém perde mais de 25% do gold por dia em duelos (depois: 12 h imune); escudo do `/escudo` bloqueia duelo.

## Loja

| Arma | Nv | Preço | ATK | | Armadura | Nv | Preço | DEF |
|---|---|---|---|---|---|---|---|---|
| Adaga de Cobre | 1 | 150 | 8 | | Couro | 1 | 120 | 6 |
| Espada de Ferro | 5 | 600 | 22 | | Cota de Malha | 5 | 550 | 18 |
| Arco Recurvo | 10 | 1.500 | 48 | | Placas de Aço | 10 | 1.400 | 40 (+50 HP) |
| Cajado Elemental | 15 | 3.500 | 75 | | Manto do Vazio | 15 | 3.200 | 65 (+100 HP) |
| Lâmina de Dragão | 25 | 8.000 | 140 | | Armadura de Dragão | 25 | 7.500 | 120 |

Itens: Poção Menor 40 (+50 HP) · Poção Maior 150 (+250 HP) · Elixir de Fúria 250 (+20% ATK, 30 min) · Pergaminho 400 (+50% XP, 1 h).

## Pesca de tesouros (`/peixe`)

Só para quem tem ficha, em grupo com o RPG ligado, quando a pescaria pega alguma coisa.

| Vara | Nv | Preço | Chance de tesouro | Sorte (multiplica raro/épico/lendário) |
|---|---|---|---|---|
| (sem vara) | – | – | 3% | 1 |
| Bambu | 1 | 200 | 6% | 1,3 |
| Carbono | 5 | 800 | 9% | 1,8 |
| Mítica | 12 | 3.000 | 12% | 2,5 |
| Lendária | 20 | 7.000 | 15% | 3,5 |

Pesos base das raridades: comum 60 · incomum 25 · raro 10 · épico 4 · lendário 1.

| Raridade | Tesouros (venda) | Itens usáveis |
|---|---|---|
| Comum | Concha 8 · Escama Prateada 10 · Garrafa 6 | |
| Incomum | Pérola 30 · Âncora 35 | Poção Menor |
| Raro | Bússola 90 | Poção Maior, Elixir |
| Épico | Coroa Afundada 250 · Tridente 300 | Pergaminho |
| Lendário | Escama de Leviatã 800 · Baú do Kraken 1.000 | |

## Figurinhas

Camadas em SVG sobre o desenho do pet: arma, armadura, vara não aparece; escudo quando `/escudo` ativo; aura dourada com escudo divino; troféu para o 1º do rank; poses `normal`, `ataque` (efeito de golpe, fogo com a Lâmina) e `vitoria` ("LEVEL UP!").
Cache em `database/rpg/_cache/<hash>.webp` (hash da combinação visual), limpa arquivos com mais de 30 dias.
Quando sai: ficha (máx. 1 a cada 10 min por jogador), subida de nível e vitória em duelo.

## Próximas fases (não implementadas)

- Fase 2: `/r masmorra` (3 andares, 4 h), espécies de combate novas desenhadas em SVG, `/r pet duelo`, missões semanais.
- Fase 3: clãs, guerra de clãs, chefe mundial, temporadas (agendamentos gravados em JSON para sobreviver a reinício).
