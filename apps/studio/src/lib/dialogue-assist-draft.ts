import { DIALOGUE_LIMITS, spokenSeconds, type DialogueElement } from "@ys/core/dialogue";
import type { DialogueAssistRequest, DialogueAssistResult } from "@ys/pipeline/light";
import { dialogueView, EMPTY_ELEMENT, type DialogueChoices, type DialogueDraft, type ElementDraft, type ElementKind } from "./dialogue-draft";
import { foldName, nameAndWords, type DialogueSpeakerName } from "./dialogue-text";
import type { MessageKey } from "./i18n";

/*
 * Yeni bölüm formunda yapay zekâ önerisi: taslaktan istek kurulur, dönen öneriler taslağa tek tek uygulanır ya da geri
 * alınır. Taslak yalnız kabulle değişir; elle değiştirilen satırın üstüne eski öneri yazılmaz.
 */

/** Gönderilen ya da önerilen hali: kim, ne diyor, hangi notla. */
export interface Said { speaker: string; text: string; note: string }

export interface LineProposal {
  id: string;
  kind: "unchanged" | "changed" | "note" | "removed" | "added";
  reason: string;
  /** Gönderilen replik (eklenende yok); `raw` taslaktaki satırın kendisidir. */
  old?: Said & { raw: string };
  /** Önerilen replik (silinende yok). */
  next?: Said;
  applied: boolean;
  /** Uygulanan önerinin taslağa yazdığı satır. */
  written?: string;
  /** Silinen repliğe bağlı ekran öğeleri; geri alınınca yeniden bağlanır. */
  linked?: number[];
  /** Geri alınan silmede satırın konuşan seçimi. */
  who?: string;
}

export interface ElementProposal { id: string; element: DialogueElement; applied: boolean }

export interface DraftProposal {
  lines: LineProposal[];
  elements: ElementProposal[];
  /** Konuşan anahtarı → gönderilen ad: ad değişirse öneri eski sayılır. */
  names: Record<string, string>;
  /** Hepsi kabul edilirse yaklaşık süre. */
  seconds: number;
}

export interface AssistAsk {
  mode: "compose" | "revise";
  request: string;
  noteLang: string;
  targetSec: number;
  /** Yalnız bu repliklerin anahtarları değişsin; verilmezse hepsi. */
  only?: readonly string[];
}

/** Yardımcının şimdiki taslakla çalışmasını engelleyen neden (sunucunun da reddedeceği haller). */
export function assistBlocker(draft: DialogueDraft, choices: DialogueChoices): { key: MessageKey; vars?: Record<string, string | number> } | undefined {
  const { speakers, lines, unknown, missingSeries } = dialogueView(draft, choices);
  if (missingSeries) return { key: "dialogue-new.series.missing" };
  const cast = speakers.filter((s) => s.included);
  if (!cast.length || cast.length > DIALOGUE_LIMITS.speakers || cast.some((s) => !s.name)) return { key: "dialogue-assist.need.speakers" };
  if (new Set(cast.map((s) => foldName(s.name))).size < cast.length) return { key: "dialogue-new.need.duplicate" };
  if (unknown.length) return { key: "dialogue-new.need.unknown" };
  const unassigned = lines.filter((l) => !l.speaker).length;
  if (unassigned) return { key: "dialogue-new.need.who", vars: { n: unassigned } };
  const excluded = speakers.find((s) => !s.included && lines.some((l) => l.speaker === s.key));
  if (excluded) return { key: "dialogue-new.need.excluded", vars: { name: excluded.name } };
  if (lines.length > DIALOGUE_LIMITS.lines) return { key: "dialogue-new.need.tooMany", vars: { max: DIALOGUE_LIMITS.lines } };
  const long = lines.findIndex((l) => l.text.length > DIALOGUE_LIMITS.textMax);
  return long >= 0 ? { key: "dialogue-new.need.tooLong", vars: { n: long + 1, max: DIALOGUE_LIMITS.textMax } } : undefined;
}

const itemsOf = (element: ElementDraft): string[] => element.items.split("\n").map((i) => i.trim()).filter(Boolean);

