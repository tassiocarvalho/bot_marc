/**
 * Fila dos downloads do YouTube: cada busca e download abre yt-dlp e ffmpeg,
 * e a VM tem pouca memória para rodar vários ao mesmo tempo.
 *
 * Os pedidos ficam salvos para sobreviver a um reinício, e cada um só monta
 * as funções de envio quando chega a vez, para usar a conexão atual.
 *
 * @author bot_marc
 */
import { WarningError } from "../errors/index.js";
import { errorLog } from "../utils/logger.js";
import { cleanTempDirSafely } from "./temp-cleanup.js";

const MAX_RUNNING = 1;
const MAX_WAITING = 5;
const MAX_PER_USER = 3;
const MAX_RESUME_AGE_IN_MILLISECONDS = 60 * 60 * 1000;

const waiting = [];
const requestsByUser = new Map();
const handlers = new Map();
const savedRequests = new Set();
let running = 0;

let link = null;
let isOnline = false;
let hasResumed = false;
let onlineWaiters = [];

function persist() {
  try {
    link?.storage.write([...savedRequests]);
  } catch (error) {
    errorLog(`Não consegui salvar a fila de downloads: ${error.message}`);
  }
}

function releaseSlot() {
  const next = waiting.shift();

  // O próximo herda a vaga, então `running` só cai quando a fila esvazia.
  if (next) next();
  else running -= 1;
}

/**
 * Roda `job` quando chegar a vez e devolve o resultado dele.
 *
 * @template T
 * @param {string | undefined} userId
 * @param {() => Promise<T>} job
 * @param {(position: number) => Promise<unknown>} notifyQueued
 * @param {object} [request] Dados salvos para retomar depois de um reinício.
 * @returns {Promise<T>}
 */
export async function runInDownloadQueue(userId, job, notifyQueued, request) {
  if (userId && (requestsByUser.get(userId) || 0) >= MAX_PER_USER) {
    throw new WarningError(`Você já tem ${MAX_PER_USER} downloads na fila. Aguarde um terminar!`);
  }

  const isFree = running < MAX_RUNNING;

  if (!isFree && waiting.length >= MAX_WAITING) {
    throw new WarningError("A fila de downloads está cheia. Tente de novo daqui a pouco!");
  }

  if (userId) requestsByUser.set(userId, (requestsByUser.get(userId) || 0) + 1);

  if (request) {
    savedRequests.add(request);
    persist();
  }

  try {
    if (isFree) {
      running += 1;
    } else {
      const turn = new Promise((resolve) => waiting.push(resolve));

      // Sem await: uma falha ao avisar não pode prender a vaga na fila.
      notifyQueued(waiting.length).catch(() => {});
      await turn;
    }

    try {
      return await job();
    } finally {
      releaseSlot();
    }
  } finally {
    if (userId) {
      const remaining = requestsByUser.get(userId) - 1;

      if (remaining) requestsByUser.set(userId, remaining);
      else requestsByUser.delete(userId);
    }

    if (request) {
      savedRequests.delete(request);
      persist();
    }
  }
}

function waitUntilOnline() {
  if (!link || isOnline) return Promise.resolve();

  return new Promise((resolve) => onlineWaiters.push(resolve));
}

const REPORT_TIMEOUT_IN_MILLISECONDS = 20_000;
const REPORT_RETRY_INTERVAL_IN_MILLISECONDS = 15_000;
const REPORT_RETRY_DEADLINE_IN_MILLISECONDS = 5 * 60 * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("tempo esgotado")), ms);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Troca o ⏳ por ⚠️/❌ e responde com o motivo. */
function sendFailure(props, error) {
  const send =
    error instanceof WarningError ? props.sendWarningReply : props.sendErrorReply;

  return withTimeout(send(error.message), REPORT_TIMEOUT_IN_MILLISECONDS);
}

/**
 * Se a conexão caiu bem na hora do erro, o aviso falha com "Connection
 * Closed" e a mensagem ficaria com ⏳ para sempre. Tenta de novo pela
 * conexão nova, sem segurar a vaga da fila enquanto espera.
 */
