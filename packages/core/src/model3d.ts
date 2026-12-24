import { z } from "zod";
import { AgentModelOverrides } from "./models.ts";

/** 3D model tarifi sınırları: ajan çıktısı bu sınırları aşamaz, modelin kodu çalıştırılmaz. */
export const MODEL3D_LIMITS = {
  maxParts: 64,
  maxGroups: 16,
  minScale: 0.01,
  maxScale: 20,
  maxCoord: 20,
  maxRotation: 6.2832,
  maxNameLength: 64,
  maxPromptLength: 2000,
} as const;

export const Model3dPrimitiveKind = z.enum(["box", "cylinder", "sphere", "cone", "torus"]);
export type Model3dPrimitiveKind = z.infer<typeof Model3dPrimitiveKind>;

const SAFE_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const boundedNumber = (min: number, max: number) => z.number().finite().min(min).max(max);

export const Model3dVec3 = z.object({
  x: boundedNumber(-MODEL3D_LIMITS.maxCoord, MODEL3D_LIMITS.maxCoord),
  y: boundedNumber(-MODEL3D_LIMITS.maxCoord, MODEL3D_LIMITS.maxCoord),
  z: boundedNumber(-MODEL3D_LIMITS.maxCoord, MODEL3D_LIMITS.maxCoord),
});
export type Model3dVec3 = z.infer<typeof Model3dVec3>;

export const Model3dRotation = z.object({
  x: boundedNumber(-MODEL3D_LIMITS.maxRotation, MODEL3D_LIMITS.maxRotation),
  y: boundedNumber(-MODEL3D_LIMITS.maxRotation, MODEL3D_LIMITS.maxRotation),
  z: boundedNumber(-MODEL3D_LIMITS.maxRotation, MODEL3D_LIMITS.maxRotation),
});
export type Model3dRotation = z.infer<typeof Model3dRotation>;

export const Model3dScale = z.object({
  x: boundedNumber(MODEL3D_LIMITS.minScale, MODEL3D_LIMITS.maxScale),
  y: boundedNumber(MODEL3D_LIMITS.minScale, MODEL3D_LIMITS.maxScale),
  z: boundedNumber(MODEL3D_LIMITS.minScale, MODEL3D_LIMITS.maxScale),
});
export type Model3dScale = z.infer<typeof Model3dScale>;

export const Model3dPart = z.object({
  name: z.string().trim().min(1).max(MODEL3D_LIMITS.maxNameLength).regex(SAFE_NAME),
  kind: Model3dPrimitiveKind,
  group: z.string().trim().min(1).max(MODEL3D_LIMITS.maxNameLength).regex(SAFE_NAME).optional(),
  position: Model3dVec3,
  rotation: Model3dRotation,
  scale: Model3dScale,
  color: z.string().regex(HEX_COLOR),
  roughness: boundedNumber(0, 1),
  metalness: boundedNumber(0, 1),
});
export type Model3dPart = z.infer<typeof Model3dPart>;

export const Model3dRecipe = z.object({
  title: z.string().trim().min(1).max(120),
  summary: z.string().trim().min(1).max(400),
  parts: z.array(Model3dPart).min(1).max(MODEL3D_LIMITS.maxParts),
}).superRefine((recipe, ctx) => {
  // Grup adları sınırlı tutulur; karmaşık sahnede sonsuz grup oluşmasın.
  const groups = new Set(recipe.parts.map((part) => part.group).filter((group): group is string => Boolean(group)));
  if (groups.size > MODEL3D_LIMITS.maxGroups) {
    ctx.addIssue({ code: "custom", path: ["parts"], message: `At most ${MODEL3D_LIMITS.maxGroups} distinct groups are allowed` });
  }
});
export type Model3dRecipe = z.infer<typeof Model3dRecipe>;

export const Model3dWorkInput = z.object({
  prompt: z.string().trim().min(1).max(MODEL3D_LIMITS.maxPromptLength),
  stylePackId: z.string().trim().min(1).optional(),
  /** Kullanıcının kendi stili; hazır paketin ve karakter stilinin önüne geçer. */
  customStyleId: z.string().min(1).optional(),
  characterId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).optional(),
  referenceItemId: z.string().min(1).optional(),
  paletteColors: z.array(z.string().regex(HEX_COLOR)).max(8).optional(),
  agentModels: AgentModelOverrides.optional(),
});
export type Model3dWorkInput = z.infer<typeof Model3dWorkInput>;

export const Model3dBuildOutput = z.object({
  fileKey: z.string().min(1),
  mimeType: z.literal("model/gltf-binary"),
  bytes: z.number().int().positive(),
  partsCount: z.number().int().positive(),
  groups: z.array(z.string()),
  galleryItemId: z.string().min(1).optional(),
});
export type Model3dBuildOutput = z.infer<typeof Model3dBuildOutput>;
