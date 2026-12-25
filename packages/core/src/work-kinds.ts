import { CostApproval } from "./cost.ts";
import type { GalleryMedia } from "./gallery.ts";
import { z } from "zod";
import { AgentModelOverrides } from "./models.ts";
import { QUALITY_GATE } from "./rules.ts";
import { LocalizedError, msg } from "./messages/index.ts";

export const WORK_KINDS = ["video", "photo", "character", "game-asset", "model3d"] as const;
export type WorkKindId = (typeof WORK_KINDS)[number];

export interface WorkKind {
  id: WorkKindId;
  stages: readonly string[];
  gates: Readonly<Record<string, string | readonly string[]>>;
  outputs: readonly GalleryMedia[];
  status: "ready" | "planned";
  legacyHref?: string;
}

export type GameAssetItemStatus = "pending" | "submitted" | "unknown" | "done" | "failed" | "review";
export interface GameAssetItemState {
  index: number;
  idempotencyKey: string;
  status: GameAssetItemStatus;
  paidImageCostMicroUsd: number;
  /** Görsel fiyat bildirmeyen servisle üretildi: tutar bilinmiyor. */
  priceKnown?: false;
  outputKey?: string;
  outputMimeType?: string;
  providerId?: string;
  transparencyKey?: string;
  transparencyStatus?: "ready" | "review";
  transparencyIssues?: string[];
  userAccepted?: boolean;
  /** Öğe öğe onayda işaretlenmedi: tek sayfaya girmez, kaydı ve dosyaları kalır. */
  excluded?: true;
  /** Son çizimin tutarı ve fiyatının bilinmediği (yeniden çizimde toplam değil bu yazılır). Eski kayıtta yoktur. */
  drawCostMicroUsd?: number;
  drawPriceUnknown?: true;
  /** Belirsiz/başarısız öğe için açık tekrar seçimi: harcama onayından sonra da sürer, gönderilince silinir. */
  retry?: boolean;
  /** İncelemede "Yeniden çiz": aynı istek önbellekten değil yeniden çizilir; çizilince silinir. */
  redraw?: true;
}

export const GameAssetInput = z.object({
  projectId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).optional(),
  assetType: z.enum(["icon", "item", "tile", "ui"]).optional(),
  characterId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).optional(),
  characterIds: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]*$/)).max(4).default([]),
  description: z.string().trim().max(2000).default(""),
  names: z.array(z.string().trim().min(1).max(120)).min(1).max(30).optional(),
  variants: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  negativePrompt: z.string().trim().max(2000).default(""),
  size: z.number().int().min(1).max(2048).default(256),
  atlasSize: z.number().int().min(1).max(4096).default(2048),
  padding: z.number().int().min(0).max(128).default(2),
  extrude: z.number().int().min(0).max(16).default(0),
  backgroundMode: z.enum(["auto", "chroma-key"]).default("auto"),
  backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#ff00ff"),
  styleLockId: z.string().min(1).optional(),
  customStyleId: z.string().min(1).optional(),
  styleDescription: z.string().trim().min(1).optional(),
  /** Stil kilidinde paketin sahnesiz tarifi kullanılır. İş açılırken yazılır; eski işte yoktur, istemi aynı kalır. */
  plainGround: z.boolean().optional(),
  count: z.number().int().min(1).max(30).default(1),
  maxCostMicroUsd: z.number().int().positive().optional(),
  providerId: z.string().optional(),
  /** Sınır yazılmadıysa kullanıcının verdiği harcama onayı. */
  costApproval: CostApproval.optional(),
  /** "Olmazsa denenecek": doluysa görevin sırası yerine geçer. */
  fallbackProviderIds: z.array(z.string().min(1)).max(8).optional(),
  agentModels: AgentModelOverrides.optional(),
}).refine((input) => [input.styleLockId, input.customStyleId, input.styleDescription].filter(Boolean).length === 1, {
  message: "Provide exactly one style",
}).superRefine((input, ctx) => {
  if (new Set(input.characterIds).size !== input.characterIds.length) ctx.addIssue({ code: "custom", path: ["characterIds"], message: "Character references must be unique" });
});
export type GameAssetInput = z.infer<typeof GameAssetInput>;

