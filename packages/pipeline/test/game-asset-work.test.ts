import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import sharp from "sharp";
import { FsAssetStore } from "@ys/storage";
import { addGalleryItem, ProjectRepo, listGallery, runWork } from "../src/works.ts";
import { GameAssetWorkModule } from "../src/game-asset-work.ts";
import { putSlotCard } from "./card-fixtures.ts";
import { watchForeignRecord } from "./gallery-reads.ts";
import { createGameAssetAtlas } from "../src/game-asset-atlas.ts";
import { paperPosterRecipe } from "@ys/core";
import { saveCustomStyle } from "../src/custom-styles.ts";

it("uses a saved custom style for game assets and rejects a missing style", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const saved = await saveCustomStyle(store, paperPosterRecipe());
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const input = { projectId: project.id, assetType: "icon", names: ["potion"], customStyleId: saved.id };
  const state = await repo.createWork(project.id, "game-asset", input);
  const gateway = { generate: vi.fn(async () => ({ files: [], providerId: "fake", requestHash: "hash", costMicros: 0, cacheHit: false })) };
  const module = GameAssetWorkModule({ store, gateway });
  await module.stages.brief!(state, {});
  await module.stages.prompt!(state, {});
  expect(state.input.resolvedPrompts).toEqual([expect.stringContaining(saved.recipe.promptPrefix)]);
  expect(state.input.resolvedPrompts).toEqual([expect.stringContaining(`Line style: ${saved.recipe.lineStyle}.`)]);
  state.input = { ...input, customStyleId: "0".repeat(32) };
  await expect(module.stages.brief!(state, {})).rejects.toThrow();
  await expect(module.stages.prompt!(state, {})).rejects.toThrow();
});

it("creates an item through the shared executor and persists it in the gallery", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["potion"], count: 1, styleDescription: "pixel art", maxCostMicroUsd: 100, providerId: "fal:test" });
  await store.put("generated/image.png", new Uint8Array([1, 2, 3]));
  const generate = vi.fn(async (_request: import("@ys/media-gateway").GenerationRequest) => ({ files: [{ key: "generated/image.png", uri: "generated/image.png", mimeType: "image/png" }], providerId: "fake", requestHash: "hash", costMicros: 0, priceKnown: false as const, cacheHit: false }));
  const module = GameAssetWorkModule({ store, gateway: { generate } });
  await module.stages.brief!(state, {});
  await module.stages.prompt!(state, {});
  await module.stages.generate!(state, {});
  expect(generate).toHaveBeenCalledTimes(1);
  expect(generate.mock.calls[0]?.[0]).toMatchObject({ providerId: "fal:test" });
  expect(state.items?.[0]?.status).toBe("done");
  expect((await listGallery(store, { kind: "game-asset", projectId: project.id }))[0]).toMatchObject({ source: { workId: state.id }, providerId: "fake", priceKnown: false, tags: expect.arrayContaining(["game-asset", "index:0"]) });
});

it("uses distinct repeatable requests for 30 items and skips completed items on resume", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["potion"], count: 30, styleDescription: "pixel", maxCostMicroUsd: 100 });
  await store.put("generated/image.png", new Uint8Array([1]));
  const seeds: (number | undefined)[] = [];
  const gateway = { generate: vi.fn(async (request: import("@ys/media-gateway").GenerationRequest) => { seeds.push(request.seed); return { files: [{ key: "generated/image.png", uri: "generated/image.png", mimeType: "image/png" }], providerId: "fake", requestHash: "hash", costMicros: 0, cacheHit: false }; }) };
  const module = GameAssetWorkModule({ store, gateway });
  await module.stages.brief!(state, {});
  await module.stages.prompt!(state, {});
  await module.stages.generate!(state, {});
  await module.stages.generate!(state, {});
  expect(gateway.generate).toHaveBeenCalledTimes(30);
  expect(new Set(seeds).size).toBe(30);
  expect(await listGallery(store, { kind: "game-asset", projectId: project.id })).toHaveLength(30);
});

