import type { SceneElementBrief } from "@ys/agents";
import { DialogueLayout, VectorLayer, VectorShot, keepShotLayers, type DialogueElement } from "@ys/core";
import { elementScenes, scheduleElements, type ElementShot, type ScheduledElement } from "./dialogue-elements.ts";
import { lineSpans } from "./dialogue.ts";
import type { EpisodeState } from "./state.ts";
import { sceneOffsets } from "./timing.ts";

export interface LayoutLine {
  id: string;
  from: number;
  to: number;
  asset?: string;
}

export interface LayoutShot {
  startWord: number;
  vector: VectorShot;
  characterIds: string[];
}

/** Yönetmene: bu sahnede gösterilebilecek öğeler (yapımcının metni, açıklaması olmadan) ve kelime aralıkları. */
export function sceneElements(elements: readonly DialogueElement[], scene: string, lines: readonly LayoutLine[]): SceneElementBrief[] {
  return elements.flatMap((element) => {
    if (element.scene && element.scene !== scene) return [];
    const line = element.line ? lines.find((l) => l.id === element.line) : undefined;
    if (element.line && !line) return [];
    const { id, kind, text, items } = element;
    return [{ id, ...(kind ? { kind } : {}), text, ...(items ? { items } : {}), from: line?.from ?? 0, to: line?.to ?? lines.at(-1)?.to ?? 0 }];
  });
}

/** Diyalog çekimlerini söz sırasına ve kişi sınırlarına göre kurar; aynı girdide aynı planı döndürür. */
export function layoutShots<T extends LayoutShot>(
  shots: readonly T[], people: readonly string[], lines: readonly LayoutLine[], moments: readonly { from: number; to: number }[],
  _vertical: boolean, previous?: DialogueLayout,
): T[] {
  // Her iki oranda da üç kişi yalnız geniş çekimdedir; dört kişi hiçbir kareye alınmaz.
  const person = new Set(people);
  let last = -1;
  const maxWord = lines.at(-1)?.to ?? 0;
  const valid = shots.flatMap((shot, i) => {
    const startWord = i === 0 ? 0 : Math.min(Math.max(shot.startWord, last + 1), maxWord);
    if (startWord <= last) return [];
    last = startWord;
    return [{ ...shot, startWord }];
  });
  const expanded = valid.flatMap((shot, i) => {
    const end = valid[i + 1]?.startWord ?? Number.MAX_SAFE_INTEGER;
    if (shot.vector.dialogueLayout === "full_element" && moments.some((m) => m.from < end && m.to >= shot.startWord)) return [shot];
    const starts = [shot.startWord];
    let group = new Set<string>();
    for (const line of lines.filter((l) => l.from < end && l.to >= shot.startWord)) {
      if (!line.asset || !person.has(line.asset)) continue;
      if (!group.has(line.asset) && group.size === 3) {
        starts.push(line.from);
        group = new Set();
      }
      group.add(line.asset);
    }
    return starts.map((startWord) => ({ ...shot, startWord }));
  });
  return expanded.map((shot, index) => {
    const end = expanded[index + 1]?.startWord ?? Number.MAX_SAFE_INTEGER;
    const active = [...new Set(lines.filter((l) => l.from < end && l.to >= shot.startWord).flatMap((l) => l.asset && person.has(l.asset) ? [l.asset] : []))];
    const existing = [...new Set(shot.vector.layers.filter((l) => person.has(l.asset)).map((l) => l.asset))];
    const addressed = shot.vector.layers.filter((l) => active.includes(l.asset)).flatMap((l) => l.anims.flatMap((a) => {
      const target = a.target === undefined ? undefined : shot.vector.layers[a.target]?.asset;
      return target && person.has(target) ? [target] : [];
    }));
    const next = lines.find((l) => l.from >= end && l.asset && existing.includes(l.asset))?.asset;
    const available = [...new Set([...active, ...addressed, ...(next ? [next] : []), ...existing])];
    const hasElement = moments.some((m) => m.from < end && m.to >= shot.startWord);
    const parsed = DialogueLayout.safeParse(shot.vector.dialogueLayout);
    let choice: DialogueLayout | undefined = parsed.success ? parsed.data : undefined;
    if ((choice === "card_speaker" && (!hasElement || active.length !== 1)) || (choice === "full_element" && !hasElement) ||
        (choice === "close" && active.length !== 1) || (choice === "split" && (available.length < 2 || active.length > 2))) choice = undefined;
    if (!choice) choice = active.length > 2 ? "wide" : available.length >= 2 ? "split" : active.length === 1 ? "close" : "wide";
    if (choice === previous) {
      if (hasElement && active.length === 1 && (choice === "card_speaker" || choice === "full_element")) choice = choice === "card_speaker" ? "full_element" : "card_speaker";
      else if (active.length === 1 && (choice === "wide" || choice === "close")) choice = choice === "wide" ? "close" : "wide";
      else if (available.length >= 2 && active.length <= 2 && (choice === "wide" || choice === "split")) choice = choice === "wide" ? "split" : "wide";
    }
    const limit = choice === "full_element" ? 0 : choice === "close" || choice === "card_speaker" ? 1 : choice === "split" ? 2 : 3;
    const wanted = choice === "close" || choice === "card_speaker" ? active.slice(0, 1) : available.slice(0, limit);
    const layers = [...shot.vector.layers];
    for (const id of wanted) if (!layers.some((l) => l.asset === id)) layers.push(VectorLayer.parse({ asset: id, x: 960, depth: 0.3 }));
    const spec = keepShotLayers({ ...shot.vector, layers }, layers.map((l) => !person.has(l.asset) || wanted.includes(l.asset)));
    previous = choice;
    return { ...shot, characterIds: spec.layers.filter((l) => person.has(l.asset)).map((l) => l.asset), vector: { ...spec, dialogueLayout: choice } };
  });
}

