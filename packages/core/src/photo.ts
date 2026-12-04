import { z } from "zod";
import { BudgetTier, Quality } from "./schemas.ts";
import { AgentModelOverrides } from "./models.ts";

export const ImageSizePreset = z.enum(["small", "medium", "large"]);
export type ImageSizePreset = z.infer<typeof ImageSizePreset>;

export const PhotoWorkInput = z.object({
  mode: z.enum(["single", "variations", "batch"]).default("single"),
  prompt: z.string().trim().default(""),
  batchPrompts: z.array(z.string().trim().min(1)).max(8).default([]),
  count: z.number().int().min(1).max(8).default(1),
  aspectRatio: z.enum(["16:9", "9:16", "1:1"]).default("1:1"),
  sizePreset: ImageSizePreset.default("medium"),
  stylePackId: z.string().optional(),
  styleLock: z.boolean().default(false),
  improvePrompt: z.boolean().default(false),
  tier: BudgetTier.default("economy"),
  quality: Quality.default("standard"),
  providerId: z.string().optional(),
  agentModels: AgentModelOverrides.optional(),
  characterId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).optional(),
  characterIds: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]*$/)).max(4).default([]),
  referenceItemIds: z.array(z.string().min(1)).max(4).default([]),
  // Eski fotoğraf işleri tavan alanı eklenmeden kaydedilmiş olabilir; üretim öncesi tavanı ayrıca doğrula.
  budgetUsd: z.number().finite().positive().optional(),
}).superRefine((input, ctx) => {
  if (input.mode === "batch" ? input.batchPrompts.length === 0 : !input.prompt) {
    ctx.addIssue({ code: "custom", path: [input.mode === "batch" ? "batchPrompts" : "prompt"], message: "At least one prompt is required" });
  }
  if (input.mode !== "batch" && input.batchPrompts.length > 0) {
    ctx.addIssue({ code: "custom", path: ["batchPrompts"], message: "Batch prompts require batch mode" });
  }
  if (input.mode === "single" && input.count !== 1) {
    ctx.addIssue({ code: "custom", path: ["count"], message: "Single mode creates one image" });
  }
  if (input.mode === "variations" && input.count < 2) {
    ctx.addIssue({ code: "custom", path: ["count"], message: "Variation mode requires at least two images" });
  }
  if (input.styleLock && !input.stylePackId) {
    ctx.addIssue({ code: "custom", path: ["stylePackId"], message: "A style pack is required when style lock is enabled" });
  }
  if (new Set(input.characterIds).size !== input.characterIds.length) ctx.addIssue({ code: "custom", path: ["characterIds"], message: "Character references must be unique" });
  if (new Set(input.referenceItemIds).size !== input.referenceItemIds.length) ctx.addIssue({ code: "custom", path: ["referenceItemIds"], message: "Image references must be unique" });
  if (new Set([...input.characterIds, ...(input.characterId ? [input.characterId] : [])]).size + input.referenceItemIds.length > 4) ctx.addIssue({ code: "custom", path: ["referenceItemIds"], message: "At most four total image references are allowed" });
});
export type PhotoWorkInput = z.infer<typeof PhotoWorkInput>;
export type PhotoWorkInputDraft = z.input<typeof PhotoWorkInput>;
