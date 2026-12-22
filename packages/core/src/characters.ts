import { CostApproval } from "./cost.ts";
import { z } from "zod";
import { AgentModelOverrides } from "./models.ts";

const CharacterId = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

export const SharedCharacter = z.object({
  id: CharacterId,
  name: z.string().trim().min(1),
  description: z.string(),
  distinctive: z.array(z.string()).default([]),
  reference: z.string().optional(),
  stylePack: z.string().optional(),
  artStyle: z.string().optional(),
  lineStyle: z.string().optional(),
  source: z.discriminatedUnion("type", [
    z.object({ type: z.literal("bank"), key: z.string().regex(/^library\/vector\/character\/[0-9a-f]{32}\.svg$/) }),
    z.object({ type: z.literal("studio") }),
  ]),
  vector: z.object({ bankKey: z.string().regex(/^library\/vector\/character\/[0-9a-f]{32}\.svg$/) }).optional(),
  referenceItemIds: z.array(z.string()).default([]),
  identityCardId: z.string().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type SharedCharacter = z.infer<typeof SharedCharacter>;

export const NewCharacter = z.object({
  name: z.string().trim().min(1),
  description: z.string(),
  distinctive: z.array(z.string()).default([]),
  reference: z.string().optional(),
  stylePack: z.string().optional(),
  artStyle: z.string().optional(),
  lineStyle: z.string().optional(),
  referenceItemIds: z.array(z.string()).default([]),
});
export type NewCharacter = z.input<typeof NewCharacter>;

export const CharacterUpdate = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  distinctive: z.array(z.string()).optional(),
  reference: z.string().optional(),
  stylePack: z.string().optional(),
  artStyle: z.string().optional(),
  lineStyle: z.string().optional(),
  referenceItemIds: z.array(z.string()).optional(),
  identityCardId: z.string().optional(),
  vector: z.object({ bankKey: z.string().regex(/^library\/vector\/character\/[0-9a-f]{32}\.svg$/) }).optional(),
});
export type CharacterUpdate = z.input<typeof CharacterUpdate>;

const IdentityItem = z.object({ id: z.string().min(1), label: z.string().min(1), itemId: z.string().min(1) });

export const CharacterIdentityCard = z.object({
  id: z.string().min(1),
  characterId: CharacterId,
  views: z.object({ front: z.string().min(1).optional(), side: z.string().min(1).optional(), back: z.string().min(1).optional() }),
  expressions: z.array(IdentityItem).max(4),
  poses: z.array(IdentityItem).max(4),
  status: z.enum(["draft", "ready"]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
}).superRefine((card, ctx) => {
  if (card.status !== "ready") return;
  for (const view of ["front", "side", "back"] as const) {
    if (!card.views[view]) ctx.addIssue({ code: "custom", path: ["views", view], message: `Missing ${view} view` });
  }
  if (card.expressions.length !== 4) ctx.addIssue({ code: "custom", path: ["expressions"], message: "Ready cards require four expressions" });
  if (card.poses.length !== 4) ctx.addIssue({ code: "custom", path: ["poses"], message: "Ready cards require four poses" });
});
export type CharacterIdentityCard = z.infer<typeof CharacterIdentityCard>;

export const CharacterWorkInput = z.object({
  characterId: CharacterId,
  budgetUsd: z.number().finite().positive().optional(),
  tier: z.enum(["economy", "standard", "premium"]).default("economy"),
  providerId: z.string().optional(),
  /** Sınır yazılmadıysa kullanıcının verdiği harcama onayı. */
  costApproval: CostApproval.optional(),
  /** "Olmazsa denenecek": doluysa görevin sırası yerine geçer. */
  fallbackProviderIds: z.array(z.string().min(1)).max(8).optional(),
  agentModels: AgentModelOverrides.optional(),
});
export type CharacterWorkInput = z.infer<typeof CharacterWorkInput>;
