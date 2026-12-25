import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LocalizedError, msg } from "@ys/core/messages";
import * as light from "@ys/pipeline/light";
import { addGalleryItem, CharacterRepository, ProjectRepo, type WorkState } from "@ys/pipeline/light";
import { FsAssetStore, putJson, type AssetStore } from "@ys/storage";

/** Sonuç ekranının verisi (F11): gerçek dosya deposu, sahte iş ve video okuyucu. */
const fake = vi.hoisted(() => ({
  store: undefined as unknown as AssetStore,
  episodes: new Set<string>(),
  loadError: undefined as Error | undefined,
  job: undefined as { status: string } | undefined,
}));
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/server", () => ({
  store: () => fake.store,
  getJob: () => fake.job,
  repo: () => ({
    load: async (id: string) => {
      if (fake.loadError) throw fake.loadError;
      if (!fake.episodes.has(id)) throw new LocalizedError(msg("err.episode.notFound", { id }));
      return { id };
    },
  }),
}));

const { costOf, gameReview, gameTiles, loadResult, serviceOf, workPrompt } = await import("../../src/lib/result-data.ts");

let projects: ProjectRepo;
let project: { id: string };
beforeEach(async () => {
  fake.store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-result-")));
  fake.episodes = new Set();
  fake.loadError = undefined;
  fake.job = undefined;
  projects = new ProjectRepo(fake.store);
  project = await projects.create("Evliya");
});

let byte = 0;
const add = (over: Partial<Parameters<typeof addGalleryItem>[2]> & { workId: string; kind?: string; stage?: string; projectId?: string }) => {
  const { workId, kind = "photo", stage = "generate", projectId, ...rest } = over;
  return addGalleryItem(fake.store, new Uint8Array([++byte, byte >> 8]), {
    media: "image", mimeType: "image/png", characterIds: [], tags: [], ...rest,
    source: { kind: kind as "photo", projectId: projectId ?? project.id, workId, stage },
  });
};
const data = async (id: string) => {
  const result = await loadResult(id, "Untitled");
  if (!result || "redirect" in result) throw new Error("no data");
  return result.data;
};

describe("serviceOf ve costOf", () => {
  it("names services and writes no number for unknown prices", () => {
    expect(serviceOf("omniroute:seedream-5.5")).toBe("OmniRoute");
    expect(serviceOf("openai:lab:gpt-image-2")).toBe("lab");
    expect(serviceOf("openai")).toBe("openai");
    expect(serviceOf("mystery:model")).toBe("mystery");
    expect(costOf({})).toBeUndefined();
    expect(costOf({ providerId: "omniroute:x", priceKnown: false, costMicros: 0 })).toEqual({ kind: "unknown", service: "OmniRoute" });
    expect(costOf({ providerId: "fal:x" })).toBeUndefined();
    expect(costOf({ providerId: "fal:x", costMicros: 40_000 })).toEqual({ kind: "known", micros: 40_000 });
    expect(costOf({ providerId: "local:comfy", costMicros: 0 })).toEqual({ kind: "known", micros: 0, paidBy: "local" });
    expect(costOf({ providerId: "cli-image:codex", costMicros: 0 })).toEqual({ kind: "known", micros: 0, paidBy: "subscription" });
    expect(costOf({ providerId: "fal:x", costMicros: 0 })).toEqual({ kind: "known", micros: 0 });
  });

  it("reads the description the job wrote, the batch line of this result", () => {
    const work = (kind: string, input: Record<string, unknown>) => ({ kind, input }) as unknown as WorkState;
    expect(workPrompt(work("photo", { mode: "batch", batchPrompts: ["a", "b"] }), { tags: ["photo-index:1"] })).toBe("b");
    expect(workPrompt(work("photo", { mode: "batch", batchPrompts: ["a"] }), { tags: [] })).toBeUndefined();
    expect(workPrompt(work("game-asset", { description: " Set " }), { tags: [] })).toBe("Set");
    expect(workPrompt(work("game-asset", { names: ["Altın", "Anahtar"] }), { tags: [] })).toBe("Altın, Anahtar");
    expect(workPrompt(work("game-asset", {}), { tags: [] })).toBeUndefined();
    expect(workPrompt(work("character", { description: "Seyyah" }), { tags: [] })).toBe("Seyyah");
    expect(workPrompt(work("model3d", { model3dRecipe: { summary: "Tabure" } }), { tags: [] })).toBe("Tabure");
    expect(workPrompt(work("model3d", {}), { tags: [] })).toBeUndefined();
  });
});

