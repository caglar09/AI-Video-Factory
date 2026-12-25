import { fork, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

// Gerçek makine kilidine dokunulmaz: çocuk süreçler geçici klasördeki kilidi kullanır.
const DIR = mkdtempSync(join(tmpdir(), "ys-rlock-race-"));
const LOCK = join(DIR, "render.lock");
const CHILDREN = 6;
const ROUNDS = 100;
const children: ChildProcess[] = [];

const next = (c: ChildProcess) => new Promise<string>((resolve, reject) => {
  const exit = (code: number | null) => reject(new Error(`çocuk süreç kapandı: ${code}`));
  c.once("exit", exit);
  c.once("message", (m) => (c.off("exit", exit), resolve(m as string)));
});

afterAll(() => {
  children.forEach((c) => c.kill());
  rmSync(DIR, { recursive: true, force: true });
});

describe("render kilidi: süreçler arası devralma", () => {
  it("ölü sahibin kilidini aynı anda isteyen süreçlerden yalnız biri devralır", async () => {
    const env = { ...process.env, YS_RENDER_LOCK: LOCK, LOCK_MODULE: new URL("../src/render-lock.ts", import.meta.url).href };
    for (let i = 0; i < CHILDREN; i++) children.push(fork(fileURLToPath(new URL("./render-lock-race.child.mjs", import.meta.url)), { env, execArgv: [] }));
    await Promise.all(children.map(next));

    const winners: number[] = [];
    for (let round = 0; round < ROUNDS; round++) {
      writeFileSync(LOCK, `${2 ** 22 + 12345}:eski`);
      const answers = children.map(next);
      children.forEach((c) => c.send("go"));
      const entered = (await Promise.all(answers)).flatMap((a, i) => (a === "in" ? [children[i]!] : []));
      winners.push(entered.length);
      const done = entered.map(next);
      entered.forEach((c) => c.send("release"));
      await Promise.all(done);
    }
    expect(winners.filter((n) => n !== 1)).toEqual([]);
  }, 30_000);
});