/** `POST /api/dialogue/assist` gövdesi ve sonucu taslağa bağlamak için gönderilenler. */
export function assistRequest(draft: DialogueDraft, choices: DialogueChoices, ask: AssistAsk) {
  const { record, lang, speakers, lines } = dialogueView(draft, choices);
  const cast = speakers.filter((s) => s.included);
  const idOf = new Map(cast.map((s, i) => [s.key, `sp${i + 1}`]));
  const sent = lines.map((line, i) => ({
    id: `l${i + 1}`,
    key: line.key,
    raw: line.key.slice(0, line.key.lastIndexOf("#")),
    speaker: line.speaker!,
    text: line.text,
    note: draft.notes[line.key]?.trim() ?? "",
  }));
  const only = ask.only && new Set(ask.only);
  const picked = only && sent.filter((s) => only.has(s.key)).map((s) => s.id);
  const elements = draft.elements.filter((e) => e.text.trim()).map((e) => {
    const items = itemsOf(e);
    return { text: e.text, ...(e.kind ? { kind: e.kind } : {}), ...(items.length ? { items } : {}) };
  });
  const body: DialogueAssistRequest = {
    mode: ask.mode,
    request: ask.request.trim(),
    ...(record ? { seriesId: record.id } : {}),
    speakers: cast.map((s) => ({ id: idOf.get(s.key)!, name: s.name, ...(s.characterId ? { character: s.characterId } : {}) })),
    lang,
    noteLang: ask.noteLang,
    targetSec: ask.targetSec,
    ...(ask.mode === "revise" ? { lines: sent.map((s) => ({ id: s.id, speaker: idOf.get(s.speaker)!, text: s.text, ...(s.note ? { note: s.note } : {}) })) } : {}),
    ...(picked && picked.length < sent.length ? { selectedIds: picked } : {}),
    ...(elements.length ? { elements } : {}),
  };
  return { body, sent, keys: new Map(cast.map((s) => [idOf.get(s.key)!, s.key])), names: Object.fromEntries(cast.map((s) => [s.key, s.name])) };
}

export function proposalOf(result: DialogueAssistResult, request: ReturnType<typeof assistRequest>): DraftProposal {
  const sent = new Map(request.sent.map((s) => [s.id, s]));
  return {
    names: request.names,
    seconds: result.seconds,
    elements: result.elements.map((element) => ({ id: element.id, element, applied: false })),
    lines: result.suggestions.map((suggestion): LineProposal => {
      const { line, kind } = suggestion;
      const before = kind === "added" ? undefined : sent.get(line.id)!;
      const old = before && { speaker: before.speaker, text: before.text, note: before.note, raw: before.raw };
      const next = kind === "removed" || kind === "unchanged" ? undefined
        : { speaker: request.keys.get(line.speaker)!, text: line.text, note: line.note?.trim() || (old?.note ?? "") };
      return { id: line.id, kind, reason: kind === "unchanged" ? "" : suggestion.reason, ...(old ? { old } : {}), ...(next ? { next } : {}), applied: false };
    }),
  };
}

interface Row { raw: string; key?: string; note: string; who: string }

/** Taslağın satırları: boş olmayan her satır anahtarını ve nota, konuşana dair seçimini taşır. */
function rowsOf(draft: DialogueDraft): Row[] {
  if (!draft.text) return [];
  const seen = new Map<string, number>();
  return draft.text.split("\n").map((raw) => {
    const line = raw.trim();
    if (!line) return { raw, note: "", who: "" };
    const at = (seen.get(line) ?? 0) + 1;
    seen.set(line, at);
    const key = `${line}#${at}`;
    return { raw, key, note: draft.notes[key] ?? "", who: draft.who[key] ?? "" };
  });
}

/** Satırlardan taslak: araya satır girip çıkınca anahtarlar kayar; not, konuşan ve öğe bağları satırıyla taşınır. */
function writeRows(draft: DialogueDraft, rows: readonly Row[]): DialogueDraft {
  const seen = new Map<string, number>();
  const moved = new Map<string, string>();
  const notes: Record<string, string> = {};
  const who: Record<string, string> = {};
  for (const row of rows) {
    const line = row.raw.trim();
    if (!line) continue;
    const at = (seen.get(line) ?? 0) + 1;
    seen.set(line, at);
    const key = `${line}#${at}`;
    if (row.key) moved.set(row.key, key);
    if (row.note) notes[key] = row.note;
    if (row.who) who[key] = row.who;
  }
  return {
    ...draft, notes, who,
    text: rows.map((row) => row.raw).join("\n"),
    elements: draft.elements.map((e) => (e.line ? { ...e, line: moved.get(e.line) ?? "" } : e)),
  };
}

/** Önerinin taslakta şu an durması beklenen hali; taslakta olmaması gerekiyorsa yok. */
function present(entry: LineProposal): (Said & { raw: string }) | undefined {
  if (!entry.applied) return entry.old;
  return entry.next && { ...entry.next, raw: entry.written! };
}

interface Place { rows: Row[]; draft: DialogueDraft; choices: DialogueChoices }

const placeOf = (draft: DialogueDraft, choices: DialogueChoices): Place => ({ rows: rowsOf(draft), draft, choices });

