import { DIALOGUE_LIMITS, voiceForLang, type DialogueElement, type VoicePick } from "@ys/core/dialogue";
import { activeMembers, type SeriesRecord } from "@ys/core/series";
import type { EpisodeInput } from "@ys/pipeline/light";
import type { CastCharacter } from "../app/series/types";
import { foldName, resolveDialogue, unknownNames, type DraftLine } from "./dialogue-text";
import type { MessageKey } from "./i18n";

/*
 * Yeni diyalog bölümünün taslağı: video aracının taslağı içinde durur. Konuşanlar seriden ya da kütüphaneden gelir;
 * istek gövdesi ve eksikler buradan hesaplanır.
 */

export type ElementKind = "" | "card" | "strip" | "list" | "label";

export interface ElementDraft {
  text: string;
  kind: ElementKind;
  /** Liste maddeleri, satır satır. */
  items: string;
  /** Konuşanın anahtarı ya da boş. */
  speaker: string;
  /** Repliğin anahtarı (`DraftLine.key`) ya da boş. */
  line: string;
  note: string;
  /** Yalnız repliği olmayan kayıtlı öğede sahne; formda seçilmez, kayıtta korunur. */
  scene?: string;
}

export interface CastDraft {
  /** Kütüphane karakteri; boşsa ekranda görünmeyen anlatıcı. */
  characterId: string;
  name: string;
}

export interface DialogueDraft {
  /** Seri kimliği; boşsa serisiz. */
  series: string;
  /** Seriden bu bölüme alınmayan karakterler. */
  out: string[];
  /** Serisiz bölümün konuşanları. */
  cast: CastDraft[];
  /** Bu bölüm için seçilen ses, konuşan anahtarıyla. */
  voices: Record<string, VoicePick>;
  title: string;
  text: string;
  names: Record<string, string>;
  who: Record<string, string>;
  notes: Record<string, string>;
  elements: ElementDraft[];
  /** Boşsa serinin ya da varsayılan. */
  lang: string;
  aspect: "" | "16:9" | "9:16" | "1:1";
}

export const EMPTY_DIALOGUE: DialogueDraft = {
  series: "", out: [], cast: [{ characterId: "", name: "" }], voices: {}, title: "", text: "",
  names: {}, who: {}, notes: {}, elements: [], lang: "", aspect: "",
};

export const EMPTY_ELEMENT: ElementDraft = { text: "", kind: "", items: "", speaker: "", line: "", note: "" };

export interface Speaker {
  /** Seride karakter kimliği; serisizde sıra. */
  key: string;
  name: string;
  characterId?: string;
  /** Karakterin ya da serinin bu dildeki sesi. */
  own?: VoicePick;
  /** Bölümde kullanılacak ses. */
  voice?: VoicePick;
  included: boolean;
}

export interface DialogueChoices {
  cast: readonly CastCharacter[];
  series: readonly SeriesRecord[];
}

/**
 * Seri seçimi (boş = serisiz): yalnız kadroya ait seçimler sıfırlanır, yazılan diyalog kalır. Kadrosu dörtten büyük
 * seride ilk dört karakter seçili gelir.
 */
export function withSeries(draft: DialogueDraft, series: string, record?: SeriesRecord): DialogueDraft {
  return {
    ...draft, series, out: record ? activeMembers(record).slice(DIALOGUE_LIMITS.speakers).map((m) => m.characterId) : [],
    voices: {}, names: {}, who: {}, lang: "", aspect: "", elements: draft.elements.map((e) => ({ ...e, speaker: "" })),
  };
}