it("resumes from generate after transparency without failing or duplicating the source", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Resume game asset");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["potion"], size: 2, styleDescription: "pixel", maxCostMicroUsd: 100 });
  const png = await sharp(Buffer.from([255, 0, 255, 30, 80, 140, 30, 80, 140, 30, 80, 140]), { raw: { width: 2, height: 2, channels: 3 } }).png().toBuffer();
  await store.put("generated/resume.png", png);
  const generate = vi.fn(async () => ({ files: [{ key: "generated/resume.png", uri: "generated/resume.png", mimeType: "image/png" }], providerId: "fake", requestHash: "hash", costMicros: 0, cacheHit: false }));
  const module = GameAssetWorkModule({ store, gateway: { generate } });
  await runWork(store, state, module, { until: "transparency" });
  const previewKey = state.items?.[0]?.transparencyKey;
  await runWork(store, state, module, { from: "generate", until: "generate" });
  expect(generate).toHaveBeenCalledTimes(1);
  expect(state.items?.[0]).toMatchObject({ status: "review", transparencyKey: previewKey });
  expect((await listGallery(store, { kind: "game-asset", projectId: project.id })).filter((item) => item.source.stage === "generate")).toHaveLength(1);
});

it("retries a replaced output, clears stale QC, and attaches the new preview to its source", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Retry game asset");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["potion"], size: 2, styleDescription: "pixel", maxCostMicroUsd: 100 });
  const firstPng = await sharp(Buffer.from([255, 0, 255, 30, 80, 140, 30, 80, 140, 30, 80, 140]), { raw: { width: 2, height: 2, channels: 3 } }).png().toBuffer();
  const secondPng = await sharp(Buffer.from([255, 0, 255, 200, 120, 40, 200, 120, 40, 200, 120, 40]), { raw: { width: 2, height: 2, channels: 3 } }).png().toBuffer();
  await store.put("generated/first.png", firstPng);
  await store.put("generated/second.png", secondPng);
  const firstModule = GameAssetWorkModule({ store, gateway: { generate: vi.fn(async () => ({ files: [{ key: "generated/first.png", uri: "generated/first.png", mimeType: "image/png" }], providerId: "fake", requestHash: "first", costMicros: 0, cacheHit: false })) } });
  await runWork(store, state, firstModule, { until: "transparency" });
  const oldTransparencyKey = state.items?.[0]?.transparencyKey;
  state.items![0]!.userAccepted = true;
  const retryModule = GameAssetWorkModule({
    store,
    retryItems: [0],
    gateway: { generate: vi.fn(async () => ({ files: [{ key: "generated/second.png", uri: "generated/second.png", mimeType: "image/png" }], providerId: "fake", requestHash: "second", costMicros: 0, cacheHit: false })) },
  });
  await runWork(store, state, retryModule, { from: "generate", until: "generate" });
  expect(state.items?.[0]).toMatchObject({ status: "done", outputKey: "generated/second.png" });
  expect(state.items?.[0]?.transparencyKey).toBeUndefined();
  expect(state.items?.[0]?.transparencyStatus).toBeUndefined();
  expect(state.items?.[0]?.transparencyIssues).toBeUndefined();
  expect(state.items?.[0]?.userAccepted).toBeUndefined();
  const sources = (await listGallery(store, { kind: "game-asset", projectId: project.id })).filter((item) => item.source.stage === "generate");
  expect(sources).toHaveLength(2);
  expect(sources.find((item) => item.tags.includes(`output-key:${createHash("sha256").update("generated/second.png").digest("hex")}`))).toBeTruthy();
  await runWork(store, state, retryModule, { from: "transparency", until: "transparency" });
  expect(state.items?.[0]?.transparencyKey).not.toBe(oldTransparencyKey);
  const preview = (await listGallery(store, { kind: "game-asset", projectId: project.id })).find((item) => item.key === state.items?.[0]?.transparencyKey);
  expect(preview?.parentId).toBe(sources.find((item) => item.tags.includes(`output-key:${createHash("sha256").update("generated/second.png").digest("hex")}`))?.id);
});