describe("loadResult", () => {
  it("returns nothing for bad, missing or mismatched ids", async () => {
    expect(await loadResult("../x", "U")).toBeNull();
    expect(await loadResult("00000000-0000-4000-8000-000000000009", "U")).toBeNull();
    const item = await add({ workId: "w" });
    await putJson(fake.store, `gallery/items/00000000-0000-4000-8000-000000000008.json`, item);
    expect(await loadResult("00000000-0000-4000-8000-000000000008", "U")).toBeNull();
    vi.spyOn(fake.store, "get").mockRejectedValueOnce(new Error("disk"));
    expect(await loadResult(item.id, "U")).toBeNull();
  });

  it("builds the photo screen: work, prompts, projects, style, model, cost and recent outputs", async () => {
    const mira = await new CharacterRepository(fake.store).create({ name: "Mira", description: "Öğretmen" });
    const work = await projects.createWork(project.id, "photo", { prompt: "Avlu" });
    const other = await projects.create("Genel");
    const item = await add({ workId: work.id, title: "Avlu", prompt: "Avlu, ışık", characterIds: [mira.id, "silinmis"], stylePack: "ottoman-miniature", providerId: "omniroute:seedream-5.5", costMicros: 0, priceKnown: false });
    await light.updateLinks(fake.store, { targets: [{ type: "item", id: item.id }], add: [other.id] });
    // Tek sonuçta son resimler: oyun varlığı ve ses sayılmaz.
    await add({ workId: "w-old", title: "Demlik" });
    await add({ workId: "w-game", kind: "game-asset", title: "Altın" });
    await add({ workId: "w-audio", media: "audio", mimeType: "audio/wav" });
    const result = await data(item.id);
    expect(result).toMatchObject({
      kind: "photo", title: "Avlu", upload: false, home: project.id, characters: [{ id: mira.id, name: "Mira" }],
      style: "ottoman-miniature", model: { label: "seedream-5.5", id: "omniroute:seedream-5.5" }, cost: { kind: "unknown", service: "OmniRoute" },
      work: { projectId: project.id, id: work.id }, prompt: { text: "Avlu", improved: "Avlu, ışık" }, recent: true, position: { n: 1, total: 2 },
    });
    expect(result.styleName?.tr).toBeTruthy();
    expect(result.projects.map((entry) => entry.name).sort()).toEqual(["Evliya", "Genel"]);
    expect(result.thumbs.map((thumb) => thumb.title)).toEqual(["Avlu", "Demlik"]);
  });

  it("lists the results of the same job and numbers this one", async () => {
    const work = await projects.createWork(project.id, "photo", { prompt: "Kupa" });
    const first = await add({ workId: work.id, prompt: "Kupa", width: 1024, height: 768 });
    const second = await add({ workId: work.id, stylePack: "kendi-stilim" });
    const result = await data(second.id);
    expect(result.thumbs.map((thumb) => thumb.id)).toEqual([first.id, second.id]);
    expect(await data(first.id)).toMatchObject({ width: 1024, height: 768, position: { n: 1, total: 2 } });
    expect(result).toMatchObject({ recent: false, position: { n: 2, total: 2 }, prompt: { text: "Kupa" } });
    expect(result.title).toBeUndefined();
    expect(result.styleName).toBeUndefined();
    expect(result.prompt?.improved).toBeUndefined();
  });

  it("has no thumbs when nothing else exists, and keeps the page when lookups fail", async () => {
    const item = await add({ workId: "w-gone", prompt: "Eski tarif", parentId: "p" });
    vi.spyOn(light, "itemHomes").mockRejectedValueOnce(new Error("disk"));
    vi.spyOn(light, "listGallery").mockRejectedValueOnce(new Error("disk")).mockRejectedValueOnce(new Error("disk"));
    vi.spyOn(ProjectRepo.prototype, "list").mockRejectedValueOnce(new Error("disk"));
    vi.spyOn(ProjectRepo.prototype, "getWork").mockRejectedValueOnce(new Error("disk"));
    const result = await data(item.id);
    expect(result.work).toBeUndefined();
    expect(result).toMatchObject({ prompt: { text: "Eski tarif" }, projects: [], thumbs: [], home: project.id, parentId: "p" });
    expect(result.position).toBeUndefined();
    vi.restoreAllMocks();
    // Üyelik okunamazsa projesiz görünür; dizinde henüz olmayan kayıt da kendi sayfasında ve sırasında durur.
    vi.spyOn(light, "projectsOf").mockRejectedValueOnce(new Error("disk"));
    vi.spyOn(light, "listGallery").mockResolvedValueOnce([]);
    expect((await data(item.id)).projects).toEqual([]);
    vi.restoreAllMocks();
    // Karakter okunamazsa satırı düşer.
    const broken = await add({ workId: "w-gone", characterIds: ["x"] });
    vi.spyOn(CharacterRepository.prototype, "get").mockRejectedValueOnce(new Error("disk"));
    expect((await data(broken.id)).characters).toEqual([]);
  });

  it("marks uploads: no job, no description", async () => {
    const upload = await add({ workId: "upload-1", stage: "upload", projectId: "projesiz", tags: ["upload"] });
    const result = await data(upload.id);
    expect(result).toMatchObject({ upload: true, home: "projesiz", projects: [] });
    expect(result).not.toHaveProperty("video");
    expect(result.work).toBeUndefined();
    expect(result.prompt).toBeUndefined();
    const frame = await add({ workId: "upload-2", stage: "upload", projectId: "projesiz", tags: ["upload"], video: { episodeId: "ep-9", atSec: 12.5 } });
    expect(await data(frame.id)).toMatchObject({ upload: true, video: { episodeId: "ep-9", atSec: 12.5 } });
  });

  it("sends a video output to its video page unless the video is gone", async () => {
    const work = await projects.createWork(project.id, "video", { episodeId: "ep-1" });
    const item = await add({ workId: work.id, kind: "video", media: "video", mimeType: "video/mp4" });
    fake.episodes.add("ep-1");
    expect(await loadResult(item.id, "U")).toEqual({ redirect: "/videos/ep-1" });
    fake.episodes.clear();
    expect((await data(item.id)).kind).toBe("other");
    fake.loadError = new Error("disk");
    await expect(loadResult(item.id, "U")).rejects.toThrow("disk");
    // İşinde video kimliği olmayan video çıktısı da sayfada kalır.
    const loose = await add({ workId: "w-loose", kind: "video", media: "video", mimeType: "video/mp4" });
    fake.loadError = undefined;
    expect((await data(loose.id)).kind).toBe("other");
  });

  it("asks for 3D approval only on the job's current model", async () => {
    const work = await projects.createWork(project.id, "model3d", { prompt: "Tabure" });
    const glb = await add({ workId: work.id, kind: "model3d", stage: "build", media: "model3d", mimeType: "model/gltf-binary" });
    await projects.saveWork({ ...work, waitingFor: "preview" });
    expect((await data(glb.id)).model3d).toEqual({ waiting: true, running: false });
    fake.job = { status: "running" };
    await projects.saveWork({ ...work, waitingFor: "preview", input: { ...work.input, model3dOutput: { galleryItemId: "newer" } } });
    expect((await data(glb.id)).model3d).toEqual({ waiting: false, running: true });
    fake.job = undefined;
    await projects.saveWork({ ...work, activeStage: "build", input: { ...work.input, model3dOutput: { galleryItemId: glb.id } } });
    vi.spyOn(light, "liveLockForKey").mockRejectedValueOnce(new Error("disk"));
    expect((await data(glb.id)).model3d).toEqual({ waiting: false, running: true });
    // İşi silinmiş model: onay durumu yok.
    const orphan = await add({ workId: "w-gone", kind: "model3d", media: "model3d", mimeType: "model/gltf-binary" });
    expect((await data(orphan.id)).model3d).toBeUndefined();
  });

  it("builds game asset tiles and the character screen", async () => {
    const work = await projects.createWork(project.id, "game-asset", { names: ["Altın"] });
    work.lastError = { stage: "atlas", message: "Atlas hazırlanamadı", text: msg("err.gameAsset.atlasMissing"), at: "2026-12-23T00:00:00.000Z" };
    await projects.saveWork(work);
    const raw = await add({ workId: work.id, kind: "game-asset", title: "Altın", tags: ["index:0"] });
    await add({ workId: work.id, kind: "game-asset", stage: "transparency", title: "Altın saydam", tags: ["index:0", "qc:review"] });
    await add({ workId: work.id, kind: "game-asset", title: "Anahtar", tags: ["index:1"] });
    await add({ workId: work.id, kind: "game-asset", stage: "atlas", media: "atlas", tags: ["atlas:sheet"] });
    const game = await data(raw.id);
    expect(game.kind).toBe("game-asset");
    expect(game.game?.sheet).toBe(true);
    expect(game.game?.preview).toBe(false);
    await projects.saveWork({ ...work, input: { ...work.input, atlasPreviewKey: "atlas/preview.png" } });
    expect((await data(raw.id)).game?.preview).toBe(true);
    expect(game.game?.tiles.map((tile) => [tile.title, tile.review])).toEqual([["Altın saydam", true], ["Anahtar", false]]);
    expect(game.game?.failure).toBe("Dışa aktarılacak atlas manifesti bulunamadı");
    expect(game.thumbs).toEqual([]);

    const mira = await new CharacterRepository(fake.store).create({ name: "Mira", description: "Öğretmen" });
    const front = await add({ workId: "w-card", kind: "character", characterIds: [mira.id] });
    expect(await data(front.id)).toMatchObject({ kind: "character", characters: [{ name: "Mira" }] });
  });

  it("inceleme verisi: adsız ve yarım öğeler, hata ve maliyet onayı; onaylanan işte yoktur", () => {
    const work = (over: Record<string, unknown>) => ({ kind: "game-asset", input: {}, approved: {}, done: {}, ...over }) as unknown as WorkState;
    const items = [{ index: 1, status: "failed" }, { index: 2, status: "done", transparencyKey: "k", outputKey: "o", transparencyIssues: ["x"] }];
    expect(gameReview(work({}))).toBeUndefined();
    expect(gameReview(work({ items, approved: { review: "t" } }))).toBeUndefined();
    expect(gameReview(work({ items, done: { export: "t" } }))).toBeUndefined();
    const half = gameReview(work({ items, waitingFor: "cost", costRequest: { usd: 1 }, lastError: { message: "m", text: { key: "err.gameAsset.changed" } } }))!;
    expect(half).toEqual({
      items: [{ index: 1, name: "2", issues: [], unfinished: true }, { index: 2, name: "3", issues: ["x"], unfinished: false, key: "k", original: "o" }],
      seen: '[[1,null,null],[2,"o","k"]]',
      waiting: false, approvable: true, error: { message: "m", text: { key: "err.gameAsset.changed" } }, cost: { usd: 1 },
    });
    const named = gameReview(work({ input: { names: ["a", 5] }, items: [{ index: 0, status: "review", transparencyKey: "k" }], waitingFor: "review", lastError: { message: "m" } }))!;
    expect(named).toMatchObject({ waiting: true, approvable: true, error: { message: "m" }, items: [{ name: "a" }] });
    expect(named).not.toHaveProperty("cost");
    expect(gameReview(work({ items: [{ index: 0, status: "review" }] }))).toMatchObject({ approvable: false });
  });

  it("iş kaydı olmayan ya da öğesiz oyun varlığı yalnız ızgarayla açılır", async () => {
    const orphan = await add({ workId: "w-gitti", kind: "game-asset", title: "Altın", tags: ["index:0"] });
    expect((await data(orphan.id)).game).toMatchObject({ zip: [orphan.id], running: false });
    expect((await data(orphan.id)).game).not.toHaveProperty("review");
    const work = await projects.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["a"], count: 1, styleDescription: "s" });
    const item = await add({ workId: work.id, kind: "game-asset", title: "Altın", tags: ["index:0"] });
    expect((await data(item.id)).game!.zip).toEqual([item.id]);
    // Bekleyen incelemede öğeler iş kaydından gelir; dışarıda bırakılanın PNG'si ZIP'e girmez.
    const other = await add({ workId: work.id, kind: "game-asset", title: "Anahtar", tags: ["index:1"] });
    work.items = [
      { index: 0, idempotencyKey: "a", status: "review", paidImageCostMicroUsd: 0 },
      { index: 1, idempotencyKey: "b", status: "review", paidImageCostMicroUsd: 0, excluded: true },
    ];
    work.waitingFor = "review";
    await projects.saveWork(work);
    const picked = (await data(item.id)).game!;
    expect(picked.zip).toEqual([item.id]);
    expect(picked.zip).not.toContain(other.id);
    expect(picked.review).toMatchObject({ waiting: true });
  });

  it("orders tiles by index and keeps untagged items", () => {
    const tile = (id: string, tags: string[], stage = "generate") => ({ id, key: `gallery/blobs/${"a".repeat(64)}.png`, media: "image", source: { kind: "game-asset", projectId: "p", workId: "w", stage }, characterIds: [], tags, createdAt: "2026-12-23T00:00:00.000Z", mimeType: "image/png", bytes: 1 }) as never;
    expect(gameTiles([tile("b", ["index:2"]), tile("loose", []), tile("a", ["index:1"]), tile("a2", ["index:1"], "transparency"), tile("a3", ["index:1"])], "U").map((entry) => entry.id)).toEqual(["loose", "a2", "b"]);
  });
});
