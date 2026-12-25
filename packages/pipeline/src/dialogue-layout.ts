import { DialogueLayout, VectorLayer, VectorShot, keepShotLayers, type DialogueElement } from "@ys/core";
import { lineSpans } from "./dialogue.ts";
import type { EpisodeState } from "./state.ts";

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

/** Sahneye bağlanan öğelerin replik aralıkları; anı seçilmemiş öğe her çekimde kullanılabilir. */
export function elementMoments(elements: readonly DialogueElement[], scene: string, lines: readonly LayoutLine[]): { from: number; to: number }[] {
  return elements.flatMap((element) => {
    if (element.scene && element.scene !== scene) return [];
    if (!element.line) return [{ from: 0, to: lines.at(-1)?.to ?? 0 }];
    const line = lines.find((l) => l.id === element.line);
    return line ? [{ from: line.from, to: line.to }] : [];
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
  let previous: DialogueLayout | undefined;
  for (const planned of state.shotPlan.scenes) {
    const scene = state.script.scenes.find((s) => s.id === planned.sceneId);
    if (!scene?.lines) continue;
    const lines = lineSpans(state, scene.lines).map((span, i) => ({ ...span, id: scene.lines![i]!.id }));
    const moments = elementMoments(state.input.dialogue.elements ?? [], scene.id, lines);
    const source = planned.shots.map((s) => ({ ...s, vector: "vector" in s && s.vector ? s.vector as VectorShot : VectorShot.parse({}) }));
    const shots = layoutShots(source, people, lines, moments, state.input.height > state.input.width, previous);
    planned.shots = shots;
    previous = shots.at(-1)?.vector.dialogueLayout ?? previous;
  }
}
