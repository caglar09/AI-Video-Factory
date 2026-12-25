import type { DialogueElement, ShotElement, TimelineElement } from "@ys/core";
import { lineSpans } from "./dialogue.ts";
import type { EpisodeState } from "./state.ts";

/**
 * Diyaloğun ekran öğelerinin zamanı: her öğe bir kez, verildiği replikte ya da sahnede, okunacak kadar durur. Plan
 * (dialogue-layout.ts) ve zaman çizelgesi (timing.ts) aynı hesabı kullanır; yönetmenin seçtiği tür ve an geçersizse
 * kod düzeltir, seçilmeyen öğe de yerleşir.
 */
export const ELEMENT_TIMING = {
  /** En kısa okuma süresi: taban + kelime başına. */
  baseMs: 1000,
  wordMs: 250,
  /** Kesmeye bundan az kala başlayan öğe çekimle birlikte açılır. */
  snapStartMs: 400,
  /** Çekime bundan az taşan öğe kesmede biter; çekimin sonuna bundan az kalan öğe sonuna dek durur. */
  spillMs: 600,
  stayMs: 1500,
} as const;

export interface ElementScene {
  id: string;
  /** Repliklerin sahne anlatımındaki kelime aralıkları. */
  lines: { id: string; from: number; to: number }[];
  /** Sahnenin kelimeleri, bölüm zamanında. */
  words: { startMs: number; endMs: number }[];
}

export interface ElementShot {
  scene: string;
  startMs: number;
  endMs: number;
  choices: readonly ShotElement[];
}

export interface ScheduledElement extends Omit<TimelineElement, "fromFrame" | "durationInFrames" | "owner"> {
  speaker?: string;
  scene: string;
  /** Göründüğü anlatım kelimesi (sahne içinde). */
  word: number;
  startMs: number;
  endMs: number;
}

const KINDS = ["card", "strip", "list", "label"] as const;
const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;
const wordsIn = (element: DialogueElement) => countWords([element.text, ...(element.items ?? [])].join(" "));

/** Türü yapımcı, yoksa yönetmen, o da yoksa içerik belirler. */
function kindOf(element: DialogueElement, chosen: string | undefined): ScheduledElement["kind"] {
  const known = element.kind ?? KINDS.find((k) => k === chosen);
  if (known) return known;
  if (element.items) return "list";
  const words = wordsIn(element);
  return words <= 3 ? "label" : words <= 10 ? "strip" : "card";
}

/** Bölümün sahneleri öğe hesabı için; `offsets` sahnelerin bölümdeki başlangıcı (sceneOffsets). */
export function elementScenes(state: Pick<EpisodeState, "input" | "cast" | "script" | "voice">, offsets: Record<string, number>): ElementScene[] {
  return (state.script?.scenes ?? []).flatMap((scene) => {
    const words = (state.voice?.[scene.id]?.words ?? []).map((w) => ({ startMs: w.startMs + offsets[scene.id]!, endMs: w.endMs + offsets[scene.id]! }));
    if (!scene.lines || !words.length) return [];
    return [{ id: scene.id, words, lines: lineSpans(state, scene.lines).map((span, i) => ({ id: scene.lines![i]!.id, from: span.from, to: span.to })) }];
  });
}

