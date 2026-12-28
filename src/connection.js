/**
 * Script de
 * inicialização do bot.
 *
 * Este script é
 * responsável por
 * iniciar a conexão
 * com o WhatsApp.
 *
 * Não é recomendado alterar
 * este arquivo,
 * a menos que você saiba
 * o que está fazendo.
 *
 * @author bot_marc
 */
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  isJidBroadcast,
  isJidNewsletter,
  isJidStatusBroadcast,
  useMultiFileAuthState,
} from "baileys";
import NodeCache from "node-cache";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pino from "pino";
import QRCode from "qrcode";
import { PREFIX, TEMP_DIR } from "./config.js";
import { load } from "./loader.js";
import { ensureAllGroupFolders, ensureGroupFolder } from "./services/pet.js";
import { startTempCleanup } from "./services/temp-cleanup.js";
import "./utils/audioStickerProto.js";
import { badMacHandler } from "./utils/badMacHandler.js";
import { onlyNumbers, question } from "./utils/index.js";
import { attachWatchdog, markActivity } from "./utils/connectionWatchdog.js";
import { installSendQueue } from "./utils/sendQueue.js";
import {
  bannerLog,
  errorLog,
  infoLog,
  successLog,
  warningLog,
} from "./utils/logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

if (!fs.existsSync(TEMP_DIR)) {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
}

startTempCleanup();

const logger = pino(
  { timestamp: () => `,"time":"${new Date().toJSON()}"` },
  pino.destination(path.join(TEMP_DIR, "wa-logs.txt")),
);

logger.level = "error";

const msgRetryCounterCache = new NodeCache();

function formatPairingCode(code) {
  if (!code) return code;

  return code?.match(/.{1,4}/g)?.join("-") || code;
}

function clearScreenWithBanner() {
  console.clear();
  bannerLog();
}

// Escolhido uma vez por execução: as reconexões durante o pareamento
// (QR expirado, reinício pedido pelo WhatsApp) não perguntam de novo.
let pairingMethod = null;

async function askPairingMethod() {
  if (pairingMethod) return pairingMethod;

  console.log(
    "Como você quer conectar o bot?\n  1 - Código de pareamento (digita o número do bot)\n  2 - QR code (lê com a câmera do celular)",
  );

  const answer = (await question("Escolha 1 ou 2: ")).trim();
  pairingMethod = answer === "2" ? "qr" : "code";

  return pairingMethod;
}

// O QR também vai para uma imagem, para quando o terminal for estreito
// demais (ele precisa de ~61 colunas) ou o bot rodar sem tela.
const PAIRING_QR_IMAGE = path.join(TEMP_DIR, "pairing-qr.png");

async function printPairingQr(qr) {
  const options = { margin: 2, errorCorrectionLevel: "L" };
  const text = await QRCode.toString(qr, { ...options, type: "utf8" });

  try {
    await QRCode.toFile(PAIRING_QR_IMAGE, qr, { ...options, width: 480 });
  } catch (error) {
    warningLog(`Não consegui salvar a imagem do QR: ${error.message}`);
  }

  console.log(
    `\n${text}\nNo celular: WhatsApp > Aparelhos conectados > Conectar um aparelho e aponte a câmera para o QR acima.\nO QR muda sozinho a cada ~20 segundos. Também salvo em imagem: ${PAIRING_QR_IMAGE}\n`,
  );
}

