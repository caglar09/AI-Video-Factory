import { describe, expect, it } from "vitest";
import type { ProviderAdapter } from "@ys/media-gateway";
import { AGENT_ROLES, formatText, trText, type ModelSettings } from "@ys/core";
import { estimateEpisode as estimateRaw, progressOf as progressRaw, type EpisodeState } from "../src/light.ts";
import { remainingPaid } from "../src/estimate.ts";

/** Tahmini Türkçe metinleriyle karşılaştırmak için: mesajlar trText ile düz metne çevrilir. */
const estimateEpisode = (...args: Parameters<typeof estimateRaw>) => {
  const e = estimateRaw(...args);
  return {
    ...e,
    rows: e.rows.map((r) => ({ ...r, label: trText(r.label), unit: trText(r.unit), basis: trText(r.basis), via: r.via && trText(r.via) })),
    warnings: e.warnings.map(trText),
  };
};
const progressOf = (...args: Parameters<typeof progressRaw>) => {
  const p = progressRaw(...args);
  return p && { ...p, label: trText(p.label) };
};

const adapter = (id: string, over: Partial<ProviderAdapter>): ProviderAdapter => ({
  id,
  local: false,
  capabilities: [],
  limits: {},
  qualityPrior: 0.8,
  price: { unit: "free" },
  generate: async () => ({ files: [] }),
  ...over,
});

const providers = [
  adapter("img", { capabilities: ["t2i", "i2i_multiref"], price: { unit: "per_output", usd: 0.03 } }),
  adapter("kling", { capabilities: ["i2v"], price: { unit: "per_second", usd: 0.05, stepSec: 5, minSec: 5 } }),
  adapter("tts", { capabilities: ["tts", "tts_timestamps"], limits: { requiresVoiceId: true }, price: { unit: "per_1k_chars", usd: 0.1 } }),
];

const state = (over: Partial<EpisodeState> = {}): EpisodeState => ({
  id: "ep",
  createdAt: "",
  done: {},
  agentCostUsd: 0,
  input: {
    topic: "t",
    lang: "tr",
    targetSec: 60,
    tier: "standard",
    motionMode: "animated",
    aiClipRatio: 0.2,
    budgetUsd: 20,
    voiceId: "v",
    width: 1920,
    height: 1080,
    fps: 30,
  },
  ...over,
});

