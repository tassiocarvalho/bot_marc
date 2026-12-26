/**
 * Figurinhas do RPG: o pet do /pet vestido para a batalha. 🎨⚔️
 *
 * Tudo desenhado em SVG por código (sem imagens externas) e convertido para
 * WebP 512x512 pelo sharp, reaproveitando o desenho do pet (pet-art.js).
 * As camadas são: aura de fundo, armadura, arma, escudo, efeitos da pose e
 * plaquinha com o nome.
 *
 * Cache em disco: cada combinação visual vira um hash; se o arquivo já
 * existe, só é lido de volta. Renderiza de novo apenas quando algo muda.
 *
 * @author bot_marc
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { buildPetSvg } from "./pet-art.js";
import { getRpgDir } from "./rpg.js";

const INK = "#2B2B33";
const CACHE_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

export const POSES = ["normal", "ataque", "vitoria"];

// ───────────────────────── ARMAS (lado direito) ─────────────────────────
export const WEAPON_SVG = {
  adaga: `<g transform="translate(404 330) rotate(-35)">
      <path d="M-9 0 L0 -118 L9 0 Z" fill="#E8A15A" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
      <path d="M0 -112 L0 -10" stroke="#FFD6A8" stroke-width="3"/>
      <rect x="-26" y="0" width="52" height="12" rx="6" fill="#8B5A2B" stroke="${INK}" stroke-width="5"/>
      <rect x="-8" y="12" width="16" height="40" rx="6" fill="#5C3A1E" stroke="${INK}" stroke-width="5"/>
    </g>`,
  espada: `<g transform="translate(408 350) rotate(-30)">
      <path d="M-13 0 L-13 -168 L0 -196 L13 -168 L13 0 Z" fill="#DDE3EA" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
      <path d="M0 -186 L0 -8" stroke="#FFFFFF" stroke-width="4"/>
      <path d="M-44 0 Q0 16 44 0 L44 14 Q0 30 -44 14 Z" fill="#C99400" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
      <rect x="-9" y="20" width="18" height="46" rx="7" fill="#6B3E1E" stroke="${INK}" stroke-width="5"/>
      <circle cy="74" r="11" fill="#FFD43B" stroke="${INK}" stroke-width="5"/>
    </g>`,
  arco: `<g transform="translate(432 330)">
      <path d="M-14 -140 Q74 0 -14 140" fill="none" stroke="#8B5A2B" stroke-width="16" stroke-linecap="round"/>
      <path d="M-14 -140 Q74 0 -14 140" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round" opacity="0.4"/>
      <path d="M-14 -140 L-14 140" stroke="#F1F3F5" stroke-width="4"/>
      <path d="M-46 0 L46 0" stroke="#6B3E1E" stroke-width="7" stroke-linecap="round"/>
      <path d="M46 0 L24 -12 L24 12 Z" fill="#ADB5BD" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
      <path d="M-46 0 L-62 -12 M-46 0 L-62 12" stroke="#E03131" stroke-width="6" stroke-linecap="round"/>
    </g>`,
  cajado: `<g transform="translate(420 300) rotate(12)">
      <rect x="-10" y="-120" width="20" height="290" rx="10" fill="#7A4A24" stroke="${INK}" stroke-width="5"/>
      <path d="M-26 -120 Q0 -96 26 -120 L18 -140 Q0 -128 -18 -140 Z" fill="#8B5A2B" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
      <circle cy="-164" r="40" fill="#74C0FC" opacity="0.35"/>
      <circle cy="-164" r="28" fill="#4DABF7" stroke="${INK}" stroke-width="5"/>
      <circle cx="-9" cy="-174" r="9" fill="#FFFFFF" opacity="0.85"/>
    </g>`,
  lamina: `<g transform="translate(404 360) rotate(-28)">
      <path d="M-18 0 L-22 -150 Q-8 -200 0 -226 Q24 -190 22 -150 L18 0 Z" fill="#C92A2A" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
      <path d="M-8 -20 L-10 -150 Q0 -190 6 -206" fill="none" stroke="#FFA8A8" stroke-width="5" stroke-linecap="round"/>
      <path d="M-56 -4 L-30 -22 L0 -6 L30 -22 L56 -4 L30 14 L0 4 L-30 14 Z" fill="#343A40" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
      <rect x="-10" y="12" width="20" height="50" rx="8" fill="#212529" stroke="${INK}" stroke-width="5"/>
      <circle cy="70" r="12" fill="#FF6B6B" stroke="${INK}" stroke-width="5"/>
    </g>`,
  machado: `<g transform="translate(410 356) rotate(-22)">
      <rect x="-8" y="-150" width="16" height="304" rx="8" fill="#6B3E1E" stroke="${INK}" stroke-width="5"/>
      <path d="M6 -150 Q92 -148 100 -64 Q58 -90 6 -88 Z" fill="#CED4DA" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
      <path d="M-6 -150 Q-92 -148 -100 -64 Q-58 -90 -6 -88 Z" fill="#ADB5BD" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
      <path d="M12 -140 Q72 -136 88 -78" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" opacity="0.7"/>
      <circle cy="154" r="11" fill="#5C3A1E" stroke="${INK}" stroke-width="5"/>
    </g>`,
  gladio: `<g transform="translate(408 352) rotate(-30)">
      <path d="M-13 0 L-13 -178 L0 -208 L13 -178 L13 0 Z" fill="#FFE066" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
      <path d="M0 -16 L-9 -68 L7 -92 L-7 -140 L0 -198" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M-46 0 Q0 16 46 0 L46 14 Q0 30 -46 14 Z" fill="#495057" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
      <rect x="-9" y="20" width="18" height="48" rx="7" fill="#343A40" stroke="${INK}" stroke-width="5"/>
      <circle cy="76" r="11" fill="#FFD43B" stroke="${INK}" stroke-width="5"/>
    </g>`,
  juizo: `<g transform="translate(404 360) rotate(-27)">
      <circle cy="-150" r="72" fill="#7048E8" opacity="0.22"/>
      <path d="M-18 0 L-20 -150 Q-10 -210 0 -238 Q12 -210 20 -150 L18 0 Z" fill="#2B2140" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
      <path d="M0 -14 L0 -226" stroke="#B197FC" stroke-width="5" stroke-linecap="round"/>
      <path d="M-10 -40 L-12 -150 Q-4 -202 2 -216" fill="none" stroke="#845EF7" stroke-width="4" stroke-linecap="round" opacity="0.85"/>
      <path d="M-60 -4 L-32 -24 L0 -6 L32 -24 L60 -4 L32 16 L0 4 L-32 16 Z" fill="#12101A" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
      <rect x="-10" y="12" width="20" height="54" rx="8" fill="#2B2140" stroke="${INK}" stroke-width="5"/>
      <circle cy="72" r="13" fill="#9775FA" stroke="${INK}" stroke-width="5"/>
    </g>`,
};

// ───────────────────────── ARMADURAS (sobre o corpo) ─────────────────────────
const PLATE = "M170 356 Q256 330 342 356 L332 436 Q256 470 180 436 Z";

export const ARMOR_SVG = {
  couro: `<path d="${PLATE}" fill="#A0522D" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M200 372 Q256 356 312 372" fill="none" stroke="#6B3410" stroke-width="5" stroke-dasharray="10 8"/>
    <path d="M196 420 Q256 440 316 420" fill="none" stroke="#6B3410" stroke-width="5" stroke-dasharray="10 8"/>`,
  malha: `<path d="${PLATE}" fill="#ADB5BD" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
    <g fill="none" stroke="#6C757D" stroke-width="3">
      ${Array.from({ length: 4 }, (_, row) =>
        Array.from({ length: 7 }, (_, col) => `<circle cx="${196 + col * 20 + (row % 2) * 10}" cy="${372 + row * 18}" r="7"/>`).join(""),
      ).join("")}
    </g>`,
  aco: `<path d="${PLATE}" fill="#DEE2E6" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M256 340 L256 456" stroke="#868E96" stroke-width="5"/>
    <path d="M186 392 Q256 378 326 392" fill="none" stroke="#868E96" stroke-width="5"/>
    <g fill="#868E96"><circle cx="196" cy="368" r="6"/><circle cx="316" cy="368" r="6"/><circle cx="204" cy="428" r="6"/><circle cx="308" cy="428" r="6"/></g>
    <path d="M206 362 Q232 354 246 356" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round" opacity="0.8"/>`,
  manto: `<path d="M150 330 Q256 300 362 330 L396 470 Q256 446 116 470 Z" fill="#3B1E6E" stroke="${INK}" stroke-width="6" stroke-linejoin="round" opacity="0.95"/>
    <path d="M150 330 Q256 300 362 330" fill="none" stroke="#9775FA" stroke-width="8" stroke-linecap="round"/>
    <g fill="#E5DBFF"><circle cx="200" cy="392" r="4"/><circle cx="300" cy="410" r="5"/><circle cx="250" cy="440" r="3"/><circle cx="330" cy="370" r="3"/><circle cx="180" cy="440" r="3"/></g>`,
  dragao: `<path d="${PLATE}" fill="#E03131" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
    <g fill="#A61E1E" stroke="${INK}" stroke-width="3">
      ${Array.from({ length: 3 }, (_, row) =>
        Array.from({ length: 5 }, (_, col) => `<path d="M${196 + col * 28 + (row % 2) * 14} ${372 + row * 22} q14 18 28 0" />`).join(""),
      ).join("")}
    </g>
    <path d="M170 356 L150 330 L190 346 Z M342 356 L362 330 L322 346 Z" fill="#FFD43B" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>`,
  egide: `<path d="${PLATE}" fill="#2F9E44" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M256 338 L256 458" stroke="#2B8A3E" stroke-width="5"/>
    <g fill="none" stroke="#FFD43B" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
      <path d="M206 372 L206 406 M196 386 L218 386"/>
      <path d="M306 372 L318 406 M318 372 L306 406"/>
      <path d="M244 422 L268 422 M256 410 L256 436"/>
    </g>`,
  colosso: `<path d="${PLATE}" fill="#868E96" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
    <path d="M220 348 L238 392 L214 422 M298 348 L286 396 L308 430" fill="none" stroke="#495057" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M256 340 L252 460" stroke="#495057" stroke-width="4"/>
    <g fill="#CED4DA" stroke="${INK}" stroke-width="3"><circle cx="196" cy="366" r="7"/><circle cx="316" cy="366" r="7"/><circle cx="200" cy="432" r="7"/><circle cx="312" cy="432" r="7"/></g>`,
  celestial: `<path d="${PLATE}" fill="#FFF3BF" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M170 356 Q256 330 342 356" fill="none" stroke="#FFD43B" stroke-width="8" stroke-linecap="round"/>
    <path d="M256 340 L269 372 L304 376 L279 400 L287 434 L256 415 L225 434 L233 400 L208 376 L243 372 Z" fill="#FFD43B" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    <g fill="#FFFFFF"><circle cx="198" cy="422" r="4"/><circle cx="318" cy="414" r="4"/><circle cx="300" cy="356" r="3"/></g>`,
};

// ───────────────────────── ESCUDO (lado esquerdo) ─────────────────────────
const SHIELD_SVG = `<g transform="translate(104 392)">
    <path d="M0 -70 L58 -50 Q60 30 0 76 Q-60 30 -58 -50 Z" fill="#1C7ED6" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M0 -50 L38 -36 Q40 22 0 54 Q-40 22 -38 -36 Z" fill="#74C0FC" opacity="0.6"/>
    <path d="M0 -40 L0 44 M-30 0 L30 0" stroke="#FFD43B" stroke-width="9" stroke-linecap="round"/>
  </g>`;

const DIVINE_AURA = `<circle cx="256" cy="300" r="236" fill="none" stroke="#FFE066" stroke-width="10" opacity="0.7"/>
  <circle cx="256" cy="300" r="222" fill="#FFF9DB" opacity="0.35"/>`;

// ───────────────────────── POSES ─────────────────────────
function rays(color, opacity) {
  return `<g opacity="${opacity}">${Array.from({ length: 12 }, (_, i) => {
    const angle = (i * 30 * Math.PI) / 180;
    const x = 256 + Math.cos(angle) * 300;
    const y = 280 + Math.sin(angle) * 300;
    const x2 = 256 + Math.cos(angle + 0.18) * 300;
    const y2 = 280 + Math.sin(angle + 0.18) * 300;
    return `<path d="M256 280 L${x.toFixed(0)} ${y.toFixed(0)} L${x2.toFixed(0)} ${y2.toFixed(0)} Z" fill="${color}"/>`;
  }).join("")}</g>`;
}

const sparkle = (x, y, r, color) =>
  `<path d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r} Z" fill="${color}" stroke="${INK}" stroke-width="3"/>`;

function poseLayers(pose, weapon) {
  if (pose === "ataque") {
    const fire =
      weapon === "lamina"
        ? `<path d="M300 300 Q380 270 470 300 Q400 312 470 330 Q380 336 300 316 Z" fill="#FF922B" stroke="#E8590C" stroke-width="5" stroke-linejoin="round"/>
           <path d="M310 306 Q370 292 430 306 Q380 314 310 312 Z" fill="#FFE066"/>`
        : "";
    return {
      background: `<circle cx="256" cy="290" r="230" fill="#FFE3E3" opacity="0.8"/>${rays("#FF8787", 0.35)}`,
      overlay: `${fire}
        <path d="M330 120 Q470 200 420 360" fill="none" stroke="#FFFFFF" stroke-width="16" stroke-linecap="round" opacity="0.9"/>
        <path d="M330 120 Q470 200 420 360" fill="none" stroke="#FA5252" stroke-width="6" stroke-linecap="round"/>
        <path d="M60 110 L96 146 M84 92 L108 132 M40 150 L86 168" stroke="#FA5252" stroke-width="8" stroke-linecap="round"/>`,
      mood: "brincando",
    };
  }

  if (pose === "vitoria") {
    return {
      background: `<circle cx="256" cy="290" r="236" fill="#FFF3BF" opacity="0.9"/>${rays("#FFD43B", 0.45)}`,
      overlay: `${sparkle(70, 90, 22, "#FFE066")}${sparkle(440, 80, 26, "#FFE066")}${sparkle(462, 250, 16, "#FFFFFF")}${sparkle(52, 260, 16, "#FFFFFF")}
        <g transform="translate(256 46)">
          <rect x="-150" y="-30" width="300" height="60" rx="30" fill="#F59F00" stroke="${INK}" stroke-width="6"/>
          <text y="13" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="34" fill="#FFFFFF">LEVEL UP!</text>
        </g>`,
      mood: "amor",
    };
  }

  return { background: "", overlay: "", mood: null };
}

const TROPHY = `<g transform="translate(452 64)">
    <path d="M-26 -24 L26 -24 L22 8 Q0 26 -22 8 Z" fill="#FFD43B" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
    <path d="M-26 -16 Q-46 -14 -40 4 Q-34 14 -20 8 M26 -16 Q46 -14 40 4 Q34 14 20 8" fill="none" stroke="${INK}" stroke-width="5"/>
    <rect x="-8" y="14" width="16" height="14" fill="#C99400" stroke="${INK}" stroke-width="4"/>
    <rect x="-22" y="28" width="44" height="12" rx="4" fill="#C99400" stroke="${INK}" stroke-width="4"/>
  </g>`;

/**
 * Monta o SVG do herói.
 *
 * @param {object} options
 * @param {object} options.pet        pet do /pet (especie, cor, nivel, nome)
 * @param {string|null} options.weapon id da arma equipada
 * @param {string|null} options.armor  id da armadura equipada
 * @param {boolean} options.shield      escudo comum ativo (gold.js)
 * @param {boolean} options.divine      escudo divino ativo
 * @param {boolean} options.champion    top 1 do /r rank
 * @param {string} options.pose         normal | ataque | vitoria
 * @param {number} options.heroLevel    nível do herói no RPG
 */
