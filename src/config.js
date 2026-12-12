import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Prefixo padrão dos comandos.
export const PREFIX = "/";

// Emoji do bot (mude se preferir).
export const BOT_EMOJI = "🤖";

// Nome do bot (mude se preferir).
export const BOT_NAME = "bot_marc";

// Assinatura das figurinhas (aparece ao tocar na figurinha):
//   🤖 Tássio BOT • p/ <quem pediu>      <- nome do pacote
//   📲 Alugar fale: (75) 98325-8635       <- autor
// Montada em src/utils/stickerMetadata.js.
export const STICKER_BRAND = "Tássio BOT";
export const STICKER_CONTACT = "Alugar fale: (75) 98325-8635";

// Mantido por compatibilidade: autor "puro" das figurinhas.
export const STICKER_AUTHOR = STICKER_BRAND;

// LID do bot (no caso, o que você rodará o bot).
// Para obter o LID do bot, use o comando <prefixo>lid respondendo em cima de uma mensagem do número do bot
// Troque o <prefixo> pelo prefixo do bot (ex: /lid).
export const BOT_LID = "12345678901234567890@lid";

// LID do dono do bot (no caso, o seu!).
// Para obter o LID do dono do bot, use o comando <prefixo>meu-lid
// Troque o <prefixo> pelo prefixo do bot (ex: /meu-lid).
export const OWNER_LID = "12345678901234567890@lid";

// Diretório dos comandos
export const COMMANDS_DIR = path.join(__dirname, "commands");

// Diretório de arquivos de mídia.
export const DATABASE_DIR = path.resolve(__dirname, "..", "database");

// Diretório de arquivos de mídia.
export const ASSETS_DIR = path.resolve(__dirname, "..", "assets");

// Diretório de arquivos temporários.
export const TEMP_DIR = path.resolve(__dirname, "..", "assets", "temp");

// Timeout em milissegundos por evento (evita banimento).
export const TIMEOUT_IN_MILLISECONDS_BY_EVENT = 500;

// Duracao maxima (em minutos) aceita nos comandos de download.
export const MAX_DOWNLOAD_DURATION_IN_MINUTES = 12;

// Caminho de um arquivo cookies.txt para o yt-dlp.
// Necessario quando o bot roda em VPS/nuvem (AWS, GCP, Azure), porque o
// YouTube bloqueia IPs de datacenter com "Sign in to confirm you are not a bot".
// Deixe vazio para nao usar cookies.
// Em VPS, prefira a variavel de ambiente YTDLP_COOKIES_FILE: assim o
// git pull nao conflita com este arquivo.
export const YTDLP_COOKIES_FILE = process.env.YTDLP_COOKIES_FILE || "";

// Proxy opcional para o yt-dlp (ex: "http://usuario:senha@host:porta").
// Deixe vazio para nao usar proxy. Aceita a variavel de ambiente YTDLP_PROXY.
export const YTDLP_PROXY = process.env.YTDLP_PROXY || "";

// Rota reserva do yt-dlp para quando o site bloqueia o IP da AWS. O padrao e
// o proxy local do Cloudflare WARP (scripts/setup-anti-bloqueio.sh instala).
// O bot so usa se a porta estiver aberta, entao sem WARP nada muda.
// Use "off" para desligar. Aceita a variavel de ambiente YTDLP_FALLBACK_PROXY.
export const YTDLP_FALLBACK_PROXY =
  process.env.YTDLP_FALLBACK_PROXY ?? "socks5://127.0.0.1:40000";

// ---------------------------------------------------------------------------
// Mensalidade dos grupos (Pix pelo Mercado Pago)
//
// Só liga quando MERCADO_PAGO_ACCESS_TOKEN está definido (variável de
// ambiente, NUNCA no git). Sem token, nenhum grupo é cobrado nem bloqueado.
// ---------------------------------------------------------------------------
export const MERCADO_PAGO_ACCESS_TOKEN =
  process.env.MERCADO_PAGO_ACCESS_TOKEN || "";

// O Mercado Pago exige um e-mail de pagador na cobrança Pix.
export const MERCADO_PAGO_PAYER_EMAIL =
  process.env.MERCADO_PAGO_PAYER_EMAIL || "pagador@example.com";

// Dias liberados por pagamento (e no primeiro registro do grupo).
export const SUBSCRIPTION_DAYS = 30;

