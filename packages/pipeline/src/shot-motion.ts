import { LocalizedError, msg } from "@ys/core";
import type { MotionMode } from "./state.ts";

export const MOTION_BRIEF_MAX = 300;

export function readMotionBrief(raw: unknown, supported: boolean): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "string" || raw.trim().length > MOTION_BRIEF_MAX) throw new LocalizedError(msg("api.motionBrief.invalid"));
  const brief = raw.trim();
  if (brief && !supported) throw new LocalizedError(msg("api.motionBrief.unsupported"));
  return brief || undefined;
}

type ShotKind = "ai_clip" | "still_motion";

export function applyShotMotion<T extends { kind: ShotKind }>(
  shots: readonly T[],
  options: { motionMode: MotionMode; aiClipRatio: number; motionBrief?: string; motionScope?: "all" | "chosen" },
): T[] {
  const { motionMode, aiClipRatio, motionBrief, motionScope } = options;
  const withKind = (kind: ShotKind) => shots.map((shot) => ({ ...shot, kind }));
  if (motionMode === "still" || motionMode === "vector") return withKind("still_motion");
  if (motionBrief && motionScope === "chosen") return [...shots];
  if (motionMode === "animated") return withKind("ai_clip");
  if (!motionBrief) return [...shots];
  const indices = shots.map((_, index) => index);
  // Yönetmenin işaretlediği çekimler önce gelir, eşitlikte anlatım sırası korunur.
  indices.sort((a, b) => Number(shots[b]!.kind === "ai_clip") - Number(shots[a]!.kind === "ai_clip"));
  const moving = new Set(indices.slice(0, Math.round(shots.length * aiClipRatio)));
  return shots.map((shot, index) => ({ ...shot, kind: moving.has(index) ? "ai_clip" : "still_motion" }));
}
