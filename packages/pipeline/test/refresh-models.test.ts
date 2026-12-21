import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AGY_BACKEND, MODEL_CHOICES } from "@ys/core";
import { FsAssetStore, putJson, type AssetStore } from "@ys/storage";
import { fakeAcp } from "../../agents/test/acp-fake.ts";
import { claudeCatalogModels, loadClaudeModels, refreshAllModels } from "../src/refresh-models.ts";
import { loadAcpSettings, saveAcpSettings, saveModelSettings, saveRoutingSettings } from "../src/settings.ts";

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
});