// Dias que o bot continua funcionando depois de vencer.
export const SUBSCRIPTION_GRACE_DAYS = 1;

// Validade do QR code do Pix.
export const PIX_EXPIRATION_MINUTES = 30;

// Preço pela quantidade de membros: a primeira faixa em que o grupo cabe.
export const SUBSCRIPTION_PRICE_TIERS = [
  { maxMembers: 50, price: 10 },
  { maxMembers: 300, price: 15 },
  { maxMembers: 600, price: 20 },
  { maxMembers: Infinity, price: 25 },
];

// cookies.txt de uma conta do Instagram (de preferencia uma conta secundaria)
// para o /insta. O Instagram costuma pedir login quando o acesso vem de
// servidor (EC2). Vazio = usa o YTDLP_COOKIES_FILE, se houver, ou tenta sem
// login. Aceita a variavel de ambiente INSTAGRAM_COOKIES_FILE.
export const INSTAGRAM_COOKIES_FILE = process.env.INSTAGRAM_COOKIES_FILE || "";

// Mesmo esquema para o /x (posts sensíveis ou de conta protegida pedem
// login) e para o /tiktok. Vazios = usa o YTDLP_COOKIES_FILE, se houver.
export const X_COOKIES_FILE = process.env.X_COOKIES_FILE || "";
export const TIKTOK_COOKIES_FILE = process.env.TIKTOK_COOKIES_FILE || "";

// Plataforma de API's
export const SPIDER_API_BASE_URL = "https://api.spiderx.com.br/api";

// Obtenha seu token, criando uma conta em: https://api.spiderx.com.br.
export const SPIDER_API_TOKEN = "seu_token_aqui";

// Plataforma recomendada para o comando gerar-link.
// Com chave propria do Linker, os links seguem a duracao do plano Linker.
// Com token da Spider X API, os links duram 1 dia.
export const LINKER_BASE_URL = "https://linker.devgui.dev/api";

// Obtenha sua chave em: https://linker.devgui.dev.
// Se não configurar esta chave, o bot usa automaticamente o token da Spider X API.
export const LINKER_API_KEY = "seu_token_aqui";

// Caso queira responder apenas um grupo específico,
// coloque o ID dele na configuração abaixo.
// Para saber o ID do grupo, use o comando <prefixo>get-group-id
// Troque o <prefixo> pelo prefixo do bot (ex: /get-group-id).
export const ONLY_GROUP_ID = "";

// Numeros que podem usar o bot no privado (PV). Vazio = so grupo.
// Use o numero completo com DDI e DDD, so digitos: "5511999999999".
// Aceita a variavel de ambiente ALLOWED_PRIVATE_NUMBERS (separada por virgula).
export const ALLOWED_PRIVATE_NUMBERS = (
  process.env.ALLOWED_PRIVATE_NUMBERS ||
  "5575983258635,5575920019830,5575998670877,557598670877,5575991718010,557591718010"
)
  .split(",")
  .map((numero) => numero.replace(/[^0-9]/g, ""))
  .filter(Boolean);

// Admins gerais do bot: usam o painel do dono no PV (/menuadmin, /grupos,
// /zerar...), o /divulgar e passam pelo bloqueio da mensalidade.
// Qualquer formato serve (com ou sem +55, com ou sem o nono dígito).
export const GENERAL_ADMIN_NUMBERS = ["5575983258635", "5575991718010"];

// Configuração para modo de desenvolvimento
// mude o valor para ( true ) sem os parênteses
// caso queira ver os logs de mensagens recebidas
export const DEVELOPER_MODE = false;

// Chave da OpenAI para o comando de suporte
export const OPENAI_API_KEY = "";

// Chave da API do Gemini (Google AI Studio) usada pelo /figia, que gera
// figurinhas com o Nano Banana. Vem do env do servidor: nunca commite a chave.
export const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";

// Modelo de imagem do Gemini (Nano Banana 2 por padrão).
export const GEMINI_IMAGE_MODEL =
  process.env.GEMINI_IMAGE_MODEL || "gemini-3.1-flash-image";

// Cada figurinha de IA custa na API do Gemini: limite por grupo por dia.
export const AI_STICKER_DAILY_LIMIT_PER_GROUP =
  Number(process.env.AI_STICKER_DAILY_LIMIT_PER_GROUP) || 30;
