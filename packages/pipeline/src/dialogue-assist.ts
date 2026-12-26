import { randomUUID } from "node:crypto";
import { agentSpendOf, dialogueWriter, type AgentDeps, type AgentResult, type DialogueWriterInput, type DialogueWriterOut } from "@ys/agents";
import { activeMembers, DIALOGUE_LIMITS as LIMIT, DialogueAssistSchema, LocalizedError, msg, usd, voiceForLang, type DialogueLine } from "@ys/core";
import type { CostLedger } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import { dialogueSeconds } from "./dialogue.ts";
import type { DialogueAssistRequest, DialogueAssistResult, DialogueSuggestion } from "./dialogue-assist-types.ts";
import { loadSeries } from "./series-store.ts";
import { loadAgentSettings } from "./settings.ts";

export interface DialogueAssistDeps {
  store: AssetStore;
  ledger: CostLedger;
  agentDeps?: AgentDeps;
  writer?: (input: DialogueWriterInput, deps: AgentDeps) => Promise<AgentResult<DialogueWriterOut>>;
}

/** Hiçbir bölüm veya seri kaydını değiştirmeden, yalnız incelenebilir öneri döndürür. */
export async function assistDialogue(raw: unknown, deps: DialogueAssistDeps): Promise<DialogueAssistResult> {
  const parsed = DialogueAssistSchema.safeParse(raw);
  const invalid = (): never => { throw new LocalizedError(msg("err.dialogue.invalid", { what: "assist" })); };
  if (!parsed.success) return invalid();
  const input: DialogueAssistRequest = parsed.data;
  const series = input.seriesId ? await loadSeries(deps.store, input.seriesId) : undefined;
  const lang = series?.lang ?? input.lang;
  const speakers = series ? activeMembers(series).map((member, i) => ({ id: `sp${i + 1}`, name: member.name, role: member.role, character: member.characterId, voice: voiceForLang(member.voices, series.lang) })) : input.speakers;
  if (!lang || !speakers?.length || speakers.length > LIMIT.speakers || new Set(speakers.map((s) => s.id)).size !== speakers.length || new Set(speakers.map((s) => s.name.toLowerCase())).size !== speakers.length) return invalid();
  const existing = input.lines ?? [];
  const known = new Set(speakers.map((s) => s.id));
  const ids = new Set(existing.map((l) => l.id));
  if ((input.mode === "revise" && !existing.length) || ids.size !== existing.length || existing.some((l) => !known.has(l.speaker)) || input.selectedIds?.some((x) => !ids.has(x))) return invalid();
  const settings = await loadAgentSettings(deps.store);
  const agentDeps = { ...settings, ...deps.agentDeps, models: { ...settings.models, ...deps.agentDeps?.models } };
  const writerInput: DialogueWriterInput = { mode: input.mode, request: input.request, speakers, lang, noteLang: input.noteLang, targetSec: input.targetSec, location: series?.setting ?? input.location, tempo: series?.format.tempo ?? input.tempo, ...(input.mode === "revise" ? { lines: existing, selectedIds: input.selectedIds } : {}) };
  const requestHash = `dialogue-assist:${randomUUID()}`;
  let result: AgentResult<DialogueWriterOut>;
  try { result = await (deps.writer ?? dialogueWriter)(writerInput, agentDeps); }
  catch (error) {
    for (const spent of agentSpendOf(error)) await deps.ledger.record({ at: new Date().toISOString(), stage: "dialogue-assist", refId: "dialogue-writer", providerId: `claude:${spent.model}`, capability: "llm", estimateMicros: usd(spent.costUsd), cacheHit: false, requestHash });
    throw error;
  }
  for (const spent of agentSpendOf(result)) await deps.ledger.record({ at: new Date().toISOString(), stage: "dialogue-assist", refId: "dialogue-writer", providerId: `claude:${spent.model}`, capability: "llm", estimateMicros: usd(spent.costUsd), cacheHit: false, requestHash, durationMs: result.durationMs });
  if (result.data.lang !== lang) return invalid();
  const selected = input.selectedIds && new Set(input.selectedIds);
  const proposals = result.data.lines;
  const suggestions: DialogueSuggestion[] = [];
  const lines: DialogueLine[] = [];
  if (input.mode === "revise") {
    for (const old of existing) {
      const proposal = (!selected || selected.has(old.id)) ? proposals.find((p) => p.id === old.id && p.speaker === old.speaker) : undefined;
      const text = proposal?.text.trim();
      const reason = proposal?.reason?.trim() ?? "";
      if (proposal?.removed && existing.length > 1) suggestions.push({ kind: "removed", line: old, reason });
      else if (text && text !== old.text.trim()) {
        const revised = { ...old, text, ...(proposal?.note?.trim() ? { note: proposal.note.trim() } : {}) };
        lines.push(revised); suggestions.push({ kind: "changed", line: revised, oldText: old.text, reason });
      } else { lines.push(old); suggestions.push({ kind: "unchanged", line: old }); }
    }
  }
  let n = 0;
  for (const proposal of proposals) {
    if ((input.mode === "revise" && (selected || proposal.id)) || proposal.removed || !known.has(proposal.speaker) || !proposal.text.trim() || lines.length >= LIMIT.lines) continue;
    while (ids.has(`l${++n}`)) { /* kimlikler çakışmasın */ }
    const next = { id: `l${n}`, speaker: proposal.speaker, text: proposal.text.trim(), ...(proposal.note?.trim() ? { note: proposal.note.trim() } : {}) };
    ids.add(next.id); lines.push(next); suggestions.push({ kind: "added", line: next, reason: proposal.reason?.trim() ?? "" });
  }
  if (!lines.length) return invalid();
  const elements = input.mode === "compose" ? result.data.elements?.filter((e) => e.text.trim() && (!e.items || e.items.every((item) => item.trim()))).map((e, i) => ({ ...e, id: `e${i + 1}` })) : undefined;
  const tempo = series?.format.tempo ?? input.tempo;
  const seconds = dialogueSeconds({ speakers: [], scenes: [{ lines }] });
  return { mode: input.mode, dialogue: { speakers, lines, scenes: [{ ...(writerInput.location ? { location: writerInput.location } : {}), lines }], ...(elements?.length ? { elements } : {}), ...(tempo ? { tempo } : {}) }, suggestions, seconds, costUsd: result.costUsd };
}
