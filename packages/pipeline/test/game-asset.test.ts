import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { formatText, msg } from "@ys/core";
import { BudgetExceededError, InMemoryLedger, MediaGateway, NoProviderError, type ProviderAdapter } from "@ys/media-gateway";
import { FsAssetStore } from "@ys/storage";
import { ProjectRepo } from "../src/works.ts";
import { runGameAssetItems } from "../src/game-asset.ts";

it("persists completed items and never submits them twice", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-game-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["asset"], count: 1, maxCostMicroUsd: 100, styleDescription: "pixel" });
  const generate = vi.fn(async () => ({ files: [{ key: "blob", uri: "blob", mimeType: "image/png" }], requestHash: "hash", providerId: "fake", costMicros: 10, priceKnown: false as const, cacheHit: false }));
  const deps = { store, gateway: { generate }, requests: [{ capability: "t2i" as const, quality: "standard" as const, prompt: "icon" }] };
  await runGameAssetItems(state, deps);
  await runGameAssetItems(state, deps);
  expect(generate).toHaveBeenCalledTimes(1);
  expect((await repo.getWork(project.id, state.id))?.items?.[0]).toMatchObject({ status: "done", outputKey: "blob", paidImageCostMicroUsd: 10, priceKnown: false });
  // İş düzeyindeki toplam da işaretlenir: MCP ve CLI çıktısı "$0" göstermez.
  expect((await repo.getWork(project.id, state.id))?.priceKnown).toBe(false);
});

it("keeps transparency data when an explicit retry returns the same output key", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-game-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["asset"], count: 1, maxCostMicroUsd: 100, styleDescription: "pixel" });
  const generate = vi.fn(async () => ({ files: [{ key: "same", uri: "same", mimeType: "image/png" }], requestHash: "hash", providerId: "fake", costMicros: 10, cacheHit: false }));
  const deps = { store, gateway: { generate }, requests: [{ capability: "t2i" as const, quality: "standard" as const, prompt: "icon" }] };
  await runGameAssetItems(state, deps);
  Object.assign(state.items![0]!, { status: "review", transparencyKey: "preview", transparencyStatus: "review", transparencyIssues: ["halo"] });
  await runGameAssetItems(state, { ...deps, retryItems: [0] });
  expect(state.items?.[0]).toMatchObject({ outputKey: "same", transparencyKey: "preview", transparencyStatus: "review", transparencyIssues: ["halo"] });
});

it("stops after a lost response, and only retries the chosen item", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-game-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["asset"], count: 2, maxCostMicroUsd: 100, styleDescription: "pixel" });
  const requests = ["one", "two"].map((prompt) => ({ capability: "t2i" as const, quality: "standard" as const, prompt }));
  let duringSubmit: Awaited<ReturnType<typeof repo.getWork>> = null;
  const generate = vi.fn().mockImplementationOnce(async () => {
    duringSubmit = await repo.getWork(project.id, state.id);
    throw new Error("lost");
  }).mockResolvedValue({ files: [{ key: "blob" }], costMicros: 10 });
  const deps = { store, gateway: { generate }, requests };
  await expect(runGameAssetItems(state, deps)).rejects.toThrow("lost");
  const saved = duringSubmit!;
  expect(saved.items?.[0]?.status).toBe("submitted");
  await repo.saveWork(saved);
  const error = await runGameAssetItems(saved, deps).catch((e: unknown) => e as { text: never });
  expect(formatText("en", (error as { text: never }).text)).toContain("unknown");
  expect(generate).toHaveBeenCalledTimes(1);
  generate.mockRejectedValueOnce(new BudgetExceededError(msg("gw.budget", { episode: state.id })));
  await expect(runGameAssetItems(saved, { ...deps, retryItems: [0] })).rejects.toBeInstanceOf(BudgetExceededError);
  expect(saved.items?.[0]?.status).toBe("unknown");
  await expect(runGameAssetItems(saved, { ...deps, retryItems: [0] })).rejects.toThrow("tamamlanmadı");
  expect(generate).toHaveBeenCalledTimes(3);
  expect(saved.items?.map((item) => item.status)).toEqual(["done", "pending"]);
  expect(generate.mock.calls[2]![1]).toMatchObject({ budgetCapMicros: 100, noFallback: true });
});

it("keeps paid outputs and pending items when the cap blocks the next call", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-game-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["asset"], count: 3, maxCostMicroUsd: 100, styleDescription: "pixel" });
  const requests = ["one", "two", "three"].map((prompt) => ({ capability: "t2i" as const, quality: "standard" as const, prompt }));
  const generate = vi.fn().mockResolvedValueOnce({ files: [{ key: "blob" }], costMicros: 100 }).mockRejectedValueOnce(new BudgetExceededError(msg("gw.budget", { episode: state.id })));
  await expect(runGameAssetItems(state, { store, gateway: { generate }, requests })).rejects.toBeInstanceOf(BudgetExceededError);
  const saved = (await repo.getWork(project.id, state.id))!;
  expect(saved.items?.map((item) => item.status)).toEqual(["done", "pending", "pending"]);
  expect(saved.paidImageCostMicroUsd).toBe(100);
  expect(saved.items?.[0]?.outputKey).toBe("blob");
});

