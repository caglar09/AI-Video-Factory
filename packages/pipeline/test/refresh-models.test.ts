import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AGY_BACKEND, MODEL_CHOICES } from "@ys/core";
import { FsAssetStore, putJson, type AssetStore } from "@ys/storage";
import { fakeAcp } from "../../agents/test/acp-fake.ts";
import { claudeCatalogModels, loadClaudeModels, refreshAllModels } from "../src/refresh-models.ts";
import { loadAcpSettings, saveAcpSettings, saveModelSettings, saveRoutingSettings } from "../src/settings.ts";

const hooks = vi.hoisted(() => ({
  claude: async (): Promise<{ id: string; name: string }[]> => [],
  dropBackend: false,
}));
// Varsayılan Claude keşfi gerçek süreç açardı; sahtesi.
vi.mock("@ys/agents", async (orig) => ({ ...(await orig<object>()), discoverClaudeModels: () => hooks.claude() }));
vi.mock("../src/acp-settings.ts", async (orig) => {
  const real = await orig<typeof import("../src/acp-settings.ts")>();
  return {
    ...real,
    discoverAcpBackend: async (...args: Parameters<typeof real.discoverAcpBackend>) => {
      const out = await real.discoverAcpBackend(...args);
      return hooks.dropBackend ? { ...out, acp: { ...out.acp, backends: [] } } : out;
    },
  };
});

const tempStore = (): AssetStore => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-refresh-")));
const now = () => new Date("2026-12-21T10:00:00Z");

