/**
 * Geração e edição de imagens com a API do Gemini (Nano Banana) e o
 * acabamento de figurinha: recorte do fundo e WebP 512x512.
 *
 * O modelo não devolve fundo transparente pelo generateContent, então o
 * prompt pede um fundo verde chapado e o recorte apaga esse verde a partir
 * das bordas (flood fill), sem mexer no que estiver dentro do contorno.
 *
 * @author bot_marc
 */
import axios from "axios";
import sharp from "sharp";
import { GEMINI_API_KEY, GEMINI_IMAGE_MODEL } from "../config.js";

const API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const REQUEST_TIMEOUT_MS = 120_000;

const STICKER_SIZE = 512;
// O WhatsApp recusa figurinha estática muito pesada.
const MAX_STICKER_BYTES = 100 * 1024;

/** Erro com mensagem pronta para o usuário (bloqueio, cota, chave...). */
export class GeminiImageError extends Error {
  constructor(userMessage, detail = "") {
    super(userMessage);
    this.name = "GeminiImageError";
    this.detail = detail;
  }
}

export function isGeminiConfigured() {
  return !!GEMINI_API_KEY;
}

function describeHttpError(error) {
  const status = error.response?.status;
  const apiMessage = error.response?.data?.error?.message || error.message;

  if (status === 429) {
    return new GeminiImageError(
      "A IA atingiu o limite de uso agora. Tente de novo em alguns minutos.",
      apiMessage,
    );
  }

  if (status === 400 && /api key/i.test(apiMessage)) {
    return new GeminiImageError(
      "A chave da API do Gemini é inválida. Avise o dono do bot.",
      apiMessage,
    );
  }

  if (status === 401 || status === 403) {
    return new GeminiImageError(
      "A chave da API do Gemini não tem acesso à geração de imagens. Avise o dono do bot.",
      apiMessage,
    );
  }

  if (status === 404) {
    return new GeminiImageError(
      "O modelo de imagem do Gemini configurado não existe mais. Avise o dono do bot.",
      apiMessage,
    );
  }

  if (error.code === "ECONNABORTED") {
    return new GeminiImageError(
      "A IA demorou demais para responder. Tente de novo.",
      apiMessage,
    );
  }

  return new GeminiImageError(
    "Não consegui falar com a IA agora. Tente de novo daqui a pouco.",
    `${status || error.code || ""} ${apiMessage}`.trim(),
  );
}

/**
 * Pede uma imagem ao Gemini.
 *
 * @param {object} options
 * @param {string} options.prompt instrução completa para o modelo
 * @param {{buffer: Buffer, mimeType: string}} [options.image] imagem base (edição)
 * @returns {Promise<Buffer>} imagem gerada
 */
export async function generateGeminiImage({ prompt, image }) {
  if (!GEMINI_API_KEY) {
    throw new GeminiImageError(
      "A figurinha com IA ainda não foi configurada neste bot (falta a chave do Gemini).",
    );
  }

  const parts = [{ text: prompt }];

  if (image) {
    parts.push({
      inline_data: {
        mime_type: image.mimeType,
        data: image.buffer.toString("base64"),
      },
    });
  }

  let data;

  try {
    ({ data } = await axios.post(
      `${API_BASE_URL}/models/${GEMINI_IMAGE_MODEL}:generateContent`,
      {
        contents: [{ role: "user", parts }],
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"],
          imageConfig: { aspectRatio: "1:1" },
        },
      },
      {
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY,
        },
        timeout: REQUEST_TIMEOUT_MS,
      },
    ));
  } catch (error) {
    // Não repassa o erro do axios inteiro: ele carrega os headers com a chave.
    throw describeHttpError(error);
  }

  if (data?.promptFeedback?.blockReason) {
    throw new GeminiImageError(
      "A IA recusou esse pedido. Tente descrever de outro jeito.",
      data.promptFeedback.blockReason,
    );
  }

  const candidate = data?.candidates?.[0];
  const responseParts = candidate?.content?.parts || [];
  const imagePart = responseParts.find(
    (part) => part.inlineData?.data || part.inline_data?.data,
  );

  if (!imagePart) {
    const modelText = responseParts
      .map((part) => part.text)
      .filter(Boolean)
      .join(" ")
      .trim();

    throw new GeminiImageError(
      "A IA não devolveu imagem para esse pedido. Tente descrever de outro jeito.",
      `${candidate?.finishReason || "sem imagem"} ${modelText}`.trim(),
    );
  }

  const base64 = imagePart.inlineData?.data || imagePart.inline_data?.data;

  return Buffer.from(base64, "base64");
}

