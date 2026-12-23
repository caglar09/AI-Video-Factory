import { z } from "zod";
import { CostApproval } from "./cost.ts";
import { BudgetTier, Quality } from "./schemas.ts";
import { AgentModelOverrides } from "./models.ts";
import { LocalizedError, msg, type MessageId } from "./messages/index.ts";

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
  customStyleId: z.string().min(1).optional(),
  styleLock: z.boolean().default(false),
  improvePrompt: z.boolean().default(false),
  tier: BudgetTier.default("economy"),
  quality: Quality.default("standard"),
  providerId: z.string().optional(),
  agentModels: AgentModelOverrides.optional(),
  characterId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).optional(),
  characterIds: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]*$/)).max(4).default([]),
  referenceItemIds: z.array(z.string().min(1)).max(4).default([]),
  /** Kullanıcının yazdığı sınır; yoksa fiyatı bilinen ücretli çağrıdan önce tutar sorulur. */
  budgetUsd: z.number().finite().positive().optional(),
  /** Sınır yazılmadıysa kullanıcının verdiği harcama onayı. */
  costApproval: CostApproval.optional(),
  /** "Olmazsa denenecek": doluysa görevin sırası yerine geçer. */
  fallbackProviderIds: z.array(z.string().min(1)).max(8).optional(),
}).superRefine((input, ctx) => {
  if (input.mode === "batch" ? input.batchPrompts.length === 0 : !input.prompt) {
    ctx.addIssue({ code: "custom", path: [input.mode === "batch" ? "batchPrompts" : "prompt"], message: "err.photo.promptRequired" });
  }
  if (input.mode !== "batch" && input.batchPrompts.length > 0) {
    ctx.addIssue({ code: "custom", path: ["batchPrompts"], message: "err.photo.batchOnly" });
  }
  if (input.mode === "single" && input.count !== 1) {
    ctx.addIssue({ code: "custom", path: ["count"], message: "err.photo.singleOne" });
  }
  if (input.mode === "variations" && input.count < 2) {
    ctx.addIssue({ code: "custom", path: ["count"], message: "err.photo.variationMin" });
  }
  if (input.styleLock && !input.stylePackId && !input.customStyleId) {
    ctx.addIssue({ code: "custom", path: ["stylePackId"], message: "err.photo.styleLockNeedsStyle" });
  }
  if (new Set(input.characterIds).size !== input.characterIds.length) ctx.addIssue({ code: "custom", path: ["characterIds"], message: "err.photo.characterRefsUnique" });
  if (new Set(input.referenceItemIds).size !== input.referenceItemIds.length) ctx.addIssue({ code: "custom", path: ["referenceItemIds"], message: "err.photo.imageRefsUnique" });
  if (new Set([...input.characterIds, ...(input.characterId ? [input.characterId] : [])]).size + input.referenceItemIds.length > 4) ctx.addIssue({ code: "custom", path: ["referenceItemIds"], message: "err.photo.maxRefs" });
});
export type PhotoWorkInput = z.infer<typeof PhotoWorkInput>;

/** Girdiyi doğrular; kuralların hataları (`err.photo.*` anahtarı) seçili dilde çevrilebilir hata olarak fırlar, öbürleri Zod hatası kalır. */
export function parsePhotoWorkInput(raw: unknown): PhotoWorkInput {
  const result = PhotoWorkInput.safeParse(raw);
  if (result.success) return result.data;
  const own = result.error.issues.find((issue) => issue.message.startsWith("err.photo."));
  if (own) throw new LocalizedError(msg(own.message as MessageId));
  throw result.error;
}
export type PhotoWorkInputDraft = z.input<typeof PhotoWorkInput>;
