import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findContentBox } from "../services/borderCrop.js";

const SIDE = 360;

/** Quadro cinza: `paint(x, y)` dá o brilho de cada pixel. */
const frame = (paint) => {
  const buffer = Buffer.alloc(SIDE * SIDE);
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) buffer[y * SIDE + x] = paint(x, y);
  }
  return buffer;
};

/** Conteúdo com textura, para não parecer cor chapada. */
const content = (x, y) => 90 + ((x * 7 + y * 13) % 120);
const letterbox = (top, bottom) => (x, y) =>
  y < top || y >= bottom ? 0 : content(x, y);

describe("tarja preta da figurinha", () => {
  it("corta tarja em cima e embaixo", () => {
    const box = findContentBox([frame(letterbox(60, 300))]);
    assert.deepEqual(box, { x: 0, y: 60 / SIDE, w: 1, h: 240 / SIDE });
  });

  it("corta tarja nos lados", () => {
    const box = findContentBox([
      frame((x, y) => (x < 120 || x >= 240 ? 0 : content(x, y))),
    ]);
    assert.deepEqual(box, { x: 120 / SIDE, y: 0, w: 120 / SIDE, h: 1 });
  });

  it("começo preto (fade) não estraga a tarja dos outros quadros", () => {
    const box = findContentBox([frame(() => 0), frame(letterbox(60, 300))]);
    assert.equal(box.h, 240 / SIDE);
  });

  it("não corta foto normal", () => {
    assert.equal(findContentBox([frame(content)]), null);
  });

  it("não corta preto só de um lado (céu à noite)", () => {
    assert.equal(findContentBox([frame(letterbox(80, SIDE))]), null);
  });

  it("não corta lados muito diferentes", () => {
    assert.equal(findContentBox([frame(letterbox(100, 340))]), null);
  });

  it("não corta cinza escuro de cena (não é preto de tarja)", () => {
    const box = findContentBox([
      frame((x, y) => (y < 60 || y >= 300 ? 16 : content(x, y))),
    ]);
    assert.equal(box, null);
  });

  it("não corta quando o conteúdo vem escurecendo (vinheta/degradê)", () => {
    const fade = (x, y) => {
      const distance = Math.min(y - 60, 299 - y);
      if (distance < 0) return 0;
      return Math.min(content(x, y), distance * 2);
    };
    assert.equal(findContentBox([frame(fade)]), null);
  });

  it("não corta fundo preto nos quatro lados (meme com texto)", () => {
    const box = findContentBox([
      frame((x, y) => (x >= 60 && x < 300 && y >= 140 && y < 220 ? 255 : 0)),
    ]);
    assert.equal(box, null);
  });

  it("não corta imagem toda escura", () => {
    assert.equal(findContentBox([frame(() => 0)]), null);
    assert.equal(
      findContentBox([frame((x, y) => (y < 60 || y >= 300 ? 0 : 25))]),
      null,
    );
  });
});
