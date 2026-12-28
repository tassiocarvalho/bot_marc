/**
 * Watchdog de recebimento (anti "conexão zumbi").
 *
 * Problema observado em produção: às vezes o WhatsApp para de ENTREGAR
 * mensagens para o bot, mas o keep-alive do Baileys continua sendo respondido
 * (o TCP segue vivo). Nesse estado o Baileys NÃO emite `connection: "close"`,
 * então a reconexão automática (em connection.js) nunca dispara e o bot fica
 * "pronto" mas mudo — não responde a nenhum comando até alguém reiniciar.
 *
 * Aqui guardamos a hora do último evento RECEBIDO do WhatsApp. Se a conexão
 * ficar tempo demais sem receber nada, forçamos o encerramento do socket, o
 * que faz o Baileys emitir `close` e a lógica de reconexão existente recriar a
 * conexão sozinha.
 *
 * A decisão (`watchdogShouldReconnect`) é pura, para dar pra testar sem subir
 * socket nenhum.
 *
 * @author bot_marc
 */
import { errorLog, warningLog } from "./logger.js";

// Sem NENHUM evento recebido por este tempo = conexão considerada zumbi.
// Os grupos são ativos; vários minutos de silêncio total é anômalo.
export const WATCHDOG_IDLE_MS = 7 * 60_000;
// De quanto em quanto tempo o watchdog confere.
export const WATCHDOG_CHECK_MS = 60_000;
// Depois de forçar a reconexão, espera isto antes de poder forçar de novo
// (evita derrubar a conexão nova enquanto ela ainda está sincronizando).
export const WATCHDOG_COOLDOWN_MS = 45_000;

/**
 * Decide se é hora de forçar a reconexão.
 * @param {number} idleMs quanto tempo (ms) desde o último evento recebido
 * @param {{reconnecting?: boolean, thresholdMs?: number}} [options]
 * @returns {boolean}
 */
export function watchdogShouldReconnect(idleMs, options = {}) {
  const { reconnecting = false, thresholdMs = WATCHDOG_IDLE_MS } = options;
  if (reconnecting) {
    return false;
  }
  return idleMs >= thresholdMs;
}

// Estado único do processo (sobrevive às reconexões; só o socket atual muda).
const state = {
  lastActivity: Date.now(),
  socket: null,
  timer: null,
  reconnecting: false,
};

/** Marca que chegou algo do WhatsApp agora (a conexão está viva). */
export function markActivity() {
  state.lastActivity = Date.now();
}

/** Só para teste: devolve/zera o estado interno. */
export function __getWatchdogState() {
  return state;
}

function endSocket(socket) {
  const reason = new Error("watchdog: conexão zumbi (sem recebimento)");
  if (typeof socket?.end === "function") {
    socket.end(reason);
    return;
  }
  // Fallback: fecha o WebSocket na unha se o fork não expuser .end().
  if (typeof socket?.ws?.close === "function") {
    socket.ws.close();
  }
}

/**
 * Pendura o watchdog no socket. Pode ser chamada a cada reconexão: o timer é
 * um singleton (criado uma vez) e passa a apontar para o socket mais novo.
 *
 * @param {import("baileys").WASocket} socket
 * @param {{thresholdMs?: number, checkMs?: number, cooldownMs?: number}} [options]
 */
export function attachWatchdog(socket, options = {}) {
  const thresholdMs = options.thresholdMs ?? WATCHDOG_IDLE_MS;
  const checkMs = options.checkMs ?? WATCHDOG_CHECK_MS;
  const cooldownMs = options.cooldownMs ?? WATCHDOG_COOLDOWN_MS;

  // Nova conexão: aponta pra ela, zera o relógio e libera o gatilho.
  state.socket = socket;
  state.reconnecting = false;
  markActivity();

  // Qualquer evento de entrada conta como "a conexão está viva".
  const bump = () => markActivity();
  for (const eventName of [
    "messages.upsert",
    "messages.update",
    "message-receipt.update",
    "presence.update",
    "groups.update",
    "chats.update",
  ]) {
    try {
      socket.ev.on(eventName, bump);
    } catch {
      // alguns forks não têm todos os eventos; ignora o que não existir
    }
  }

  if (state.timer) {
    return;
  }

  state.timer = setInterval(() => {
    const idleMs = Date.now() - state.lastActivity;
    if (
      !watchdogShouldReconnect(idleMs, {
        reconnecting: state.reconnecting,
        thresholdMs,
      })
    ) {
      return;
    }

    warningLog(
      `[watchdog] Sem receber nada do WhatsApp há ${Math.round(
        idleMs / 1000,
      )}s — conexão zumbi. Forçando reconexão.`,
    );
    state.reconnecting = true;

    try {
      endSocket(state.socket);
    } catch (error) {
      errorLog(`[watchdog] Falha ao encerrar o socket: ${error.message}`);
    }

    // Se a reconexão não recriar o socket a tempo, libera o gatilho de novo.
    setTimeout(() => {
      state.reconnecting = false;
    }, cooldownMs);
  }, checkMs);

  state.timer.unref?.();
}