export function buildHeroSvg({ pet, weapon, armor, shield, divine, champion, pose = "normal", heroLevel }) {
  const effect = poseLayers(pose, weapon);
  const mood = effect.mood || "feliz";

  return buildPetSvg({
    species: pet.especie,
    color: pet.cor,
    mood,
    level: pet.nivel,
    background: `${divine ? DIVINE_AURA : ""}${effect.background}`,
    front: `${ARMOR_SVG[armor] || ""}${shield || divine ? SHIELD_SVG : ""}${WEAPON_SVG[weapon] || ""}`,
    overlay: `${effect.overlay}${champion ? TROPHY : ""}`,
    tagText: `${pet.nome} · Herói Nv.${heroLevel}`,
  });
}

/** Hash da combinação visual: muda só quando algo na figurinha muda. */
export function visualHash(options) {
  const { pet, weapon, armor, shield, divine, champion, pose, heroLevel } = options;
  const key = JSON.stringify([
    pet.especie,
    pet.cor,
    pet.nivel,
    pet.nome,
    weapon || "",
    armor || "",
    !!shield,
    !!divine,
    !!champion,
    pose || "normal",
    heroLevel,
  ]);
  return crypto.createHash("sha1").update(key).digest("hex").slice(0, 20);
}

const cacheDir = () => path.join(getRpgDir(), "_cache");

function cleanOldCache() {
  const dir = cacheDir();
  if (!fs.existsSync(dir)) return;
  const limit = Date.now() - CACHE_MAX_AGE;
  for (const file of fs.readdirSync(dir)) {
    const full = path.join(dir, file);
    try {
      if (fs.statSync(full).mtimeMs < limit) fs.unlinkSync(full);
    } catch {
      // arquivo sumiu no meio do caminho: tudo bem
    }
  }
}

/**
 * Figurinha WebP 512x512 do herói. Usa o cache em disco quando possível.
 *
 * @returns {Promise<{buffer: Buffer, cached: boolean}>}
 */
export async function renderHeroSticker(options) {
  const dir = cacheDir();
  const file = path.join(dir, `${visualHash(options)}.webp`);

  if (fs.existsSync(file)) {
    const now = new Date();
    fs.utimesSync(file, now, now);
    return { buffer: fs.readFileSync(file), cached: true };
  }

  const buffer = await sharp(Buffer.from(buildHeroSvg(options)))
    .resize(512, 512)
    .webp({ quality: 90 })
    .toBuffer();

  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, buffer);
  if (Math.random() < 0.05) cleanOldCache();

  return { buffer, cached: false };
}
