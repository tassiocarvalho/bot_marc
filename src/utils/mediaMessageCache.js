/**
 * Cache em memória das mensagens de MÍDIA recebidas, por id.
 *
 * Motivo: a cópia "citada" (quoted) de uma mensagem de VISUALIZAÇÃO ÚNICA não
 * traz `url`/`directPath`/`mediaKey` — o WhatsApp remove as chaves de download
 * por privacidade. Só a mensagem ORIGINAL (como chega no messages.upsert) tem
 * essas chaves. Então, quando alguém responde `/s` numa foto/vídeo de
 * visualização única, guardamos a original aqui e recuperamos pelo stanzaId.
 *
 * Volátil de propósito: só precisamos por alguns minutos, e se o bot reiniciar
 * o pior caso é não conseguir recuperar uma mídia antiga (o download falha como
 * antes, sem regressão).
 *
 * @author bot_marc
 */

const TTL_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 800;

const store = new Map();

// Contextos de mídia que vale a pena guardar.
const MEDIA_CONTEXTS = ["image", "video", "audio", "sticker", "document"];

function keyFor(remoteJid, id) {
  return `${remoteJid}|${id}`;
}

/** Desembrulha o invólucro de visualização única, se houver. */
export function unwrapViewOnce(message) {
  return (
    message?.viewOnceMessage?.message ||
    message?.viewOnceMessageV2?.message ||
    message?.viewOnceMessageV2Extension?.message ||
    message
  );
}

function mediaContentOf(message, context) {
  const inner = unwrapViewOnce(message);
  const content = inner?.[`${context}Message`];

  if (content && (content.directPath || content.url)) {
    return content;
  }

  return null;
}

function hasDownloadableMedia(message) {
  return MEDIA_CONTEXTS.some((context) => mediaContentOf(message, context));
}

function prune() {
  const now = Date.now();

  for (const [key, entry] of store) {
    if (now - entry.ts > TTL_MS) {
      store.delete(key);
    }
  }

  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    store.delete(oldest);
  }
}

/**
 * Guarda a mensagem original se ela tiver mídia baixável. Chamado para toda
 * mensagem recebida (ele mesmo filtra o que não é mídia).
 */
export function rememberMessage(webMessage) {
  const remoteJid = webMessage?.key?.remoteJid;
  const id = webMessage?.key?.id;

  if (!remoteJid || !id || !webMessage?.message) {
    return;
  }

  if (!hasDownloadableMedia(webMessage.message)) {
    return;
  }

  store.set(keyFor(remoteJid, id), {
    message: webMessage.message,
    ts: Date.now(),
  });

  prune();
}

/**
 * Recupera o conteúdo de mídia (com chaves de download) da mensagem original
 * citada, pelo stanzaId. Retorna null se não tiver no cache.
 */
export function getRememberedContent(remoteJid, stanzaId, context) {
  if (!remoteJid || !stanzaId) {
    return null;
  }

  const entry = store.get(keyFor(remoteJid, stanzaId));

  if (!entry) {
    return null;
  }

  return mediaContentOf(entry.message, context);
}

/** Apenas para testes. */
export function __clearMediaCache() {
  store.clear();
}
