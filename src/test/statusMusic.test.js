import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WarningError } from "../errors/index.js";
import {
  STATUS_MUSIC_CLIP_SECONDS,
  parseMusicRequest,
  splitPhraseAndMusic,
} from "../services/statusMusicParse.js";

describe("statusMusic: separar frase e música", () => {
  it("separa na primeira barra", () => {
    assert.deepEqual(splitPhraseAndMusic("gente sou eu ai/billie jean"), {
      phrase: "gente sou eu ai",
      music: "billie jean",
    });
  });

  it("sem barra, não tem música", () => {
    assert.deepEqual(splitPhraseAndMusic("só uma frase"), {
      phrase: "só uma frase",
      music: null,
    });
  });

  it("barra sem nada depois não vira música", () => {
    assert.deepEqual(splitPhraseAndMusic("frase/   "), {
      phrase: "frase",
      music: null,
    });
  });

  it("barras extras ficam na parte da música", () => {
    assert.deepEqual(splitPhraseAndMusic("a/b/c"), { phrase: "a", music: "b/c" });
  });
});

describe("statusMusic: ler o pedido da música", () => {
  it("só o nome: clipe padrão do começo", () => {
    assert.deepEqual(parseMusicRequest("billie jean"), {
      query: "billie jean",
      start: 0,
      duration: STATUS_MUSIC_CLIP_SECONDS,
    });
  });

  it("nome + tempo de início", () => {
    assert.deepEqual(parseMusicRequest("billie jean 0:10"), {
      query: "billie jean",
      start: 10,
      duration: STATUS_MUSIC_CLIP_SECONDS,
    });
  });

  it("aceita o tempo entre parênteses", () => {
    assert.deepEqual(parseMusicRequest("billie jean (1:05)"), {
      query: "billie jean",
      start: 65,
      duration: STATUS_MUSIC_CLIP_SECONDS,
    });
  });

  it("intervalo define a duração, limitada ao clipe", () => {
    assert.equal(parseMusicRequest("música 0:10-0:20").duration, 10);
    assert.equal(parseMusicRequest("música 0:10-0:50").duration, STATUS_MUSIC_CLIP_SECONDS);
  });

  it("sem nome da música, reclama", () => {
    assert.throws(() => parseMusicRequest("0:10"), WarningError);
  });

  it("fim antes do começo, reclama", () => {
    assert.throws(() => parseMusicRequest("música 0:40-0:10"), WarningError);
  });
});