async function retryFailureReport(request, error) {
  const deadline = Date.now() + REPORT_RETRY_DEADLINE_IN_MILLISECONDS;

  while (Date.now() < deadline) {
    await sleep(REPORT_RETRY_INTERVAL_IN_MILLISECONDS);

    if (!link || !isOnline) continue;

    const props = link.createProps(link.socket, request.webMessage);

    if (!props) return;

    try {
      await sendFailure(props, error);
      return;
    } catch {
      // Ainda sem conexão: tenta no próximo ciclo.
    }
  }

  errorLog("Desisti de avisar sobre o erro do download: a conexão não voltou.");
}

async function reportFailure(request, props, error) {
  if (!(error instanceof WarningError)) {
    errorLog(`Erro no download da fila: ${error.message}`);
  }

  try {
    await sendFailure(props, error);
  } catch (sendError) {
    errorLog(
      `Não consegui avisar sobre o erro do download (${sendError.message}). Tento de novo quando a conexão voltar.`,
    );

    retryFailureReport(request, error).catch(() => {});
  }
}

function enqueue(request, originalProps, notifyQueued) {
  const job = async () => {
    await waitUntilOnline();
    cleanTempDirSafely();

    const props = link
      ? link.createProps(link.socket, request.webMessage)
      : originalProps;

    if (!props) return;

    try {
      await handlers.get(request.command)(props);
    } catch (error) {
      await reportFailure(request, props, error);
    }
  };

  return runInDownloadQueue(request.userId, job, notifyQueued, request);
}

/**
 * Roda um trabalho pesado (fora dos comandos de download) na mesma fila e
 * com as mesmas proteções: espera a vez, usa as funções de envio da conexão
 * atual (a de quando o pedido chegou pode ter caído enquanto esperava) e
 * avisa o erro mesmo se a conexão cair na hora. Não é retomado depois de um
 * reinício.
 *
 * `job` lança WarningError (vira aviso) ou Error (vira erro) com a mensagem
 * para o usuário. Só a fila cheia chega a quem chamou.
 *
 * @param {CommandHandleProps} props
 * @param {(props: CommandHandleProps) => Promise<unknown>} job
 */
export function runQueuedJob(props, job) {
  const request = { webMessage: props.webMessage };

  return runInDownloadQueue(
    props.userLid,
    async () => {
      await waitUntilOnline();
      cleanTempDirSafely();

      const current =
        (link && link.createProps(link.socket, props.webMessage)) || props;

      try {
        await job(current);
      } catch (error) {
        await reportFailure(request, current, error);
      }
    },
    (position) =>
      props.sendReply(`⏳ Tem download em andamento. Você é o ${position}º da fila!`),
  );
}

const LOOKS_LIKE_LINK = /^(?:https?:\/\/|www\.)|^[\w-]+(?:\.[\w-]+)+\//i;

/**
 * "/x" respondendo uma mensagem com link: usa o link da mensagem marcada.
 * Prefere um link que o comando aceita (`isAccepted`); se só houver link de
 * outro site, passa ele mesmo, para o comando dizer que o link não é dele.
 *
 * @param {CommandHandleProps} props
 * @param {(text: string) => unknown} [isAccepted]
 * @returns {CommandHandleProps}
 */
export function withQuotedLink(props, isAccepted) {
  if ((props.fullArgs || "").trim() || !props.replyText) return props;

  const words = props.replyText.split(/\s+/).filter(Boolean);
  const link =
    (isAccepted && words.find((word) => isAccepted(word))) ||
    words.find((word) => LOOKS_LIKE_LINK.test(word));

  return link ? { ...props, fullArgs: link, args: [link] } : props;
}

/** Envios que entregam o download (a capa do /play vem por URL e não conta). */
const MEDIA_SENDERS = [
  "sendVideoFromFile",
  "sendImageFromFile",
  "sendGifFromFile",
  "sendAudioFromFile",
  "sendDocumentFromFile",
];

/** Marca quando o comando chegou a enviar o arquivo baixado. */
function trackDelivery(props) {
  const delivery = { delivered: false, props: { ...props } };

  for (const name of MEDIA_SENDERS) {
    if (typeof props[name] !== "function") continue;

    delivery.props[name] = async (...args) => {
      const result = await props[name](...args);
      delivery.delivered = true;
      return result;
    };
  }

  return delivery;
}

const hasLink = (text) =>
  String(text || "")
    .split(/\s+/)
    .some((word) => LOOKS_LIKE_LINK.test(word));

const jidUser = (jid) => String(jid || "").split("@")[0].split(":")[0];