/** İlk plan, taslaktan devam ve bütün yeniden planlama yollarında aynı sınırlar uygulanır. */
export function layoutDialoguePlan(state: EpisodeState): void {
  if (!state.input.dialogue || !state.shotPlan || !state.script || !state.cast) return;
  const people = state.cast.characters.map((c) => c.id);
  const voice = state.voice ?? {};
  const sceneIds = state.script.scenes.map((s) => s.id);
  const offsets = sceneOffsets(sceneIds, voice);
  const scenes = elementScenes(state, offsets);
  const planned = state.shotPlan.scenes.map((entry) => ({
    entry,
    shots: entry.shots.map((s) => ({ ...s, vector: "vector" in s && s.vector ? s.vector as VectorShot : VectorShot.parse({}) })),
  }));
  // Öğelerin zamanı çekim sınırlarından hesaplanır (zaman çizelgesiyle aynı hesap).
  const timed = planned.flatMap(({ entry, shots }) => {
    const scene = scenes.find((s) => s.id === entry.sceneId);
    if (!scene) return [];
    const at = (word: number) => scene.words[Math.min(word, scene.words.length - 1)]!.startMs;
    const end = offsets[scene.id]! + voice[scene.id]!.durationMs;
    return shots.map((shot, i): ElementShot => ({
      scene: scene.id,
      startMs: i === 0 ? offsets[scene.id]! : at(shot.startWord),
      endMs: shots[i + 1] ? at(shots[i + 1]!.startWord) : end,
      choices: shot.vector.elements ?? [],
    }));
  });
  const schedule = scheduleElements(state.input.dialogue.elements ?? [], scenes, timed, Math.max(0, ...timed.map((s) => s.endMs)));
  let previous: DialogueLayout | undefined;
  for (const { entry, shots: source } of planned) {
    const scene = state.script.scenes.find((s) => s.id === entry.sceneId);
    if (!scene?.lines) continue;
    const lines = lineSpans(state, scene.lines).map((span, i) => ({ ...span, id: scene.lines![i]!.id }));
    // Sahnede öğenin göründüğü kelimeler (başka sahneden taşan öğe de sayılır).
    const words = scenes.find((s) => s.id === scene.id)?.words ?? [];
    const moments = schedule.flatMap((element) => {
      const covered = words.flatMap((w, i) => (w.endMs > element.startMs && w.startMs < element.endMs ? [i] : []));
      return covered.length ? [{ from: covered[0]!, to: covered.at(-1)! }] : [];
    });
    const shots = layoutShots(source, people, lines, moments, state.input.height > state.input.width, previous);
    entry.shots = placeChoices(shots, schedule.filter((e) => e.scene === scene.id));
    previous = shots.at(-1)?.vector.dialogueLayout ?? previous;
  }
}

/** Her öğe göründüğü çekime yazılır (tek yerde); yönetmenin geçersiz ya da yinelenen seçimleri silinir. */
function placeChoices<T extends LayoutShot>(shots: readonly T[], elements: readonly ScheduledElement[]): T[] {
  const owner = (element: ScheduledElement) => Math.max(0, shots.findLastIndex((s) => s.startWord <= element.word));
  return shots.map((shot, index) => {
    const mine = elements.filter((e) => owner(e) === index).map((e) => ({ id: e.id, kind: e.kind, word: e.word }));
    const { elements: _dropped, ...vector } = shot.vector;
    return { ...shot, vector: { ...vector, ...(mine.length ? { elements: mine } : {}) } };
  });
}
