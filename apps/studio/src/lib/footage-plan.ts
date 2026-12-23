import type { EpisodeState } from "@ys/pipeline/light";

// Footage kurgusunun istemci yardımcıları (Kurgu ve Önizleme durakları).

/** Elle düzenlemenin sınırları (sunucudaki PLAN_EDIT ve FOOTAGE ile aynı: istemci pipeline kodunu alamaz). */
export const PLAN_LIMIT = { beats: 20, segments: 8, overlays: 12, minSegMs: 800 };

/** Yeni sahnenin taslak kimliği: var olanlarla çakışmaz (sunucu kaydederken sahneleri yeniden numaralar). */
export const freshId = (p: { beats: { id: string }[] }) => {
  let n = p.beats.length + 1;
  while (p.beats.some((b) => b.id === `new${n}`)) n++;
  return `new${n}`;
};

/** Parçanın ortasına en yakın taranmış kare (kurgu ajanının gördüğü karelerden). */
export function frameFor(scan: EpisodeState["footageScan"], source: string, fromMs: number, toMs: number): string | undefined {
  const mid = (fromMs + toMs) / 2;
  const frames = scan?.[source]?.frames ?? [];
  let best = frames[0];
  for (const f of frames) if (Math.abs(f.atMs - mid) < Math.abs(best!.atMs - mid)) best = f;
  return best?.key;
}