it("retains definite failures for explicit retry and rejects changed requests", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-game-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["asset"], count: 1, maxCostMicroUsd: 100, styleDescription: "pixel" });
  const requests = [{ capability: "t2i" as const, quality: "standard" as const, prompt: "one" }];
  const generate = vi.fn().mockRejectedValueOnce(new NoProviderError(msg("gw.noProvider", { capability: "t2i", quality: "standard", tier: "economy" }))).mockResolvedValue({ files: [{ key: "blob" }], costMicros: 5 });
  const deps = { store, gateway: { generate }, requests };
  await expect(runGameAssetItems(state, deps)).rejects.toBeInstanceOf(NoProviderError);
  await expect(runGameAssetItems(state, deps)).rejects.toThrow("başarısız");
  expect(generate).toHaveBeenCalledTimes(1);
  await expect(runGameAssetItems(state, { ...deps, requests: [{ ...requests[0]!, prompt: "different" }] })).rejects.toThrow();
  await runGameAssetItems(state, { ...deps, retryItems: [0] });
  expect(state.items?.[0]?.status).toBe("done");
});

it("applies the real gateway budget while excluding recorded LLM costs", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-game-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["asset"], count: 2, maxCostMicroUsd: 100, styleDescription: "pixel" });
  const ledger = new InMemoryLedger();
  await ledger.record({ at: "now", episodeId: state.id, providerId: "agent", capability: "llm", estimateMicros: 1000, cacheHit: false, requestHash: "llm" });
  const generate = vi.fn(async () => ({ files: [{ bytes: new Uint8Array([1]), mimeType: "image/png" }] }));
  const provider: ProviderAdapter = { id: "fake", local: false, capabilities: ["t2i"], limits: {}, qualityPrior: 0.8, price: { unit: "per_output", usd: 0.0001 }, generate };
  const gateway = new MediaGateway({ store, ledger, providers: [provider] });
  const requests = ["one", "two"].map((prompt) => ({ capability: "t2i" as const, quality: "standard" as const, prompt }));
  await expect(runGameAssetItems(state, { store, gateway, requests })).rejects.toBeInstanceOf(BudgetExceededError);
  expect(generate).toHaveBeenCalledTimes(1);
  expect(await ledger.spent(state.id)).toBe(100);
  expect(state.items?.map((item) => item.status)).toEqual(["done", "pending"]);
});

it("validates requests, cancellation, and missing output", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-game-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["asset"], count: 1, maxCostMicroUsd: 100, styleDescription: "pixel" });
  const requests = [{ capability: "t2i" as const, quality: "standard" as const, prompt: "one" }];
  const generate = vi.fn().mockResolvedValue({ files: [], costMicros: 7 });
  const deps = { store, gateway: { generate }, requests };
  await expect(runGameAssetItems(state, { ...deps, requests: [] })).rejects.toThrow();
  await expect(runGameAssetItems(state, { ...deps, requests: [{ ...requests[0]!, capability: "tts" }] })).rejects.toThrow();
  const controller = new AbortController();
  controller.abort();
  await expect(runGameAssetItems(state, { ...deps, signal: controller.signal })).rejects.toThrow();
  await expect(runGameAssetItems(state, { ...deps, signal: { aborted: true } as AbortSignal })).rejects.toThrow("İş iptal edildi");
  await expect(runGameAssetItems(state, deps)).rejects.toThrow("çıktı döndürmedi");
  expect(state.items?.[0]).toMatchObject({ status: "failed", paidImageCostMicroUsd: 7 });
});

it("turns a legacy batch without production details into a localized error", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-game-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { styleDescription: "pixel", maxCostMicroUsd: 100, count: 1 });
  await expect(runGameAssetItems(state, { store, gateway: { generate: vi.fn() }, requests: [{ capability: "t2i", quality: "standard", prompt: "asset" }] }))
    .rejects.toMatchObject({ text: { key: "err.gameAsset.inputRequired" } });
});

it("keeps a cancelled in-flight item unknown and preserves it on all budget errors", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-game-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["asset"], count: 1, maxCostMicroUsd: 100, styleDescription: "pixel" });
  const controller = new AbortController();
  const generate = vi.fn().mockImplementationOnce(async () => { controller.abort(); throw new Error("cancelled"); })
    .mockRejectedValueOnce(new BudgetExceededError(msg("gw.budget.failed", { episode: state.id, list: "failed" })));
  const deps = { store, gateway: { generate }, requests: [{ capability: "t2i" as const, quality: "standard" as const, prompt: "one" }] };
  await expect(runGameAssetItems(state, { ...deps, signal: controller.signal })).rejects.toThrow("cancelled");
  expect((await repo.getWork(project.id, state.id))?.items?.[0]?.status).toBe("unknown");
  await expect(runGameAssetItems(state, { ...deps, retryItems: [0] })).rejects.toBeInstanceOf(BudgetExceededError);
  expect(state.items?.[0]?.status).toBe("unknown");
  state.items![0]!.status = "pending";
  generate.mockRejectedValueOnce(new BudgetExceededError(msg("gw.budget.failed", { episode: state.id, list: "failed" })));
  await expect(runGameAssetItems(state, deps)).rejects.toBeInstanceOf(BudgetExceededError);
  expect(state.items?.[0]?.status).toBe("pending");
});
