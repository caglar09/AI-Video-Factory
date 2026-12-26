import { randomUUID } from "node:crypto";
import { agentSpendOf, dialogueWriter, type AgentDeps, type AgentResult, type DialogueWriterInput, type DialogueWriterOut } from "@ys/agents";
import { activeMembers, DIALOGUE_LIMITS as LIMIT, DialogueAssistSchema, dialogueWordBudget, LocalizedError, msg, usd, voiceForLang, type DialogueElement, type DialogueLine, type SeriesRecord } from "@ys/core";
import type { CostLedger } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import { dialogueSeconds } from "./dialogue.ts";
import type { AssistSpeaker, DialogueAssistRequest, DialogueAssistResult, DialogueSuggestion } from "./dialogue-assist-types.ts";
import { loadSeries } from "./series-store.ts";
import { loadAgentSettings } from "./settings.ts";

export interface DialogueAssistDeps {
  store: AssetStore;
  ledger: CostLedger;
  agentDeps?: AgentDeps;
  writer?: (input: DialogueWriterInput, deps: AgentDeps) => Promise<AgentResult<DialogueWriterOut>>;
}

const fold = (name: string): string => name.trim().toLocaleLowerCase("tr");
/** Bir replik tek satırdır: modelin satır kırdığı yerler boşluk olur. */
const oneLine = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, " ").trim();
const primary = (lang: string): string => lang.split("-")[0]!;

/**
 * Serili isteğin konuşanları. Verilmişse onlar (bölüm kadronun bir bölümünü kullanabilir, kimlikler ekranındır) ve
 * eksik rol ya da ses seriden tamamlanır; verilmemişse serinin etkin kadrosu. Öncelik `fillFromSeries` ile aynı:
 * istekte yazan kazanır, konuşan etkin kadrodan olmalıdır.
 */
function seriesSpeakers(given: AssistSpeaker[] | undefined, series: SeriesRecord, lang: string): AssistSpeaker[] {
  const members = activeMembers(series);
  if (!given) return members.slice(0, LIMIT.speakers).map((m, i) => ({ id: `sp${i + 1}`, name: m.name, role: m.role, character: m.characterId, voice: voiceForLang(m.voices, lang) }));
  return given.map((speaker) => {
    const member = members.find((m) => (speaker.character ? m.characterId === speaker.character : fold(m.name) === fold(speaker.name)));
    if (!member) throw new LocalizedError(msg("err.series.notInCast", { name: speaker.name }));
    return { id: speaker.id, name: member.name, role: speaker.role ?? member.role, character: member.characterId, voice: speaker.voice ?? voiceForLang(member.voices, lang) };
  });
}

type Proposal = DialogueWriterOut["lines"][number];

/** Düzeltmede bir eski replik için öneri; seçilmemiş ya da değişmeyen replik olduğu gibi döner. */
function reviewLine(old: DialogueLine, proposal: Proposal | undefined, removable: boolean): DialogueSuggestion {
  const reason = proposal?.reason?.trim() ?? "";
  if (proposal?.removed && removable) return { kind: "removed", line: old, reason };
  const text = oneLine(proposal?.text ?? "");
  const note = proposal?.note?.trim();
  const renoted = Boolean(note) && note !== (old.note?.trim() ?? "");
  const line = { ...old, ...(renoted ? { note } : {}) };
  const before = old.note === undefined ? {} : { oldNote: old.note };
  if (text && !proposal!.removed && text !== oneLine(old.text)) return { kind: "changed", line: { ...line, text }, oldText: old.text, ...before, reason };
  return renoted && !proposal!.removed ? { kind: "note", line, ...before, reason } : { kind: "unchanged", line: old };
}

/** Ekran metninin aynı olup olmadığı: büyük-küçük harf ve boşluk farkı sayılmaz. */
const sameText = (a: string): string => fold(a).replace(/\s+/g, " ");

/** Yeni ekran metni önerileri: boş ve zaten duran metin atılır, sınır aşılmaz. Kimlikler eskilerin ardından gelir. */
function newElements(proposed: DialogueWriterOut["elements"], existing: readonly { text: string }[]): DialogueElement[] {
  const seen = new Set(existing.map((e) => sameText(e.text)));
  const added: DialogueElement[] = [];
  for (const element of proposed ?? []) {
    if (!element.text.trim() || element.items?.some((item) => !item.trim()) || seen.has(sameText(element.text))) continue;
    if (existing.length + added.length >= LIMIT.elements) break;
    seen.add(sameText(element.text));
    added.push({ ...element, id: `e${existing.length + added.length + 1}` });
  }
  return added;
}

