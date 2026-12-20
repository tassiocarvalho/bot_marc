import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { describe, it } from "node:test";
import {
  commandName,
  createProcessLimiter,
  execFile,
} from "../utils/heavyProcess.js";

describe("ffmpeg sem travar a VM", () => {
  it("reconhece o programa no comando", () => {
    assert.equal(commandName("ffmpeg"), "ffmpeg");
    assert.equal(commandName('ffmpeg -y -i "a b.mp4" out.webp'), "ffmpeg");
    assert.equal(commandName('"C:\\Program Files\\FFmpeg\\ffmpeg.exe" -i x'), "ffmpeg");
    assert.equal(commandName("/usr/local/bin/yt-dlp"), "yt-dlp");
    assert.equal(commandName("ls -la"), "ls");
  });

  it("roda só o número de vagas por vez e libera quando acaba", () => {
    const limiter = createProcessLimiter(1);
    const started = [];
    const fake = (name) => () => {
      const child = new EventEmitter();
      child.name = name;
      started.push(child);
      return child;
    };

    const first = limiter.run(fake("a"));
    const second = limiter.run(fake("b"));

    assert.equal(first.name, "a");
    assert.equal(second, undefined);
    assert.deepEqual(started.map((c) => c.name), ["a"]);
    assert.equal(limiter.waiting, 1);

    first.emit("close", 0);
    assert.deepEqual(started.map((c) => c.name), ["a", "b"]);

    // "error" e "close" do mesmo processo liberam a vaga uma vez só.
    started[1].emit("error", new Error("ENOENT"));
    started[1].emit("close", 1);
    assert.equal(limiter.running, 0);
  });

  it("falha ao abrir não prende a vaga", () => {
    const limiter = createProcessLimiter(1);

    assert.throws(() =>
      limiter.run(() => {
        throw new Error("argumento inválido");
      }),
    );
    assert.equal(limiter.running, 0);
  });

  it("outros programas rodam direto, com o mesmo callback", async () => {
    const output = await new Promise((resolve, reject) =>
      execFile(process.execPath, ["-e", "process.stdout.write('ok')"], (error, stdout) =>
        error ? reject(error) : resolve(stdout),
      ),
    );
    assert.equal(output, "ok");
  });
});
