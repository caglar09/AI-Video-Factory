import type { GalleryMedia } from "./gallery.ts";
import { z } from "zod";

export const WORK_KINDS = ["video", "photo", "character", "game-asset", "model3d"] as const;
export type WorkKindId = (typeof WORK_KINDS)[number];

export interface WorkKind {
  id: WorkKindId;
  stages: readonly string[];
  gates: Readonly<Record<string, string>>;
  outputs: readonly GalleryMedia[];
  status: "ready" | "planned";
  legacyHref?: string;
}

export type GameAssetItemStatus = "pending" | "submitted" | "unknown" | "done" | "failed";
export interface GameAssetItemState {
  index: number;
  idempotencyKey: string;
  status: GameAssetItemStatus;
  paidImageCostMicroUsd: number;
  outputKey?: string;
}

export const GameAssetInput = z.object({
  styleLockId: z.string().min(1).optional(),
  styleDescription: z.string().trim().min(1).optional(),
  count: z.number().int().min(1).max(30).default(1),
  maxCostMicroUsd: z.number().int().positive(),
}).refine((input) => Boolean(input.styleLockId) !== Boolean(input.styleDescription), {
  message: "Provide exactly one of styleLockId or styleDescription",
});
export type GameAssetInput = z.infer<typeof GameAssetInput>;

export function gameAssetIdempotencyKey(workId: string, index: number, inputHash: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(workId) || !Number.isInteger(index) || index < 0 || !/^[a-f0-9]{64}$/.test(inputHash)) {
    throw new Error("Invalid game asset idempotency input");
  }
  return `game-asset:${workId}:${index}:${inputHash}`;
}

export const WORK_KIND_DRAFTS = {
  photo: ["brief", "prompt", "generate", "review"],
  character: ["brief", "identity", "references", "generate", "review"],
  "game-asset": ["brief", "prompt", "generate", "cleanup", "atlas", "review"],
  model3d: ["brief", "model", "preview", "review"],
} as const satisfies Record<Exclude<WorkKindId, "video">, readonly string[]>;

// Video aşamaları pipeline/light katmanında tutulur; kayıt burada yalnız sabit eşitlik testiyle izlenir.
export const WORK_KINDS_REGISTRY: readonly WorkKind[] = [
  { id: "video", stages: ["style", "story", "script", "cast", "concept", "voice", "shots", "keyframes", "clips", "timeline", "render", "package", "short", "review"], gates: { script: "cast", concept: "voice", preview: "render" }, outputs: ["video", "image", "audio"], status: "ready", legacyHref: "/episodes/new?kind=video" },
  ...Object.entries(WORK_KIND_DRAFTS).map(([id, stages]) => ({
    id: id as WorkKindId,
    stages,
    gates: {},
    outputs: ["image"] as const,
    status: id === "photo" || id === "character" ? "ready" as const : "planned" as const,
  })),
];

export const WORK_KINDS_BY_ID = Object.fromEntries(WORK_KINDS_REGISTRY.map((kind) => [kind.id, kind])) as Record<WorkKindId, WorkKind>;
