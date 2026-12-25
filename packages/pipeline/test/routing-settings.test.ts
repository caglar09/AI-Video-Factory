import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AGY_BACKEND } from "@ys/core";
import { FsAssetStore, putJson, type AssetStore } from "@ys/storage";
import type { ProviderAdapter } from "@ys/media-gateway";
import { withRouting } from "../src/estimate.ts";
import { createMediaRouting, loadAgentSettings, loadModelSettings, loadRoutingSettings, loadSavedModelSettings, loadSavedRouting, modelSettingsRevision, routingRevision, saveAcpSettings, saveModelSettings, saveRoutingSettings, writtenRevision } from "../src/settings.ts";

const tempStore = (): AssetStore => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-routing-")));
const agy = { ...AGY_BACKEND, models: [{ id: "g1", name: "G1" }] };

describe("görev yönlendirme ayarları", () => {
  it("dosya yoksa boş; bozuk seçim yazılmaz, bağlı olmayan servis kayıtta kalır ama çalışırken atlanır", async () => {
    const store = tempStore();
    expect(await loadRoutingSettings(store)).toEqual({ tasks: {} });
    expect(await loadSavedRouting(store)).toEqual({ tasks: {} });
    await saveAcpSettings(store, { backends: [agy] });
    const saved = await saveRoutingSettings(store, {
      tasks: {
        script: { models: ["claude-opus-5-5", "acp:agy:g1", "acp:agy:yok", "gpt-9"], allowPaidFallback: false },
        image: { models: ["fal:a", "yok:b", "fal:a"] },
        uydurma: { models: ["fal:a"] },
      },
    });
    expect(saved.tasks.script?.models).toEqual(["claude-opus-5-5", "acp:agy:g1", "acp:agy:yok"]);
    expect(saved.tasks.image?.models).toEqual(["fal:a", "yok:b"]);
    expect(Object.keys(saved.tasks)).toEqual(["script", "image"]);
    expect(await loadSavedRouting(store)).toEqual(saved);
    expect((await loadRoutingSettings(store)).tasks.script?.models).toEqual(["claude-opus-5-5", "acp:agy:g1"]);
    await putJson(store, "settings/routing.json", { tasks: 3 });
    await expect(loadSavedRouting(store)).rejects.toThrow("okunamıyor");
  });

  it("ekranın yazdığı rol seçimi bağlı olmayan servisinkini de saklar; çalışma onu kullanmaz", async () => {
    const store = tempStore();
    const picks = { director: "acp:yok:x", screenwriter: "claude-haiku-5-5", packager: "gpt-9" };
    expect(await saveModelSettings(store, picks, { keepUnavailable: true })).toEqual({ director: "acp:yok:x", screenwriter: "claude-haiku-5-5" });
    expect(await loadSavedModelSettings(store)).toEqual({ director: "acp:yok:x", screenwriter: "claude-haiku-5-5" });
    expect(await loadModelSettings(store)).toEqual({ screenwriter: "claude-haiku-5-5" });
    expect(await saveModelSettings(store, picks)).toEqual({ screenwriter: "claude-haiku-5-5" });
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
    // Ajan başına seçim yalnız asıl modeli değiştirir; görevin yedekleri kalır.
    expect(settings.fallbacks["script-doctor"]).toEqual(["claude-haiku-5-5"]);
    expect(await loadModelSettings(store)).toEqual({ "script-doctor": "claude-opus-5-5" });
  });

  it("görevin yazılı modellerinin hepsi silinmişse rolleri 'eksik' işaretlenir; ajan özel seçimi kalır", async () => {
    const store = tempStore();
    await saveModelSettings(store, { "script-doctor": "claude-opus-5-5" });
    await putJson(store, "settings/routing.json", { tasks: { script: { models: ["acp:yok:x"], allowPaidFallback: false }, image: { models: ["yok:y"], allowPaidFallback: false } } });
    const settings = await loadAgentSettings(store);
    expect(settings.models.screenwriter).toBe("missing:script");
    expect(settings.models["script-doctor"]).toBe("claude-opus-5-5");
  });

  it("bağlantısız ajan seçimi görevdeki ücretli modeli yükseltmez", async () => {
    const store = tempStore();
    const provider = { id: "paid", label: "Paid", baseUrl: "https://api.groq.com/openai", enabled: true, capabilities: { chat: true }, models: { chat: ["m"] }, billing: { kind: "paid", chatInputPer1M: 1, chatOutputPer1M: 1 } };
    const options = { baseEnv: { YS_OPENAI_PROVIDERS: JSON.stringify([provider]) }, dotenv: {} };
    await saveModelSettings(store, { screenwriter: "acp:gone:x" }, { ...options, keepUnavailable: true });
    // Yazılı sıra yoksa bağlı olmayan seçim eskisi gibi abonelikli varsayılana döner (işaret yazılmaz).
    expect((await loadAgentSettings(store, options)).models.screenwriter).toBeUndefined();
    // Seviye varsayılanı ortam değişkeniyle ücretli modele çevrilmişse o da izinsiz yedek olmaz.
    vi.stubEnv("YS_MODEL_CREATIVE", "m");
    expect((await loadAgentSettings(store, options)).models.screenwriter).toBe("missing:script");
    vi.unstubAllEnvs();
    await saveRoutingSettings(store, { tasks: { script: { models: ["openai:paid:m", "claude-haiku-5-5"], allowPaidFallback: false } } });
    const selected = await loadAgentSettings(store, options);
    expect(selected.models.screenwriter).toBe("claude-haiku-5-5");
    expect(selected.fallbacks.screenwriter).toEqual([]);
    await saveRoutingSettings(store, { tasks: { script: { models: ["openai:paid:m"], allowPaidFallback: false } } });
    expect((await loadAgentSettings(store, options)).models.screenwriter).toBe("missing:script");
    await saveRoutingSettings(store, { tasks: { script: { models: ["openai:paid:m"], allowPaidFallback: true } } });
    expect((await loadAgentSettings(store, options)).models.screenwriter).toBe("openai:paid:m");
    const media = ["image", "image-ref", "speech", "transcribe", "clip"];
    await saveRoutingSettings(store, { tasks: Object.fromEntries(media.map((id) => [id, { models: [], allowPaidFallback: false, autoPaidFallback: true }])) });
    expect((await loadAgentSettings(store, options)).models.screenwriter).toBeUndefined();
  });

  it("medya yönlendirme kancası sırayı okur; ayar okunamazsa açık hata verir", async () => {
    const store = tempStore();
    const providers = [{ id: "a", local: true }, { id: "b", local: true }] as ProviderAdapter[];
    const routing = createMediaRouting(store, providers);
    expect(await routing("t2i")).toBeUndefined();
    await saveRoutingSettings(store, { tasks: { image: { models: ["b", "a"] } } });
    expect(await routing("t2i")).toEqual({ order: ["b", "a"] });
    await putJson(store, "settings/routing.json", { tasks: { image: { models: ["b"] } } });
    const get = store.get.bind(store);
    const unreadable = Object.assign(Object.create(store), { get: (key: string) => (key === "settings/routing.json" ? Promise.reject(new Error("x")) : get(key)) }) as AssetStore;
    const broken = createMediaRouting(unreadable, providers);
    await expect(broken("t2i")).rejects.toThrow("okunamıyor");
    // Bozuk biçim de okunamıyor sayılır: otomatik seçime düşülmez.
    for (const bad of [{ tasks: 3 }, { tasks: null }, "metin"]) {
      await putJson(store, "settings/routing.json", bad);
      await expect(routing("t2i")).rejects.toThrow("okunamıyor");
    }
  });

  it("tahmin politikası yönlendirme sırasını ekler, sabit sağlayıcıda dokunmaz", () => {
    const ctx = { routing: (c: string) => (c === "t2i" ? { order: ["x"] } : undefined) };
    expect(withRouting(ctx, { capability: "t2i" }, { tier: "economy" })).toEqual({ tier: "economy", order: ["x"] });
    expect(withRouting(ctx, { capability: "t2i", providerId: "p" }, { tier: "economy" })).toEqual({ tier: "economy" });
    // Sıra yoksa ücretli yedek ayarı (varsayılan kapalı) politikaya yazılır.
    expect(withRouting(ctx, { capability: "tts" }, { tier: "economy" })).toEqual({ tier: "economy", paidFallback: false });
    expect(withRouting({}, { capability: "t2i" }, { tier: "economy" })).toEqual({ tier: "economy", paidFallback: false });
  });

  it("sürümle yazım: kayıt o arada değiştiyse hiçbir şey yazmaz", async () => {
    const store = tempStore();
    expect(await routingRevision(store)).toBe("0");
    const first = await saveRoutingSettings(store, { tasks: { image: { models: ["a"] } } }, { revision: "0" });
    const revision = await routingRevision(store);
    expect(revision).toBe(await writtenRevision(first));
    await saveRoutingSettings(store, { tasks: { image: { models: ["b"] } } }, { revision });
    await expect(saveRoutingSettings(store, { tasks: {} }, { revision })).rejects.toMatchObject({ text: { key: "err.settings.changed" } });
    expect((await loadSavedRouting(store)).tasks.image!.models).toEqual(["b"]);
    // Sürüm uyuşsa da karşılaştırmalı yazım, okumayla yazım arasına giren değişikliği geçirmez.
    const raced = Object.assign(Object.create(store), { compareAndSwap: async () => false }) as AssetStore;
    await expect(saveModelSettings(raced, {}, { revision: await modelSettingsRevision(store) })).rejects.toMatchObject({ text: { key: "err.settings.changed" } });
    const plain = Object.assign(Object.create(store), { compareAndSwap: undefined }) as AssetStore;
    await expect(saveModelSettings(plain, {}, { revision: "0" })).rejects.toMatchObject({ text: { key: "err.lock.unsupported" } });
    expect(await modelSettingsRevision(store)).toBe("0");
  });
});