describe("CLI modellerini yenile", () => {
  it("hiç çekilmediyse Claude için yerleşik yedek liste; bozuk kayıt yok sayılır", async () => {
    const store = tempStore();
    expect((await claudeCatalogModels(store)).map((m) => m.id)).toEqual([...MODEL_CHOICES]);
    await putJson(store, "settings/claude-models.json", { models: [{ id: "x", name: 1 }, null, { id: "claude-a-1", name: "A" }], refreshedAt: 5, error: "e" });
    expect(await loadClaudeModels(store)).toEqual({ models: [{ id: "claude-a-1", name: "A" }], error: "e" });
  });

  it("Claude ve ajanları canlı çeker, zamanı yazar", async () => {
    const store = tempStore();
    await saveAcpSettings(store, { backends: [{ ...AGY_BACKEND, models: [{ id: "eski", name: "Eski" }] }] });
    const report = await refreshAllModels(store, {
      discoverClaude: async () => [{ id: "claude-opus-5-6", name: "claude-opus-5-6" }],
      spawn: fakeAcp({ config: true, models: ["gemini-5"] }).spawn,
      now,
    });
    expect(report).toEqual([
      { id: "claude", label: "Claude Code", ok: true, source: "live", count: 1 },
      { id: "agy", label: "Antigravity (agy)", ok: true, source: "live", count: 1 },
    ]);
    expect(await loadClaudeModels(store)).toEqual({ models: [{ id: "claude-opus-5-6", name: "claude-opus-5-6" }], refreshedAt: "2026-12-21T10:00:00.000Z" });
    const [agy] = (await loadAcpSettings(store)).backends;
    expect(agy!.models.map((m) => m.id)).toEqual(["gemini-5"]);
    expect(agy!.refreshedAt).toBeTruthy();
    expect(agy!.refreshError).toBeUndefined();
  });

  it("çekilemeyen CLI'ın son bilinen listesi korunur ve neden kaydedilir", async () => {
    const store = tempStore();
    await putJson(store, "settings/claude-models.json", { models: [{ id: "claude-old-1", name: "claude-old-1" }], refreshedAt: "2026-01-01T00:00:00Z" });
    await saveAcpSettings(store, { backends: [{ ...AGY_BACKEND, models: [{ id: "eski", name: "Eski" }] }] });
    const report = await refreshAllModels(store, {
      discoverClaude: async () => { throw new Error("not logged in"); },
      spawn: fakeAcp({ spawnError: Object.assign(new Error("spawn agy ENOENT"), { code: "ENOENT" }) }).spawn,
    });
    expect(report[0]).toMatchObject({ id: "claude", ok: false, source: "cache", count: 1, error: "not logged in" });
    expect(report[1]).toMatchObject({ id: "agy", ok: false, source: "cache", count: 1 });
    expect((await loadClaudeModels(store)).models).toHaveLength(1);
    expect((await loadClaudeModels(store)).error).toBe("not logged in");
    const [agy] = (await loadAcpSettings(store)).backends;
    expect(agy!.models.map((m) => m.id)).toEqual(["eski"]);
    expect(agy!.refreshError).toBeTruthy();
  });

  it("Claude boş liste bildirirse hata sayılır; hiç liste yoksa yerleşik yedek", async () => {
    const store = tempStore();
    const report = await refreshAllModels(store, { discoverClaude: async () => [] });
    expect(report).toEqual([{ id: "claude", label: "Claude Code", ok: false, source: "builtin", count: MODEL_CHOICES.length, error: "no models reported" }]);
  });

  it("yenilemeden sonra listede olmayan kayıtlı seçimler rapora yazılır", async () => {
    const store = tempStore();
    await saveAcpSettings(store, { backends: [{ ...AGY_BACKEND, models: [{ id: "eski", name: "Eski" }, { id: "gemini-5", name: "G5" }] }] });
    await saveModelSettings(store, { packager: "acp:agy:eski", "scene-critic": "acp:agy:gemini-5" });
    await saveRoutingSettings(store, { tasks: { "asset-check": { models: ["acp:agy:eski"], allowPaidFallback: false } } });
    const report = await refreshAllModels(store, { discoverClaude: async () => [{ id: "claude-a-1", name: "claude-a-1" }], spawn: fakeAcp({ config: true, models: ["gemini-5"] }).spawn, now });
    expect(report.find((r) => r.id === "agy")!.removed).toEqual(["acp:agy:eski"]);
    expect(report.find((r) => r.id === "claude")!.removed).toBeUndefined();
  });

  it("kayıt okunamazsa boş sayılır; canlı liste varsa katalog onu gösterir", async () => {
    const store = tempStore();
    await store.put("settings/claude-models.json", new TextEncoder().encode("{bozuk"), "application/json");
    expect(await loadClaudeModels(store)).toEqual({ models: [] });
    await putJson(store, "settings/claude-models.json", { models: [{ id: "claude-a-1", name: "A" }] });
    expect(await claudeCatalogModels(store)).toEqual([{ id: "claude-a-1", name: "A" }]);
  });

  it("keşif ve saat verilmezse varsayılanlar kullanılır", async () => {
    const store = tempStore();
    hooks.claude = async () => [{ id: "claude-d-1", name: "D" }];
    vi.useFakeTimers({ now: new Date("2026-12-22T08:00:00Z"), toFake: ["Date"] });
    try {
      expect(await refreshAllModels(store)).toEqual([{ id: "claude", label: "Claude Code", ok: true, source: "live", count: 1 }]);
    } finally {
      vi.useRealTimers();
    }
    expect((await loadClaudeModels(store)).refreshedAt).toBe("2026-12-22T08:00:00.000Z");
  });

  it("keşif sırasında kayıttan silinen ajan sıfır modelle raporlanır", async () => {
    const store = tempStore();
    await saveAcpSettings(store, { backends: [{ ...AGY_BACKEND, models: [] }] });
    hooks.dropBackend = true;
    try {
      const report = await refreshAllModels(store, { discoverClaude: async () => [], spawn: fakeAcp({ config: true, models: ["gemini-5"] }).spawn });
      expect(report[1]).toEqual({ id: "agy", label: "Antigravity (agy)", ok: true, source: "live", count: 0 });
    } finally {
      hooks.dropBackend = false;
    }
  });

  it("bir ajan başarısız olunca hata yalnız onun kaydına yazılır", async () => {
    const store = tempStore();
    vi.stubEnv("YS_ACP_COMMANDS", "other acp");
    try {
      await saveAcpSettings(store, { backends: [{ ...AGY_BACKEND, models: [] }, { id: "other", label: "Other", command: "other", args: ["acp"], models: [], custom: [] }] });
      expect((await loadAcpSettings(store)).backends).toHaveLength(2);
      let n = 0;
      const ok = fakeAcp({ config: true, models: ["gemini-5"] }).spawn;
      const bad = fakeAcp({ spawnError: new Error("kapalı") }).spawn;
      await refreshAllModels(store, { discoverClaude: async () => [], spawn: ((...a: Parameters<typeof ok>) => (n++ === 0 ? bad : ok)(...a)) as typeof ok });
      const [first, second] = (await loadAcpSettings(store)).backends;
      expect(first!.refreshError).toBeTruthy();
      expect(second!.refreshError).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
