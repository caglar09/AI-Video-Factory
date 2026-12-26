import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, it, vi } from "vitest";
import { InMemoryLedger } from "@ys/media-gateway";
import { MemStore } from "../../../packages/pipeline/test/pipeline-harness.ts";
import { dialogueCommand } from "../src/dialogue.ts";

const dir = mkdtempSync(join(tmpdir(), "ys-dialogue-cli-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
it("dosyayı ve seçenekleri öneriye iletir, yalnız diyalog JSON yazdırır", async () => {
  const file = join(dir, "request.json");
  writeFileSync(file, JSON.stringify({ request: "old" }));
  const dialogue = { speakers: [], lines: [], scenes: [] };
  const assist = vi.fn(async (_input: unknown) => ({ mode: "compose" as const, dialogue, suggestions: [], elements: [], seconds: 5, costUsd: 0 }));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const print = vi.fn(), deps = { store: new MemStore(), ledger: new InMemoryLedger(), assist, print };
  await dialogueCommand(deps, "write", { file, note: "new", lang: "en", sec: "30", series: "abcdefgh" });
  expect(assist.mock.calls[0]![0]).toMatchObject({ mode: "compose", request: "new", lang: "en", targetSec: 30, seriesId: "abcdefgh" });
  expect(JSON.parse(print.mock.calls[0]![0])).toEqual(dialogue);
  expect(JSON.parse(String(log.mock.calls[0]![0]))).toMatchObject({ suggestions: [], elements: [], seconds: 5 });
  await dialogueCommand(deps, "revise", { file });
  expect(assist.mock.calls[1]![0]).toMatchObject({ mode: "revise" });
  await expect(dialogueCommand(deps, "bad", { file })).rejects.toThrow();
  await expect(dialogueCommand(deps, "write", {})).rejects.toThrow();
  await expect(dialogueCommand(deps, "write", { file: dir })).rejects.toThrow();
  writeFileSync(file, "[]");
  await expect(dialogueCommand(deps, "write", { file })).rejects.toThrow();
  log.mockRestore();
});

it("varsayılan servisi sahte modelle çağırır", async () => {
  const file = join(dir, "default.json");
  writeFileSync(file, JSON.stringify({ request: "Hi", lang: "en", noteLang: "tr", targetSec: 30, speakers: [{ id: "sp1", name: "Ada" }] }));
  const queryFn = (() => (async function* () { yield { type: "result", subtype: "success", is_error: false, structured_output: { lang: "en", lines: [{ speaker: "sp1", text: "Hello" }] }, total_cost_usd: 0, duration_ms: 1 }; })()) as any;
  const print = vi.fn();
  await dialogueCommand({ store: new MemStore(), ledger: new InMemoryLedger(), agentDeps: { queryFn }, print } as any, "write", { file });
  expect(JSON.parse(print.mock.calls[0]![0]).lines[0].text).toBe("Hello");
});
