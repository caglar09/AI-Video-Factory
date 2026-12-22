import { z } from "zod";
import { STYLE_CUSTOM, stylePackOf } from "./styles.ts";

export const VideoLook = z.enum(["animation", "drawing", "realistic"]);
export type VideoLook = z.infer<typeof VideoLook>;

export const DEFAULT_REALISTIC_STYLE_ID = "photoreal-cinematic";

const LOOK_MODES = { animation: "mixed", drawing: "vector", realistic: "animated" } as const;
type MotionMode = "animated" | "mixed" | "still" | "vector";

export function lookOf(input: { look?: VideoLook; motionMode?: MotionMode; stylePack?: string }): VideoLook {
  return input.look ?? (input.motionMode === "vector" ? "drawing" : stylePackOf(input.stylePack)?.realistic ? "realistic" : "animation");
}

export function inputForLook(look: VideoLook, options: { motionMode?: MotionMode; stylePack?: string; qa?: boolean } = {}) {
  const { motionMode = LOOK_MODES[look], stylePack, qa = true } = options;
  const realistic = look === "realistic";
  const pack = realistic && stylePack !== STYLE_CUSTOM && !stylePackOf(stylePack)?.realistic
    ? DEFAULT_REALISTIC_STYLE_ID
    : stylePack;
  return { look, motionMode, aiClipRatio: 0.2, qa: realistic || qa, ...(pack !== undefined ? { stylePack: pack } : {}) };
}
