import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { FsAssetStore } from "@ys/storage";
import { GameAssetInput } from "@ys/core";
import { createGameAssetAtlas, packGameAssetSprites } from "../src/game-asset-atlas.ts";
import { reopenGameAssetItems } from "../src/game-asset.ts";
import { handleProjectWorkAction } from "../src/service-studio.ts";
import { GameAssetWorkModule } from "../src/game-asset-work.ts";
import { listGallery, ProjectRepo, runWork } from "../src/works.ts";

describe("game asset atlas packing", () => {
  it("sorts by name and packs padded, unrotated rectangles without overlap", () => {
    const packed = packGameAssetSprites([
      { name: "zeta", width: 3, height: 4 },
      { name: "alpha", width: 4, height: 3 },
      { name: "beta", width: 2, height: 2 },
    ], { width: 16, height: 12, padding: 1, extrude: 0 });

    expect(packed.map(({ name }) => name)).toEqual(["alpha", "beta", "zeta"]);
    expect(packed.every(({ x, y, width, height, allocated }) => x >= 0 && y >= 0 && x + width <= 16 && y + height <= 12 && allocated.x >= 0 && allocated.y >= 0)).toBe(true);
    for (let i = 0; i < packed.length; i++) for (let j = i + 1; j < packed.length; j++) {
      const a = packed[i]!.allocated;
      const b = packed[j]!.allocated;
      expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
    }
  });

  it("reserves extrusion around each sprite and reports an overflow", () => {
    const packed = packGameAssetSprites([{ name: "a", width: 2, height: 3 }], { width: 8, height: 8, padding: 1, extrude: 1 });
    expect(packed[0]).toMatchObject({ x: 2, y: 2, allocated: { width: 6, height: 7 } });
    expect(() => packGameAssetSprites([{ name: "too-wide", width: 7, height: 2 }], { width: 8, height: 8, padding: 1, extrude: 0 })).toThrow();
    expect(packGameAssetSprites([{ name: "exact", width: 8, height: 8 }], { width: 8, height: 8, padding: 0, extrude: 0 })).toHaveLength(1);
  });

  it("rejects invalid page and sprite dimensions with localized errors", () => {
    expect(() => packGameAssetSprites([], { width: 0, height: 8, padding: 0, extrude: 0 })).toThrow("Atlas ölçüleri veya görsel boyutları geçersiz");
    expect(() => packGameAssetSprites([{ name: "", width: 1, height: 1 }], { width: 8, height: 8, padding: 0, extrude: 0 })).toThrow("Atlas ölçüleri veya görsel boyutları geçersiz");
  });

  it("keeps duplicate sprite names unique in the generic manifest and applies edge extrusion", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-atlas-")));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Duplicate atlas names");
    const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["same", "same", "same#2"], count: 3, size: 8, atlasSize: 32, padding: 1, extrude: 1, styleDescription: "pixel", maxCostMicroUsd: 100 });
    const { addGalleryItem } = await import("../src/works.ts");
    const rgba = Buffer.alloc(8 * 8 * 4, 255);
    const png = new Uint8Array(await sharp(rgba, { raw: { width: 8, height: 8, channels: 4 } }).png().toBuffer());
    const items = [];
    for (let index = 0; index < 3; index++) {
      const preview = await addGalleryItem(store, png, { media: "image", mimeType: "image/png", source: { kind: "game-asset", projectId: project.id, workId: state.id, stage: "transparency" }, characterIds: [], tags: [`index:${index}`] });
      items.push({ index, idempotencyKey: `fake-${index}`, status: "done" as const, paidImageCostMicroUsd: 0, transparencyKey: preview.key, transparencyStatus: "ready" as const });
    }
    state.items = items;
    state.approved.review = "approved";
    await createGameAssetAtlas(store, state);
    const manifest = JSON.parse(new TextDecoder().decode((await store.get(String(state.input.atlasManifestKey)))!)) as { frames: Record<string, { frame: { x: number; y: number }; sourceGalleryId: string }> };
    expect(Object.keys(manifest.frames)).toEqual(["same", "same#3", "same#2"]);
    expect(new Set(Object.values(manifest.frames).map(({ sourceGalleryId }) => sourceGalleryId)).size).toBe(3);
    const { data, info } = await sharp((await store.get(String(state.input.atlasSheetKey)))!).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const first = Object.values(manifest.frames)[0]!.frame;
    expect(data[((first.y - 1) * info.width + first.x - 1) * 4 + 3]).toBe(255);
  });

  it("rejects missing gallery bytes and a processed sprite larger than the configured item size", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-atlas-")));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Missing atlas source");
    const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["sprite"], styleDescription: "pixel", maxCostMicroUsd: 100, size: 4 });
    state.approved.review = "approved";
    state.items = [{ index: 0, idempotencyKey: "fake", status: "done", paidImageCostMicroUsd: 0, transparencyKey: `gallery/blobs/${"a".repeat(64)}.png`, transparencyStatus: "ready" }];
    await expect(createGameAssetAtlas(store, state)).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasItems", params: { names: "sprite" } } });
    const { addGalleryItem } = await import("../src/works.ts");
    const png = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 40, g: 80, b: 120, alpha: 0.5 } } }).png().toBuffer());
    const item = await addGalleryItem(store, png, { media: "image", mimeType: "image/png", source: { kind: "game-asset", projectId: project.id, workId: state.id, stage: "transparency" }, characterIds: [], tags: ["index:0"] });
    state.items[0]!.transparencyKey = item.key;
    await expect(createGameAssetAtlas(store, state)).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasItems", params: { names: "sprite" } } });
    await store.delete(item.key);
    state.input.size = 16;
    await expect(createGameAssetAtlas(store, state)).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasItems", params: { names: "sprite" } } });
  });

  it("requires review approval and rejects failed or missing processed items", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-atlas-")));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Atlas gate");
    const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["potion"], styleDescription: "pixel", maxCostMicroUsd: 100 });
    const module = GameAssetWorkModule({ store, gateway: { generate: vi.fn() } });
    await expect(module.stages.atlas!(state, {})).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasApproval" } });
    await expect(module.stages.export!(state, {})).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasApproval" } });
    state.approved.review = new Date().toISOString();
    await expect(module.stages.atlas!(state, {})).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasItems", params: { names: "potion" } } });
    state.items = [{ index: 0, idempotencyKey: "fake", status: "done", paidImageCostMicroUsd: 0, transparencyKey: "missing", transparencyStatus: "review" }];
    await expect(module.stages.atlas!(state, {})).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasItems", params: { names: "potion" } } });
    state.items[0]!.userAccepted = true;
    state.items[0]!.index = 0.5;
    await expect(module.stages.atlas!(state, {})).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasItems", params: { names: "potion, Öğe 0.5" } } });
    state.items[0]!.index = 0;
    state.items[0]!.status = "failed";
    delete state.items[0]!.transparencyKey;
    delete state.items[0]!.transparencyStatus;
    await expect(module.stages.atlas!(state, {})).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasItems", params: { names: "potion" } } });
    state.items.push({ ...state.items[0]!, idempotencyKey: "duplicate" });
    await expect(module.stages.atlas!(state, {})).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasItems", params: { names: "potion" } } });
    await expect(module.stages.export!(state, {})).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasMissing" } });
    state.input.atlasManifestKey = "missing-manifest";
    await expect(module.stages.export!(state, {})).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasMissing" } });
    await store.put("missing-manifest", new Uint8Array([1]));
    state.input.atlasSheetKey = "missing-manifest";
    state.input.atlasPreviewKey = "missing-manifest";
    await expect(module.stages.export!(state, {})).resolves.toBeUndefined();
    state.input.atlasSheetKey = "missing-sheet";
    await expect(module.stages.export!(state, {})).rejects.toMatchObject({ text: { key: "err.gameAsset.atlasMissing" } });
  });

  it("exports thirty approved fake sprites without changing prior gallery records and repeats the manifest exactly", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-atlas-")));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Thirty icons");
    const names = [`icon-01`, ...Array.from({ length: 29 }, (_, index) => `icon-${String(30 - index).padStart(2, "0")}`)];
    const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names, count: names.length, size: 64, atlasSize: 512, padding: 1, styleDescription: "pixel", maxCostMicroUsd: 100 });
    const rgba = Buffer.alloc(64 * 64 * 4);
    for (let y = 4; y < 60; y++) for (let x = 4; x < 60; x++) rgba.set([40, 80, 120, 255], (y * 64 + x) * 4);
    const png = await sharp(rgba, { raw: { width: 64, height: 64, channels: 4 } }).png().toBuffer();
    await store.put("generated/icon.png", png);
    const gateway = { generate: vi.fn(async () => ({ files: [{ key: "generated/icon.png", uri: "generated/icon.png", mimeType: "image/png" }], providerId: "fake", requestHash: "fake", costMicros: 0, cacheHit: false })) };
    const module = GameAssetWorkModule({ store, gateway });
    await runWork(store, state, module);
    expect(state.waitingFor).toBe("review");
    expect((await store.list(`projects/${project.id}/works/${state.id}/atlas/`))).toEqual([]);
    state.items![0]!.transparencyStatus = "review";
    state.items![0]!.transparencyIssues = ["halo"];
    await repo.saveWork(state);
    state.approved.review = new Date().toISOString();
    await repo.saveWork(state);
    await runWork(store, state, module);
    expect(state.done).toMatchObject({ review: expect.any(String), atlas: expect.any(String), export: expect.any(String) });
    expect(state.items![0]).toMatchObject({ status: "done", transparencyStatus: "review", userAccepted: true, transparencyIssues: ["halo"] });
    expect(gateway.generate).toHaveBeenCalledTimes(30);
    const galleryBefore = await listGallery(store, { kind: "game-asset", projectId: project.id });
    const atlasItemsBefore = galleryBefore.filter((item) => item.source.stage === "atlas");
    const priorIds = galleryBefore.filter((item) => item.source.stage !== "atlas").map((item) => item.id);
    expect(atlasItemsBefore).toHaveLength(2);
    expect(galleryBefore.filter((item) => item.source.stage !== "atlas")).toHaveLength(60);
    const manifestKey = String(state.input.atlasManifestKey);
    const firstManifest = await store.get(manifestKey);
    const sheetKey = String(state.input.atlasSheetKey);
    const firstSheet = await store.get(sheetKey);
    const parsed = JSON.parse(new TextDecoder().decode(firstManifest!)) as { frames: Record<string, { frame: { x: number; y: number; w: number; h: number }; sourceGalleryId: string }> };
    const frames = Object.values(parsed.frames);
    expect(frames).toHaveLength(30);
    for (const frame of frames) expect(frame.sourceGalleryId).toBeTruthy();
    for (let i = 0; i < frames.length; i++) for (let j = i + 1; j < frames.length; j++) {
      const a = frames[i]!.frame; const b = frames[j]!.frame;
      expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
    }
    await runWork(store, state, module, { from: "atlas" });
    expect(await store.get(manifestKey)).toEqual(firstManifest);
    expect(await store.get(sheetKey)).toEqual(firstSheet);
    const galleryAfter = await listGallery(store, { kind: "game-asset", projectId: project.id });
    expect(galleryAfter.filter((item) => item.source.stage !== "atlas").map((item) => item.id)).toEqual(priorIds);
    expect(galleryAfter.filter((item) => item.source.stage === "atlas")).toHaveLength(2);
    await runWork(store, state, module, { from: "transparency" });
    expect(state.approved.review).toBeUndefined();
    expect(state.input).not.toHaveProperty("atlasId");
    expect(state.input).not.toHaveProperty("atlasManifestKey");
    expect(state.input).not.toHaveProperty("atlasSheetKey");
    expect(state.input).not.toHaveProperty("atlasPreviewKey");
    expect(state.waitingFor).toBe("review");
  });

  it("approves the ready items after a redraw fails, without a new paid call", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-redraw-")));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Redraw");
    const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["a", "b"], count: 2, size: 8, atlasSize: 32, styleDescription: "pixel", maxCostMicroUsd: 100 });
    const png = await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 1 } } }).png().toBuffer();
    await store.put("generated/icon.png", png);
    const gateway = { generate: vi.fn(async () => ({ files: [{ key: "generated/icon.png", uri: "generated/icon.png", mimeType: "image/png" }], providerId: "fake", requestHash: "fake", costMicros: 0, cacheHit: false })) };
    const module = GameAssetWorkModule({ store, gateway });
    await runWork(store, state, module);
    expect(await reopenGameAssetItems(store, project.id, state.id, [0])).toBe(true);
    gateway.generate.mockRejectedValueOnce(new Error("refused"));
    await expect(runWork(store, state, module)).rejects.toThrow("refused");
    expect(state.waitingFor).toBeUndefined();

    const deps = { store, getJob: () => undefined, startJob: vi.fn(async () => ({})) };
    const act = (indices: unknown) => handleProjectWorkAction(deps, project.id, state.id, { action: "approve-items", indices });
    await expect(act([0])).rejects.toMatchObject({ text: { key: "err.gameAsset.selection" } });
    const { work } = await act([1]);
    expect(work.lastError).toBeUndefined();

    await runWork(store, state, module);
    expect(state.done).toMatchObject({ atlas: expect.any(String), export: expect.any(String) });
    expect(state.items!.map((item) => item.excluded ?? false)).toEqual([true, false]);
    expect(gateway.generate).toHaveBeenCalledTimes(3);
    const seeds = (gateway.generate.mock.calls as unknown as [{ seed?: number }][]).map(([request]) => request.seed);
    expect(seeds.map((seed) => seed === undefined)).toEqual([false, false, true]);
  });

  it("defaults to 2048 pages and rejects page sizes above 4096", () => {
    const input = { projectId: "p1", assetType: "icon" as const, names: ["potion"], styleDescription: "pixel", maxCostMicroUsd: 1 };
    expect(GameAssetInput.parse(input).atlasSize).toBe(2048);
    expect(GameAssetInput.safeParse({ ...input, atlasSize: 4096 }).success).toBe(true);
    expect(GameAssetInput.safeParse({ ...input, atlasSize: 4097 }).success).toBe(false);
  });
});