describe("estimateEpisode", () => {
  it("planlama öncesi: hedef süreden çekim sayısı, router fiyatı ve fatura adımı", () => {
    const e = estimateEpisode(state(), { providers, latency: {} });
    const row = (s: string) => e.rows.find((r) => r.stage === s)!;
    expect(e.shots).toBe(13); // 60 sn / 4,5 sn
    // Kare kontrolü: %45 yeniden çizim + her çizime bir denetim.
    const draws = 13 * 1.45;
    expect(row("keyframes")).toMatchObject({ providerId: "img", quantity: Math.round(draws) });
    expect(row("keyframes").costUsd).toBeCloseTo(draws * 0.03 + draws * 0.0012);
    const noQa = estimateEpisode(state({ input: { ...state().input, qa: false } }), { providers, latency: {} });
    expect(noQa.rows.find((r) => r.stage === "keyframes")).toMatchObject({ quantity: 13, costUsd: 13 * 0.03 });
    // Animasyonda çekimler ~4,5 sn → her klip 5 sn faturalanır.
    expect(row("clips")).toMatchObject({ providerId: "kling", quantity: 65, costUsd: 13 * 0.25 });
    // tr: 115 kelime/dk × 6,5 karakter
    expect(row("voice")).toMatchObject({ providerId: "tts", quantity: 748 });
    expect(row("render").costUsd).toBe(0);
    expect(e.warnings).toEqual([]);
  });

  it("kullanılabilir modeli olmayan görevi tahminde varsayılan Claude gibi göstermez", () => {
    const e = estimateEpisode(state(), { providers, latency: {}, models: { "story-architect": "missing:story" } as never });
    expect(e.rows.find((r) => r.stage === "story")).toMatchObject({ priceKnown: false, costUsd: 0, reason: { key: "agent.routingMissing", params: { task: "story" } } });
    expect(e.priceKnown).toBe(false);
    for (const role of ["vector-designer:character", "vector-designer:background"]) {
      const vector = estimateEpisode(state(), { providers, latency: {}, models: { [role]: "missing:drawing" } as never }, "vector");
      expect(vector.rows.find((r) => r.stage === "concept")).toMatchObject({ priceKnown: false, reason: { key: "agent.routingMissing" } });
    }
  });

  it("kadro durağında tek üye yeniden çizdirilirken yalnız onun adayları sayılır", () => {
    const cast = { characters: [{ id: "c1" }], locations: [{ id: "l1" }] } as never;
    const count = (castDraw: { id: string; only: boolean } | undefined) =>
      estimateEpisode(state({ cast, castDraw }), { providers, latency: {} }).rows.find((r) => r.stage === "concept" && r.quantity !== 1)!.quantity;
    expect(count(undefined)).toBe(8);
    expect(count({ id: "c1", only: true })).toBe(3);
    expect(count({ id: "l1", only: true })).toBe(2);
    expect(count({ id: "c1", only: false })).toBe(8);
  });

  it("i2v tahmininde sabitlenen sağlayıcıyı kullanır", () => {
    const picked = estimateEpisode(state({ input: { ...state().input, providerId: "kling" } }), { providers, latency: {} });
    expect(picked.rows.find((row) => row.stage === "clips")).toMatchObject({ providerId: "kling" });
  });

  it("plan çıktısında iş girdisindeki ajan modelini gösterir", () => {
    const picked = estimateEpisode(state({ input: { ...state().input, agentModels: { director: "claude-haiku-5-5" } } }), { providers, latency: {} });
    expect(picked.rows.find((row) => row.stage === "shots")?.providerId).toBe("claude:claude-haiku-5-5");
  });

  it("çekim planı varken gerçek sürelerle faturalar: 6 sn çekim 10 sn klip", () => {
    const shot = (id: string, startMs: number, endMs: number) => ({
      id, sceneId: "s1", kind: "ai_clip" as const, startMs, endMs, description: "", imagePrompt: "", motionPrompt: "", camera: "static" as const,
    });
    const e = estimateEpisode(state({ shots: [shot("a", 0, 4000), shot("b", 4000, 10_000)] }), { providers, latency: {} });
    expect(e.rows.find((r) => r.stage === "clips")).toMatchObject({ quantity: 15, costUsd: 0.75 });
  });

  it("hareket notu varken, çekimler belli değilse bütün çekimlerin tutarı üst sınırdır", () => {
    const noted = (motionMode: "animated" | "mixed" | "still") => estimateEpisode(state({ input: { ...state().input, motionMode, motionBrief: "yalnız yolculuk" } }), { providers, latency: {} });
    const plain = (motionMode: "animated" | "mixed" | "still") => estimateEpisode(state({ input: { ...state().input, motionMode } }), { providers, latency: {} });
    const clips = (e: ReturnType<typeof estimateEpisode>) => e.rows.find((r) => r.stage === "clips")!;
    // 60 sn / 4,5 sn = 13 çekim, her biri 5 sn'lik klip.
    expect(noted("mixed").clipUpperUsd).toBeCloseTo(13 * 0.25);
    expect(clips(noted("mixed")).basis).toMatch(/en çok 13 klip/);
    expect(noted("animated").clipUpperUsd).toBeCloseTo(13 * 0.25);
    // "Hiçbiri"de not klip açtırmaz; notsuz videoda alan hiç yok.
    expect(noted("still")).not.toHaveProperty("clipUpperUsd");
    expect(clips(noted("still")).costUsd).toBe(0);
    for (const mode of ["animated", "mixed", "still"] as const) expect(plain(mode)).not.toHaveProperty("clipUpperUsd");
    expect(clips(plain("animated")).costUsd).toBeCloseTo(13 * 0.25);
    expect(clips(plain("mixed")).costUsd).toBeLessThan(13 * 0.25);
    // Fiyat bildirmeyen klip servisi için üst sınır da yazılmaz.
    const unpriced = [providers[0]!, adapter("open", { capabilities: ["i2v"], price: { unit: "unknown" } }), providers[2]!];
    expect(estimateEpisode(state({ input: { ...state().input, motionBrief: "yavaş" } }), { providers: unpriced, latency: {} })).not.toHaveProperty("clipUpperUsd");
  });

  it("çekimler belli olunca yalnız hareketliler sayılır; üretilmiş klip kalan tutarda yoktur", () => {
    const shot = (id: string, kind: "ai_clip" | "still_motion") => ({
      id, sceneId: "s1", kind, startMs: 0, endMs: 4000, description: "", imagePrompt: "", motionPrompt: "", camera: "static" as const,
    });
    const shots = [shot("a", "ai_clip"), shot("b", "still_motion"), shot("c", "ai_clip"), shot("d", "still_motion")];
    const e = estimateEpisode(state({ shots, clips: { a: { key: "k", mimeType: "video/mp4", durationSec: 5, providerId: "kling" } }, input: { ...state().input, motionBrief: "yalnız yolculuk" } }), { providers, latency: {} });
    expect(e.rows.find((r) => r.stage === "clips")).toMatchObject({ quantity: 10, costUsd: 0.5, mediaUsd: 0.25 });
    expect(e).not.toHaveProperty("clipUpperUsd");
  });

  it("hareketli resim modunda animasyon maliyeti sıfır; biten aşamalar kalandan düşer", () => {
    const e = estimateEpisode(state({ done: { style: "x", story: "x" } }), { providers, latency: {} }, "still");
    expect(e.rows.find((r) => r.stage === "clips")!.costUsd).toBe(0);
    expect(e.remainingUsd).toBeLessThan(e.totalUsd);
  });

  it("ölçülmüş gecikmeyi kullanır; sağlayıcı yoksa ve bütçe aşılıyorsa uyarır", () => {
    const measured = estimateEpisode(state(), { providers, latency: { kling: { avgMs: 30_000, n: 12 } } });
    expect(measured.rows.find((r) => r.stage === "clips")).toMatchObject({ seconds: 5 * 30, basis: "ölçüm (n=12); 13 klip" });
    const noVideo = estimateEpisode(state({ input: { ...state().input, budgetUsd: 1 } }), { providers: providers.slice(0, 1), latency: {} });
    expect(noVideo.warnings.some((w) => w.includes("i2v"))).toBe(true);
    expect(noVideo.warnings.some((w) => w.includes("bütçe"))).toBe(true);
  });

  it("acp: ajan rollerini $0 sayar ve local:say seslendirmeyi $0 gösterir", () => {
    const allAgy = Object.fromEntries(Object.keys(AGENT_ROLES).map((r) => [r, "acp:agy:gemini-4-neon"])) as ModelSettings;
    const localSay = adapter("local:say", { local: true, capabilities: ["tts"], qualityPrior: 0.6, price: { unit: "free" } });

    const vec = estimateEpisode(
      state({ input: { ...state().input, sideViews: true, reverseViews: true, setDressing: true } }),
      { providers: [localSay], latency: {}, models: allAgy },
      "vector",
    );
    expect(vec.rows.find((r) => r.stage === "voice")).toMatchObject({ providerId: "local:say", costUsd: 0 });
    expect(vec.totalUsd).toBe(0);
    expect(vec.rows.filter((r) => r.providerId === "acp:agy").length).toBeGreaterThan(0);

    // Farklı ACP arka uçları tek satırda birleşince providerId "acp" olur; kısmi ACP'de Claude kalır.
    const mixed: ModelSettings = {
      screenwriter: "acp:agy:m1",
      "script-doctor": "acp:codex:m2",
      "frame-inspector": "acp:agy:m1",
      "vector-designer:character": "acp:agy:m1",
    };
    const anim = estimateEpisode(state(), { providers, latency: {}, models: mixed }, "animated");
    expect(anim.rows.find((r) => r.stage === "script")).toMatchObject({ providerId: "acp", costUsd: 0 });
    expect(anim.rows.find((r) => r.stage === "keyframes")!.costUsd).toBeCloseTo(13 * 1.45 * 0.03);

    const vecPartial = estimateEpisode(state(), { providers: [localSay], latency: {}, models: mixed }, "vector");
    const concept = vecPartial.rows.find((r) => r.stage === "concept")!;
    expect(concept.providerId).toBe("claude");
    expect(concept.costUsd).toBeGreaterThan(0);
  });
});