/** Hiçbir bölüm veya seri kaydını değiştirmeden, yalnız incelenebilir öneri döndürür. */
export async function assistDialogue(raw: unknown, deps: DialogueAssistDeps): Promise<DialogueAssistResult> {
  const parsed = DialogueAssistSchema.safeParse(raw);
  const invalid = (): never => { throw new LocalizedError(msg("err.dialogue.invalid", { what: "assist" })); };
  const unusable = (): never => { throw new LocalizedError(msg("err.dialogue.unusable")); };
  if (!parsed.success) return invalid();
  const input: DialogueAssistRequest = parsed.data;
  const series = input.seriesId ? await loadSeries(deps.store, input.seriesId) : undefined;
  const lang = input.lang ?? series?.lang;
  if (!lang) return invalid();
  const speakers = series ? seriesSpeakers(input.speakers, series, lang) : input.speakers;
  if (!speakers?.length || new Set(speakers.map((s) => s.id)).size !== speakers.length || new Set(speakers.map((s) => fold(s.name))).size !== speakers.length) return invalid();
  const existing = input.lines ?? [];
  const known = new Set(speakers.map((s) => s.id));
  const ids = new Set(existing.map((l) => l.id));
  if ((input.mode === "revise" && !existing.length) || ids.size !== existing.length || existing.some((l) => !known.has(l.speaker)) || input.selectedIds?.some((x) => !ids.has(x))) return invalid();
  const settings = await loadAgentSettings(deps.store);
  const agentDeps = { ...settings, ...deps.agentDeps, models: { ...settings.models, ...deps.agentDeps?.models } };
  const location = input.location ?? series?.setting;
  const tempo = input.tempo ?? series?.format.tempo;
  const kept = input.elements ?? [];
  const writerInput: DialogueWriterInput = {
    mode: input.mode, request: input.request, speakers: speakers.map(({ id, name, role }) => ({ id, name, role })), lang, noteLang: input.noteLang,
    targetSec: input.targetSec, wordBudget: dialogueWordBudget(input.targetSec), location, tempo,
    ...(input.mode === "revise" ? { lines: existing, selectedIds: input.selectedIds, keepLines: input.keepLines } : {}),
    ...(kept.length ? { existingElements: kept.map(({ text, kind, items }) => ({ text, kind, items })) } : {}),
  };
  const requestHash = `dialogue-assist:${randomUUID()}`;
  let result: AgentResult<DialogueWriterOut>;
  try { result = await (deps.writer ?? dialogueWriter)(writerInput, agentDeps); }
  catch (error) {
    for (const spent of agentSpendOf(error)) await deps.ledger.record({ at: new Date().toISOString(), stage: "dialogue-assist", refId: "dialogue-writer", providerId: `claude:${spent.model}`, capability: "llm", estimateMicros: usd(spent.costUsd), cacheHit: false, requestHash });
    throw error;
  }
  for (const spent of agentSpendOf(result)) await deps.ledger.record({ at: new Date().toISOString(), stage: "dialogue-assist", refId: "dialogue-writer", providerId: `claude:${spent.model}`, capability: "llm", estimateMicros: usd(spent.costUsd), cacheHit: false, requestHash, durationMs: result.durationMs });
  if (primary(result.data.lang) !== primary(lang)) return unusable();
  // Model kimlik yerine adı yazarsa (adlar benzersizdir) replik düşmez.
  const byName = new Map(speakers.map((s) => [fold(s.name), s.id]));
  const proposals = result.data.lines.map((p) => ({ ...p, speaker: known.has(p.speaker) ? p.speaker : byName.get(fold(p.speaker)) ?? p.speaker }));
  const selected = input.selectedIds && new Set(input.selectedIds);
  // Yeni replikler: düzeltmede kimliksiz olanlar (seçim ya da `keepLines` varsa hiç), yazmada hepsi.
  let count = input.mode === "compose" ? 0 : existing.length;
  let n = 0;
  const added: { after: string; suggestion: DialogueSuggestion }[] = [];
  for (const proposal of proposals) {
    const text = oneLine(proposal.text);
    if ((input.mode === "revise" && (selected || input.keepLines || proposal.id)) || proposal.removed || !known.has(proposal.speaker) || !text || count >= LIMIT.lines) continue;
    while (ids.has(`l${++n}`)) { /* kimlikler çakışmasın */ }
    const line = { id: `l${n}`, speaker: proposal.speaker, text, ...(proposal.note?.trim() ? { note: proposal.note.trim() } : {}) };
    ids.add(line.id); count++;
    added.push({ after: proposal.after?.trim() ?? "", suggestion: { kind: "added", line, reason: proposal.reason?.trim() ?? "" } });
  }
  const suggestions: DialogueSuggestion[] = [];
  if (input.mode === "revise") {
    const anchors = new Set(existing.map((l) => l.id));
    const following = (anchor: string): DialogueSuggestion[] => added.filter((a) => a.after === anchor).map((a) => a.suggestion);
    // "start" adında bir replik varsa o kimlik kazanır.
    if (!anchors.has("start")) suggestions.push(...following("start"));
    for (const old of existing) {
      const proposal = !selected || selected.has(old.id) ? proposals.find((p) => p.id === old.id && p.speaker === old.speaker) : undefined;
      suggestions.push(reviewLine(old, proposal, !input.keepLines && existing.length > 1), ...following(old.id));
    }
    // Yeri söylenmeyen ya da bilinmeyen replik sona düşer.
    suggestions.push(...added.filter((a) => a.after !== "start" && !anchors.has(a.after)).map((a) => a.suggestion));
  } else {
    suggestions.push(...added.map((a) => a.suggestion));
  }
  const lines = suggestions.flatMap((s) => (s.kind === "removed" ? [] : [s.line]));
  if (!lines.length) return unusable();
  const elements = newElements(result.data.elements, kept);
  const all = [...kept.map((e, i) => ({ ...e, id: `e${i + 1}` })), ...elements];
  const seconds = dialogueSeconds({ speakers: [], scenes: [{ lines }] });
  return {
    mode: input.mode,
    dialogue: { speakers, lines, scenes: [{ ...(location ? { location } : {}), lines }], ...(all.length ? { elements: all } : {}), ...(tempo ? { tempo } : {}) },
    suggestions, elements, seconds, costUsd: result.costUsd,
  };
}
