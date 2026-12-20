/**
 * exec/execFile do node:child_process para ffmpeg, ffprobe e yt-dlp sem
 * travar a VM.
 *
 * Numa VM pequena, alguns ffmpeg ao mesmo tempo (figurinha, /fsom,
 * auto-figurinha, download) usam a CPU toda e a VM para de responder: o bot
 * perde a conexão e nem o SSH entra. Aqui:
 * - ffmpeg, ffprobe e yt-dlp rodam com a prioridade mais baixa do sistema
 *   (nice 19 no Linux): o bot, o WhatsApp e o SSH passam sempre na frente, e
 *   eles só usam a CPU que sobra. O ffmpeg que o yt-dlp abre herda a
 *   prioridade.
 * - ffmpeg roda no máximo HEAVY_PROCESS_SLOTS por vez (o resto espera a vez),
 *   o que também segura o uso de memória.
 *
 * Mesma assinatura do node:child_process (com callback). A diferença é que,
 * quando o ffmpeg precisa esperar a vez, a função não devolve o processo.
 *
 * @author bot_marc
 */
import * as childProcess from "node:child_process";
import os from "node:os";
import path from "node:path";

const LOWEST_PRIORITY = 19;

/** ffmpeg ao mesmo tempo: 1 em VM de até 2 núcleos (dá para mudar no .env). */
export const HEAVY_PROCESS_SLOTS =
  Number.parseInt(process.env.FFMPEG_MAX_PARALLEL, 10) ||
  Math.max(1, Math.min(2, (os.availableParallelism?.() || os.cpus().length) - 1));

const LOW_PRIORITY_COMMANDS = new Set(["ffmpeg", "ffprobe", "yt-dlp"]);
const LIMITED_COMMANDS = new Set(["ffmpeg"]);

/** "C:\\bin\\FFmpeg.exe" ou "\"ffmpeg\" -i ..." → "ffmpeg" */
export function commandName(command) {
  const first = String(command || "")
    .trim()
    .match(/^"([^"]+)"|^'([^']+)'|^(\S+)/);
  const file = first ? first[1] || first[2] || first[3] : "";

  return path
    .basename(file.replace(/\\/g, "/"))
    .replace(/\.exe$/i, "")
    .toLowerCase();
}

/** Baixa a prioridade do processo. Se o sistema não deixar, segue normal. */
function lowerPriority(child) {
  try {
    if (child?.pid) os.setPriority(child.pid, LOWEST_PRIORITY);
  } catch {
    // sem permissão ou processo que já acabou: roda com a prioridade normal
  }
}

/**
 * Fila de vagas: `run(start)` chama `start` quando houver vaga, e a vaga
 * volta quando o processo devolvido termina (ou falha ao abrir).
 *
 * @param {number} slots
 */
export function createProcessLimiter(slots) {
  let running = 0;
  const waiting = [];

  const startNow = (start) => {
    running++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      running--;
      if (waiting.length) startQueued(waiting.shift());
    };

    let child;

    try {
      child = start();
    } catch (error) {
      release();
      throw error;
    }

    if (typeof child?.once === "function") {
      child.once("close", release);
      child.once("error", release);
    } else {
      release();
    }

    return child;
  };

  // Quem esperou já não tem para quem lançar o erro: o callback dele avisa.
  const startQueued = (start) => {
    try {
      startNow(start);
    } catch {
      // erro ao abrir já foi tratado pelo próprio start
    }
  };

  return {
    run(start) {
      if (running < slots && !waiting.length) return startNow(start);

      waiting.push(start);
      return undefined;
    },
    get running() {
      return running;
    },
    get waiting() {
      return waiting.length;
    },
  };
}

const limiter = createProcessLimiter(HEAVY_PROCESS_SLOTS);

function launch(name, start) {
  const open = () => {
    const child = start();
    lowerPriority(child);
    return child;
  };

  if (LIMITED_COMMANDS.has(name)) return limiter.run(open);
  if (LOW_PRIORITY_COMMANDS.has(name)) return open();

  return start();
}

/** Igual ao execFile do node:child_process. */
export function execFile(file, ...rest) {
  return launch(commandName(file), () => childProcess.execFile(file, ...rest));
}

/** Igual ao exec do node:child_process. */
export function exec(command, ...rest) {
  return launch(commandName(command), () => childProcess.exec(command, ...rest));
}