describe("progressOf", () => {
  it("çalışan aşamada biten/toplam ve gerçek hıza göre kalan süre", () => {
    const shots = Array.from({ length: 10 }, (_, i) => ({
      id: `s${i}`, sceneId: "s1", kind: "ai_clip" as const, startMs: 0, endMs: 1, description: "", imagePrompt: "", motionPrompt: "", camera: "static" as const,
    }));
    const keyframes = Object.fromEntries(shots.slice(0, 4).map((s) => [s.id, { key: "k", mimeType: "image/png" }]));
    const p = progressOf(
      state({ shots, keyframes, stats: { keyframes: { startedAt: "2026-10-30T00:00:00Z" } } }),
      Date.parse("2026-10-30T00:00:40Z"),
    );
    expect(p).toEqual({ stage: "keyframes", label: "Kareler", done: 4, total: 10, etaSec: 60 });
  });
});

describe("videoya seçilen ses", () => {
  // Kalite tabanının altında ve sırada son: yalnız seçildiği için sayılır.
  const chosen: ProviderAdapter = { id: "pahali:tts", local: false, capabilities: ["tts"], limits: {}, qualityPrior: 0.01, price: { unit: "per_1k_chars", usd: 2 }, generate: async () => ({ files: [] }) };
  const pinned = (input: Partial<EpisodeState["input"]> = {}) => state({ input: { ...state().input, voiceId: undefined, voiceChoice: { providerId: "pahali:tts" }, ...input } });

  it("tahmin seçilen servisin fiyatıyla yapılır", () => {
    const voice = estimateEpisode(pinned(), { providers: [...providers, chosen], latency: {} }).rows.find((r) => r.stage === "voice")!;
    expect(voice).toMatchObject({ providerId: "pahali:tts", quantity: 748 });
    expect(voice.costUsd).toBeCloseTo(0.748 * 2);
  });

  it("kalan ücretli tutar da (film anlatımı) seçilen servisten hesaplanır", async () => {
    const film = pinned({ motion: { colors: [], images: [], narration: true } });
    const gateway = { providers: [...providers, chosen], routeOf: async () => undefined };
    expect((await remainingPaid(film, gateway)).usd).toBeCloseTo(0.748 * 2);
  });
});
