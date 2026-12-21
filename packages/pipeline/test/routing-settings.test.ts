import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AGY_BACKEND } from "@ys/core";
import { FsAssetStore, putJson, type AssetStore } from "@ys/storage";
import type { ProviderAdapter } from "@ys/media-gateway";
import { withRouting } from "../src/estimate.ts";
import { createMediaRouting, loadAgentSettings, loadModelSettings, loadRoutingSettings, saveAcpSettings, saveModelSettings, saveRoutingSettings } from "../src/settings.ts";

const tempStore = (): AssetStore => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-routing-")));
const agy = { ...AGY_BACKEND, models: [{ id: "g1", name: "G1" }] };

describe("görev yönlendirme ayarları", () => {
  it("dosya yoksa boş; yazılırken geçersiz model atılır", async () => {
    const store = tempStore();
    expect(await loadRoutingSettings(store)).toEqual({ tasks: {} });
    await saveAcpSettings(store, { backends: [agy] });
    const saved = await saveRoutingSettings(store, {
      tasks: {
        script: { models: ["claude-opus-5-5", "acp:agy:g1", "acp:agy:yok"], allowPaidFallback: false },
        image: { models: ["fal:a", "yok:b"] },
      },
    }, { providerIds: ["fal:a"] });
    expect(saved.tasks.script?.models).toEqual(["claude-opus-5-5", "acp:agy:g1"]);
    expect(saved.tasks.image?.models).toEqual(["fal:a"]);
    expect((await loadRoutingSettings(store)).tasks.script?.models).toEqual(["claude-opus-5-5", "acp:agy:g1"]);
  });

  it("etkin modeller görevi yayar, ajan özel seçimi ezer; düzenleyici yalnız ajan seçimini görür", async () => {
    const store = tempStore();
    await saveAcpSettings(store, { backends: [agy] });
    await saveRoutingSettings(store, { tasks: { script: { models: ["acp:agy:g1", "claude-haiku-5-5"], allowPaidFallback: false } } });
    await saveModelSettings(store, { "script-doctor": "claude-opus-5-5" });
    const settings = await loadAgentSettings(store);
    expect(settings.models.screenwriter).toBe("acp:agy:g1");
    expect(settings.models["script-doctor"]).toBe("claude-opus-5-5");
    expect(settings.roleModels).toEqual({ "script-doctor": "claude-opus-5-5" });
    expect(settings.fallbacks.screenwriter).toEqual(["claude-haiku-5-5"]);
    expect(settings.fallbacks["script-doctor"]).toBeUndefined();
    expect(await loadModelSettings(store)).toEqual({ "script-doctor": "claude-opus-5-5" });
  });

  it("medya yönlendirme kancası sırayı okur, hata olursa otomatik seçim", async () => {
    const store = tempStore();
    const providers = [{ id: "a", local: true }, { id: "b", local: true }] as ProviderAdapter[];
    const routing = createMediaRouting(store, providers);
    expect(await routing("t2i")).toBeUndefined();
    await saveRoutingSettings(store, { tasks: { image: { models: ["b", "a"] } } });
    expect(await routing("t2i")).toEqual(["b", "a"]);
    await putJson(store, "settings/routing.json", { tasks: { image: { models: ["b"] } } });
    const broken = createMediaRouting({ ...store, get: () => { throw new Error("x"); }, getJson: () => { throw new Error("x"); } } as unknown as AssetStore, providers);
    expect(await broken("t2i")).toBeUndefined();
  });

  it("tahmin politikası yönlendirme sırasını ekler, sabit sağlayıcıda dokunmaz", () => {
    const ctx = { routing: (c: string) => (c === "t2i" ? ["x"] : undefined) };
    expect(withRouting(ctx, { capability: "t2i" }, { tier: "economy" })).toEqual({ tier: "economy", order: ["x"] });
    expect(withRouting(ctx, { capability: "t2i", providerId: "p" }, { tier: "economy" })).toEqual({ tier: "economy" });
    expect(withRouting(ctx, { capability: "tts" }, { tier: "economy" })).toEqual({ tier: "economy" });
    expect(withRouting({}, { capability: "t2i" }, { tier: "economy" })).toEqual({ tier: "economy" });
  });
});
