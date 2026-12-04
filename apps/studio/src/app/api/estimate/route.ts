import { AgentModelOverrides, BudgetTier, msg, Quality } from "@ys/core";
import { rankProviders, type AspectRatio } from "@ys/media-gateway";
import { estimateEpisode, newEpisodeState, type MotionMode } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../lib/api";
import { estimateContext } from "../../../lib/server";

interface Body {
  kind?: string;
  lang?: string;
  minutes?: number;
  tier?: string;
  quality?: string;
  motionMode?: MotionMode;
  voiceId?: string;
  budgetUsd?: number;
  vertical?: boolean;
  qa?: boolean;
  sideViews?: boolean;
  reverseViews?: boolean;
  setDressing?: boolean;
  mode?: "single" | "variations" | "batch";
  count?: number;
  batchPrompts?: string[];
  aspectRatio?: AspectRatio;
  characterId?: string;
  characterIds?: string[];
  referenceItemIds?: string[];
  providerId?: string;
  agentModels?: unknown;
}

/** Yeni bölüm veya fotoğraf formu için canlı maliyet tahmini. */
export async function POST(req: Request) {
  let b: Body;
  try {
    b = await readJson<Body>(req);
  } catch (e) {
    return errorResponse(req, e);
  }
  const agentModels = AgentModelOverrides.safeParse(b.agentModels ?? {});
  if (!agentModels.success) return apiError(req, msg("api.agentModel.invalid", { agent: String(agentModels.error.issues[0]?.path[0] ?? "?") }));
  const ctx = await estimateContext();
  ctx.models = { ...ctx.models, ...agentModels.data };
  if (b.kind === "photo") {
    const mode = b.mode === "variations" || b.mode === "batch" ? b.mode : "single";
    const batchCount = Array.isArray(b.batchPrompts) ? b.batchPrompts.filter((x) => typeof x === "string" && x.trim()).length : 0;
    const count = mode === "batch" ? Math.max(1, batchCount) : mode === "variations" ? Math.max(1, Math.min(8, Number(b.count) || 1)) : 1;
    const charIds = new Set([
      ...(Array.isArray(b.characterIds) ? b.characterIds.filter((x): x is string => typeof x === "string" && x.length > 0) : []),
      ...(typeof b.characterId === "string" && b.characterId ? [b.characterId] : []),
    ]);
    const refItems = Array.isArray(b.referenceItemIds) ? b.referenceItemIds.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
    const refCount = charIds.size + refItems.length;
    const capability = refCount > 0 ? "i2i_multiref" : "t2i";
    const tier = BudgetTier.catch("economy").parse(b.tier);
    const quality = Quality.catch("standard").parse(b.quality);
    const aspectRatio: AspectRatio | undefined = b.aspectRatio === "16:9" || b.aspectRatio === "9:16" || b.aspectRatio === "1:1" ? b.aspectRatio : undefined;
    const ranked = rankProviders(
      ctx.providers,
      {
        capability,
        quality,
        aspectRatio,
        ...(refCount > 0 ? { refs: Array.from({ length: refCount }, () => ({ role: "character" as const, bytes: new Uint8Array(), mimeType: "image/png" })) } : {}),
      },
      { tier, useLocal: true, allow: typeof b.providerId === "string" && b.providerId ? [b.providerId] : undefined },
    );
    const top = ranked[0];
    return Response.json({
      capability,
      count,
      providerId: top?.adapter.id ?? null,
      unitUsd: top ? top.estimateMicros / 1_000_000 : null,
      totalUsd: top ? (top.estimateMicros * count) / 1_000_000 : null,
      providers: ranked.map(({ adapter, estimateMicros }) => ({ id: adapter.id, unitUsd: estimateMicros / 1_000_000 })),
      agentModels: agentModels.data,
    });
  }
  const state = newEpisodeState({
    topic: "tahmin",
    lang: b.lang || "tr",
    targetSec: Math.round((b.minutes || 3) * 60),
    tier: BudgetTier.catch("standard").parse(b.tier),
    motionMode: b.motionMode ?? "animated",
    aiClipRatio: 0.2,
    budgetUsd: b.budgetUsd || 20,
    ...(typeof b.providerId === "string" && b.providerId ? { providerId: b.providerId } : {}),
    voiceId: b.voiceId || undefined,
    qa: b.qa !== false,
    sideViews: b.sideViews === true,
    reverseViews: b.reverseViews !== false,
    setDressing: b.setDressing !== false,
    width: b.vertical ? 1080 : 1920,
    height: b.vertical ? 1920 : 1080,
    fps: 30,
  });
  return Response.json(
    Object.fromEntries((["animated", "mixed", "still", "vector"] as const).map((m) => [m, estimateEpisode(state, ctx, m)])),
  );
}