/**
 * Bir önerinin satırı taslakta: aynı yazılı satırlardan kaçıncısı olduğu, ondan önceki önerilerin şimdiki haline göre
 * sayılır.
 */
function findRow(place: Place, proposal: DraftProposal, index: number): number | undefined {
  const wanted = present(proposal.lines[index]!);
  if (!wanted) return undefined;
  let skip = proposal.lines.slice(0, index).filter((entry) => present(entry)?.raw === wanted.raw).length;
  for (const [i, row] of place.rows.entries()) {
    if (row.raw.trim() === wanted.raw && !skip--) return i;
  }
  return undefined;
}

/** Konuşan, gönderildiği adla hâlâ bölümde mi. */
function sameSpeaker(place: Place, proposal: DraftProposal, key: string): boolean {
  return dialogueView(place.draft, place.choices).speakers.some((s) => s.key === key && s.included && s.name === proposal.names[key]);
}

/** Satır beklenen halinde mi: aynı konuşan, aynı söz; öneri nota dokunuyorsa aynı not. */
function untouched(place: Place, proposal: DraftProposal, index: number, at: number): boolean {
  const entry = proposal.lines[index]!;
  const wanted = present(entry)!;
  const row = place.rows[at]!;
  const line = dialogueView(place.draft, place.choices).lines.find((l) => l.key === row.key);
  if (!line || line.speaker !== wanted.speaker || line.text !== wanted.text) return false;
  const touchesNote = entry.kind === "removed" || entry.old?.note !== entry.next?.note;
  return !touchesNote || row.note.trim() === wanted.note;
}

/** Sözü taslağa yazar: satırda ad yazıyorsa o yazım korunur; ad okunamayacaksa konuşan ayrıca seçilir. */
function writeLine(said: Said, names: readonly DialogueSpeakerName[], was: string | undefined, alone: boolean): { raw: string; who: string } {
  const speaker = names.find((s) => s.key === said.speaker)!;
  const prefix = was === undefined ? (alone ? undefined : speaker.name) : nameAndWords(was).name;
  if (prefix !== undefined) {
    const raw = `${prefix}: ${said.text}`;
    if (nameAndWords(raw).name === prefix) return { raw, who: "" };
  }
  // Adsız satır: söz "Ad: …" gibi okunacaksa konuşan adı öne yazılır.
  if (nameAndWords(said.text).name) return { raw: `${speaker.name}: ${said.text}`, who: "" };
  return { raw: said.text, who: alone ? "" : said.speaker };
}

/** Yeni ya da geri gelen satırın yeri: taslakta duran önceki önerinin ardı, yoksa sonrakinin önü, o da yoksa son. */
function insertAt(place: Place, proposal: DraftProposal, index: number): number {
  for (let i = index - 1; i >= 0; i--) {
    const at = findRow(place, proposal, i);
    if (at !== undefined) return at + 1;
  }
  for (let i = index + 1; i < proposal.lines.length; i++) {
    const at = findRow(place, proposal, i);
    if (at !== undefined) return at;
  }
  let end = place.rows.length;
  while (end && !place.rows[end - 1]!.raw.trim()) end--;
  return end;
}

export interface Step { draft: DialogueDraft; proposal: DraftProposal }

const step = (place: Place, proposal: DraftProposal, index: number, rows: Row[], patch: Partial<LineProposal>, draft = place.draft): Step => ({
  draft: writeRows(draft, rows),
  proposal: { ...proposal, lines: proposal.lines.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)) },
});

/** Adı yazılmamış satırlar tek konuşanındır: öyle yazılmışsa yenisine de ad yazılmaz. */
function bare(place: Place): boolean {
  const { speakers, lines } = dialogueView(place.draft, place.choices);
  return speakers.filter((s) => s.included).length === 1 && lines.every((l) => !nameAndWords(l.key.slice(0, l.key.lastIndexOf("#"))).name);
}