/** Önceki diyalog videosundan dolgu. Sözler yalnız "Buna benzer üret"te gelir. */
export function dialogueDraftOf(input: EpisodeInput, again: boolean): DialogueDraft {
  const { speakers, scenes, elements = [] } = input.dialogue!;
  const series = input.seriesSetup?.id ?? "";
  const nameOf = new Map(speakers.map((s) => [s.id, s.name]));
  const seen = new Map<string, number>();
  const notes: Record<string, string> = {};
  const keys = new Map<string, string>();
  const text: string[] = [];
  for (const [i, line] of scenes.flatMap((scene) => scene.lines).entries()) {
    const written = `${nameOf.get(line.speaker) ?? line.speaker}: ${line.text}`.trim();
    const at = (seen.get(written) ?? 0) + 1;
    seen.set(written, at);
    text.push(written);
    keys.set(`l${i + 1}`, `${written}#${at}`);
    if (line.note) notes[`${written}#${at}`] = line.note;
  }
  const speakerKey = new Map(speakers.map((s, i) => [s.id, series ? s.characterId ?? "" : String(i)]));
  return {
    ...EMPTY_DIALOGUE,
    series,
    ...(series ? {} : {
      cast: speakers.map((s) => ({ characterId: s.characterId ?? "", name: s.name })),
      voices: Object.fromEntries(speakers.map((s, i) => [String(i), s.voice])),
    }),
    lang: input.lang,
    aspect: input.width === input.height ? "1:1" : input.width > input.height ? "16:9" : "9:16",
    ...(again ? {
      title: input.topic,
      text: text.join("\n"),
      notes,
      elements: elements.map((e) => ({
        text: e.text, kind: e.kind ?? "", items: (e.items ?? []).join("\n"),
        speaker: speakerKey.get(e.speaker ?? "") ?? "", line: keys.get(e.line ?? "") ?? "", note: e.note ?? "",
      })),
    } : {}),
  };
}

export function dialogueView(draft: DialogueDraft, choices: DialogueChoices) {
  const record = choices.series.find((one) => one.id === draft.series);
  const lang = draft.lang || record?.lang || "tr";
  const aspect = draft.aspect || record?.aspect || "9:16";
  const byId = new Map(choices.cast.map((c) => [c.id, c]));
  const speakers: Speaker[] = record
    ? record.cast.filter((m) => m.active).map((m) => {
        const own = voiceForLang(m.voices, lang);
        return { key: m.characterId, name: m.name, characterId: m.characterId, own, voice: draft.voices[m.characterId] ?? own, included: !draft.out.includes(m.characterId) };
      })
    : draft.cast.map((entry, i) => {
        const character = byId.get(entry.characterId);
        const own = voiceForLang(character?.voices, lang);
        const key = String(i);
        return { key, name: entry.name.trim(), ...(entry.characterId ? { characterId: entry.characterId } : {}), own, voice: draft.voices[key] ?? own, included: true };
      });
  // Ad eşleşmesi bütün konuşanlarla yapılır: bölüme alınmayanın repliği "bilinmeyen ad" değil, açık bir uyarıdır.
  const named = speakers.filter((s) => s.name);
  const present = named.filter((s) => s.included);
  const lines: DraftLine[] = resolveDialogue(draft.text, named, draft.names, draft.who, present.length === 1 ? present[0]!.key : undefined);
  return { record, lang, aspect, speakers, lines, unknown: unknownNames(lines), missingSeries: Boolean(draft.series) && !record };
}

export type DialogueView = ReturnType<typeof dialogueView>;

export interface DialogueProblem { key: MessageKey; vars?: Record<string, string | number> }

type Need = "speakers" | "character" | "duplicate" | "style" | "voice" | "lines" | "unknown" | "who" | "excluded" | "tooMany" | "tooLong" | "element";
const need = (key: Need, vars?: Record<string, string | number>): DialogueProblem => ({ key: `dialogue-new.need.${key}`, ...(vars ? { vars } : {}) });

export function dialogueProblem(draft: DialogueDraft, choices: DialogueChoices): DialogueProblem | undefined {
  const { record, speakers, lines, unknown, missingSeries } = dialogueView(draft, choices);
  if (missingSeries) return { key: "dialogue-new.series.missing" };
  const cast = speakers.filter((s) => s.included);
  if (!cast.length || cast.length > DIALOGUE_LIMITS.speakers) return need("speakers");
  if (!record) {
    if (cast.some((s) => !s.name)) return need("character");
    const ids = cast.flatMap((s) => s.characterId ?? []);
    if (new Set(cast.map((s) => foldName(s.name))).size < cast.length || new Set(ids).size < ids.length) return need("duplicate");
    const styles = ids.map((id) => choices.cast.find((c) => c.id === id)).map((c) => `${c?.pack}/${c?.lineStyle}`);
    if (new Set(styles).size > 1) return need("style");
  }
  if (!lines.length) return need("lines");
  if (unknown.length) return need("unknown");
  const unassigned = lines.filter((l) => !l.speaker).length;
  if (unassigned) return need("who", { n: unassigned });
  const excluded = speakers.find((s) => !s.included && lines.some((l) => l.speaker === s.key));
  if (excluded) return need("excluded", { name: excluded.name });
  if (lines.length > DIALOGUE_LIMITS.lines) return need("tooMany", { max: DIALOGUE_LIMITS.lines });
  const long = lines.findIndex((l) => l.text.length > DIALOGUE_LIMITS.textMax);
  if (long >= 0) return need("tooLong", { n: long + 1, max: DIALOGUE_LIMITS.textMax });
  const silent = cast.find((s) => !s.voice);
  if (silent) return need("voice", { name: silent.name });
  return draft.elements.some((e) => !e.text.trim()) ? need("element") : undefined;
}