/** contextInfo da mensagem respondida, seja o comando texto ou legenda. */
function quotedContext(webMessage) {
  for (const content of Object.values(webMessage?.message || {})) {
    if (content?.contextInfo?.stanzaId) return content.contextInfo;
  }

  return null;
}

/**
 * Depois de entregar o download no grupo, apaga as mensagens com o link: a do
 * comando ("/x link") e, se o link veio da mensagem respondida, ela também.
 * Só apaga mensagem com link; "/play nome da música" fica. Precisa do bot
 * como admin: se não for, só registra no log.
 *
 * @param {CommandHandleProps} props como o comando chegou
 * @param {CommandHandleProps} prepared depois de withQuotedLink
 */
export async function deleteLinkMessages(props, prepared) {
  const { socket, remoteJid, webMessage } = props;

  if (!remoteJid?.endsWith("@g.us") || !webMessage?.key?.id) return;

  const keys = [];

  if (hasLink(props.fullArgs)) keys.push(webMessage.key);

  const quoted = quotedContext(webMessage);

  if (prepared !== props && quoted) {
    const ownIds = [socket?.user?.id, socket?.user?.lid].map(jidUser);

    keys.push({
      remoteJid,
      id: quoted.stanzaId,
      participant: quoted.participant,
      fromMe: ownIds.includes(jidUser(quoted.participant)),
    });
  }

  for (const key of keys) {
    try {
      await socket.sendMessage(remoteJid, { delete: key });
    } catch (error) {
      errorLog(
        `Não consegui apagar a mensagem com o link (o bot é admin do grupo?): ${error.message}`,
      );
    }
  }
}

/**
 * Coloca o handler de um comando de download na fila.
 * Sem texto (nem link na mensagem respondida) o comando só mostra o erro de
 * uso, então não ocupa vaga.
 *
 * @param {string} command Nome que identifica o comando ao retomar a fila.
 * @param {(props: CommandHandleProps) => Promise<unknown>} handler
 * @param {{isAccepted?: (text: string) => unknown}} [options] isAccepted diz
 * se um link é do site do comando (para achar o link na mensagem respondida)
 */
export function withDownloadQueue(command, rawHandler, { isAccepted } = {}) {
  const handler = async (props) => {
    const prepared = withQuotedLink(props, isAccepted);
    const delivery = trackDelivery(prepared);

    await rawHandler(delivery.props);

    if (delivery.delivered) await deleteLinkMessages(props, prepared);
  };

  handlers.set(command, handler);

  return (props) => {
    if (!withQuotedLink(props, isAccepted).fullArgs.length) return handler(props);

    const request = {
      command,
      userId: props.userLid,
      webMessage: props.webMessage,
      queuedAt: Date.now(),
    };

    return enqueue(request, props, (position) =>
      props.sendReply(`⏳ Tem download em andamento. Você é o ${position}º da fila!`),
    );
  };
}

async function resumeSavedRequests() {
  if (hasResumed) return;
  hasResumed = true;

  try {
    await link.loadCommands();

    const oldest = Date.now() - MAX_RESUME_AGE_IN_MILLISECONDS;
    const requests = link.storage
      .read()
      .filter(({ command, queuedAt }) => handlers.has(command) && queuedAt >= oldest);

    persist();

    for (const request of requests) {
      enqueue(request, null, async () => {}).catch((error) =>
        errorLog(`Não consegui retomar um download: ${error.message}`),
      );
    }
  } catch (error) {
    errorLog(`Não consegui retomar a fila de downloads: ${error.message}`);
  }
}

/**
 * Liga a fila à conexão atual. Deve ser chamada a cada nova conexão.
 *
 * @param {{
 *   socket: object,
 *   createProps: (socket: object, webMessage: object) => CommandHandleProps | null,
 *   storage: { read: () => object[], write: (requests: object[]) => void },
 *   loadCommands: () => Promise<unknown>,
 * }} options
 */
export function connectDownloadQueue(options) {
  link = options;
  isOnline = false;

  const { socket } = options;

  socket.ev.on("connection.update", ({ connection }) => {
    if (socket !== link.socket) return;

    if (connection === "close") isOnline = false;
    if (connection !== "open") return;

    isOnline = true;
    resumeSavedRequests();

    const released = onlineWaiters;
    onlineWaiters = [];
    released.forEach((resolve) => resolve());
  });
}
