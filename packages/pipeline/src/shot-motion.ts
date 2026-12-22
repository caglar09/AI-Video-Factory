import { LocalizedError, msg } from "@ys/core";
import type { MotionMode, PlannedShotState } from "./state.ts";

/*
 * Hareket notu ve hangi çekimin hareketli olacağı (plan §7.18). Yönetmen önerir; son sözü bu dosyadaki tablo söyler.
 */

export const MOTION_BRIEF_MAX = 300;

/** Notu okur: kırpılmış, en çok 300 karakter; boş not yok sayılır. Hareket notu alamayan videoda dolu not hatadır. */
export function readMotionBrief(raw: unknown, supported: boolean): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string" || raw.trim().length > MOTION_BRIEF_MAX) throw new LocalizedError(msg("api.motionBrief.invalid"));
  const brief = raw.trim();
  if (brief && !supported) throw new LocalizedError(msg("api.motionBrief.unsupported"));
  return brief || undefined;
}

/** Tek çekimin yeniden çizim notu; sınırı hareket notuyla aynıdır. */
export function readShotNote(raw: unknown): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string" || raw.trim().length > MOTION_BRIEF_MAX) throw new LocalizedError(msg("api.shotNote.invalid"));
  return raw.trim() || undefined;
}

export interface ShotMotionChoice {
  motionMode: MotionMode;
  aiClipRatio: number;
  motionBrief?: string;
  /** Yönetmenin notu nasıl anladığı: `chosen` çekim seçiyor, `all` yalnız hareketi tarif ediyor. Yoksa `all` sayılır. */
  motionScope?: "all" | "chosen";
}

/**
 * Çelişki tablosu:
 *
 * | Seçim         | Not yok                  | `chosen`                   | `all`                        |
 * | ------------- | ------------------------ | -------------------------- | ---------------------------- |
 * | Hepsi         | hepsi                    | yalnız nottakiler          | hepsi                        |
 * | Önemli anlar  | yönetmenin seçtikleri    | nottakiler, oran uygulanmaz | seçilenler, en çok oran kadar |
 * | Hiçbiri       | hiçbiri                  | hiçbiri                    | hiçbiri                      |
 *
 * `all`da oran kodda sınırlanır: yönetmen notu geniş yorumlayıp fazla çekim işaretlerse tutar büyümesin. Fazlası videoya
 * yayılarak elenir; eksikse kod çekim eklemez. Kendi çekimlerin ve grafik film sahneleri (öteki türler) değişmez.
 */
export function applyShotMotion<T extends Pick<PlannedShotState, "kind">>(shots: readonly T[], { motionMode, aiClipRatio, motionBrief, motionScope }: ShotMotionChoice): T[] {
  const planned = (shot: T) => shot.kind === "ai_clip" || shot.kind === "still_motion";
  const all = (kind: "ai_clip" | "still_motion") => shots.map((shot) => (planned(shot) ? { ...shot, kind } : shot));
  if (motionMode === "still" || motionMode === "vector") return all("still_motion");
  if (motionBrief && motionScope === "chosen") return [...shots];
  if (motionMode === "animated") return all("ai_clip");
  if (!motionBrief) return [...shots];
  const moving = shots.filter((shot) => shot.kind === "ai_clip");
  const limit = aiClipRatio > 0 ? Math.max(1, Math.round(shots.length * aiClipRatio)) : 0;
  if (moving.length <= limit) return [...shots];
  const kept = new Set(moving.filter((_, i) => Math.floor(((i + 1) * limit) / moving.length) > Math.floor((i * limit) / moving.length)));
  return shots.map((shot) => (shot.kind === "ai_clip" && !kept.has(shot) ? { ...shot, kind: "still_motion" as const } : shot));
}