export function scheduleElements(elements: readonly DialogueElement[], scenes: readonly ElementScene[], shots: readonly ElementShot[], totalMs: number): ScheduledElement[] {
  if (!scenes.length) return [];
  const choices = shots.flatMap((shot) => shot.choices.map((c) => ({ ...c, scene: shot.scene, shot })));
  const allLines = scenes.flatMap((scene) => scene.lines.map((line) => ({ scene, line })));
  /** Yönetmenin seçmediği bağsız öğeler repliklere sırayla yayılır. */
  const spread = <T>(list: readonly T[], index: number, count: number): T => list[Math.floor((index * list.length) / count)]!;
  const loose = elements.filter((e) => !e.line && !choices.some((c) => c.id === e.id && (!e.scene || c.scene === e.scene)));

  /** Öğenin okunma süresi (yerleştikten sonra erken kapanma sınırı). */
  const read = new Map<ScheduledElement, number>();
  const timed = elements.map((element) => {
    const mine = choices.filter((c) => c.id === element.id);
    const bound = element.line ? allLines.find((x) => x.line.id === element.line) : undefined;
    const sceneId = bound?.scene.id ?? element.scene;
    const chosen = mine.find((c) => !sceneId || c.scene === sceneId);
    let scene = scenes.find((s) => s.id === (sceneId ?? chosen?.scene));
    let word: number;
    if (bound) {
      const said = chosen?.word;
      word = said !== undefined && said >= bound.line.from && said <= bound.line.to ? said : bound.line.from;
      scene = bound.scene;
    } else if (chosen && scene) {
      // An verilmediyse çekimin ilk kelimesi.
      const first = scene.words.findIndex((w) => w.startMs >= chosen.shot.startMs - 1);
      word = chosen.word ?? Math.max(0, first);
    } else {
      const peers = loose.filter((e) => e.scene === element.scene);
      const lines = scene ? scene.lines.map((line) => ({ scene: scene!, line })) : allLines;
      const at = spread(lines, Math.max(0, peers.indexOf(element)), Math.max(1, peers.length));
      scene = at.scene;
      word = at.line.from;
    }
    word = Math.min(Math.max(0, Math.round(word)), scene.words.length - 1);
    const line = scene.lines.find((l) => word >= l.from && word <= l.to) ?? scene.lines.at(-1)!;
    const need = ELEMENT_TIMING.baseMs + ELEMENT_TIMING.wordMs * wordsIn(element);
    let start = scene.words[word]!.startMs;
    const opening = shots.find((s) => s.startMs <= start && start < s.endMs);
    if (opening && start - opening.startMs < ELEMENT_TIMING.snapStartMs) start = opening.startMs;
    let end = Math.max(start + need, scene.words[Math.min(line.to, scene.words.length - 1)]!.endMs);
    const closing = shots.find((s) => s.startMs < end && end <= s.endMs);
    if (closing) {
      if (end - closing.startMs < ELEMENT_TIMING.spillMs && closing.startMs >= start + need) end = closing.startMs;
      else if (closing.endMs - end < ELEMENT_TIMING.stayMs) end = closing.endMs;
    }
    // Bölüm sonuna sığmıyorsa daha erken açılır; metin okunmadan kapanmaz.
    end = Math.min(end, totalMs);
    start = Math.max(0, Math.min(start, end - need));
    const chosenKind = mine.find((c) => c.kind)?.kind;
    const scheduled: ScheduledElement = {
      id: element.id, kind: kindOf(element, chosenKind), text: element.text,
      ...(element.items ? { items: element.items } : {}), ...(element.speaker ? { speaker: element.speaker } : {}),
      scene: scene.id, word, startMs: start, endMs: end, lane: 0, lanes: 1,
    };
    read.set(scheduled, need);
    return scheduled;
  });

  // Okunma süresi dolan öğe, sıradaki açılırken yerini ona bırakır.
  const ordered = [...timed].sort((a, b) => a.startMs - b.startMs);
  for (const element of ordered) {
    const next = ordered.find((e) => e.startMs > element.startMs);
    if (next && next.startMs < element.endMs && next.startMs - element.startMs >= read.get(element)!) element.endMs = next.startMs;
  }

  // Aynı anda görünenler üst üste binmez: her biri kendi sırasında, küme boyunca sabit yerde.
  let cluster: ScheduledElement[] = [];
  let reach = 0;
  const close = () => {
    const lanes = Math.max(0, ...cluster.map((e) => e.lane)) + 1;
    for (const e of cluster) e.lanes = lanes;
  };
  for (const element of ordered) {
    if (element.startMs >= reach) {
      close();
      cluster = [];
    }
    const busy = new Set(cluster.filter((e) => e.endMs > element.startMs).map((e) => e.lane));
    while (busy.has(element.lane)) element.lane++;
    cluster.push(element);
    reach = Math.max(reach, element.endMs);
  }
  close();
  return timed;
}
