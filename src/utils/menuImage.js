/**
 * Imagem do /menu por grupo.
 *
 * Cada grupo pode ter a sua (trocada com /set-menu-image pelos admins).
 * Sem imagem própria, vale a padrão do bot em assets/images/bot_marc.png.
 *
 * @author bot_marc
 */
import fs from "node:fs";
import path from "node:path";
import { ASSETS_DIR, DATABASE_DIR } from "../config.js";

export const DEFAULT_MENU_IMAGE = path.join(ASSETS_DIR, "images", "bot_marc.png");

const MENU_IMAGES_DIR = path.join(DATABASE_DIR, "menu-images");

export function groupMenuImagePath(groupId) {
  const safeName = String(groupId).replace(/[^a-zA-Z0-9]/g, "_");
  return path.join(MENU_IMAGES_DIR, `${safeName}.png`);
}

/** Caminho da imagem do menu deste chat: a do grupo ou a padrão. */
export function menuImageFor(groupId) {
  const custom = groupMenuImagePath(groupId);
  return fs.existsSync(custom) ? custom : DEFAULT_MENU_IMAGE;
}

/** Salva a imagem (arquivo temporário) como a do menu deste grupo. */
export async function saveGroupMenuImage(groupId, sourcePath) {
  await fs.promises.mkdir(MENU_IMAGES_DIR, { recursive: true });
  await fs.promises.copyFile(sourcePath, groupMenuImagePath(groupId));
}

/** Volta o grupo para a imagem padrão. Retorna false se já estava nela. */
export async function resetGroupMenuImage(groupId) {
  const custom = groupMenuImagePath(groupId);

  if (!fs.existsSync(custom)) {
    return false;
  }

  await fs.promises.unlink(custom);
  return true;
}