/**
 * Apaga o fundo chapado da imagem a partir das bordas.
 *
 * A cor do fundo é a média dos quatro cantos. Só some o que estiver ligado
 * à borda e for parecido com essa cor, então o contorno branco da figurinha
 * protege o desenho. A borda do recorte ganha transparência suave e perde o
 * reflexo verde.
 *
 * Se os cantos não tiverem a mesma cor, ou se quase nada (ou quase tudo)
 * sumir, o fundo não era chapado: devolve a imagem como veio, para não
 * estragar a figurinha.
 *
 * @param {Buffer} buffer
 * @returns {Promise<Buffer>} PNG com transparência
 */
export async function removeFlatBackground(buffer) {
  const { data, info } = await sharp(buffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const total = width * height;
  const pixel = (index) => index * 4;

  const corners = [0, width - 1, (height - 1) * width, total - 1];
  const key = [0, 1, 2].map(
    (channel) =>
      corners.reduce((sum, index) => sum + data[pixel(index) + channel], 0) /
      corners.length,
  );

  const distance = (index) => {
    const offset = pixel(index);
    return (
      Math.abs(data[offset] - key[0]) +
      Math.abs(data[offset + 1] - key[1]) +
      Math.abs(data[offset + 2] - key[2])
    );
  };

  const HARD = 110;
  const SOFT = 220;

  // Cantos com cores diferentes: não há fundo chapado para recortar.
  if (corners.some((index) => distance(index) > 60)) {
    return sharp(buffer).png().toBuffer();
  }

  const removed = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const tryAdd = (index) => {
    if (!removed[index] && distance(index) < HARD) {
      removed[index] = 1;
      queue[tail++] = index;
    }
  };

  for (let x = 0; x < width; x++) {
    tryAdd(x);
    tryAdd((height - 1) * width + x);
  }

  for (let y = 0; y < height; y++) {
    tryAdd(y * width);
    tryAdd(y * width + width - 1);
  }

  while (head < tail) {
    const index = queue[head++];
    const x = index % width;

    if (x > 0) tryAdd(index - 1);
    if (x < width - 1) tryAdd(index + 1);
    if (index >= width) tryAdd(index - width);
    if (index < total - width) tryAdd(index + width);
  }

  const removedRatio = tail / total;

  if (removedRatio < 0.03 || removedRatio > 0.97) {
    return sharp(buffer).png().toBuffer();
  }

  const greenKey = key[1] > key[0] + 40 && key[1] > key[2] + 40;

  for (let index = 0; index < total; index++) {
    const offset = pixel(index);

    if (removed[index]) {
      data[offset + 3] = 0;
      continue;
    }

    const x = index % width;
    const touchesRemoved =
      (x > 0 && removed[index - 1]) ||
      (x < width - 1 && removed[index + 1]) ||
      (index >= width && removed[index - width]) ||
      (index < total - width && removed[index + width]);

    if (!touchesRemoved) {
      continue;
    }

    const dist = distance(index);

    if (dist < SOFT) {
      data[offset + 3] = Math.round(
        (data[offset + 3] * (dist - HARD)) / (SOFT - HARD),
      );
    }

    if (greenKey) {
      const limit = Math.max(data[offset], data[offset + 2]);
      if (data[offset + 1] > limit) {
        data[offset + 1] = limit;
      }
    }
  }

  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

/**
 * Encaixa a imagem em 512x512 (sem esticar, com sobra transparente) e
 * converte para WebP, baixando a qualidade se passar do peso aceito.
 *
 * @param {Buffer} buffer
 * @returns {Promise<Buffer>} WebP pronto para receber os metadados
 */
export async function toStickerWebp(buffer) {
  const base = sharp(buffer).resize(STICKER_SIZE, STICKER_SIZE, {
    fit: "contain",
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  });

  let output = null;

  for (const quality of [90, 75, 60, 45]) {
    output = await base.clone().webp({ quality }).toBuffer();

    if (output.length <= MAX_STICKER_BYTES) {
      break;
    }
  }

  return output;
}
