import type { Timeline, VectorShot, WordTiming } from "@ys/core";
type Assets = Timeline["vectorAssets"];

/**
 * Diyalog: kelimelerde konuşan (WordTiming.speaker) varsa her karakter yalnız kendi sözünde konuşur, öbürleri konuşana
 * döner. Tek konuşanlı diyalogda konuşan izleyiciye bakar. Konuşanı olmayan (tek anlatıcılı) zaman çizelgesinde
 * hiçbiri devreye girmez.
 */
/** turnSec: bakışın dönüşü; restSec: dinleme duruşunun girişi ve çıkışı (kollar yavaş yer değiştirir). */
export const DIALOGUE = { turnSec: 0.25, restSec: 0.8 } as const;

export interface Turn {
  speaker: string;
  startMs: number;
}

/** Söz sırası: konuşanın her değiştiği an. */
export function turnsOf(words: readonly WordTiming[]): Turn[] {
  const turns: Turn[] = [];
  for (const w of words) if (w.speaker && turns.at(-1)?.speaker !== w.speaker) turns.push({ speaker: w.speaker, startMs: w.startMs });
  return turns;
}

/** Konuşanlar (sıralı, yinelenmesiz): diyalog değilse boş. */
export const speakersOf = (words: readonly WordTiming[]): string[] => [...new Set(words.flatMap((w) => (w.speaker ? [w.speaker] : [])))].sort();

export interface TurnNow {
  from: string;
  to: string;
  /** 0 = hâlâ `from`, 1 = `to`. */
  k: number;
}

/** Bu anda sözün geçtiği iki konuşan ve geçişin payı: yeni söz başlarken bakış yumuşakça döner. */
export function turnAt(turns: readonly Turn[], ms: number): TurnNow | undefined {
  const half = DIALOGUE.turnSec * 500;
  let i = -1;
  while (turns[i + 1] && turns[i + 1]!.startMs - half <= ms) i++;
  const to = turns[Math.max(0, i)];
  if (!to) return undefined;
  const from = turns[i - 1] ?? to;
  const k = Math.min(1, Math.max(0, (ms - (to.startMs - half)) / (2 * half)));
  return { from: from.speaker, to: to.speaker, k: k * k * (3 - 2 * k) };
}

/** Sözün bu karakterdeki payı (0–1): konuşan 1, dinleyen 0, söz geçerken ikisi arası. */
export const turnShare = (turn: TurnNow, asset: string): number => (turn.from === asset ? 1 - turn.k : 0) + (turn.to === asset ? turn.k : 0);

/**
 * Karakterin bu anki konuşma payı (0 dinliyor, 1 konuşuyor): söz değiştikçe DIALOGUE.restSec içinde yumuşakça yükselir ya
 * da iner. Her söz bir öncekinin vardığı yerden devam eder: geçiş süresinden kısa sözler art arda gelse de sıçrama olmaz.
 */
export function speakShare(turns: readonly Turn[], ms: number, asset: string): number {
  const half = DIALOGUE.restSec * 500;
  let share = turns[0]?.speaker === asset ? 1 : 0;
  for (const turn of turns.slice(1)) {
    const k = Math.min(1, Math.max(0, (ms - (turn.startMs - half)) / (2 * half)));
    share += ((turn.speaker === asset ? 1 : 0) - share) * k * k * (3 - 2 * k);
  }
  return share;
}

/**
 * Diyalogda ağzı kimin oynatacağına ses karar verir, yönetmen değil: konuşanların katmanına çekim boyu "talk" eklenir
 * (ağız yalnız kendi kelimelerinde açılır), öbür karakterlerdeki "talk" kaldırılır.
 */
export function withTalk(spec: VectorShot, assets: Assets, speakers: readonly string[]): VectorShot {
  if (!speakers.length) return spec;
  return {
    ...spec,
    layers: spec.layers.map((layer) => {
      if (assets[layer.asset]?.kind !== "character") return layer;
      const anims = layer.anims.filter((a) => a.type !== "talk");
      return { ...layer, anims: speakers.includes(layer.asset) ? [...anims, { type: "talk" as const, start: 0, end: 1 }] : anims };
    }),
  };
}