describe("seçmeli tek sayfa (F13)", () => {
  async function chosen(excluded: number[]) {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-atlas-")));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Seçmeli");
    const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["altın", "anahtar"], count: 2, size: 8, atlasSize: 32, padding: 1, extrude: 0, styleDescription: "pixel", maxCostMicroUsd: 100 });
    const { addGalleryItem } = await import("../src/works.ts");
    const png = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 1 } } }).png().toBuffer());
    const preview = await addGalleryItem(store, png, { media: "image", mimeType: "image/png", source: { kind: "game-asset", projectId: project.id, workId: state.id, stage: "transparency" }, characterIds: [], tags: ["index:0"] });
    state.items = [
      { index: 0, idempotencyKey: "a", status: "done", paidImageCostMicroUsd: 0, transparencyKey: preview.key, transparencyStatus: "ready" },
      // İşaretsiz öğe resmi olmasa da sayfayı durdurmaz.
      { index: 1, idempotencyKey: "b", status: "failed", paidImageCostMicroUsd: 0 },
    ];
    for (const index of excluded) state.items[index]!.excluded = true;
    state.approved.review = "approved";
    return { store, state };
  }

  it("yalnız seçilen öğeler sayfaya girer", async () => {
    const { store, state } = await chosen([1]);
    await createGameAssetAtlas(store, state);
    const manifest = JSON.parse(new TextDecoder().decode((await store.get(String(state.input.atlasManifestKey)))!)) as { frames: Record<string, unknown> };
    expect(Object.keys(manifest.frames)).toEqual(["altın"]);
  });

  it("hiç öğe seçilmediyse söyler", async () => {
    const { store, state } = await chosen([0, 1]);
    await expect(createGameAssetAtlas(store, state)).rejects.toMatchObject({ text: { key: "err.gameAsset.noneSelected" } });
  });
});
