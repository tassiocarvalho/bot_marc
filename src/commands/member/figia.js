/**
 * /figia: figurinha feita pela IA do Gemini (Nano Banana).
 *
 * - /figia gato astronauta de óculos  -> cria do zero, já recortada
 * - imagem/figurinha marcada (ou imagem com a legenda) + /figia
 *     -> transforma a imagem em figurinha cartoon recortada
 * - imagem/figurinha marcada (ou com a legenda) + /figia coloca um chapéu
 *     -> edita a imagem como pedido e manda como figurinha
 * - texto marcado + /figia -> usa o texto marcado como descrição
 *
 * Cada figurinha custa na API, então tem espera por pessoa e limite diário
 * por grupo (AI_STICKER_DAILY_LIMIT_PER_GROUP).
 *
 * @author bot_marc
 */
import fs from "node:fs";
import sharp from "sharp";
import { AI_STICKER_DAILY_LIMIT_PER_GROUP, PREFIX } from "../../config.js";
import { InvalidParameterError, WarningError } from "../../errors/index.js";
import {
  GeminiImageError,
  generateGeminiImage,
  removeFlatBackground,
  toStickerWebp,
} from "../../services/gemini-image.js";
import { addStickerMetadata } from "../../services/sticker.js";
import { getRandomName, removeFileIfExists } from "../../utils/index.js";
import { errorLog } from "../../utils/logger.js";
import { buildStickerMetadata } from "../../utils/stickerMetadata.js";

const USER_COOLDOWN_MS = 30_000;
const MAX_PROMPT_LENGTH = 500;
const MAX_INPUT_SIDE = 1024;

const lastUseByUser = new Map();
const busyUsers = new Set();
const dailyUseByChat = new Map();

const STICKER_STYLE = [
  "Style: bold, vibrant cartoon sticker illustration with clean lines,",
  "one main subject centered with some margin, and a thick clean white",
  "die-cut outline around the whole subject.",
  "The background MUST be a single flat solid pure green (#00FF00) filling",
  "the entire canvas: no gradient, no texture, no floor, no shadow, no",
  "scenery. Do not use that green on the subject itself.",
  "Do not add any text unless the request asks for text.",
].join(" ");

function todayKey() {
  return new Date().toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
  });
}

function dailyUsage(chatId) {
  const today = todayKey();
  const usage = dailyUseByChat.get(chatId);

  if (!usage || usage.day !== today) {
    const fresh = { day: today, count: 0 };
    dailyUseByChat.set(chatId, fresh);
    return fresh;
  }

  return usage;
}

function buildPrompt(request, hasImage) {
  if (!hasImage) {
    return `Create a WhatsApp sticker of: "${request}". ${STICKER_STYLE}`;
  }

  if (!request) {
    return [
      "Turn the main subject of this image into a fun WhatsApp sticker,",
      "keeping it recognizable (same face, features and colors).",
      STICKER_STYLE,
    ].join(" ");
  }

  return [
    `Edit this image as requested: "${request}".`,
    "Keep everything that was not asked to change, keep people recognizable,",
    "and return only the edited image, square, without adding borders or text",
    "unless the request asks for it.",
  ].join(" ");
}

async function readInputImage(paramsHandler) {
  const { isImage, isSticker, downloadImage, downloadSticker, webMessage } =
    paramsHandler;

  if (!isImage && !isSticker) {
    return null;
  }

  let filePath = null;

  try {
    filePath = isImage
      ? await downloadImage(webMessage, getRandomName())
      : await downloadSticker(webMessage, getRandomName());

    const buffer = await sharp(filePath)
      .resize(MAX_INPUT_SIDE, MAX_INPUT_SIDE, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .png()
      .toBuffer();

    return { buffer, mimeType: "image/png" };
  } finally {
    removeFileIfExists(filePath);
  }
}

export default {
  name: "figia",
  description:
    "Cria figurinhas com IA: descreva, ou marque uma imagem para transformar ou editar.",
  commands: ["figia", "fig-ia", "figmagica", "magia"],
  usage: `${PREFIX}figia gato astronauta de óculos escuros
${PREFIX}figia (marcando uma imagem: vira figurinha cartoon)
${PREFIX}figia coloca um chapéu de cowboy (marcando uma imagem)`,
  /**
   * @param {CommandHandleProps} props
   */
  handle: async (paramsHandler) => {
    const {
      fullArgs,
      isImage,
      isSticker,
      isReply,
      replyText,
      remoteJid,
      userLid,
      webMessage,
      sendWaitReact,
      sendSuccessReact,
      sendStickerFromFile,
    } = paramsHandler;

    const hasImage = isImage || isSticker;
    let request = (fullArgs || "").trim();

    if (!request && !hasImage && isReply && replyText) {
      request = replyText.trim();
    }

    if (!request && !hasImage) {
      throw new InvalidParameterError(`Me diga o que desenhar ou marque uma imagem!

✨ *Exemplos:*
• ${PREFIX}figia capivara de óculos escuros tomando açaí
• marque uma foto e mande *${PREFIX}figia* para virar figurinha
• marque uma foto e mande *${PREFIX}figia coloca uma coroa nele*`);
    }

    if (request.length > MAX_PROMPT_LENGTH) {
      throw new InvalidParameterError(
        `Descrição muito grande! Use até ${MAX_PROMPT_LENGTH} caracteres.`,
      );
    }

    const userKey = userLid || webMessage?.key?.participant || remoteJid;

    if (busyUsers.has(userKey)) {
      throw new WarningError("Sua figurinha ainda está sendo criada, calma! 🎨");
    }

    const waitMs = USER_COOLDOWN_MS - (Date.now() - (lastUseByUser.get(userKey) || 0));

    if (waitMs > 0) {
      throw new WarningError(
        `Espere *${Math.ceil(waitMs / 1000)}s* para pedir outra figurinha com IA.`,
      );
    }

    const usage = dailyUsage(remoteJid);

    if (usage.count >= AI_STICKER_DAILY_LIMIT_PER_GROUP) {
      throw new WarningError(
        `Este chat já criou as *${AI_STICKER_DAILY_LIMIT_PER_GROUP}* figurinhas com IA de hoje. Volte amanhã! 🌙`,
      );
    }

    busyUsers.add(userKey);
    usage.count++;

    let stickerPath = null;

    try {
      await sendWaitReact();

      const image = await readInputImage(paramsHandler);
      const cutOut = !image || !request;

      let output = await generateGeminiImage({
        prompt: buildPrompt(request, !!image),
        image,
      });

      if (cutOut) {
        output = await removeFlatBackground(output);
      }

      const webpBuffer = await toStickerWebp(output);

      stickerPath = await addStickerMetadata(
        webpBuffer,
        buildStickerMetadata(webMessage, userLid),
      );

      lastUseByUser.set(userKey, Date.now());

      await sendSuccessReact();
      await sendStickerFromFile(stickerPath);
    } catch (error) {
      usage.count = Math.max(0, usage.count - 1);

      if (error instanceof GeminiImageError) {
        errorLog(`[figia] ${error.message} ${error.detail || ""}`.trim());
        throw new WarningError(error.message);
      }

      throw error;
    } finally {
      busyUsers.delete(userKey);

      if (stickerPath && fs.existsSync(stickerPath)) {
        removeFileIfExists(stickerPath);
      }
    }
  },
};
