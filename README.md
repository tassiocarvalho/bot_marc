<div align="center">

<img src="./assets/images/bot_marc.png" alt="bot_marc" width="220" />

# 🤖 bot_marc

**O bot de WhatsApp que deixa o grupo mais divertido, organizado e seguro, e que se paga sozinho.**

Figurinhas (até **com som** 🔊), jogos, downloads, moderação completa e um
**sistema de mensalidade por Pix 100% automático**: o bot cobra, confere o
pagamento e se libera sozinho.

![Node.js](https://img.shields.io/badge/Node.js-22.8%2B-339933?logo=nodedotjs&logoColor=white)
![Baileys](https://img.shields.io/badge/Baileys-7.0-25D366?logo=whatsapp&logoColor=white)
![Pix](https://img.shields.io/badge/Pix-Mercado%20Pago-00B1EA?logo=mercadopago&logoColor=white)
![AWS](https://img.shields.io/badge/roda%20em-AWS%20EC2-FF9900?logo=amazonaws&logoColor=white)
![Licença](https://img.shields.io/badge/licen%C3%A7a-GPL--3.0-blue)

</div>

> 📸 Todos os prints abaixo são reais, tirados de um grupo de teste. Os números de telefone e os dados do Pix foram censurados.

---

## ✨ Destaques

| | |
|---|---|
| 🎨 **Figurinhas** | Foto, vídeo ou GIF vira figurinha na hora. Com o `/fsom`, a figurinha sai **com som**. Com o `/figia`, a IA do Gemini desenha a figurinha do zero ou edita a sua foto. |
| 💳 **Mensalidade por Pix** | Preço pela quantidade de membros, QR code na hora e liberação automática quando o pagamento cai. |
| 🛡️ **Segurança do grupo** | Anti-link, anti-mídia, anti-pagamento falso, advertência, ban, mute, boas-vindas e mensagens agendadas. |
| 🎮 **Jogos** | Forca com mais de mil palavras, jogo da velha, dama, pedra-papel-tesoura, pescaria e pet virtual. |
| 🎶 **Downloads** | YouTube (música e vídeo), TikTok, Instagram e X, com proteção contra bloqueio do YouTube. |
| 👑 **Painel do dono** | Controle de todos os grupos pelo privado do bot: listar, isentar, dar dias, cobrar na hora. |

---

## 📸 Veja funcionando

<table>
  <tr>
    <td align="center" width="33%"><img src="./docs/screenshots/menu.png" width="250" /><br/><b>/menu</b></td>
    <td align="center" width="33%"><img src="./docs/screenshots/sticker.png" width="250" /><br/><b>/sticker</b>: foto vira figurinha</td>
    <td align="center" width="33%"><img src="./docs/screenshots/fsom.png" width="250" /><br/><b>/fsom</b>: figurinha com som 🔊</td>
  </tr>
  <tr>
    <td align="center"><img src="./docs/screenshots/forca-jogo.png" width="250" /><br/><b>/forca</b>: o jogo rolando</td>
    <td align="center"><img src="./docs/screenshots/forca-vitoria.png" width="250" /><br/><b>/forca chute</b>: salvou o boneco!</td>
    <td align="center"><img src="./docs/screenshots/peixe.png" width="250" /><br/><b>/peixe</b>: pescaria com raridades</td>
  </tr>
  <tr>
    <td align="center"><img src="./docs/screenshots/pet.png" width="250" /><br/><b>/pet</b>: adote e cuide de um pet</td>
    <td align="center"><img src="./docs/screenshots/pagar.png" width="250" /><br/><b>/pagar</b>: Pix na hora</td>
    <td align="center"><img src="./docs/screenshots/assinatura.png" width="250" /><br/><b>/assinatura</b>: situação do grupo</td>
  </tr>
</table>

---

## 💳 Sistema de mensalidade (Pix automático)

O bot cobra cada grupo por mês, no Pix, **sem ninguém precisar conferir nada**.
Ele gera a cobrança no Mercado Pago, consulta o pagamento a cada 20 segundos e,
quando o dinheiro cai, libera o grupo e avisa. Não tem webhook nem servidor
extra: roda dentro do próprio bot, sem custo a mais na AWS.

### 💰 Preço pela quantidade de membros

| Membros no grupo | Mensalidade |
|---|---|
| até 50 | **R$ 10,00** |
| de 51 a 300 | **R$ 15,00** |
| de 301 a 600 | **R$ 20,00** |
| acima de 600 | **R$ 25,00** |

O bot sempre explica o valor: *"O preço é R$ 15,00 porque o grupo tem 120 membros"*.

### 🔄 Como funciona

```mermaid
flowchart LR
    A[Bot entra num<br/>grupo novo] -->|começa zerado,<br/>em silêncio| B[🔒 Bloqueado]
    P[Grupo pago] -->|faltando 1 dia| W[⏰ Aviso aos admins<br/>uma vez só]
    W -->|venceu| G[⚠️ Carência de 1 dia<br/>bot ainda funciona]
    G -->|acabou a carência| B
    B -->|primeiro comando do dia| C[💳 Cobrança com QR<br/>marcando os admins]
    C -->|admin digita /pagar| Q[QR code + copia e cola]
    Q -->|Pix cai| L[✅ +30 dias liberados<br/>automaticamente]
    L --> P
```

- **Grupo novo começa zerado:** quando o bot entra num grupo pela primeira vez, ele fica desativado até o primeiro pagamento, sem mandar nada ao entrar.
- **Aviso único:** faltando 1 dia para vencer, o bot marca **só os admins** (hidetag), uma vez.
- **Carência de 1 dia:** depois de vencer, o bot ainda funciona por 1 dia.
- **Bloqueio total:** passada a carência, o bot ignora tudo no grupo, menos o `/pagar` e o `/assinatura`.
- **Cobrança 1x por dia:** com o grupo vencido, o primeiro comando do dia traz o Pix marcando os admins. No resto do dia, silêncio. QR novo só com `/pagar`.
- **Anti-spam do `/pagar`:** vários `/pagar` juntos geram um Pix só, e o mesmo QR não é reenviado antes de 2 minutos.
- **Pagamento conferido:** o bot só libera se o valor e a referência do grupo baterem.

### 👑 Painel do dono (no privado do bot)

Só os **admins gerais** (`GENERAL_ADMIN_NUMBERS` no [`src/config.js`](./src/config.js)) enxergam e usam estes comandos. Eles não aparecem no menu.

| Comando | O que faz |
|---|---|
| `/menuadmin` | Mostra o painel com todos os comandos abaixo |
| `/cobranca on` / `off` | Liga ou desliga a cobrança de **todos** os grupos |
| `/grupos` | Lista os grupos do bot com número, nome, membros, ID e situação |
| `/grupo 3` | Detalhes do grupo 3 da lista |
| `/isentar 3` | Grupo 3 sem cobrança (liberado para sempre) |
| `/cobrar 3` | Grupo 3 volta a ser cobrado |
| `/liberar 3 30` | Soma 30 dias no grupo 3 |
| `/dias 3 15` | Define que faltam exatamente 15 dias |
| `/zerar 3` | Cobra **na hora**, sem carência: bloqueia e manda o Pix aos admins |
| `/divulgar` | Propaganda do bot no grupo, marcando todo mundo, com a tabela de preços |

O grupo pode ser o número da lista do `/grupos` ou o ID (com ou sem `@g.us`).

---

## 📋 Comandos

<details>
<summary><b>🎨 Figurinhas e mídia</b></summary>

| Comando | O que faz |
|---|---|
| `/sticker` | Foto, vídeo ou GIF vira figurinha |
| `/fsom` | Figurinha **com som** a partir de um vídeo |
| `/figia` | Figurinha feita por **IA (Gemini)**: descreva o desenho, ou marque uma foto para virar cartoon ou ser editada (`/figia coloca uma coroa`) |
| `/attp`, `/brat` | Figurinha só com texto * |
| `/rename` | Muda o nome e o autor da figurinha |
| `/to-gif`, `/to-image`, `/to-mp3` | Converte figurinha e vídeo |
| `/blur`, `/contraste`, `/espelhar`, `/gray`, `/pixel` | Efeitos em imagens |

</details>

<details>
<summary><b>🎶 Downloads</b></summary>

| Comando | O que faz |
|---|---|
| `/play música` | Baixa a música do YouTube |
| `/video nome` | Baixa o vídeo do YouTube |
| `/tiktok link`, `/tiktok-audio link` | Vídeo ou áudio do TikTok |
| `/insta link` | Reels do Instagram |
| `/x link` | Vídeo de post do X (Twitter) |

</details>

<details>
<summary><b>🎮 Jogos e brincadeiras</b></summary>

| Comando | O que faz |
|---|---|
| `/forca` | Jogo da forca com mais de mil palavras e três níveis |
| `/velha @alguém` | Jogo da velha (contra alguém ou contra o bot) |
| `/dama` | Jogo de damas |
| `/ppt` | Pedra, papel e tesoura com escolha secreta no privado |
| `/peixe` | Pescaria: de bota velha a peixe mítico |
| `/pet` | Adote um gato ou cachorro e cuide dele |
| `/rankgay` | Top 5 aleatório do grupo |
| `/fuzilar @alguém` | Pelotão de fuzilamento (com GIF) |
| `/gay`, `/corno`, `/lesbica`, `/bolsonarista`, `/petista` | Medidores de 0 a 100% |
| `/abracar`, `/beijar`, `/socar`, `/matar`, `/lutar`, `/jantar` | Interações com GIF |
| `/dado` | Jogue um dado e tente acertar |

</details>

<details>
<summary><b>🛡️ Administração do grupo</b></summary>

| Comando | O que faz |
|---|---|
| `/anti-link 1` | Apaga links de fora automaticamente |
| `/anti-image`, `/anti-video`, `/anti-audio`, `/anti-sticker`, `/anti-document` | Bloqueia cada tipo de mídia |
| `/anti-payment 1` | Bloqueia mensagens de pagamento falsas |
| `/welcome 1` | Boas-vindas automáticas |
| `/ban`, `/warn`, `/mute`, `/unmute` | Moderação de membros |
| `/abrir`, `/fechar` | Abre e fecha o grupo |
| `/agendar-mensagem` | Mensagens agendadas |
| `/hidetag texto` | Marca todo mundo sem mostrar os @ |
| `/only-admin 1` | Só admins usam o bot |

</details>

<details>
<summary><b>💳 Mensalidade</b></summary>

| Comando | O que faz |
|---|---|
| `/pagar` | Gera o Pix da mensalidade (QR code + copia e cola) |
| `/assinatura` | Mostra a situação, o vencimento e o valor do grupo |

</details>

\* Usam a [Spider X API](https://api.spiderx.com.br) e precisam do `SPIDER_API_TOKEN`.

---

## 🛡️ YouTube sem bloqueio na AWS

O YouTube costuma bloquear IPs de servidores na nuvem. O bot contorna isso sozinho:

1. Tenta baixar **direto**.
2. Se o YouTube bloquear, tenta de novo pelo **Cloudflare WARP** (proxy local, grátis) e lembra dessa rota por 6 horas.
3. Os **PO tokens** são gerados na hora pelo provedor [bgutil](https://github.com/Brainicism/bgutil-ytdlp-pot-provider), então não depende de cookies que expiram.

Tudo é instalado por um script só:

```sh
sudo bash scripts/setup-anti-bloqueio.sh
```

---

## 🚀 Instalação

### Requisitos

- Node.js 22.8 ou superior
- FFmpeg (figurinhas, áudio e vídeo)
- Git

| Sistema | Dependências |
|---|---|
| Debian/Ubuntu | `sudo apt install git ffmpeg` |
| Windows | `winget install Git.Git OpenJS.NodeJS Gyan.FFmpeg` |
| Termux | `pkg install git nodejs-lts ffmpeg -y` |

### Passo a passo

```sh
git clone https://github.com/tassiocarvalho/bot_marc.git
cd bot_marc
npm install
npm start
```

O `npm install` aplica automaticamente um patch no Baileys (botões e listas)
pelo `scripts/patch-baileys.mjs`.

Ao iniciar, o bot pergunta como conectar: **QR code** ou **código de pareamento**.
No celular, vá em **Aparelhos conectados → Conectar um aparelho**.

A sessão fica salva em `assets/auth/`. Para desconectar e parear de novo:

```sh
./reset-qr-auth.sh
```

---

## ⚙️ Configuração

### `src/config.js`

| Campo | Descrição |
|---|---|
| `PREFIX` | Prefixo dos comandos (padrão: `/`) |
| `BOT_NAME` | Nome exibido pelo bot |
| `GENERAL_ADMIN_NUMBERS` | Números dos admins gerais (painel do dono, `/divulgar`) |
| `SUBSCRIPTION_PRICE_TIERS` | Faixas de preço da mensalidade |
| `SUBSCRIPTION_DAYS` / `SUBSCRIPTION_GRACE_DAYS` | Dias por pagamento (30) e carência (1) |
| `SPIDER_API_TOKEN` | Token da [Spider X API](https://api.spiderx.com.br) |

### Variáveis de ambiente

| Variável | Para que serve |
|---|---|
| `MERCADO_PAGO_ACCESS_TOKEN` | Access Token de **produção** do Mercado Pago. Sem ele, a mensalidade fica desligada |
| `MERCADO_PAGO_PAYER_EMAIL` | E-mail genérico do pagador nas cobranças |
| `ALLOWED_PRIVATE_NUMBERS` | Números que podem falar com o bot no privado (separados por vírgula) |
| `GEMINI_API_KEY` | Chave da API do Gemini (Google AI Studio) para o `/figia`. Sem ela, o comando avisa que não está configurado |
| `GEMINI_IMAGE_MODEL` | Modelo de imagem (padrão: `gemini-3.1-flash-image`, o Nano Banana 2) |
| `AI_STICKER_DAILY_LIMIT_PER_GROUP` | Quantas figurinhas de IA cada grupo pode criar por dia (padrão: 30) |
| `YTDLP_FALLBACK_PROXY` | Proxy de reserva do YouTube (padrão: WARP em `socks5://127.0.0.1:40000`; `off` desliga) |
| `YTDLP_COOKIES_FILE`, `INSTAGRAM_COOKIES_FILE`, `TIKTOK_COOKIES_FILE`, `X_COOKIES_FILE` | Cookies opcionais para os downloads |

> 🔐 Nunca coloque o Access Token no código nem no git. Use um arquivo de ambiente com `chmod 600` no servidor.

### Ligando a mensalidade

1. Crie uma aplicação no [Mercado Pago Developers](https://www.mercadopago.com.br/developers/panel/app) e copie o **Access Token de produção**.
2. Coloque em `MERCADO_PAGO_ACCESS_TOKEN` e reinicie o bot.
3. No privado do bot, mande `/grupos` e isente os grupos que não pagam (`/isentar N`).
4. Mande `/cobranca on`. Quem já estava vencido ganha 30 dias, ninguém é bloqueado no susto.

---

## 🧰 Scripts

| Comando | O que faz |
|---|---|
| `npm start` | Inicia o bot |
| `npm run test:all` | Roda a suíte de testes |
| `npm test` | Roda os testes customizados |
| `npm run patch:baileys` | Reaplica o patch do Baileys |

## 🗂️ Estrutura

```
src/
├── commands/       comandos do bot
│   ├── admin/      comandos de administrador de grupo
│   ├── member/     comandos abertos a todos (e o painel do dono)
│   └── owner/      comandos do dono do bot
├── middlewares/    interceptadores de mensagens e eventos
├── services/       integrações (Baileys, FFmpeg, yt-dlp, Mercado Pago)
├── utils/          utilitários
├── config.js       configurações
├── connection.js   conexão com o WhatsApp
└── index.js        ponto de entrada
```

Para criar um comando novo, use [`src/commands/🤖-como-criar-comandos.js`](./src/commands/) como modelo.

## 📜 Licença

[GPL-3.0](./LICENSE)

Trabalho derivado do [takeshi-bot](https://github.com/guiireal/takeshi-bot),
criado por Guilherme França (Dev Gui). As modificações seguem a mesma licença.