/** Liste maddeleri: yalnız liste (ya da biçimi ajana bırakılan) öğede, satır satır. */
const itemsOf = (e: ElementDraft): string[] => (e.kind === "list" || e.kind === "" ? e.items.split("\n").map((i) => i.trim()).filter(Boolean) : []);

/** Kayıtlı öğe, düzeltme formunun satırı olarak (konuşan ve replik kimlikleriyle). */
export const elementDraftOf = (e: DialogueElement): ElementDraft => ({
  text: e.text, kind: e.kind ?? "", items: (e.items ?? []).join("\n"),
  speaker: e.speaker ?? "", line: e.line ?? "", note: e.note ?? "",
  ...(e.scene && !e.line ? { scene: e.scene } : {}),
});

/** `set-elements` isteğindeki öğe: boş alanlar yazılmaz; repliği seçiliyse sahnesi repliğindir. */
export function elementRequest(e: ElementDraft) {
  const items = itemsOf(e);
  return {
    text: e.text,
    ...(e.kind ? { kind: e.kind } : {}),
    ...(items.length ? { items } : {}),
    ...(e.speaker ? { speaker: e.speaker } : {}),
    ...(e.line ? { line: e.line } : e.scene ? { scene: e.scene } : {}),
    ...(e.note.trim() ? { note: e.note.trim() } : {}),
  };
}

/** `POST /api/episodes` gövdesinin diyalog kısmı. */
export function dialogueRequest(draft: DialogueDraft, choices: DialogueChoices) {
  const { record, lang, aspect, speakers, lines } = dialogueView(draft, choices);
  const cast = speakers.filter((s) => s.included);
  const name = new Map(speakers.map((s) => [s.key, s.name]));
  const lineNumber = new Map(lines.map((l, i) => [l.key, i + 1]));
  const elements = draft.elements.map((e) => {
    const items = itemsOf(e);
    const speaker = cast.find((s) => s.key === e.speaker);
    return {
      text: e.text,
      ...(e.kind ? { kind: e.kind } : {}),
      ...(items.length ? { items } : {}),
      ...(speaker ? { speaker: speaker.name } : {}),
      ...(lineNumber.has(e.line) ? { line: `l${lineNumber.get(e.line)}` } : {}),
      ...(e.note.trim() ? { note: e.note.trim() } : {}),
    };
  });
  const first = lines[0]?.text ?? "";
  return {
    topic: draft.title.trim() || (first.length > 80 ? `${first.slice(0, 79)}…` : first),
    lang,
    aspect,
    ...(record ? { seriesId: record.id } : {}),
    dialogue: {
      speakers: cast.map((s) => ({
        name: s.name,
        ...(s.characterId ? { character: s.characterId } : {}),
        // Seride serinin sesi sunucuda alınır; yalnız bu bölüm için seçilen gider.
        ...(s.voice && (!record || draft.voices[s.key]) ? { voice: s.voice } : {}),
      })),
      lines: lines.map((l) => ({ speaker: name.get(l.speaker!), text: l.text, ...(draft.notes[l.key]?.trim() ? { note: draft.notes[l.key]!.trim() } : {}) })),
      ...(elements.length ? { elements } : {}),
    },
  };
}

/** Ses tutarı sorusu: her konuşanın sesi ve söyleyeceği metin. */
export function dialogueQuoteBody(draft: DialogueDraft, choices: DialogueChoices): string | undefined {
  const { lang, speakers, lines } = dialogueView(draft, choices);
  const parts = speakers.flatMap((s) => {
    const text = lines.filter((l) => l.speaker === s.key).map((l) => l.text).join(" ");
    return s.voice && text ? [{ providerId: s.voice.providerId, voiceId: s.voice.voiceId ?? "", text }] : [];
  });
  return parts.length ? JSON.stringify({ type: "dialogue", lang, parts }) : undefined;
}