/** Öneriyi uygular; taslak o satırda elle değişmişse `undefined`. */
export function acceptLine(draft: DialogueDraft, choices: DialogueChoices, proposal: DraftProposal, index: number): Step | undefined {
  const entry = proposal.lines[index]!;
  const place = placeOf(draft, choices);
  const names = dialogueView(draft, choices).speakers;
  if (entry.next && !sameSpeaker(place, proposal, entry.next.speaker)) return undefined;
  if (entry.kind === "added") {
    if (dialogueView(draft, choices).lines.length >= DIALOGUE_LIMITS.lines) return undefined;
    const { raw, who } = writeLine(entry.next!, names, undefined, bare(place));
    const rows = place.rows.toSpliced(insertAt(place, proposal, index), 0, { raw, note: entry.next!.note, who });
    return step(place, proposal, index, rows, { applied: true, written: raw });
  }
  const at = findRow(place, proposal, index);
  if (at === undefined || !untouched(place, proposal, index, at)) return undefined;
  const row = place.rows[at]!;
  if (entry.kind === "removed") {
    const linked = draft.elements.flatMap((e, i) => (e.line === row.key ? [i] : []));
    return step(place, proposal, index, place.rows.toSpliced(at, 1), { applied: true, linked, who: row.who });
  }
  const next = entry.next!;
  const written = next.text === entry.old!.text ? { raw: row.raw, who: row.who } : writeLine(next, names, row.raw, !row.who);
  const note = entry.old!.note === next.note ? row.note : next.note;
  return step(place, proposal, index, place.rows.with(at, { ...row, ...written, note }), { applied: true, written: written.raw.trim() });
}

/** Kabul edilen öneriyi geri alır; kabulden sonra elle değiştirilen satıra dokunmaz. */
export function undoLine(draft: DialogueDraft, choices: DialogueChoices, proposal: DraftProposal, index: number): Step | undefined {
  const entry = proposal.lines[index]!;
  const place = placeOf(draft, choices);
  if (entry.kind === "removed") {
    const old = entry.old!;
    const rows = place.rows.toSpliced(insertAt(place, proposal, index), 0, { raw: old.raw, key: "\n", note: old.note, who: entry.who! });
    const elements = draft.elements.map((e, i) => (entry.linked!.includes(i) && !e.line ? { ...e, line: "\n" } : e));
    return step(place, proposal, index, rows, { applied: false }, { ...draft, elements });
  }
  const at = findRow(place, proposal, index);
  if (at === undefined || !untouched(place, proposal, index, at)) return undefined;
  if (entry.kind === "added") return step(place, proposal, index, place.rows.toSpliced(at, 1), { applied: false, written: undefined });
  const row = place.rows[at]!;
  const old = entry.old!;
  const note = old.note === entry.next!.note ? row.note : old.note;
  // Adsız satırda konuşan seçimi satırla birlikte durur.
  const who = nameAndWords(old.raw).name ? "" : row.who;
  return step(place, proposal, index, place.rows.with(at, { ...row, raw: old.raw, note, who }), { applied: false, written: undefined });
}

/** Önerilen ekran metni, öğe listesinin satırı olarak. */
export const proposedElement = (element: DialogueElement): ElementDraft => ({ ...EMPTY_ELEMENT, text: element.text, kind: (element.kind ?? "") as ElementKind, items: (element.items ?? []).join("\n") });

export function acceptElement(draft: DialogueDraft, proposal: DraftProposal, index: number): Step | undefined {
  if (draft.elements.length >= DIALOGUE_LIMITS.elements) return undefined;
  return {
    draft: { ...draft, elements: [...draft.elements, proposedElement(proposal.elements[index]!.element)] },
    proposal: { ...proposal, elements: proposal.elements.map((e, i) => (i === index ? { ...e, applied: true } : e)) },
  };
}

/** Eklenen öğe olduğu gibi duruyorsa kaldırılır; düzeltilmişse kalır. */
export function undoElement(draft: DialogueDraft, proposal: DraftProposal, index: number): Step | undefined {
  const wanted = JSON.stringify(proposedElement(proposal.elements[index]!.element));
  const at = draft.elements.findIndex((e) => JSON.stringify(e) === wanted);
  if (at < 0) return undefined;
  return {
    draft: { ...draft, elements: draft.elements.toSpliced(at, 1) },
    proposal: { ...proposal, elements: proposal.elements.map((e, i) => (i === index ? { ...e, applied: false } : e)) },
  };
}

/** Uygulanabilen her öneriyi sırayla uygular; elle değişen satırlar atlanır. */
export function acceptAll(draft: DialogueDraft, choices: DialogueChoices, proposal: DraftProposal): Step {
  let now: Step = { draft, proposal };
  proposal.lines.forEach((entry, i) => {
    if (entry.kind !== "unchanged" && !entry.applied) now = acceptLine(now.draft, choices, now.proposal, i) ?? now;
  });
  proposal.elements.forEach((entry, i) => {
    if (!entry.applied) now = acceptElement(now.draft, now.proposal, i) ?? now;
  });
  return now;
}

/** Taslaktaki repliklerin yaklaşık süresi. */
export function draftSeconds(draft: DialogueDraft, choices: DialogueChoices): number {
  const { lines } = dialogueView(draft, choices);
  return lines.length ? spokenSeconds(lines) : 0;
}