it("passes chroma-key mode from the work input to transparent processing", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Forced chroma key");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["potion"], count: 1, size: 2, backgroundMode: "chroma-key", backgroundColor: "#ff00ff", styleDescription: "pixel", maxCostMicroUsd: 100 });
  const rgba = await sharp(Buffer.from([
    255, 0, 255, 255, 40, 80, 120, 255,
    0, 0, 0, 0, 40, 80, 120, 255,
  ]), { raw: { width: 2, height: 2, channels: 4 } }).png().toBuffer();
  await store.put("generated/forced.png", rgba);
  const module = GameAssetWorkModule({ store, gateway: { generate: vi.fn(async () => ({ files: [{ key: "generated/forced.png", uri: "generated/forced.png", mimeType: "image/png" }], providerId: "fake", requestHash: "forced", costMicros: 0, cacheHit: false })) } });
  await module.stages.brief!(state, {});
  await module.stages.prompt!(state, {});
  await module.stages.generate!(state, {});
  await module.stages.transparency!(state, {});
  const preview = await store.get(state.items?.[0]?.transparencyKey!);
  expect((await listGallery(store, { kind: "game-asset", projectId: project.id })).find((item) => item.source.stage === "transparency")?.tags).toContain("transparency:chroma-key");
  expect((await sharp(preview!).ensureAlpha().raw().toBuffer())[3]).toBe(0);
});

it("rejects mismatched projects, invalid styles, unfinished prompts and unavailable characters", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const input = { projectId: project.id, assetType: "icon", names: ["potion"], count: 1, styleDescription: "pixel", maxCostMicroUsd: 100 };
  const state = await repo.createWork(project.id, "game-asset", input);
  const gateway = { generate: vi.fn(async () => ({ files: [], providerId: "fake", requestHash: "hash", costMicros: 0, cacheHit: false })) };
  const module = GameAssetWorkModule({ store, gateway });
  state.input = { ...input, projectId: "wrong" };
  await expect(module.stages.brief!(state, {})).rejects.toThrow();
  state.input = { ...input, styleDescription: undefined, styleLockId: "missing" };
  await expect(module.stages.brief!(state, {})).rejects.toThrow();
  await expect(module.stages.prompt!(state, {})).rejects.toThrow();
  state.input = { ...input, characterId: "missing" };
  await expect(module.stages.brief!(state, {})).rejects.toThrow();
  state.input.resolvedPrompts = ["potion"];
  await expect(module.stages.generate!(state, {})).rejects.toThrow();
  state.input = { ...input };
  await expect(module.stages.generate!(state, {})).rejects.toThrow();
  state.input.resolvedPrompts = [42];
  await expect(module.stages.generate!(state, {})).rejects.toThrow();
  state.input.resolvedPrompts = [];
  await expect(module.stages.generate!(state, {})).rejects.toThrow();
});

it("uses approved character references and reports missing reference or output bytes", async () => {
  const { CharacterIdentityCard, STYLE_PACKS } = await import("@ys/core");
  const { CharacterRepository } = await import("../src/characters.ts");
  const { addGalleryItem } = await import("../src/works.ts");
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const characters = new CharacterRepository(store);
  const character = await characters.create({ name: "Hero", description: "Hero", distinctive: [] });
  const source = await repo.createWork(project.id, "character", {});
  const reference = await addGalleryItem(store, new Uint8Array([4]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: source.id, stage: "generate" }, characterIds: [character.id], tags: [] });
  const now = new Date().toISOString();
  const card = CharacterIdentityCard.parse({ id: "card", characterId: character.id, views: { front: reference.id, side: reference.id, back: reference.id }, expressions: Array.from({ length: 4 }, (_, i) => ({ id: `e${i}`, label: `e${i}`, itemId: reference.id })), poses: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, label: `p${i}`, itemId: reference.id })), status: "ready", createdAt: now, updatedAt: now });
  await characters.saveIdentityCard(character.id, card);
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["hero"], count: 1, styleLockId: STYLE_PACKS[0]!.id, characterId: character.id, negativePrompt: "text", variants: ["blue"], maxCostMicroUsd: 100 });
  const gateway = { generate: vi.fn(async () => ({ files: [{ key: "missing-output", uri: "missing-output", mimeType: "image/png" }], providerId: "fake", requestHash: "hash", costMicros: 0, cacheHit: false })) };
  const module = GameAssetWorkModule({ store, gateway });
  await module.stages.brief!(state, {});
  await module.stages.prompt!(state, {});
  await store.delete(reference.key);
  await expect(module.stages.generate!(state, {})).rejects.toThrow();
  await store.put(reference.key, new Uint8Array([4]));
  await expect(module.stages.generate!(state, {})).rejects.toThrow();
  expect(gateway.generate).toHaveBeenCalledTimes(1);
  expect((gateway.generate.mock.calls as unknown as [Record<string, unknown>][])[0]![0]).toMatchObject({
    capability: "i2i_multiref",
    negativePrompt: "text",
    refs: [{ role: "character" }, { role: "character" }, { role: "character" }],
  });
  await store.put("missing-output", new Uint8Array([9]));
  delete state.items![0]!.outputMimeType;
  await module.stages.generate!(state, {});
  expect((await listGallery(store, { kind: "game-asset" }))[0]).toMatchObject({ characterIds: [character.id], mimeType: "image/png" });
});