export async function connect() {
  const baileysFolder = path.resolve(
    __dirname,
    "..",
    "assets",
    "auth",
    "baileys",
  );

  const { state, saveCreds } = await useMultiFileAuthState(baileysFolder);

  const { version } = await fetchLatestBaileysVersion();

  const socket = makeWASocket({
    version,
    logger,
    defaultQueryTimeoutMs: undefined,
    retryRequestDelayMs: 5000,
    auth: state,
    shouldIgnoreJid: (jid) =>
      isJidBroadcast(jid) || isJidStatusBroadcast(jid) || isJidNewsletter(jid),
    connectTimeoutMs: 20_000,
    keepAliveIntervalMs: 30_000,
    maxMsgRetryCount: 5,
    // false: o bot NÃO assina o firehose de "status" (stories) nem fica
    // "online". Isso evita a enxurrada de status que afogava a conexão e,
    // principalmente, o `stream:error` recorrente em cima do ack de reação
    // em status (class:"status", type:"reaction") que derrubava o stream.
    markOnlineOnConnect: false,
    syncFullHistory: false,
    emitOwnEvents: false,
    msgRetryCounterCache,
    shouldSyncHistoryMessage: () => false,
  });

  // Serializa e espaça TODOS os envios (anti rate-overlimit em rajada).
  installSendQueue(socket);

  // Anti "conexão zumbi": se o WhatsApp parar de entregar mensagens sem o
  // Baileys perceber (sem emitir `close`), o watchdog força a reconexão.
  attachWatchdog(socket);

  // Pareado por QR, o Baileys salva a sessão (creds.me) mas deixa
  // registered=false; só o pareamento por código marca registered.
  const { creds } = socket.authState;
  const needsPairing = !creds.registered && !creds.me?.id;

  const usePairingCode =
    needsPairing && (await askPairingMethod()) === "code";

  if (needsPairing && !usePairingCode) {
    infoLog("Esperando o WhatsApp gerar o QR code...");
  }

  if (usePairingCode) {
    clearScreenWithBanner();
    console.log(
      'Informe o número do bot (SP/RJ exigem 9º dígito). \nExemplo: "+5511912345678", demais estados: "+554112345678":',
    );

    const phoneNumber = await question("Número: ");

    if (!phoneNumber) {
      errorLog(
        'Número de telefone inválido! Tente novamente com o comando "npm start".',
      );

      process.exit(1);
    }

    const code = await socket.requestPairingCode(onlyNumbers(phoneNumber));

    console.log(`Código de pareamento: ${formatPairingCode(code)}`);
  }

  socket.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr && pairingMethod === "qr") {
      await printPairingQr(qr);
    }

    if (connection === "close") {
      const error = lastDisconnect?.error;
      const statusCode = error?.output?.statusCode;

      if (
        error?.message?.includes("Bad MAC") ||
        error?.toString()?.includes("Bad MAC")
      ) {
        errorLog("Bad MAC error na desconexão detectado");

        if (badMacHandler.handleError(error, "connection.update")) {
          if (badMacHandler.hasReachedLimit()) {
            warningLog(
              "Limite de erros Bad MAC atingido. Limpando arquivos de sessão problemáticos...",
            );
            badMacHandler.clearProblematicSessionFiles();
            badMacHandler.resetErrorCount();

            const newSocket = await connect();
            load(newSocket);
            return;
          }
        }
      }

      if (statusCode === DisconnectReason.loggedOut) {
        // O WhatsApp desconectou o aparelho: a sessão salva não vale mais e
        // reconectar sozinho não adianta. Precisa parear de novo.
        errorLog(
          [
            "",
            "############################################################",
            "#  🚨 WHATSAPP DESLOGOU O BOT (loggedOut) 🚨",
            "#  A sessão salva não vale mais. É PRECISO PAREAR DE NOVO:",
            "#    1. Pare o bot",
            "#    2. bash reset-qr-auth.sh   (apaga assets/auth/baileys)",
            "#    3. npm start e digite o número do bot",
            "#    4. No celular: Aparelhos conectados > Conectar com",
            "#       número de telefone > digite o código que aparecer",
            "############################################################",
            "",
          ].join("\n"),
        );
      } else {
        switch (statusCode) {
          case DisconnectReason.badSession:
            warningLog("Sessão inválida!");

            const sessionError = new Error("Bad session detected");
            if (badMacHandler.handleError(sessionError, "badSession")) {
              if (badMacHandler.hasReachedLimit()) {
                warningLog(
                  "Limite de erros de sessão atingido. Limpando arquivos de sessão...",
                );
                badMacHandler.clearProblematicSessionFiles();
                badMacHandler.resetErrorCount();
              }
            }
            break;
          case DisconnectReason.connectionClosed:
            warningLog("Conexão fechada!");
            break;
          case DisconnectReason.connectionLost:
            warningLog("Conexão perdida!");
            break;
          case DisconnectReason.connectionReplaced:
            warningLog("Conexão substituída!");
            break;
          case DisconnectReason.multideviceMismatch:
            warningLog("Dispositivo incompatível!");
            break;
          case DisconnectReason.forbidden:
            warningLog("Conexão proibida!");
            break;
          case DisconnectReason.restartRequired:
            infoLog('Me reinicie por favor! Digite "npm start".');
            break;
          case DisconnectReason.unavailableService:
            warningLog("Serviço indisponível!");
            break;
        }

        const newSocket = await connect();
        load(newSocket);
      }
    } else if (connection === "open") {
      markActivity();
      clearScreenWithBanner();
      successLog("✅ Bot iniciado com sucesso!");
      successLog("Fui conectado com sucesso!");
      infoLog("Versão do WhatsApp Web: " + version.join("."));
      successLog(
        `✅ Estou pronto para uso! 
Verifique o prefixo, digitando a palavra "prefixo" no WhatsApp. 
O prefixo padrão definido no config.js é ${PREFIX}`,
      );
      badMacHandler.resetErrorCount();

      // /pet: uma pasta por grupo em que o bot está (database/pets/<grupo>).
      ensureAllGroupFolders(socket)
        .then((total) => infoLog(`🐾 Pastas de pets prontas para ${total} grupo(s).`))
        .catch((error) => warningLog(`Não consegui criar as pastas dos pets: ${error.message}`));
    } else if (connection === "connecting") {
      infoLog("Conectando...");
    } else {
      infoLog("Atualizando conexão...");
    }
  });

  socket.ev.on("creds.update", saveCreds);

  socket.ev.on("groups.upsert", (groups) => {
    for (const group of groups || []) {
      try {
        ensureGroupFolder(group.id, group.subject || null);
      } catch (error) {
        warningLog(`Não consegui criar a pasta de pets do grupo: ${error.message}`);
      }
    }
  });

  return socket;
}