export function parseGameAssetProductionInput(value: unknown): GameAssetInput & { projectId: string; assetType: NonNullable<GameAssetInput["assetType"]>; names: string[] } {
  const parsed = GameAssetInput.safeParse(value);
  if (!parsed.success || !parsed.data.projectId || !parsed.data.assetType || !parsed.data.names) throw new LocalizedError(msg("err.gameAsset.inputRequired"));
  return parsed.data as GameAssetInput & { projectId: string; assetType: NonNullable<GameAssetInput["assetType"]>; names: string[] };
}

export function gameAssetIdempotencyKey(workId: string, index: number, inputHash: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(workId) || !Number.isInteger(index) || index < 0 || !/^[a-f0-9]{64}$/.test(inputHash)) {
    throw new Error("Invalid game asset idempotency input");
  }
  return `game-asset:${workId}:${index}:${inputHash}`;
}

export const WORK_KIND_DRAFTS = {
  photo: ["brief", "prompt", "generate", "review"],
  character: ["brief", "identity", "references", "generate", "review"],
  "game-asset": ["brief", "prompt", "generate", "transparency", "review", "atlas", "export"],
  model3d: ["plan", "build", "review"],
} as const satisfies Record<Exclude<WorkKindId, "video">, readonly string[]>;

const WORK_KIND_META: Record<Exclude<WorkKindId, "video">, Pick<WorkKind, "gates" | "outputs" | "status">> = {
  photo: { gates: {}, outputs: ["image"], status: "ready" },
  character: { gates: {}, outputs: ["image"], status: "ready" },
  "game-asset": { gates: { review: ["review", "atlas"] }, outputs: ["image"], status: "ready" },
  model3d: { gates: { preview: "review" }, outputs: ["model3d"], status: "ready" },
};

// Video aşamaları pipeline/light katmanında tutulur; kayıt burada yalnız sabit eşitlik testiyle izlenir.
export const WORK_KINDS_REGISTRY: readonly WorkKind[] = [
  { id: "video", stages: ["style", "story", "script", "cast", "concept", "voice", "shots", "keyframes", "clips", "timeline", "render", "package", "short", "review"], gates: { script: "cast", concept: "voice", preview: "render" }, outputs: ["video", "image", "audio"], status: "ready", legacyHref: "/create/video" },
  ...Object.entries(WORK_KIND_DRAFTS).map(([id, stages]): WorkKind => {
    const meta = WORK_KIND_META[id as Exclude<WorkKindId, "video">];
    return { id: id as WorkKindId, stages, ...meta };
  }),
];

export const WORK_KINDS_BY_ID = Object.fromEntries(WORK_KINDS_REGISTRY.map((kind) => [kind.id, kind])) as Record<WorkKindId, WorkKind>;

/** Fotoğraf işinde kullanıcının sonradan açtığı ek çizim hakkı (kare sırasına göre). */
const extraPhotoDraws = (input: Record<string, unknown>): Record<string, number> => (input.photoExtraDraws ?? {}) as Record<string, number>;

/** Oyun varlığı incelemesinde ekranda görülen görsellerin listesi: onay bununla karşılaştırılır (ekran ve sunucu aynısını kurar). */
export const gameReviewSeen = (items: readonly { index: number; outputKey?: string; transparencyKey?: string }[]): string =>
  JSON.stringify(items.map((item) => [item.index, item.outputKey ?? null, item.transparencyKey ?? null]));

/** Bu karenin toplam çizim hakkı. */
export const photoDrawLimit = (input: Record<string, unknown>, index: number): number => QUALITY_GATE.maxDraws + (extraPhotoDraws(input)[index] ?? 0);

/** Kalite denetiminden geçemeyip hakkı dolan kareler: olağan sürdürme bunları yeniden çizmez. */
export function exhaustedPhotoIndices(input: Record<string, unknown>): number[] {
  const outputs = Array.isArray(input.photoOutputs) ? input.photoOutputs as { index: number; passed?: boolean; draws?: number; attempts?: number }[] : [];
  return outputs.filter((output) => output.passed === false && (output.draws ?? output.attempts ?? 0) >= photoDrawLimit(input, output.index)).map((output) => output.index);
}

/** Hakkı dolan her kareye bir çizim hakkı ekler. */
export function withExtraPhotoDraw(input: Record<string, unknown>): Record<string, unknown> {
  const extra = { ...extraPhotoDraws(input) };
  for (const index of exhaustedPhotoIndices(input)) extra[index] = (extra[index] ?? 0) + 1;
  return { ...input, photoExtraDraws: extra };
}