it("uses only one front identity reference per selected character and records the full cast", async () => {
  const { CharacterIdentityCard } = await import("@ys/core");
  const { CharacterRepository } = await import("../src/characters.ts");
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-multi-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game cast");
  const characters = new CharacterRepository(store);
  const ids: string[] = [];
  const expectedFrontBytes: number[][] = [];
  for (const [index, name] of ["Hero", "Guide"].entries()) {
    const character = await characters.create({ name, description: name });
    const source = await repo.createWork(project.id, "character", {});
    const frontByte = (index + 1) * 10 + 1;
    const sideByte = (index + 1) * 10 + 2;
    const backByte = (index + 1) * 10 + 3;
    const front = await addGalleryItem(store, new Uint8Array([frontByte]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: source.id, stage: "generate" }, characterIds: [character.id], tags: ["identity-card", "view:front"] });
    const side = await addGalleryItem(store, new Uint8Array([sideByte]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: source.id, stage: "generate" }, characterIds: [character.id], tags: ["identity-card", "view:side"] });
    const back = await addGalleryItem(store, new Uint8Array([backByte]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: source.id, stage: "generate" }, characterIds: [character.id], tags: ["identity-card", "view:back"] });
    const now = new Date().toISOString();
    await characters.saveIdentityCard(character.id, CharacterIdentityCard.parse({ id: `${character.id}-card`, characterId: character.id, views: { front: front.id, side: side.id, back: back.id }, expressions: Array.from({ length: 4 }, (_, i) => ({ id: `e${i}`, label: `e${i}`, itemId: front.id })), poses: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, label: `p${i}`, itemId: front.id })), status: "ready", createdAt: now, updatedAt: now }));
    ids.push(character.id);
    expectedFrontBytes.push([frontByte]);
  }
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["pair"], count: 1, characterIds: ids, styleDescription: "pixel art", maxCostMicroUsd: 100 });
  const generate = vi.fn(async (_request: import("@ys/media-gateway").GenerationRequest) => { await store.put("generated/pair.png", new Uint8Array([9])); return { files: [{ key: "generated/pair.png", uri: "generated/pair.png", mimeType: "image/png" }], providerId: "fake", requestHash: "hash", costMicros: 1, cacheHit: false }; });
  const module = GameAssetWorkModule({ store, gateway: { generate } });
  await module.stages.brief!(state, {});
  await module.stages.prompt!(state, {});
  await module.stages.generate!(state, {});

  const request = generate.mock.calls[0]![0];
  expect(request).toMatchObject({ capability: "i2i_multiref", refs: [{ role: "character" }, { role: "character" }] });
  expect(request.refs?.map((ref) => [...ref.bytes])).toEqual(expectedFrontBytes);
  expect((await listGallery(store, { kind: "game-asset", projectId: project.id }))[0]?.characterIds).toEqual(ids);
});

it("preserves a failure before the item list is initialized", async () => {
  const executor = await import("../src/game-asset.ts");
  const failure = vi.spyOn(executor, "runGameAssetItems").mockRejectedValueOnce(new Error("executor failed"));
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["potion"], styleDescription: "pixel", maxCostMicroUsd: 100 });
  const module = GameAssetWorkModule({ store, gateway: { generate: vi.fn() } });
  await module.stages.prompt!(state, {});
  await expect(module.stages.generate!(state, {})).rejects.toThrow("executor failed");
  failure.mockRestore();
});

