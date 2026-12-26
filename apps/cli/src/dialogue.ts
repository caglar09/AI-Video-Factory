import { readFile } from "node:fs/promises";
import { LocalizedError, msg } from "@ys/core";
import { assistDialogue, type DialogueAssistResult } from "@ys/pipeline/service";
import type { CostLedger } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";

export async function dialogueCommand(deps: { store: AssetStore; ledger: CostLedger; print: (text: string) => void; assist?: typeof assistDialogue }, sub: string | undefined, options: { file?: string; note?: string; lang?: string; sec?: string; series?: string }): Promise<void> {
  if ((sub !== "write" && sub !== "revise") || !options.file) throw new LocalizedError(msg("err.dialogue.invalid", { what: "dialogue write|revise --file" }));
  let raw: unknown;
  try { raw = JSON.parse(await readFile(options.file, "utf8")); } catch { throw new LocalizedError(msg("api.badJson")); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new LocalizedError(msg("api.badJson"));
  const request = { ...raw, mode: sub === "write" ? "compose" : "revise", ...(options.note ? { request: options.note } : {}), ...(options.lang ? { lang: options.lang } : {}), ...(options.sec ? { targetSec: Number(options.sec) } : {}), ...(options.series ? { seriesId: options.series } : {}) };
  const result: DialogueAssistResult = await (deps.assist ?? assistDialogue)(request, deps);
  console.error(JSON.stringify({ suggestions: result.suggestions, elements: result.elements, seconds: result.seconds, costUsd: result.costUsd }, null, 2));
  deps.print(JSON.stringify(result.dialogue, null, 2));
}
