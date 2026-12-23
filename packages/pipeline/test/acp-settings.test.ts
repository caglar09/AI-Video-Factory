import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AGY_BACKEND, CODEX_BACKEND, OPENCODE_BACKEND, formatText, isLocalizedError } from "@ys/core";
import { FsAssetStore, getJson, putJson, type AssetStore } from "@ys/storage";
import { fakeAcp } from "../../agents/test/acp-fake.ts";
import { codexCacheModels, codexCachePath, discoverAcpBackend } from "../src/acp-settings.ts";
import { loadAcpSettings, loadAgentSettings, loadModelSettings, saveAcpSettings, saveModelSettings } from "../src/settings.ts";

const tempStore = (): AssetStore => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-acp-settings-")));
const agy = { ...AGY_BACKEND, models: [{ id: "gemini-4-neon", name: "Gemini 4 Neon" }] };

describe("ACP ayarları", () => {
  it("bağlantı kalkınca kayıtlı seçim korunur ama çalışma sırasında kullanılmaz", async () => {
    const store = tempStore();
    expect(await loadAcpSettings(store)).toEqual({ backends: [] });
    expect(await saveModelSettings(store, { "youtube-analyst": "acp:agy:gemini-4-neon", packager: "claude-haiku-5-5" })).toEqual({ packager: "claude-haiku-5-5" });
    expect((await saveAcpSettings(store, { backends: [agy, { id: "BAD" }] })).backends).toEqual([agy]);
    expect(await saveModelSettings(store, { "youtube-analyst": "acp:agy:gemini-4-neon", "youtube-curator": "acp:agy:yok" })).toEqual({ "youtube-analyst": "acp:agy:gemini-4-neon" });
    expect(await loadAgentSettings(store)).toEqual({ models: { "youtube-analyst": "acp:agy:gemini-4-neon" }, roleModels: { "youtube-analyst": "acp:agy:gemini-4-neon" }, acp: [agy], openaiProviders: [], routing: { tasks: {} }, fallbacks: {} });
    // Dosyadaki eski seçim okunurken de süzülür.
    await putJson(store, "settings/models.json", { "youtube-analyst": "acp:gone:x", packager: "claude-opus-5-5" });
    expect(await loadModelSettings(store)).toEqual({ packager: "claude-opus-5-5" });
    await saveModelSettings(store, { "youtube-analyst": "acp:agy:gemini-4-neon" });
    await saveAcpSettings(store, { backends: [] });
    expect(await getJson(store, "settings/models.json")).toEqual({ "youtube-analyst": "acp:agy:gemini-4-neon" });
    expect(await loadModelSettings(store)).toEqual({});
  });

  it("hazır tanım dışındaki komut yalnız YS_ACP_COMMANDS ile; izin atlatan bayrak hiçbir zaman", async () => {
    const store = tempStore();
    const custom = { id: "claude", label: "Claude ACP", command: "claude-code-acp", args: [] };
    expect((await saveAcpSettings(store, { backends: [custom] })).backends).toEqual([]);
    process.env.YS_ACP_COMMANDS = " claude-code-acp ; other\ngemini   --experimental-acp";
    try {
      const raw = [
        custom,
        { ...custom, id: "bad", args: ["--dangerously-skip-permissions"] },
        // İzinli komut, izin listesinde olmayan argümanlarla: reddedilir.
        { ...custom, id: "args", args: ["--model", "x"] },
        { ...custom, id: "gem", command: "gemini", args: ["--experimental-acp"] },
      ];
      expect((await saveAcpSettings(store, { backends: raw })).backends.map((b) => b.id)).toEqual(["claude", "gem"]);
      expect((await loadAcpSettings(store)).backends.map((b) => b.id)).toEqual(["claude", "gem"]);
    } finally {
      delete process.env.YS_ACP_COMMANDS;
    }
    // İzin kaldırılınca kayıtlı ajan da okunmaz.
    expect((await loadAcpSettings(store)).backends).toEqual([]);
  });

  it("Codex keşfi hesabın model önbelleğindeki görünür modelleri ekler; dosya yoksa sessiz", async () => {
    const cache = JSON.stringify({ models: [{ slug: "gpt-6.2-sol", display_name: "GPT-6.2-Sol", visibility: "list" }, { slug: "gpt-reserve", visibility: "hide" }, { slug: "m1", display_name: "dup", visibility: "list" }, { slug: "gpt-6.2-astra", visibility: "list" }, { display_name: "x", visibility: "list" }] });
    expect(await codexCacheModels(async () => cache)).toEqual([{ id: "gpt-6.2-sol", name: "GPT-6.2-Sol" }, { id: "m1", name: "dup" }, { id: "gpt-6.2-astra", name: "gpt-6.2-astra" }]);
    expect(await codexCacheModels(async () => "{}")).toEqual([]);
    expect(await codexCacheModels(async () => Promise.reject(new Error("yok")))).toEqual([]);
    const home = mkdtempSync(join(tmpdir(), "ys-codex-cache-"));
    writeFileSync(join(home, "models_cache.json"), JSON.stringify({ models: [{ slug: "gpt-6.2-sol", visibility: "list" }] }));
    const previousHome = process.env.CODEX_HOME;
    process.env.CODEX_HOME = home;
    try { expect(await codexCacheModels()).toEqual([{ id: "gpt-6.2-sol", name: "gpt-6.2-sol" }]); }
    finally { if (previousHome === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = previousHome; }
    expect(codexCachePath({ CODEX_HOME: "/h" } as unknown as NodeJS.ProcessEnv)).toMatch(/h[\\/]models_cache\.json$/);
    expect(codexCachePath({} as NodeJS.ProcessEnv)).toMatch(/\.codex[\\/]models_cache\.json$/);
    const store = tempStore();
    await saveAcpSettings(store, { backends: [{ ...CODEX_BACKEND, custom: [{ id: "elle", name: "elle" }] }] });
    const out = await discoverAcpBackend(store, "codex", fakeAcp({ config: true }).spawn, async () => cache);
    // Hesabın önbelleği esastır: köprünün bildirdiği ama önbellekte olmayan model (m2: hesabın kullanamadığı) atılır; köprüde de
    // bulunan model (m1) doğrulanmış kalır, yalnız önbellekte olanlar doğrulanmamış işaretlenir; elle eklenen kalır.
    expect(out.acp.backends[0]!.models).toEqual([
      { id: "gpt-6.2-sol", name: "GPT-6.2-Sol", unverified: true },
      { id: "m1", name: "dup" },
      { id: "gpt-6.2-astra", name: "gpt-6.2-astra", unverified: true },
      { id: "elle", name: "elle" },
    ]);
    // Önbellek yoksa köprünün listesi olduğu gibi kullanılır.
    const bridgeOnly = await discoverAcpBackend(store, "codex", fakeAcp({ config: true }).spawn, async () => Promise.reject(new Error("yok")));
    expect(bridgeOnly.acp.backends[0]!.models.map((m) => m.id)).toEqual(["m1", "m2", "elle"]);
    await discoverAcpBackend(store, "codex", fakeAcp({ config: true }).spawn, async () => cache);
    expect(out.acp.backends[0]!.custom.map((m) => m.id)).toEqual(["elle"]);
    // Köprü hiç model bildirmezse önbelleğe düşülür ve bu modeller doğrulanmamış (`unverified: true`) işaretlenir.
    const fallback = await discoverAcpBackend(store, "codex", fakeAcp({ config: true, models: [] }).spawn, async () => cache);
    expect(fallback.acp.backends[0]!.models).toEqual([
      { id: "gpt-6.2-sol", name: "GPT-6.2-Sol", unverified: true },
      { id: "m1", name: "dup", unverified: true },
      { id: "gpt-6.2-astra", name: "gpt-6.2-astra", unverified: true },
      { id: "elle", name: "elle" },
    ]);
    // Önbellek de yoksa boş (yalnız elle eklenen) kalır.
    const none = await discoverAcpBackend(store, "codex", fakeAcp({ config: true, models: [] }).spawn, async () => Promise.reject(new Error("yok")));
    expect(none.acp.backends[0]!.models.map((m) => m.id)).toEqual(["elle"]);
  });

  it("OpenCode: çok sağlayıcılı yüzlerce model şemanın sınırına kırpılır, geçersiz kimlikler atılır, elle eklenenler kalır", async () => {
    const store = tempStore();
    await saveAcpSettings(store, { backends: [{ ...OPENCODE_BACKEND, custom: [{ id: "elle/model:free", name: "elle" }] }] });
    const many = [...Array.from({ length: 400 }, (_, i) => `prov${i % 7}/model-${i}`), "bad id with spaces", `x/${"y".repeat(120)}`];
    const out = await discoverAcpBackend(store, "opencode", fakeAcp({ models: many }).spawn);
    const ids = out.acp.backends[0]!.models.map((m) => m.id);
    expect(ids).toHaveLength(300);
    expect(ids.at(-1)).toBe("elle/model:free");
    expect(ids).not.toContain("bad id with spaces");
    expect(ids[0]).toBe("prov0/model-0");
  });

  it("keşif modelleri ve görsel desteğini kayda yazar; tanımsız ajan ve keşif hatası çevrilebilir hata", async () => {
    const store = tempStore();
    await saveAcpSettings(store, { backends: [AGY_BACKEND, { ...AGY_BACKEND, id: "other", label: "Other" }] });
    const out = await discoverAcpBackend(store, "agy", fakeAcp({ config: true, image: true }).spawn);
    expect(out.acp.backends[0]).toMatchObject({ id: "agy", images: true, efforts: ["low", "medium", "high"], models: [{ id: "m1", name: "M1" }, { id: "m2", name: "M2" }] });
    expect(out.acp.backends[1]).toMatchObject({ id: "other", models: [] });
    expect(out.models).toEqual({});
    // Elle eklenen model keşifte silinmez, listeye eklenir.
    await saveAcpSettings(store, { backends: [{ ...AGY_BACKEND, custom: [{ id: "yeni", name: "yeni" }, { id: "m1", name: "m1" }] }, { ...AGY_BACKEND, id: "other", label: "Other" }] });
    const again = await discoverAcpBackend(store, "agy", fakeAcp({ config: true }).spawn);
    expect(again.acp.backends[0]!.models.map((m) => m.id)).toEqual(["m1", "m2", "yeni"]);
    expect(again.acp.backends[0]!.custom).toHaveLength(2);
    const err = async (p: Promise<unknown>) => {
      const e = await p.catch((x: unknown) => x);
      expect(isLocalizedError(e)).toBe(true);
      return formatText("en", (e as { text: never }).text);
    };
    expect(await err(discoverAcpBackend(store, "nope"))).toBe("Unknown ACP agent: nope");
    expect(await err(discoverAcpBackend(store, "other", fakeAcp({ initError: { code: 1, message: "login first" } }).spawn))).toBe("Could not list the models of Other: ACP initialize: login first");
  });
});