it("keys opaque output, records QC, and holds the cleaned preview for review", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["potion"], count: 1, size: 2, backgroundColor: "#ff00ff", styleDescription: "pixel art", maxCostMicroUsd: 100 });
  const opaque = await sharp(Buffer.from([255, 0, 255, 30, 80, 140, 30, 80, 140, 30, 80, 140]), { raw: { width: 2, height: 2, channels: 3 } }).png().toBuffer();
  await store.put("generated/opaque.png", opaque);
  const generate = vi.fn(async () => ({ files: [{ key: "generated/opaque.png", uri: "generated/opaque.png", mimeType: "image/png" }], providerId: "fake", requestHash: "hash", costMicros: 0, cacheHit: false }));
  const module = GameAssetWorkModule({ store, gateway: { generate } });
  await module.stages.brief!(state, {});
  await module.stages.prompt!(state, {});
  await module.stages.generate!(state, {});
  await module.stages.transparency!(state, {});
  expect(state.items?.[0]).toMatchObject({ status: "review", transparencyStatus: expect.any(String), transparencyIssues: expect.any(Array), transparencyKey: expect.stringMatching(/^gallery\/blobs\//) });
  const rows = await listGallery(store, { kind: "game-asset", projectId: project.id });
  expect(rows).toHaveLength(2);
  expect(rows.find((row) => row.source.stage === "transparency")?.tags).toEqual(expect.arrayContaining(["transparency:chroma-key", "qc:review", "qc:background"]));
  const preview = await store.get(state.items![0]!.transparencyKey!);
  expect(preview).toBeTruthy();
  expect((await sharp(preview!).ensureAlpha().raw().toBuffer())[3]).toBe(0);
});

it("üretim, zemin silme ve sayfa yalnız bu işin galeri kayıtlarını açar (P4)", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["potion"], count: 2, size: 2, styleDescription: "pixel art", maxCostMicroUsd: 100 });
  await store.put("generated/image.png", await sharp({ create: { width: 2, height: 2, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.5 } } }).png().toBuffer());
  const generate = vi.fn(async () => ({ files: [{ key: "generated/image.png", uri: "generated/image.png", mimeType: "image/png" }], providerId: "fake", requestHash: "hash", costMicros: 0, cacheHit: false }));
  const module = GameAssetWorkModule({ store, gateway: { generate } });
  const opened = await watchForeignRecord(store, project.id, "game-asset");
  await module.stages.brief!(state, {});
  await module.stages.prompt!(state, {});
  await module.stages.generate!(state, {});
  await module.stages.transparency!(state, {});
  state.approved.review = "t";
  for (const item of state.items!) item.userAccepted = true;
  await module.stages.review!(state, {});
  await createGameAssetAtlas(store, state);
  expect(opened).toEqual([]);
});

it("skips missing or already-clean outputs and completes only review items after approval", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["potion"], styleDescription: "pixel", maxCostMicroUsd: 100 });
  const module = GameAssetWorkModule({ store, gateway: { generate: vi.fn() } });
  await module.stages.transparency!(state, {});
  await module.stages.review!(state, {});
  state.items = [
    { index: 0, idempotencyKey: "pending", status: "pending", paidImageCostMicroUsd: 0 },
    { index: 1, idempotencyKey: "ready", status: "review", paidImageCostMicroUsd: 0, transparencyKey: "gallery/blobs/existing.png" },
    { index: 2, idempotencyKey: "missing", status: "done", paidImageCostMicroUsd: 0, outputKey: "missing.png" },
  ];
  await expect(module.stages.transparency!(state, {})).rejects.toMatchObject({ text: { key: "err.photo.outputMissing" } });
  state.items[2]!.outputKey = undefined;
  await module.stages.transparency!(state, {});
  await module.stages.review!(state, {});
  expect(state.items.map(({ status }) => status)).toEqual(["pending", "done", "done"]);
});

it("localizes corrupt generated image failures during transparency processing", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Corrupt image");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["potion"], styleDescription: "pixel", maxCostMicroUsd: 100 });
  await store.put("generated/corrupt.png", new Uint8Array([1, 2, 3]));
  state.items = [{ index: 0, idempotencyKey: "bad", status: "done", outputKey: "generated/corrupt.png", paidImageCostMicroUsd: 0 }];
  const module = GameAssetWorkModule({ store, gateway: { generate: vi.fn() } });
  await expect(module.stages.transparency!(state, {})).rejects.toMatchObject({ text: { key: "err.gameAsset.transparency" } });
});

