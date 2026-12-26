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

// Espaçamento mínimo entre dois envios (ms). ~3 msg/s é bem abaixo do limite.
const MIN_GAP_MS = 300;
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

  // Corrente de promessas: cada envio só começa quando o anterior termina.
  let chain = Promise.resolve();
  let lastSentAt = 0;

  const runSend = async (args) => {
    // Espaça do envio anterior pra não disparar rajada.
    const since = Date.now() - lastSentAt;
    if (since < gapMs) {
      await sleep(gapMs - since);
    }

    let lastError;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const result = await original(...args);
        lastSentAt = Date.now();
        return result;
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

    lastSentAt = Date.now();
    throw lastError;
  };

  socket.sendMessage = (...args) => {
    // Encadeia na fila; `then(fn, fn)` garante que roda mesmo se o anterior
    // falhou, e o `.catch` abaixo impede que um erro quebre a corrente toda.
    const resultPromise = chain.then(
      () => runSend(args),
      () => runSend(args),
    );

    chain = resultPromise.catch(() => {});
    return resultPromise;
  };

  socket.__sendQueueInstalled = true;
  infoLog("[sendQueue] Fila de envio instalada (anti rate-overlimit).");

  return socket;
}
