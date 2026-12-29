/**
 * Fila global de envio de mensagens.
 *
 * O WhatsApp limita quantas mensagens o bot manda por segundo. Quando muita
 * gente usa comando ao mesmo tempo, o bot dispara vários `socket.sendMessage`
 * em paralelo (cada evento `messages.upsert` roda concorrente) e o servidor
 * responde com `rate-overlimit` — aí o envio falha e o comando "pula".
 *
 * Aqui envelopamos o `socket.sendMessage` para que TODOS os envios do bot:
 *   1. passem por uma fila única (um de cada vez, na ordem de chegada);
 *   2. tenham um espaçamento mínimo entre si (não estoura o limite);
 *   3. tentem de novo, com espera crescente, quando dá `rate-overlimit`
 *      ou algum erro temporário (timeout).
 *
 * Reações (⏳/✅), respostas, figurinhas, mídia — tudo passa por `sendMessage`,
 * então tudo fica protegido automaticamente.
 *
 * @author bot_marc
 */
import { infoLog } from "./logger.js";

// Espaçamento mínimo entre o INÍCIO de dois envios (ms), global. ~5 msg/s,
// ainda abaixo do limite do WhatsApp e com retry de reserva.
const MIN_GAP_MS = 200;
// Tentativas por envio quando o erro é temporário (rate-overlimit/timeout).
const MAX_RETRIES = 4;
// Espera base entre tentativas; cresce a cada tentativa (2s, 4s, 6s...).
const BASE_BACKOFF_MS = 2000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** O erro vale a pena tentar de novo? (limite de taxa ou timeout, não erro real) */
export function isTransientSendError(error) {
  const parts = [
    error?.message,
    error?.data,
    error?.output?.payload?.message,
    error?.output?.statusCode,
  ];
  const text = parts.filter((p) => p != null).join(" ").toLowerCase();

  return (
    text.includes("rate-overlimit") ||
    text.includes("overlimit") ||
    text.includes("rate limit") ||
    text.includes("timed out") ||
    text.includes("timeout") ||
    text.includes("429")
  );
}

/**
 * Envelopa `socket.sendMessage` com a fila global. Idempotente: só instala uma
 * vez por socket (reconexões reaproveitam a mesma fila).
 *
 * @param {import("baileys").WASocket} socket
 * @param {{gapMs?: number, maxRetries?: number, backoffMs?: number}} [options]
 *        (os padrões valem em produção; os testes passam valores pequenos)
 */
export function installSendQueue(socket, options = {}) {
  if (!socket || socket.__sendQueueInstalled) {
    return socket;
  }

  const gapMs = options.gapMs ?? MIN_GAP_MS;
  const maxRetries = options.maxRetries ?? MAX_RETRIES;
  const backoffMs = options.backoffMs ?? BASE_BACKOFF_MS;

  const original = socket.sendMessage.bind(socket);

  // Limitador de taxa GLOBAL: espaça o início de qualquer envio (de qualquer
  // chat) em gapMs. É isto que evita o rate-overlimit, independente de quantos
  // chats enviam ao mesmo tempo. Reserva "fatias de tempo" em sequência.
  let nextSlot = 0;
  const reserveSlot = async () => {
    const now = Date.now();
    const start = Math.max(now, nextSlot);
    nextSlot = start + gapMs;
    const wait = start - now;
    if (wait > 0) {
      await sleep(wait);
    }
  };

  const runSend = async (args) => {
    let lastError;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      // Cada tentativa pega sua própria fatia global de tempo.
      await reserveSlot();

      try {
        return await original(...args);
      } catch (error) {
        lastError = error;

        // Erro de verdade (não é limite de taxa): não adianta repetir.
        if (!isTransientSendError(error) || attempt === maxRetries) {
          break;
        }

        const wait = backoffMs * attempt;
        infoLog(
          `Envio barrado pelo WhatsApp (tentativa ${attempt}/${maxRetries}): ${error?.message || error}. Repetindo em ${wait}ms.`,
        );
        await sleep(wait);
      }
    }

    throw lastError;
  };

  // Uma corrente por chat (jid = 1º argumento). Envios do MESMO chat ficam em
  // ordem (⏳ antes do resultado); chats diferentes correm em paralelo, só
  // limitados pelo rate limiter global. Assim um comando pesado num grupo não
  // segura as respostas dos outros grupos.
  const chains = new Map();
  const keyOf = (args) =>
    typeof args[0] === "string" && args[0] ? args[0] : "__default__";

  socket.sendMessage = (...args) => {
    const key = keyOf(args);
    const prev = chains.get(key) || Promise.resolve();

    // `then(fn, fn)` garante que roda mesmo se o anterior do chat falhou.
    const resultPromise = prev.then(
      () => runSend(args),
      () => runSend(args),
    );

    // Guarda a corrente "silenciada" e limpa o mapa quando o chat esvazia,
    // pra não vazar memória com um jid por grupo pra sempre.
    const silenced = resultPromise.catch(() => {});
    chains.set(key, silenced);
    silenced.finally(() => {
      if (chains.get(key) === silenced) {
        chains.delete(key);
      }
    });

    return resultPromise;
  };

  socket.__sendQueueInstalled = true;
  infoLog("[sendQueue] Fila de envio instalada (anti rate-overlimit, por chat).");

  return socket;
}
