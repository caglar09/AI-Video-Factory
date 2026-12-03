import { MODEL3D_LIMITS, Model3dRecipe } from "@ys/core";
import { AgentError, models, runStructured, type AgentDeps, type AgentResult } from "./runner.ts";

/** 3D model tasarımcısı çıktısı: kod çalıştırmadan üç boyutlu sahne kurmaya yetecek sınırlı ilkel tarifi. */
export const Model3dOut = Model3dRecipe;
export type Model3dOut = Model3dRecipe;

export interface Model3dPlanInput {
  prompt: string;
  styleName?: string;
  artStyle?: string;
  palette?: readonly string[];
}

export interface Model3dPlanHooks {
  signal?: AbortSignal;
  onResult?: (result: AgentResult<Model3dOut>) => Promise<void> | void;
  onFailure?: (error: AgentError) => Promise<void> | void;
}

const SYSTEM = `You design a single, simple, recognizable 3D object as a JSON recipe of geometric primitives. Never output code, scripts, or markdown.
Coordinate system and units:
- Right-handed Y-up, meters. Centre the object around x = 0, z = 0, resting on the floor near y = 0.
- Each primitive starts at unit size (box 1x1x1, cylinder diameter 1 height 1, sphere diameter 1, cone diameter 1 height 1, torus outer radius ~0.5), so "scale" sets its exact dimensions in meters.
- Allowed kinds: box, cylinder, sphere, cone, torus.
- Place parts so they touch and connect cleanly with balanced proportions and faithful colours.
- Use short safe part names (letters, digits, _ or -) and optional "group" names (e.g. body, lid, legs, handle) for logical sub-parts.
Limits: 1-${MODEL3D_LIMITS.maxParts} parts, at most ${MODEL3D_LIMITS.maxGroups} distinct groups, positions in [${-MODEL3D_LIMITS.maxCoord}, ${MODEL3D_LIMITS.maxCoord}], scales in [${MODEL3D_LIMITS.minScale}, ${MODEL3D_LIMITS.maxScale}], rotations in radians [${-MODEL3D_LIMITS.maxRotation}, ${MODEL3D_LIMITS.maxRotation}], #rrggbb hex colours, roughness/metalness in [0, 1].`;

export async function designModel3d(input: Model3dPlanInput, deps?: AgentDeps, hooks: Model3dPlanHooks = {}): Promise<Model3dOut> {
  const styleLine = input.artStyle || input.styleName
    ? `\nStyle: ${input.styleName ?? "custom"}${input.artStyle ? ` — ${input.artStyle}` : ""}`
    : "";
  const paletteLine = input.palette?.length
    ? `\nPalette colours (prefer these for main surfaces while keeping realistic material contrast): ${input.palette.join(", ")}`
    : "";
  try {
    const result = await runStructured({
      name: "model3d-designer",
      model: models().fast,
      effort: "medium",
      schema: Model3dOut,
      system: SYSTEM,
      prompt: `Object prompt:\n${input.prompt}${styleLine}${paletteLine}`,
      signal: hooks.signal,
    }, deps);
    await hooks.onResult?.(result);
    return result.data;
  } catch (error) {
    if (error instanceof AgentError && error.costUsd > 0) await hooks.onFailure?.(error);
    throw error;
  }
}