it("marks a clean transparent preview ready for review and keeps its character tag", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Clean transparent icon");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["hero"], size: 10, characterId: "hero", styleDescription: "pixel", maxCostMicroUsd: 100 });
  const pixels = Buffer.alloc(10 * 10 * 4);
  for (let y = 3; y < 7; y++) for (let x = 3; x < 7; x++) pixels.set([40, 90, 150, 255], (y * 10 + x) * 4);
  const png = await sharp(pixels, { raw: { width: 10, height: 10, channels: 4 } }).png().toBuffer();
  await store.put("generated/clean.png", png);
  state.items = [{ index: 0, idempotencyKey: "clean", status: "done", outputKey: "generated/clean.png", paidImageCostMicroUsd: 1 }];
  const module = GameAssetWorkModule({ store, gateway: { generate: vi.fn() } });
  await module.stages.transparency!(state, {});
  expect(state.items[0]).toMatchObject({ status: "review", transparencyStatus: "ready", transparencyIssues: [] });
  expect((await listGallery(store, { kind: "game-asset", projectId: project.id }))[0]?.tags).toEqual(expect.arrayContaining(["transparency:alpha", "qc:pass"]));
  expect((await listGallery(store, { kind: "game-asset", projectId: project.id }))[0]?.characterIds).toEqual(["hero"]);
});

it("keeps a clean real-alpha image ready for human review and tags an approved character", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Clean image");
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["hero"], size: 10, characterId: "hero", styleDescription: "pixel", maxCostMicroUsd: 100 });
  const pixels = Buffer.alloc(10 * 10 * 4);
  for (let y = 3; y < 7; y++) for (let x = 3; x < 7; x++) pixels.set([40, 90, 150, 255], (y * 10 + x) * 4);
  const png = await sharp(pixels, { raw: { width: 10, height: 10, channels: 4 } }).png().toBuffer();
  await store.put("generated/alpha.png", png);
  state.items = [{ index: 0, idempotencyKey: "alpha", status: "done", outputKey: "generated/alpha.png", paidImageCostMicroUsd: 1 }];
  const module = GameAssetWorkModule({ store, gateway: { generate: vi.fn() } });
  await module.stages.transparency!(state, {});
  expect(state.items[0]).toMatchObject({ status: "review", transparencyStatus: "ready", transparencyIssues: [] });
  expect((await listGallery(store, { kind: "game-asset", projectId: project.id }))[0]?.tags).toEqual(expect.arrayContaining(["transparency:alpha", "qc:pass"]));
});

it("yalnız önden görünümlü kartla iş başlar; kusurlu görünüm referans olmaz", async () => {
  const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "game-work-front-")));
  const repo = new ProjectRepo(store);
  const project = await repo.create("Game");
  const { id, ids } = await putSlotCard(store, "Hero", [{ id: "front", color: "#c33" }, { id: "right", color: "#3c3", flawed: true }]);
  const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["hero"], count: 1, styleDescription: "pixel art", characterIds: [id], maxCostMicroUsd: 100 });
  const generate = vi.fn(async (_request: import("@ys/media-gateway").GenerationRequest) => { await store.put("generated/hero.png", new Uint8Array([9])); return { files: [{ key: "generated/hero.png", uri: "generated/hero.png", mimeType: "image/png" }], providerId: "fake", requestHash: "hash", costMicros: 0, cacheHit: false }; });
  const module = GameAssetWorkModule({ store, gateway: { generate } });
  await module.stages.brief!(state, {});
  await module.stages.prompt!(state, {});
  await module.stages.generate!(state, {});
  const front = (await listGallery(store)).find((item) => item.id === ids.front)!;
  expect(generate.mock.calls[0]![0].refs!.map((r) => [...r.bytes])).toEqual([[...(await store.get(front.key))!]]);

  const unusable = await putSlotCard(store, "Villain", [{ id: "back", color: "#33c" }]);
  const other = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["v"], count: 1, styleDescription: "pixel art", characterIds: [unusable.id], maxCostMicroUsd: 100 });
  await expect(module.stages.brief!(other, {})).rejects.toThrow("Villain karakterinin gerçekçi görünümünde kullanılabilir bir ön görünüş yok");
  state.input.resolvedPrompts = ["x"];
  await expect(module.stages.generate!({ ...state, input: { ...state.input, characterIds: [unusable.id] } }, {})).rejects.toThrow("Villain karakterinin");
  await expect(module.stages.brief!({ ...state, input: { ...state.input, characterIds: ["yok"] } }, {})).rejects.toThrow("hazır gerçekçi görünümü yok");
});
