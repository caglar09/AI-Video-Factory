import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGY_BACKEND, isLocalizedError, msg, type OpenAiProviderConfig } from "@ys/core";
import type { ProviderAdapter } from "@ys/media-gateway";
import {
  acquireLock,
  acquireLockForKey,
  addGalleryItem,
  CharacterRepository,
  EpisodeRepo,
  newEpisodeState,
  ProjectRepo,
  saveAcpSettings,
  STYLE_SAMPLES_KEY,
} from "@ys/pipeline/light";
import { reopenGameAssetItems } from "../src/game-asset.ts";
import {
  createOrResumeProjectWork,
  findWorkById,
  getBankCharacterDetail,
  getGalleryImage,
  getModelSettingsSummary,
  getProjectWorkDetail,
  getProvidersSettingsSummary,
  getWorkOutputs,
  handleProjectWorkAction,
  listBankCharacters,
  listProjectWorks,
  listStylePacksWithSamples,
  listWorksWithStatus,
  queryStudioGallery,
  resolveAllowedDirs,
  resolveAllowedFilePath,
  resolveAllowedOutputDir,
  resolveBankCharacter,
  startBankCharacterAdd,
  startBankDrawingFix,
  updateModelSettingsForService,
  validateWorkCreateInput,
  writeAllowedOutputFile,
} from "@ys/pipeline/service";
import { FsAssetStore, putJson } from "@ys/storage";
import { CharacterIdentityCard, gameReviewSeen } from "@ys/core";

function validPngBytes(): Uint8Array {
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
}

function fakeProvider(over: Partial<ProviderAdapter> & { id: string }): ProviderAdapter {
  return {
    local: false,
    capabilities: ["t2i"],
    limits: {},
    qualityPrior: 0.8,
    price: { unit: "per_output", usd: 0.02 },
    generate: async () => {
      throw new Error("no paid call");
    },
    ...over,
  };
}

describe("@ys/pipeline/service Phase 3+4 Studio and MCP services", () => {
  let rootDir: string;
  let allowedDir: string;
  let outsideDir: string;
  let store: FsAssetStore;
  let episodeRepo: EpisodeRepo;
  let projectRepo: ProjectRepo;

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), "ys-service-studio-"));
    allowedDir = join(rootDir, "allowed");
    outsideDir = join(rootDir, "outside");
    mkdirSync(allowedDir, { recursive: true });
    mkdirSync(outsideDir, { recursive: true });
    store = new FsAssetStore(join(rootDir, "assets"));
    episodeRepo = new EpisodeRepo(store);
    projectRepo = new ProjectRepo(store);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(rootDir, { recursive: true, force: true });
  });

  it("validates output export directories against allowedDirs and rejects symlinks", async () => {
    const allowed = resolveAllowedDirs(allowedDir);
    await expect(resolveAllowedOutputDir(join(allowedDir, "sub"), [])).rejects.toThrow(/YS_MCP_ALLOWED_DIRS/);
    await expect(resolveAllowedOutputDir("", allowed)).rejects.toThrow();
    await expect(resolveAllowedOutputDir("relative/dir", allowed)).rejects.toThrow();
    await expect(resolveAllowedOutputDir(outsideDir, allowed)).rejects.toThrow();

    const fileInAllowed = join(allowedDir, "file.txt");
    writeFileSync(fileInAllowed, "hello");
    await expect(resolveAllowedOutputDir(fileInAllowed, allowed)).rejects.toThrow();

    const linkOut = join(allowedDir, "escape-link");
    symlinkSync(outsideDir, linkOut);
    await expect(resolveAllowedOutputDir(linkOut, allowed)).rejects.toThrow();
    await expect(resolveAllowedOutputDir(join(linkOut, "nested"), allowed)).rejects.toThrow();

    const nestedOut = await resolveAllowedOutputDir(join(allowedDir, "atlases", "run1"), allowed);
    expect(nestedOut).toBe(join(realpathSync(allowedDir), "atlases", "run1"));

    const written = await writeAllowedOutputFile(nestedOut, "manifest.json", new TextEncoder().encode("{}"));
    expect(written).toBe(join(nestedOut, "manifest.json"));
    await expect(writeAllowedOutputFile(nestedOut, "manifest.json", new TextEncoder().encode("{}"))).rejects.toThrow(
      /already exists|zaten var/i,
    );
  });

  it("handles character bank listing, prefix lookup, preview image rasterization, and bank add", async () => {
    const id1 = "abcdef12".padEnd(32, "0");
    const id2 = "abcdef99".padEnd(32, "0");
    const key1 = `library/vector/character/${id1}.svg`;
    const key2 = `library/vector/character/${id2}.svg`;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect x="8" y="8" width="48" height="48" fill="#2e86ab"/></svg>';

    await store.put(key1, new TextEncoder().encode(svg));
    await putJson(store, `${key1}.json`, {
      check: { kind: "character", name: "Ada", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: {
        name: "Ada",
        description: "Mathematician",
        role: "presenter",
        bank: true,
        pack: "flat-explainer",
        artStyle: "flat",
        lineStyle: "outline",
        episodes: ["e1"],
        mascotOf: ["History"],
      },
    });
    await putJson(store, `${key2}.json`, {
      check: { kind: "character", name: "Bora", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: {
        name: "Bora",
        description: "Explorer",
        bank: false,
        pack: "warm-documentary",
        artStyle: "warm",
        lineStyle: "ink",
        episodes: [],
        mascotOf: [],
      },
      figurePreview: `${key2}.figure.png`,
    });

    expect((await listBankCharacters(store, { pack: "flat-explainer", bankOnly: true, series: "history", q: "ada" })).map((c) => c.id)).toEqual([id1]);
    expect(await listBankCharacters(store, { lineStyle: "ink", q: "none" })).toEqual([]);
    expect((await resolveBankCharacter(store, "abcdef12")).id).toBe(id1);
    expect((await resolveBankCharacter(store, key2)).id).toBe(id2);
    await expect(resolveBankCharacter(store, "abcdef")).rejects.toThrow();

    const detailNoImg = await getBankCharacterDetail({ store }, { id: id1, includeImage: false });
    expect(detailNoImg.character.id).toBe(id1);
    expect(detailNoImg.previewImage).toBeUndefined();

    const detailRaster = await getBankCharacterDetail({ store }, { id: id1, includeImage: true });
    expect(detailRaster.previewImage?.mimeType).toBe("image/png");
    expect(detailRaster.previewImage?.byteLength).toBeGreaterThan(20);
    await expect(getBankCharacterDetail({ store, maxImageBytes: 8 }, { id: id1, includeImage: true })).rejects.toThrow();

    // Missing figurePreview, invalid extension, bad key, tooLarge, bad magic, valid figurePreview
    await expect(getBankCharacterDetail({ store }, { id: id2, includeImage: true })).rejects.toThrow();
    await store.put(`${key2}.figure.png`, validPngBytes());
    const figDetail = await getBankCharacterDetail({ store }, { id: id2, includeImage: true });
    expect(figDetail.previewImage?.key).toBe(`${key2}.figure.png`);
    await expect(getBankCharacterDetail({ store, maxImageBytes: 4 }, { id: id2, includeImage: true })).rejects.toThrow();

    await store.put(`${key2}.figure.png`, new Uint8Array([1, 2, 3, 4]));
    await expect(getBankCharacterDetail({ store }, { id: id2, includeImage: true })).rejects.toThrow();

    await putJson(store, `${key2}.json`, {
      check: { kind: "character", name: "Bora", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: { name: "Bora", description: "Explorer", pack: "warm-documentary", artStyle: "warm", lineStyle: "ink", episodes: [], mascotOf: [] },
      figurePreview: "../bad.png",
    });
    await expect(getBankCharacterDetail({ store }, { id: id2, includeImage: true })).rejects.toThrow();

    await putJson(store, `${key2}.json`, {
      check: { kind: "character", name: "Bora", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: { name: "Bora", description: "Explorer", pack: "warm-documentary", artStyle: "warm", lineStyle: "ink", episodes: [], mascotOf: [] },
      figurePreview: `${key2}.figure.svg`,
    });
    await expect(getBankCharacterDetail({ store }, { id: id2, includeImage: true })).rejects.toThrow();

    // Missing SVG when figurePreview is absent
    await store.delete(key1);
    await expect(getBankCharacterDetail({ store }, { id: id1, includeImage: true })).rejects.toThrow();

    // startBankCharacterAdd + referenceImages + busy checks
    const refFile = join(allowedDir, "ref.png");
    writeFileSync(refFile, validPngBytes());
    const startJob = vi.fn(async () => ({ jobId: "j1", status: "running" }));
    const allowed = resolveAllowedDirs(allowedDir);

    await expect(startBankCharacterAdd({ store, allowedDirs: allowed, startJob }, { name: "", description: "d", pack: "flat-explainer" })).rejects.toThrow();
    await expect(startBankCharacterAdd({ store, allowedDirs: allowed, startJob }, { name: "A", description: "d", pack: "missing" })).rejects.toThrow();
    await expect(startBankCharacterAdd({ store, allowedDirs: allowed, startJob }, { name: "A", description: "d", pack: "flat-explainer", lineStyle: "bad" })).rejects.toThrow();
    await expect(
      startBankCharacterAdd({ store, allowedDirs: allowed, startJob }, { name: "A", description: "d", pack: "flat-explainer", referenceImages: [123] }, { allowReferenceImages: true }),
    ).rejects.toThrow();

    const added = await startBankCharacterAdd(
      { store, allowedDirs: allowed, startJob },
      { name: "Ada", description: "Host", pack: "flat-explainer", lineStyle: "ink", role: "presenter", reference: "Ada", referenceImages: [refFile] },
      { allowReferenceImages: true },
    );
    expect(added.referenceUploads).toHaveLength(1);
    expect(startJob).toHaveBeenCalledTimes(1);

    const putSpy = vi.spyOn(store, "put");
    await expect(
      startBankCharacterAdd(
        { store, allowedDirs: allowed, startJob, isBankBusy: async () => true },
        { name: "B", description: "d", pack: "flat-explainer", referenceImages: [refFile] },
        { allowReferenceImages: true },
      ),
    ).rejects.toThrow();
    // Bulgu 4: banka meşgulken referans görseller depoya kopyalanmamalı
    expect(putSpy).not.toHaveBeenCalled();
    putSpy.mockRestore();

    const rel = await acquireLock(store, "character-bank");
    try {
      await expect(
        startBankCharacterAdd({ store, allowedDirs: allowed, startJob }, { name: "B", description: "d", pack: "flat-explainer" }),
      ).rejects.toThrow();
    } finally {
      await rel();
    }
  });

  it("bank add: örnek fotoğraflar galeri kimliğiyle gelir; sunucu anahtara çevirir, dosya yolu ve yabancı kimlik reddedilir", async () => {
    const startJob = vi.fn(async (..._args: unknown[]) => ({}));
    const deps = { store, allowedDirs: [], startJob };
    const body = { name: "Ada", description: "Host", pack: "flat-explainer" };
    const source = { kind: "photo" as const, projectId: "p", workId: "w", stage: "upload" };
    const image = await addGalleryItem(store, validPngBytes(), { media: "image", mimeType: "image/png", source, characterIds: [], tags: [] });
    const audio = await addGalleryItem(store, new Uint8Array([1]), { media: "audio", mimeType: "audio/mpeg", source, characterIds: [], tags: [] });
    await startBankCharacterAdd(deps, { ...body, exampleItemIds: [image.id] });
    const args = startJob.mock.calls[0]![2] as string[];
    expect(JSON.parse(args[args.indexOf("--example-images") + 1]!)).toEqual([{ key: image.key, mimeType: "image/png" }]);
    await startBankCharacterAdd(deps, { ...body, exampleItemIds: [] });
    expect(startJob.mock.calls[1]![2]).not.toContain("--example-images");
    for (const exampleItemIds of ["x", [1], Array(7).fill(image.id), ["../etc/passwd"], [audio.id]]) {
      await expect(startBankCharacterAdd(deps, { ...body, exampleItemIds })).rejects.toMatchObject({ ysHttpStatus: 400 });
    }
    expect(startJob).toHaveBeenCalledTimes(2);
  });

  it("bank fix: yalnız bekleyen reddedilmiş çizim için iş başlatır; not kırpılıp `--note=` ile geçer", async () => {
    const startJob = vi.fn(async (..._args: unknown[]) => ({ jobId: "j" }));
    const id = "a".repeat(32);
    const identity = { name: "Ada", description: "d", pack: "flat-explainer", artStyle: "a", lineStyle: "outline", episodes: [] };
    await store.put(`library/vector/character/${id}.rejected.svg`, new TextEncoder().encode("<svg/>"));
    await putJson(store, `library/vector/character/${id}.rejected.svg.json`, { identity });
    await expect(startBankDrawingFix({ store, startJob }, { id, note: "  -kollar  " })).resolves.toEqual({ jobId: "j" });
    expect(startJob).toHaveBeenLastCalledWith("character-bank", "job.bankFix", ["bank", "fix", id, "--note=-kollar"]);
    await startBankDrawingFix({ store, startJob }, { id, note: 5 });
    expect(startJob).toHaveBeenLastCalledWith("character-bank", "job.bankFix", ["bank", "fix", id]);
    await expect(startBankDrawingFix({ store, startJob }, { id, note: "x".repeat(2001) })).rejects.toMatchObject({ ysHttpStatus: 400, message: "Not çok uzun: 2001 karakter. En fazla 2000 karakter yazılabilir." });
    await expect(startBankDrawingFix({ store, startJob }, {})).rejects.toMatchObject({ ysHttpStatus: 404 });
    const release = await acquireLock(store, "character-bank");
    await expect(startBankDrawingFix({ store, startJob }, { id })).rejects.toMatchObject({ ysHttpStatus: 409 });
    await release();
    // Okunamayan kilit burada işi engellemez: CLI kendi kilidini alırken reddeder.
    await store.put("episodes/character-bank/run.lock.json", new TextEncoder().encode("bozuk"));
    await startBankDrawingFix({ store, startJob }, { id });
    await store.delete("episodes/character-bank/run.lock.json");
    await putJson(store, `library/vector/character/${id}.svg.json`, { check: { kind: "character", name: "Ada", recognizable: 9, passed: true } });
    await expect(startBankDrawingFix({ store, startJob }, { id })).rejects.toMatchObject({ ysHttpStatus: 409 });
    expect(startJob).toHaveBeenCalledTimes(3);
  });

  it("bank add: ajan modeli seçimleri CLI'a geçer; boş seçim geçmez, bilinmeyen rol reddedilir", async () => {
    const startJob = vi.fn(async (..._args: unknown[]) => ({}));
    const deps = { store, allowedDirs: [], startJob };
    const body = { name: "Ada", description: "Host", pack: "flat-explainer" };
    await startBankCharacterAdd(deps, { ...body, agentModels: { packager: "claude-opus-5-6" } });
    const args = startJob.mock.calls[0]![2] as string[];
    expect(JSON.parse(args[args.indexOf("--models") + 1]!)).toEqual({ packager: "claude-opus-5-6" });
    await startBankCharacterAdd(deps, { ...body, agentModels: {} });
    expect(startJob.mock.calls[1]![2]).not.toContain("--models");
    await expect(startBankCharacterAdd(deps, { ...body, agentModels: { packager: 5 } })).rejects.toMatchObject({ ysHttpStatus: 400 });
    expect(startJob).toHaveBeenCalledTimes(2);
  });

  it("bank add: var olan karakter kaydına bağlanma kimliği doğrulanır", async () => {
    const startJob = vi.fn(async (..._args: unknown[]) => ({}));
    const deps = { store, allowedDirs: [], startJob };
    const body = { name: "Ada", description: "Host", pack: "flat-explainer" };
    await startBankCharacterAdd(deps, { ...body, characterId: "ada-1" });
    expect(startJob.mock.calls[0]![2]).toContain("ada-1");
    for (const bad of ["../x", "Ada", ""]) {
      await expect(startBankCharacterAdd(deps, { ...body, characterId: bad })).rejects.toMatchObject({ ysHttpStatus: 400, text: { key: "api.bank.fields" } });
    }
    expect(startJob).toHaveBeenCalledOnce();
  });

  it("karakter işi bilinmeyen stil paketini açılışta reddeder", () => {
    expect(() => validateWorkCreateInput("character", "p", { characterId: "mina", stylePackId: "yok" }, [fakeProvider({ id: "fake:a" })])).toThrow(expect.objectContaining({ text: expect.objectContaining({ key: "err.photo.stylePack" }) }));
  });

  it("sürdürürken servis seçimi: karakter ve referanslı fotoğraf işi, yalnız model değişimi, bozuk model alanı", async () => {
    const project = await projectRepo.create("Retry kinds");
    const providers = [fakeProvider({ id: "fake:t2i", capabilities: ["t2i"] }), fakeProvider({ id: "fake:ref", capabilities: ["i2i_multiref"] })];
    const startJob = vi.fn(async (id: string) => ({ jobId: id }));
    const deps = { store, providers, startJob };
    const resume = (workId: string, extra: Record<string, unknown>) => createOrResumeProjectWork(deps, project.id, { workId, ...extra });
    const inputOf = async (id: string) => (await projectRepo.getWork(project.id, id))!.input;

    const character = await projectRepo.createWork(project.id, "character", { characterId: "mina" });
    await resume(character.id, { providerId: "fake:ref" });
    expect(await inputOf(character.id)).toMatchObject({ providerId: "fake:ref" });

    const photo = await projectRepo.createWork(project.id, "photo", { prompt: "Cam", referenceItemIds: ["g1"] });
    await expect(resume(photo.id, { providerId: "fake:t2i" })).rejects.toThrow();
    await resume(photo.id, { providerId: "fake:ref" });
    await resume(photo.id, { agentModels: { "art-director": "claude-haiku-5-5" } });
    expect(await inputOf(photo.id)).toMatchObject({ providerId: "fake:ref", agentModels: { "art-director": "claude-haiku-5-5" } });

    await expect(resume(photo.id, { agentModels: "hepsi" })).rejects.toMatchObject({ text: { key: "api.agentModel.invalid", params: { agent: "?" } } });
  });

  it("enforces gallery image security rules including extension check before reading", async () => {
    const project = await projectRepo.create("Gallery Sec");
    const work = await projectRepo.createWork(project.id, "model3d", {});
    const pngItem = await addGalleryItem(store, validPngBytes(), {
      media: "image",
      mimeType: "image/png",
      source: { kind: "photo", projectId: project.id, workId: work.id, stage: "generate" },
      characterIds: [],
      tags: [],
    });
    const glbItem = await addGalleryItem(store, new Uint8Array([0x67, 0x6c, 0x54, 0x46]), {
      media: "model3d",
      mimeType: "model/gltf-binary",
      source: { kind: "model3d", projectId: project.id, workId: work.id, stage: "build" },
      characterIds: [],
      tags: [],
    });

    await expect(getGalleryImage({ store }, {})).rejects.toThrow();
    await expect(getGalleryImage({ store }, { itemId: "bad-id" })).rejects.toThrow();
    await expect(getGalleryImage({ store }, { itemId: "00000000-0000-0000-0000-000000000000" })).rejects.toThrow();
    await expect(getGalleryImage({ store }, { itemId: pngItem.id, key: glbItem.key })).rejects.toThrow();
    await expect(getGalleryImage({ store }, { key: "../secret.png" })).rejects.toThrow();
    await expect(getGalleryImage({ store }, { key: `gallery/blobs/${"f".repeat(64)}.png` })).rejects.toThrow();

    // Uzantı kontrolü store.get'ten ÖNCE çalışır
    const getSpy = vi.spyOn(store, "get");
    await expect(getGalleryImage({ store }, { itemId: glbItem.id })).rejects.toThrow();
    expect(getSpy.mock.calls.some(([k]) => k === glbItem.key)).toBe(false);
    getSpy.mockRestore();

    const loaded = await getGalleryImage({ store }, { key: pngItem.key });
    expect(loaded.mimeType).toBe("image/png");
    expect(loaded.byteLength).toBe(16);

    // Bulgu 7: galeri öğesinde kayıtlı item.bytes sınırı aşıyorsa depodan tam nesne okunmaz
    const sizeSpy = vi.spyOn(store, "get");
    await expect(getGalleryImage({ store, maxBytes: 4 }, { itemId: pngItem.id })).rejects.toThrow();
    expect(sizeSpy.mock.calls.some(([k]) => k === pngItem.key)).toBe(false);
    sizeSpy.mockRestore();

    // Kayıtta küçük görünse bile depodaki gerçek boyut sınırı aşarsa okuma sonrası da engellenir
    const oversized = new Uint8Array(24);
    oversized.set(validPngBytes());
    await store.put(pngItem.key, oversized);
    await expect(getGalleryImage({ store, maxBytes: pngItem.bytes }, { itemId: pngItem.id })).rejects.toThrow();
    await store.put(pngItem.key, validPngBytes());

    await store.put(pngItem.key, new Uint8Array([1, 2, 3, 4]));
    await expect(getGalleryImage({ store }, { itemId: pngItem.id })).rejects.toThrow();

    await store.delete(pngItem.key);
    await expect(getGalleryImage({ store }, { itemId: pngItem.id })).rejects.toThrow();

    const page = await queryStudioGallery(store, { kind: "all", status: "completed", q: "", from: "2020-01-01", to: "2099-12-31" });
    expect(page.total).toBe(2);
    expect(page.nextOffset).toBeNull();
    const paged = await queryStudioGallery(store, { limit: 1, offset: 0 });
    expect(paged.nextOffset).toBe(1);
    await expect(queryStudioGallery(store, { kind: "nope" })).rejects.toThrow();
    await expect(queryStudioGallery(store, { sort: "size" })).rejects.toThrow();
    await expect(queryStudioGallery(store, { projectId: "missing" })).rejects.toThrow();
  });

  it("başka modelle dene: sürdürürken servisi ve rol modelini işe yazar; uymayan seçim işi başlatmaz", async () => {
    const project = await projectRepo.create("Retry");
    const providers = [fakeProvider({ id: "fake:a", capabilities: ["t2i"] }), fakeProvider({ id: "fake:b", capabilities: ["t2i"] }), fakeProvider({ id: "fake:clip", capabilities: ["i2v"] })];
    const startJob = vi.fn(async (id: string) => ({ jobId: id }));
    const deps = { store, providers, startJob };
    const { work } = await createOrResumeProjectWork(deps, project.id, { kind: "photo", input: { prompt: "Cam", providerId: "fake:a" } }, { startRun: false });
    await createOrResumeProjectWork(deps, project.id, { workId: work.id, providerId: "fake:b", agentModels: { "art-director": "claude-haiku-5-5" } });
    expect((await projectRepo.getWork(project.id, work.id))!.input).toMatchObject({ prompt: "Cam", providerId: "fake:b", agentModels: { "art-director": "claude-haiku-5-5" } });
    startJob.mockClear();
    await expect(createOrResumeProjectWork(deps, project.id, { workId: work.id, providerId: "fake:clip" })).rejects.toThrow();
    await expect(createOrResumeProjectWork(deps, project.id, { workId: work.id, agentModels: { yok: "x" } })).rejects.toThrow();
    expect(startJob).not.toHaveBeenCalled();
    const model = await projectRepo.createWork(project.id, "model3d", { prompt: "Tabure" });
    await expect(createOrResumeProjectWork(deps, project.id, { workId: model.id, providerId: "fake:a" })).rejects.toThrow();

    const game = await projectRepo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", count: 1, names: ["İksir"], styleDescription: "düz", providerId: "fake:a" });
    // Henüz öğe yoksa servis değişebilir; öğeler yazıldıktan sonra değişirse iş bir daha çalışmazdı.
    await createOrResumeProjectWork(deps, project.id, { workId: game.id, providerId: "fake:b" });
    const saved = (await projectRepo.getWork(project.id, game.id))!;
    saved.items = [{ index: 0, idempotencyKey: "k", status: "failed", paidImageCostMicroUsd: 0 }];
    await projectRepo.saveWork(saved);
    startJob.mockClear();
    await expect(createOrResumeProjectWork(deps, project.id, { workId: game.id, providerId: "fake:a" })).rejects.toMatchObject({ text: { key: "err.gameAsset.providerFixed" } });
    expect(startJob).not.toHaveBeenCalled();
    await createOrResumeProjectWork(deps, project.id, { workId: game.id, providerId: "fake:b", retryItems: [0] });
    expect(startJob).toHaveBeenCalledOnce();
  });

  it("aynı gönderimin tekrarı ilk işi döndürür: ikinci iş açılmaz, ikinci kez başlatılmaz", async () => {
    const project = await projectRepo.create("Tekrar");
    const providers = [fakeProvider({ id: "fake:a", capabilities: ["t2i"] })];
    const startJob = vi.fn(async (id: string) => ({ jobId: id }));
    const deps = { store, providers, startJob };
    const send = (request: unknown, prompt = "Cam") =>
      createOrResumeProjectWork(deps, project.id, { kind: "photo", input: { prompt, providerId: "fake:a" }, request });
    const count = async () => (await projectRepo.listWorks(project.id)).length;

    // Aynı anda iki istek tek iş üretir ve ikisi de onu alır.
    const [first, second] = await Promise.all([send("gonderim-1"), send("gonderim-1")]);
    expect(second.work.id).toBe(first.work.id);
    // Yanıtı kaybolan istek sonra yeniden gelir: ilk iş döner, başlatılmaz.
    const again = await send("gonderim-1");
    expect(again).toMatchObject({ work: { id: first.work.id }, job: null, status: 200 });
    expect(await count()).toBe(1);
    expect(startJob).toHaveBeenCalledOnce();
    // Yeni gönderim yeni iştir; kimliksiz istek eskisi gibi her seferinde iş açar.
    expect((await send("gonderim-2")).work.id).not.toBe(first.work.id);
    await send(undefined);
    await send(undefined);
    expect(await count()).toBe(4);
    expect(startJob).toHaveBeenCalledTimes(4);
    for (const bad of ["kısa", "x".repeat(65), "../../baska", 7]) await expect(send(bad)).rejects.toMatchObject({ text: { key: "api.badJson" } });
    expect(await count()).toBe(4);
  });

  it("başlatılamayan gönderim iz bırakmaz: aynı kimlikle tekrar iş açar", async () => {
    const project = await projectRepo.create("Tekrar 2");
    const providers = [fakeProvider({ id: "fake:a", capabilities: ["t2i"] })];
    const startJob = vi.fn(async (id: string) => ({ jobId: id }));
    startJob.mockRejectedValueOnce(new Error("spawn"));
    const body = { kind: "photo", input: { prompt: "Cam", providerId: "fake:a" }, request: "gonderim-1" };
    const deps = { store, providers, startJob };
    const failed = await Promise.allSettled([createOrResumeProjectWork(deps, project.id, body), createOrResumeProjectWork(deps, project.id, body)]);
    expect(failed.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(await projectRepo.listWorks(project.id)).toHaveLength(0);
    expect((await createOrResumeProjectWork(deps, project.id, body)).status).toBe(201);
    expect(await projectRepo.listWorks(project.id)).toHaveLength(1);
  });

  it("süren karakter işinin tekrarı meşgul demez, aynı işi döndürür", async () => {
    const project = await projectRepo.create("Tekrar 3");
    const character = await new CharacterRepository(store).create({ name: "Mira", description: "kız" });
    const providers = [fakeProvider({ id: "fake:a", capabilities: ["t2i", "i2i_multiref"] })];
    const running = new Set<string>();
    const deps = { store, providers, startJob: vi.fn(async (id: string) => { running.add(id); return { jobId: id }; }), isBusy: async (id: string) => running.has(id) };
    const body = { kind: "character", input: { characterId: character.id, budgetUsd: 1 }, request: "gonderim-1" };
    const first = await createOrResumeProjectWork(deps, project.id, body);
    await expect(createOrResumeProjectWork(deps, project.id, body)).resolves.toMatchObject({ work: { id: first.work.id }, job: null, status: 200 });
    await expect(createOrResumeProjectWork(deps, project.id, { ...body, request: "gonderim-2" })).rejects.toMatchObject({ text: { key: "api.busy" } });
    expect(deps.startJob).toHaveBeenCalledOnce();
  });

  it("projesiz otomatik yolda da tekrar aynı işi döndürür; bozuk kimlik iş açmaz", async () => {
    const providers = [fakeProvider({ id: "fake:a", capabilities: ["t2i"] })];
    const deps = { store, providers, startJob: vi.fn(async (id: string) => ({ jobId: id })) };
    const body = { kind: "photo", input: { prompt: "Cam", providerId: "fake:a" }, request: "gonderim-1" };
    const first = await createOrResumeProjectWork(deps, "", body, { autoProject: true });
    await expect(createOrResumeProjectWork(deps, "", body, { autoProject: true })).resolves.toMatchObject({ work: { id: first.work.id }, job: null });
    for (const request of [7, "kisa", "a b c d e f g h", "x".repeat(65)]) {
      await expect(createOrResumeProjectWork(deps, "", { ...body, request }, { autoProject: true })).rejects.toMatchObject({ text: { key: "api.badJson" } });
    }
    expect(deps.startJob).toHaveBeenCalledOnce();
  });

  it("manages works across projects, enforces maxBudgetUsd, locks, and game-asset export", async () => {
    const project = await projectRepo.create("Works Project");
    const providers = [fakeProvider({ id: "fake:t2i", capabilities: ["t2i", "i2i_multiref"] })];
    const startJob = vi.fn(async (id: string) => ({ jobId: id, status: "running" }));

    await expect(listProjectWorks(store, "missing")).rejects.toThrow();
    await expect(listProjectWorks(store, project.id, "unknown")).rejects.toThrow();
    await expect(listWorksWithStatus({ store, getJob: () => undefined }, { kind: "bad" })).rejects.toThrow();
    await expect(findWorkById(store, "missing")).rejects.toThrow();
    await expect(findWorkById(store, "missing", project.id)).rejects.toThrow();

    // Budget cap enforcement on creation & resume
    await expect(
      createOrResumeProjectWork(
        { store, providers, startJob },
        project.id,
        { kind: "photo", input: { prompt: "Sky", budgetUsd: 10 } },
        { startRun: false, maxBudgetUsd: 5 },
      ),
    ).rejects.toThrow(/5/);

    const createdPhoto = await createOrResumeProjectWork(
      { store, providers, startJob },
      "",
      { kind: "photo", input: { prompt: "Sky", budgetUsd: 3 } },
      { startRun: false, maxBudgetUsd: 5, autoProject: true },
    );
    expect(createdPhoto.work.kind).toBe("photo");
    expect(startJob).not.toHaveBeenCalled();

    const createdGame = await createOrResumeProjectWork(
      { store, providers, startJob },
      project.id,
      {
        kind: "game-asset",
        input: { projectId: project.id, assetType: "icon", names: ["Potion"], styleDescription: "pixel", maxCostMicroUsd: 2_000_000 },
      },
      { startRun: false, maxBudgetUsd: 5 },
    );

    await expect(
      createOrResumeProjectWork(
        { store, providers, startJob },
        project.id,
        { workId: createdGame.work.id, from: "invalid-stage" },
        { startRun: true },
      ),
    ).rejects.toThrow();

    // Busy lock check
    const relWorkLock = await acquireLockForKey(store, `${project.id}/${createdGame.work.id}`, `projects/${project.id}/works/${createdGame.work.id}/lock`);
    try {
      await expect(
        createOrResumeProjectWork(
          { store, providers, startJob },
          project.id,
          { workId: createdGame.work.id, from: "prompt" },
          { startRun: true, maxBudgetUsd: 5 },
        ),
      ).rejects.toThrow();
    } finally {
      await relWorkLock();
    }

    await expect(
      createOrResumeProjectWork(
        { store, providers, startJob, isBusy: async () => true },
        project.id,
        { workId: createdGame.work.id },
        { startRun: true },
      ),
    ).rejects.toThrow();

    const resumedGame = await createOrResumeProjectWork(
      { store, providers, startJob },
      project.id,
      { workId: createdGame.work.id, from: "prompt" },
      { startRun: true, maxBudgetUsd: 5 },
    );
    expect(startJob).toHaveBeenLastCalledWith(createdGame.work.id, "job.gameAsset", ["game-asset", "run", project.id, createdGame.work.id, "--from", "prompt"]);
    expect(resumedGame.status).toBe(200);

    // Works list & detail across all projects
    const listedAll = await listWorksWithStatus({ store, getJob: () => undefined }, { kind: "game-asset", status: "draft" });
    expect(listedAll.map((w) => w.work.id)).toEqual([createdGame.work.id]);
    const foundAnywhere = await findWorkById(store, createdGame.work.id);
    expect(foundAnywhere.id).toBe(createdGame.work.id);

    // Video work detail + episodeMissing
    const videoWork = await projectRepo.createWork(project.id, "video", { episodeId: "missing-ep" });
    const videoDetail = await getProjectWorkDetail({ store, episodeRepo, getJob: () => undefined }, project.id, videoWork.id);
    expect(videoDetail?.episodeMissing).toBe(true);
    const badEpLoad = vi.spyOn(episodeRepo, "load").mockRejectedValueOnce(new Error("io fail"));
    await expect(getProjectWorkDetail({ store, episodeRepo, getJob: () => undefined }, project.id, videoWork.id)).rejects.toThrow("io fail");
    badEpLoad.mockRestore();

    // Game-asset outputs & exportDir
    const gaWork = createdGame.work;
    await expect(getWorkOutputs({ store, allowedDirs: resolveAllowedDirs(allowedDir) }, { workId: createdPhoto.work.id, exportDir: allowedDir })).rejects.toThrow();
    await expect(getWorkOutputs({ store, allowedDirs: resolveAllowedDirs(allowedDir) }, { workId: gaWork.id, exportDir: allowedDir })).rejects.toThrow();

    const atlasId = "atlas-1";
    const manifestKey = `projects/${project.id}/works/${gaWork.id}/atlas/${atlasId}/manifest.json`;
    const sheetKey = `projects/${project.id}/works/${gaWork.id}/atlas/${atlasId}/sheet.png`;
    const previewKey = `projects/${project.id}/works/${gaWork.id}/atlas/${atlasId}/preview.png`;
    gaWork.approved.review = "2026-12-06T10:00:00.000Z";
    gaWork.done.atlas = "2026-12-06T10:01:00.000Z";
    gaWork.input = { ...gaWork.input, atlasId, atlasManifestKey: manifestKey, atlasSheetKey: sheetKey, atlasPreviewKey: previewKey };
    await projectRepo.saveWork(gaWork);

    // Missing keys in store
    await expect(getWorkOutputs({ store, allowedDirs: resolveAllowedDirs(allowedDir) }, { workId: gaWork.id, exportDir: allowedDir })).rejects.toThrow();
    await store.put(manifestKey, new TextEncoder().encode('{"ok":true}'));
    await store.put(sheetKey, validPngBytes());
    await store.put(previewKey, validPngBytes());

    const exported = await getWorkOutputs(
      { store, allowedDirs: resolveAllowedDirs(allowedDir) },
      { workId: gaWork.id, exportDir: join(allowedDir, "out-atlas") },
    );
    expect(exported.exported?.files).toHaveLength(3);

    // Bulgu 5: varsayılan olarak mevcut çıktı dosyalarının üzerine yazmaz, overwrite: true ile yazar
    await expect(
      getWorkOutputs(
        { store, allowedDirs: resolveAllowedDirs(allowedDir) },
        { workId: gaWork.id, exportDir: join(allowedDir, "out-atlas") },
      ),
    ).rejects.toThrow(/already exists|zaten var/i);
    const overwritten = await getWorkOutputs(
      { store, allowedDirs: resolveAllowedDirs(allowedDir) },
      { workId: gaWork.id, exportDir: join(allowedDir, "out-atlas"), overwrite: true },
    );
    expect(overwritten.exported?.files).toHaveLength(3);
  });

  it("aynı karakter için ikinci karakter işi (başka projede de) reddedilir; başka karakter ve biten iş engel olmaz; retry yolu da kapsanır", async () => {
    const providers = [fakeProvider({ id: "fake:t2i", capabilities: ["t2i", "i2i_multiref"] })];
    const startJob = vi.fn(async (id: string) => ({ jobId: id, status: "running" }));
    const running = new Set<string>();
    const deps = { store, providers, startJob, isBusy: async (workId: string) => running.has(workId) };
    const a = await projectRepo.create("A");
    const b = await projectRepo.create("B");
    const first = await createOrResumeProjectWork(deps, a.id, { kind: "character", input: { characterId: "char-1", budgetUsd: 1 } });
    // İş bitmiş sayılır (çalışmıyor): ikinci iş açılabilir.
    const second = await createOrResumeProjectWork(deps, b.id, { kind: "character", input: { characterId: "char-1", budgetUsd: 1 } });
    expect(second.status).toBe(201);
    running.add(first.work.id);
    await expect(createOrResumeProjectWork(deps, b.id, { kind: "character", input: { characterId: "char-1", budgetUsd: 1 } })).rejects.toMatchObject({ ysHttpStatus: 409 });
    // Başka karakter engellenmez.
    expect((await createOrResumeProjectWork(deps, b.id, { kind: "character", input: { characterId: "char-2", budgetUsd: 1 } })).status).toBe(201);
    // Yeniden deneme yolu: second çalışmıyor ama first çalışıyor.
    await expect(createOrResumeProjectWork(deps, b.id, { workId: second.work.id })).rejects.toMatchObject({ ysHttpStatus: 409 });
    running.clear();
    expect((await createOrResumeProjectWork(deps, b.id, { workId: second.work.id })).status).toBe(200);
  });

  it("karakter işi, yalnız bir yeteneği (yalnız t2i) olan elle seçilmiş sağlayıcıyı kabul eder; ikisi de yoksa reddeder", async () => {
    const startJob = vi.fn(async (id: string) => ({ jobId: id, status: "running" }));
    const project = await projectRepo.create("Cap");
    const t2iOnly = [fakeProvider({ id: "oa:t2i", capabilities: ["t2i"] }), fakeProvider({ id: "oa:chat", capabilities: [] })];
    await expect(createOrResumeProjectWork({ store, providers: t2iOnly, startJob }, project.id, { kind: "character", input: { characterId: "c9", budgetUsd: 1, providerId: "oa:t2i" } }, { startRun: false })).resolves.toMatchObject({ status: 201 });
    await expect(createOrResumeProjectWork({ store, providers: t2iOnly, startJob }, project.id, { kind: "character", input: { characterId: "c9", budgetUsd: 1, providerId: "oa:chat" } }, { startRun: false })).rejects.toThrow();
  });

  it("PR 63 incelemesi: kilit dosyası bozuksa yalnız bir aşaması açık iş çalışıyor sayılır (liste ve ayrıntı)", async () => {
    const project = await projectRepo.create("Bozuk kilit");
    const active = await projectRepo.createWork(project.id, "photo", { prompt: "a", budgetUsd: 1 });
    active.activeStage = "generate";
    await projectRepo.saveWork(active);
    const idle = await projectRepo.createWork(project.id, "photo", { prompt: "b", budgetUsd: 1 });
    for (const w of [active, idle]) await store.put(`projects/${project.id}/works/${w.id}/lock`, new TextEncoder().encode("{"));
    const rows = await listWorksWithStatus({ store, getJob: () => undefined }, { projectId: project.id });
    expect(rows.find((r) => r.work.id === active.id)?.status.status).toBe("running");
    expect(rows.find((r) => r.work.id === idle.id)?.status.status).not.toBe("running");
    const detail = await getProjectWorkDetail({ store, getJob: () => undefined, episodeRepo: { load: async () => null } } as never, project.id, active.id);
    expect(detail?.status.status).toBe("running");
  });

  it("PR 63 incelemesi: bozuk bölüm kilidi, bölüm son 15 dakikada canlıysa çalışıyor sayılır; bölüm yoksa sayılmaz", async () => {
    const project = await projectRepo.create("Bozuk bölüm kilidi");
    const live = await projectRepo.createWork(project.id, "video", { episodeId: "ep-live" });
    const gone = await projectRepo.createWork(project.id, "video", { episodeId: "ep-gone" });
    await store.put("episodes/ep-live/run.lock.json", new TextEncoder().encode("{"));
    await store.put("episodes/ep-gone/run.lock.json", new TextEncoder().encode("{"));
    const state = newEpisodeState({ topic: "Canlı", lang: "en", targetSec: 60, tier: "standard", motionMode: "vector", aiClipRatio: 0, budgetUsd: 5, width: 1920, height: 1080, fps: 30 });
    state.id = "ep-live";
    state.stats = { style: { startedAt: new Date().toISOString() } } as never;
    state.heartbeatAt = new Date().toISOString();
    await episodeRepo.save(state);
    const repo = episodeRepo;
    const a = await getProjectWorkDetail({ store, episodeRepo: repo, getJob: () => undefined }, project.id, live.id);
    expect(a?.status.status).toBe("running");
    const b = await getProjectWorkDetail({ store, episodeRepo: repo, getJob: () => undefined }, project.id, gone.id);
    expect(b?.status.status).not.toBe("running");
  });

  it("PR 64 incelemesi: aynı anda gelen iki karakter isteğinden yalnız biri iş açar", async () => {
    const providers = [fakeProvider({ id: "fake:t2i", capabilities: ["t2i", "i2i_multiref"] })];
    const startJob = vi.fn(async (id: string) => { await new Promise((resolve) => setTimeout(resolve, 20)); return { jobId: id, status: "running" }; });
    const running = new Set<string>();
    const deps = { store, providers, startJob: async (id: string) => { running.add(id); return startJob(id); }, isBusy: async (workId: string) => running.has(workId) };
    const project = await projectRepo.create("Yarış");
    const body = { kind: "character", input: { characterId: "char-race", budgetUsd: 1 } };
    const results = await Promise.allSettled([createOrResumeProjectWork(deps, project.id, body), createOrResumeProjectWork(deps, project.id, body)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { ysHttpStatus: 409 } });
    expect(startJob).toHaveBeenCalledTimes(1);
    expect((await projectRepo.listWorks(project.id)).filter((w) => w.kind === "character")).toHaveLength(1);
    // Kilit bırakıldı: iş bitince yeni iş açılabilir.
    running.clear();
    expect((await createOrResumeProjectWork(deps, project.id, body)).status).toBe(201);
    // Bozuk başlatma kilidi başka bir hata olarak yükselir.
    await store.put("characters/char-bad-lock/job-start.lock", new TextEncoder().encode("{"));
    await expect(createOrResumeProjectWork(deps, project.id, { kind: "character", input: { characterId: "char-bad-lock", budgetUsd: 1 } })).rejects.toMatchObject({ text: { key: "err.lock.invalid" } });
  });

  it("PR 64 incelemesi: kilit yolu sürdürme, genel proje ve bırakma hatasında da çalışır", async () => {
    const providers = [fakeProvider({ id: "fake:t2i", capabilities: ["t2i", "i2i_multiref"] })];
    const startJob = vi.fn(async (id: string) => ({ jobId: id, status: "running" }));
    const deps = { store, providers, startJob };
    const project = await projectRepo.create("Kilit yolları");
    const first = await createOrResumeProjectWork(deps, project.id, { kind: "character", input: { characterId: "char-lock-paths", budgetUsd: 1 } });
    // Var olan karakter işini sürdürmek de karakter kilidinden geçer.
    const resumed = await createOrResumeProjectWork(deps, project.id, { workId: first.work.id });
    expect(resumed.work.id).toBe(first.work.id);
    // Karakter olmayan bir iş ya da var olmayan iş kilitsiz yoldan gider (kendi hatasını verir).
    await expect(createOrResumeProjectWork(deps, project.id, { workId: "yok" })).rejects.toBeDefined();
    // Genel proje (projectId boş): iş yine karakter kilidiyle açılır.
    const auto = await createOrResumeProjectWork(deps, "", { kind: "character", input: { characterId: "char-auto", budgetUsd: 1 } }, { autoProject: true });
    expect(auto.status).toBe(201);
    const resumedAuto = await createOrResumeProjectWork(deps, "", { workId: auto.work.id }, { autoProject: true });
    expect(resumedAuto.work.id).toBe(auto.work.id);
    // Girdisi olmayan karakter isteği kilitsiz yoldan kendi doğrulama hatasını verir.
    await expect(createOrResumeProjectWork(deps, project.id, { kind: "character" })).rejects.toBeDefined();
    // Kilit alınırken depo düz bir hata verirse olduğu gibi yükselir.
    const broken = Object.create(store) as typeof store;
    broken.get = async () => { throw new Error("depo okunamadı"); };
    await expect(createOrResumeProjectWork({ ...deps, store: broken }, project.id, { kind: "character", input: { characterId: "char-broken", budgetUsd: 1 } })).rejects.toThrow("depo okunamadı");
    // Kilit bırakılırken depo hata verirse iş sonucu yine de döner.
    let swaps = 0;
    const flaky = Object.create(store) as typeof store;
    flaky.compareAndSwap = async (...args: Parameters<NonNullable<typeof store.compareAndSwap>>) => { swaps += 1; if (swaps === 2) throw new Error("bırakılamadı"); return store.compareAndSwap!(...args); };
    const result = await createOrResumeProjectWork({ ...deps, store: flaky }, project.id, { kind: "character", input: { characterId: "char-flaky", budgetUsd: 1 } });
    expect(result.status).toBe(201);
    expect(swaps).toBeGreaterThanOrEqual(2);
  });

  it("PR 59 incelemesi: aynı karakterin önceki işinin kilidi okunamıyorsa engel sayılmaz", async () => {
    const providers = [fakeProvider({ id: "fake:t2i", capabilities: ["t2i", "i2i_multiref"] })];
    const startJob = vi.fn(async (id: string) => ({ jobId: id, status: "running" }));
    const deps = { store, providers, startJob };
    const project = await projectRepo.create("Bozuk karakter kilidi");
    const first = await createOrResumeProjectWork(deps, project.id, { kind: "character", input: { characterId: "char-bad", budgetUsd: 1 } });
    await store.put(`projects/${project.id}/works/${first.work.id}/lock`, new TextEncoder().encode("{"));
    const second = await createOrResumeProjectWork(deps, project.id, { kind: "character", input: { characterId: "char-bad", budgetUsd: 1 } });
    expect(second.status).toBe(201);
    // Canlı kilit tutan iş (iş süreci başka bir yerde) de engeldir.
    await store.put(`projects/${project.id}/works/${first.work.id}/lock`, new TextEncoder().encode("null"));
    const release = await acquireLockForKey(store, `${project.id}/${first.work.id}`, `projects/${project.id}/works/${first.work.id}/lock`);
    await expect(createOrResumeProjectWork(deps, project.id, { kind: "character", input: { characterId: "char-bad", budgetUsd: 1 } })).rejects.toMatchObject({ ysHttpStatus: 409 });
    await release();
  });

  it("handles handleProjectWorkAction error branches, style packs, and Phase 4 settings summaries", async () => {
    const project = await projectRepo.create("Actions and Settings");
    const startJob = vi.fn(async () => ({ jobId: "j2", status: "running" }));

    await expect(handleProjectWorkAction({ store, getJob: () => undefined, startJob }, project.id, "missing", {})).rejects.toThrow();

    const modelWork = await projectRepo.createWork(project.id, "model3d", { prompt: "Lamp" });
    await expect(handleProjectWorkAction({ store, getJob: () => undefined, startJob }, project.id, modelWork.id, { action: "nope" })).rejects.toThrow();
    await expect(
      handleProjectWorkAction({ store, getJob: () => ({ jobId: "j", episodeId: modelWork.id, label: "x", status: "running", startedAt: "t", log: [] }), startJob }, project.id, modelWork.id, { action: "approve" }),
    ).rejects.toThrow();

    startJob.mockRejectedValueOnce(new Error("spawn failed"));
    await expect(handleProjectWorkAction({ store, getJob: () => undefined, startJob }, project.id, modelWork.id, { action: "rebuild" })).rejects.toThrow("spawn failed");

    // Style packs + samples
    await putJson(store, STYLE_SAMPLES_KEY, {
      "flat-explainer": { character: "library/vector/character/c.svg", source: "library", at: "2026-12-06T00:00:00.000Z" },
    });
    const stylesTr = await listStylePacksWithSamples(store, "tr");
    const flat = stylesTr.find((s) => s.id === "flat-explainer");
    expect(flat?.sample?.characterKey).toBe("library/vector/character/c.svg");
    expect(stylesTr.some((s) => s.sample === null)).toBe(true);
    expect(STYLE_SAMPLES_KEY).toBe("library/style-samples.json");

    // Settings models + providers (never leaks key value)
    await expect(updateModelSettingsForService(store, null)).rejects.toThrow();
    const updatedModels = await updateModelSettingsForService(store, { screenwriter: "claude-haiku-5-5", invalidRole: "x" });
    expect(updatedModels.models).toEqual({ screenwriter: "claude-haiku-5-5" });
    expect(updatedModels.ignoredKeys).toEqual(["invalidRole"]);
    const mergedModels = await updateModelSettingsForService(store, { director: "claude-sonnet-5-5" }, { merge: true });
    expect(mergedModels.models).toEqual({ screenwriter: "claude-haiku-5-5", director: "claude-sonnet-5-5" });
    await putJson(store, "settings/models.json", { screenwriter: "acp:gone:model", director: "claude-sonnet-5-5" });
    const rejectedModels = await updateModelSettingsForService(store, { director: "acp:gone:model" }, { merge: true });
    expect(rejectedModels.ignoredKeys).toEqual(["director"]);
    expect(rejectedModels.models).toEqual({ screenwriter: "acp:gone:model", director: "claude-sonnet-5-5" });

    const openaiCfg: OpenAiProviderConfig[] = [
      {
        id: "local-llm",
        label: "Local LLM",
        baseUrl: "http://127.0.0.1:11434/v1",
        enabled: true,
        capabilities: { chat: true },
        models: { chat: ["llama3"] },
        billing: { kind: "free" },
        qualityPrior: 0.8,
      },
      {
        id: "disabled-llm",
        label: "Disabled LLM",
        baseUrl: "http://127.0.0.1:11435/v1",
        enabled: false,
        capabilities: { chat: true },
        models: { chat: ["llama3"] },
        billing: { kind: "free" },
        qualityPrior: 0.5,
      },
    ];
    await saveAcpSettings(store, {
      backends: [{ ...AGY_BACKEND, models: [{ id: "m1", name: "M1" }], custom: [{ id: "m2", name: "M2" }] }],
    });
    process.env.YS_OPENAI_PROVIDERS = JSON.stringify(openaiCfg);
    let summaryWithAcp: Awaited<ReturnType<typeof getModelSettingsSummary>>;
    try {
      summaryWithAcp = await getModelSettingsSummary(store);
    } finally {
      delete process.env.YS_OPENAI_PROVIDERS;
    }
    expect(summaryWithAcp.availableChoices).toContain("acp:agy:m1");
    expect(summaryWithAcp.availableChoices).toContain("openai:local-llm:llama3");

    const providerSummary = await getProvidersSettingsSummary({
      store,
      rootDir,
      baseEnv: {
        YS_OPENAI_PROVIDERS: JSON.stringify(openaiCfg),
        OPENAI_COMPAT_KEY__LOCAL_LLM: "sk-super-secret-value-never-exposed",
      },
      providers: [
        fakeProvider({ id: "local:test", local: true, billing: "subscription" }),
        fakeProvider({ id: "local:free", local: true }),
        fakeProvider({ id: "paid:default", local: false }),
      ],
    });
    expect(providerSummary.openaiProviders[0]).toMatchObject({ id: "local-llm", hasKey: true });
    expect(JSON.stringify(providerSummary)).not.toContain("sk-super-secret-value-never-exposed");
    const closed = await getProvidersSettingsSummary({
      store,
      rootDir,
      baseEnv: { YS_OPENAI_PROVIDERS: JSON.stringify([{ id: "elle", label: "Elle", baseUrl: "http://localhost:20128", capabilities: { t2i: true }, models: { t2i: "m" }, billing: { kind: "paid" } }]) },
      providers: [],
    });
    expect(closed.openaiProviders[0]).toMatchObject({ enabled: false, needsPrice: true, warning: expect.stringContaining("Price not reported") });
    expect(providerSummary.acpBackends[0]).toMatchObject({ id: "agy", allowed: true });
    expect(Object.keys(providerSummary.acpBackends[0]!).sort()).toEqual([
      "allowed",
      "custom",
      "efforts",
      "id",
      "images",
      "label",
      "models",
    ]);
    expect("command" in providerSummary.acpBackends[0]!).toBe(false);
    expect("args" in providerSummary.acpBackends[0]!).toBe(false);
    expect(providerSummary.mediaProviders.find((p) => p.id === "paid:default")?.billing).toBe("paid");
    expect(providerSummary.readOnly).toEqual({ secretsEditable: false, acpWritable: false });
  });

  it("covers macOS symlinked temp paths, pre-mkdir validation, character fallbacks, lock catch, video detail, and outputs", async () => {
    // 1. Bulgu 1 & 5: macOS /tmp -> /private/tmp sembolik bağı (hem raw hem realpath), kırık/dahili symlink ata reddi, var olmayan kök reddi
    const macRoot = mkdtempSync(join("/tmp", "ys-mcp-mac-"));
    try {
      const macAllowed = join(macRoot, "allowed");
      mkdirSync(macAllowed, { recursive: true });
      const macFile = join(macAllowed, "a.png");
      writeFileSync(macFile, validPngBytes());

      // YS_MCP_ALLOWED_DIRS=/tmp/... kanonik realpath'e çözülse bile ham /tmp/... yollarını ve raw dir'i kabul eder
      const resolvedMac = resolveAllowedDirs(macAllowed);
      expect(resolvedMac).toEqual([realpathSync(macAllowed)]);
      expect(resolveAllowedFilePath(macFile, resolvedMac)).toBe(realpathSync(macFile));
      expect(resolveAllowedFilePath(macFile, [macAllowed])).toBe(realpathSync(macFile));
      // Dışarıdaki sembolik bağ üzerinden içeri atlamayı reddet (no existence oracle)
      const outsideJump = join(outsideDir, "jump-to-mac");
      symlinkSync(realpathSync(macAllowed), outsideJump);
      await expect(Promise.resolve().then(() => resolveAllowedFilePath(join(outsideJump, "a.png"), [realpathSync(macAllowed)]))).rejects.toThrow();

      // Export hedefinde yalnızca realpath verilmişken /tmp/... çalışır; ama var olmayan izinli kökün atasında mkdir açmaz
      const macOut = await resolveAllowedOutputDir(join(macAllowed, "exports", "r1"), [realpathSync(macAllowed)]);
      expect(macOut).toBe(join(realpathSync(macAllowed), "exports", "r1"));

      // İzinli dizin içinde sembolik bağ ata (real-sub/inner üzerine dahili symlink) -> mkdir-p öncesi reddedilir
      const realSub = join(macAllowed, "real-sub");
      mkdirSync(join(realSub, "inner"), { recursive: true });
      symlinkSync(realSub, join(macAllowed, "internal-link"));
      await expect(resolveAllowedOutputDir(join(macAllowed, "internal-link", "inner", "created"), [macAllowed])).rejects.toThrow();
      expect(existsSync(join(realSub, "inner", "created"))).toBe(false);

      // Kırık sembolik bağ adımında da reddedilir
      symlinkSync(join(outsideDir, "missing-target"), join(macAllowed, "broken-link"));
      await expect(resolveAllowedOutputDir(join(macAllowed, "broken-link", "sub"), [macAllowed])).rejects.toThrow();

      // Mevcut dosyanın kendisine yazma dışındaki EEXIST dışı hatalar (EISDIR) olduğu gibi iletilir
      await expect(writeAllowedOutputFile(realpathSync(macAllowed), "real-sub", validPngBytes(), { overwrite: true })).rejects.toThrow();
    } finally {
      rmSync(macRoot, { recursive: true, force: true });
    }

    const escapeTarget = join(outsideDir, "deep");
    mkdirSync(escapeTarget, { recursive: true });
    symlinkSync(outsideDir, join(allowedDir, "escape-parent"));
    await expect(
      resolveAllowedOutputDir(join(allowedDir, "escape-parent", "deep", "new"), resolveAllowedDirs(allowedDir)),
    ).rejects.toThrow();

    // Var olmayan izinli kökün atası yalnızca atasını görür -> kabul edilmez ve klasör yaratmaz
    const futureAllowed = join(allowedDir, "future-allowed");
    await expect(resolveAllowedOutputDir(join(futureAllowed, "sub"), [futureAllowed])).rejects.toThrow();
    expect(existsSync(futureAllowed)).toBe(false);

    // 2. listBankCharacters series/bankOnly mismatch & custom char without pack/lineStyle + null meta after resolve
    const idH = "aaaabbbb".padEnd(32, "0");
    const keyH = `library/vector/character/${idH}.svg`;
    await store.put(keyH, new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"></svg>'));
    await putJson(store, `${keyH}.json`, {
      check: { kind: "character", name: "ArtChar", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: { name: "ArtChar", description: "Painter", bank: true, artStyle: "flat", lineStyle: "ink", episodes: [], mascotOf: ["Art"] },
    });
    const idB = "ccccdddd".padEnd(32, "0");
    const keyB = `library/vector/character/${idB}.svg`;
    await store.put(keyB, new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="20" height="20" fill="#111"/></svg>'));
    await putJson(store, `${keyB}.json`, {
      check: { kind: "character", name: "NoBank", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: { name: "NoBank", description: "Extra", bank: false, artStyle: "flat", lineStyle: "", episodes: [], mascotOf: [] },
    });
    expect(await listBankCharacters(store, { bankOnly: true })).toHaveLength(1);
    expect(await listBankCharacters(store, { series: "History" })).toEqual([]);

    const customRaster = await getBankCharacterDetail({ store }, { id: idB, includeImage: true });
    expect(customRaster.previewImage?.mimeType).toBe("image/png");

    const origGet = store.get.bind(store);
    const metaSpy = vi.spyOn(store, "get").mockImplementation(async (k) => {
      if (k === `${keyB}.json` && metaSpy.mock.calls.filter(([c]) => c === `${keyB}.json`).length >= 2) {
        return null;
      }
      return origGet(k);
    });
    const nullMetaDetail = await getBankCharacterDetail({ store }, { id: idB, includeImage: false });
    expect(nullMetaDetail.meta).toBeNull();
    metaSpy.mockRestore();

    // 3. startBankCharacterAdd default allowedDirs + liveLock reject catches
    const refFile = join(allowedDir, "ref-x.png");
    writeFileSync(refFile, validPngBytes());
    const startJob = vi.fn(async (id: string) => ({ jobId: id, status: "running" }));
    await expect(
      startBankCharacterAdd(
        { store, startJob },
        { name: "X", description: "d", pack: "flat-explainer", referenceImages: [refFile] },
        { allowReferenceImages: true },
      ),
    ).rejects.toThrow();

    const lockFailSpy = vi.spyOn(store, "get").mockImplementation(async (k) => {
      if (k.includes("lock")) throw new Error("lock io fail");
      return origGet(k);
    });

    const project = await projectRepo.create("Edge Project");
    const addedNoLock = await startBankCharacterAdd({ store, startJob }, { name: "Clean", description: "d", pack: "flat-explainer" });
    expect(addedNoLock.job).toBeTruthy();

    // 4. listWorksWithStatus with projectId + kind="all" + running job, and getProjectWorkDetail video variants
    const ep = newEpisodeState({
      topic: "Video Work Topic",
      lang: "en",
      targetSec: 60,
      tier: "standard",
      motionMode: "vector",
      aiClipRatio: 0,
      budgetUsd: 5,
      width: 1920,
      height: 1080,
      fps: 30,
    });
    await episodeRepo.save({
      ...ep,
      activity: [{ at: "2026-12-06T00:00:00.000Z", stage: "story", level: "info", msg: "Planned" }],
    });
    const vValid = await projectRepo.createWork(project.id, "video", { episodeId: ep.id });
    const vInvalid = await projectRepo.createWork(project.id, "video", { episodeId: ep.id });
    vInvalid.input = {};
    await projectRepo.saveWork(vInvalid);

    const allInProj = await listWorksWithStatus(
      { store, getJob: (id) => (id === vValid.id ? { jobId: id, episodeId: id, label: "x", status: "running", startedAt: "t", log: [] } : undefined) },
      { projectId: project.id, kind: "all" },
    );
    expect(allInProj.find((w) => w.work.id === vValid.id)?.status.status).toBe("running");
    expect(await listWorksWithStatus({ store, getJob: () => undefined }, { projectId: project.id, kind: "video" })).toHaveLength(2);

    const vValidDetail = await getProjectWorkDetail(
      { store, episodeRepo, getJob: (id) => (id === ep.id ? { jobId: id, episodeId: ep.id, label: "ep", status: "running", startedAt: "t", log: [] } : undefined) },
      project.id,
      vValid.id,
    );
    expect(vValidDetail?.episodeMissing).toBe(false);
    expect(vValidDetail?.activity).toHaveLength(1);
    expect(vValidDetail?.status.status).toBe("running");

    const vInvalidDetail = await getProjectWorkDetail({ store, episodeRepo, getJob: () => undefined }, project.id, vInvalid.id);
    expect(vInvalidDetail?.work.id).toBe(vInvalid.id);

    // 5. createOrResumeProjectWork startRun:false on resume + startJob non-Error throw + handleProjectWorkAction rebuild non-Error throw
    const mWork = await projectRepo.createWork(project.id, "model3d", { prompt: "Chair" });
    mWork.input = {
      ...mWork.input,
      model3dOutput: { fileKey: "k.glb", mimeType: "model/gltf-binary", bytes: 10, partsCount: 1, groups: [] },
    };
    await projectRepo.saveWork(mWork);

    const pWork = await projectRepo.createWork(project.id, "photo", { prompt: "Sun", budgetUsd: 1 });
    pWork.input = { ...pWork.input, photoOutputs: [{ galleryItemId: "g1" }] };
    await projectRepo.saveWork(pWork);

    const mOut = await getWorkOutputs({ store }, { workId: mWork.id, projectId: project.id });
    expect(mOut.model3dOutput).toBeTruthy();
    const pOut = await getWorkOutputs({ store }, { workId: pWork.id, projectId: project.id });
    expect(pOut.photoOutputs).toHaveLength(1);

    const resPaused = await createOrResumeProjectWork({ store, providers: [], startJob }, project.id, { workId: mWork.id }, { startRun: false });
    expect(resPaused.status).toBe(200);
    expect(resPaused.job).toBeNull();

    startJob.mockRejectedValueOnce("string failure");
    await expect(
      createOrResumeProjectWork({ store, providers: [], startJob }, project.id, { workId: mWork.id }, { startRun: true }),
    ).rejects.toBe("string failure");
    lockFailSpy.mockRestore();

    startJob.mockRejectedValueOnce("rebuild string error");
    await expect(handleProjectWorkAction({ store, getJob: () => undefined, startJob }, project.id, mWork.id, { action: "rebuild" })).rejects.toBe(
      "rebuild string error",
    );

    // 6. getWorkOutputs: missing atlasManifestKey, missing allowedDirs on export, style sample without characterKey

    const gNoManifest = await projectRepo.createWork(project.id, "game-asset", {
      projectId: project.id,
      assetType: "icon",
      names: ["Gem"],
      styleDescription: "pixel",
      maxCostMicroUsd: 1_000_000,
    });
    gNoManifest.approved.review = "2026-12-06T10:00:00.000Z";
    gNoManifest.done.atlas = "2026-12-06T10:01:00.000Z";
    gNoManifest.input = { ...gNoManifest.input, atlasId: "a-miss", atlasSheetKey: "s", atlasPreviewKey: "p" };
    await projectRepo.saveWork(gNoManifest);
    await expect(getWorkOutputs({ store }, { workId: gNoManifest.id, exportDir: join(allowedDir, "out-miss") })).rejects.toThrow();

    gNoManifest.input = { ...gNoManifest.input, atlasManifestKey: "m" };
    await projectRepo.saveWork(gNoManifest);
    await store.put("m", new TextEncoder().encode("{}"));
    await store.put("s", validPngBytes());
    await store.put("p", validPngBytes());
    await expect(getWorkOutputs({ store }, { workId: gNoManifest.id, exportDir: join(allowedDir, "no-allowed") })).rejects.toThrow();

    await putJson(store, STYLE_SAMPLES_KEY, {
      "flat-explainer": { figure: "library/vector/figure/f1.svg", source: "library", at: "2026-12-06T00:00:00.000Z" },
    });
    const styleSamples = await listStylePacksWithSamples(store, "en");
    expect(styleSamples.find((s) => s.id === "flat-explainer")?.sample).toMatchObject({
      characterKey: null,
      backgroundKey: null,
      figureKey: "library/vector/figure/f1.svg",
    });
  });
});

describe("karakter işi eylemleri (F6): kilit, iş başlatma ve 409", () => {
  const setup = async () => {
    const root = mkdtempSync(join(tmpdir(), "ys-char-actions-"));
    const store = new FsAssetStore(root);
    const repo = new ProjectRepo(store);
    const project = await repo.create("Character actions");
    const characters = new CharacterRepository(store);
    const character = await characters.create({ name: "Mina", description: "Blue jacket" });
    const work = await repo.createWork(project.id, "character", { characterId: character.id, slots: [] });
    const candidates = [] as string[];
    for (const n of [1, 2]) {
      candidates.push((await addGalleryItem(store, new Uint8Array([n]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: work.id, stage: "generate" }, characterIds: [character.id], tags: ["identity:main"] })).id);
    }
    const now = new Date().toISOString();
    await characters.saveIdentityCard(character.id, CharacterIdentityCard.parse({ id: "card", characterId: character.id, views: {}, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now }));
    work.input = { ...work.input, mainCandidates: candidates, mainTarget: 2 };
    work.waitingFor = "main";
    await repo.saveWork(work);
    return { store, repo, project, character, work, candidates, characters };
  };

  it("seçimi kilit altında yazar ve işi başlatır; çizim istemeyen eylem iş başlatmaz", async () => {
    const t = await setup();
    const startJob = vi.fn(async (_id: string, label: string, args: string[]) => ({ label, args }));
    const selected = await handleProjectWorkAction({ store: t.store, getJob: () => undefined, startJob }, t.project.id, t.work.id, { action: "select-main", itemId: t.candidates[1] });
    expect(selected.job).toEqual({ label: "job.character", args: ["character", "run", t.project.id, t.work.id] });
    expect((await t.characters.getIdentityCard(t.character.id))!.views.front).toBe(t.candidates[1]);
    expect((await t.repo.getWork(t.project.id, t.work.id))!).toMatchObject({ input: { mainItemId: t.candidates[1] } });
    const added = await handleProjectWorkAction({ store: t.store, getJob: () => undefined, startJob }, t.project.id, t.work.id, { action: "add-slot", label: "kneeling" });
    expect(added).toMatchObject({ slotId: "custom-1" });
    expect(added.job).toBeUndefined();
    const accepted = await handleProjectWorkAction({ store: t.store, getJob: () => undefined, startJob }, t.project.id, t.work.id, { action: "accept-slot", slotId: "front" });
    expect(accepted).not.toHaveProperty("slotId");
    expect(startJob).toHaveBeenCalledTimes(1);
    // Kilitler bırakıldı.
    await (await acquireLockForKey(t.store, "x", `characters/${t.character.id}/job-start.lock`))();
  });

  it("aynı anda gelen ikinci istek ve çalışan iş 409 alır; başlatma hatası 409 olur, eylem kayıtlı kalır", async () => {
    const t = await setup();
    let release!: () => void;
    const startJob = vi.fn(() => new Promise<unknown>((resolve) => { release = () => resolve({ ok: true }); }));
    const deps = { store: t.store, getJob: () => undefined, startJob };
    const first = handleProjectWorkAction(deps, t.project.id, t.work.id, { action: "select-main", itemId: t.candidates[0] });
    await vi.waitFor(() => expect(startJob).toHaveBeenCalled());
    await expect(handleProjectWorkAction(deps, t.project.id, t.work.id, { action: "redraw-main" })).rejects.toMatchObject({ ysHttpStatus: 409 });
    release();
    await first;
    const running = { store: t.store, getJob: () => ({ jobId: "j", episodeId: t.work.id, label: "x", status: "running" as const, startedAt: "t", log: [] }), startJob };
    await expect(handleProjectWorkAction(running, t.project.id, t.work.id, { action: "redraw-main" })).rejects.toMatchObject({ ysHttpStatus: 409 });
    // F15: görünümü kabul etmek yalnız kartı değiştirir; çizim sürerken de olur, iş kaydına dokunmaz ve iş başlatmaz.
    const saved = await t.repo.getWork(t.project.id, t.work.id);
    startJob.mockClear();
    await handleProjectWorkAction(running, t.project.id, t.work.id, { action: "accept-slot", slotId: "front" });
    expect(await t.repo.getWork(t.project.id, t.work.id)).toEqual(saved);
    expect(startJob).not.toHaveBeenCalled();
    // Aynı karakterin başka işi kilitliyse.
    const other = await t.repo.createWork(t.project.id, "character", { characterId: t.character.id });
    const otherLock = await acquireLockForKey(t.store, `${t.project.id}/${other.id}`, `projects/${t.project.id}/works/${other.id}/lock`);
    await expect(handleProjectWorkAction({ store: t.store, getJob: () => undefined, startJob }, t.project.id, t.work.id, { action: "redraw-main" })).rejects.toMatchObject({ ysHttpStatus: 409 });
    await otherLock();
    // Bu işin kilidi tutuluyorsa (iş çalışıyor).
    const ownLock = await acquireLockForKey(t.store, `${t.project.id}/${t.work.id}`, `projects/${t.project.id}/works/${t.work.id}/lock`);
    await expect(handleProjectWorkAction({ store: t.store, getJob: () => undefined, startJob }, t.project.id, t.work.id, { action: "redraw-main" })).rejects.toMatchObject({ ysHttpStatus: 409 });
    await ownLock();
    const failing = vi.fn(async () => { throw new Error("spawn failed"); });
    await expect(handleProjectWorkAction({ store: t.store, getJob: () => undefined, startJob: failing }, t.project.id, t.work.id, { action: "redraw-main", note: "older" })).rejects.toMatchObject({ message: "spawn failed", ysHttpStatus: 409 });
    expect((await t.repo.getWork(t.project.id, t.work.id))!.input).toMatchObject({ mainNote: "older", mainTarget: 4 });
    const odd = vi.fn(async () => { throw "odd"; });
    await expect(handleProjectWorkAction({ store: t.store, getJob: () => undefined, startJob: odd }, t.project.id, t.work.id, { action: "redraw-main" })).rejects.toBe("odd");
  });

  it("bozuk kilit dosyası ve arada silinen iş açık hata verir; bilinmeyen eylem eskisi gibi reddedilir", async () => {
    const t = await setup();
    const startJob = vi.fn(async () => ({}));
    const deps = { store: t.store, getJob: () => undefined, startJob };
    await t.store.put(`characters/${t.character.id}/job-start.lock`, new TextEncoder().encode("{bozuk"));
    await expect(handleProjectWorkAction(deps, t.project.id, t.work.id, { action: "redraw-main" })).rejects.toMatchObject({ text: { key: "err.lock.invalid" } });
    await t.store.delete(`characters/${t.character.id}/job-start.lock`);
    await t.store.put(`projects/${t.project.id}/works/${t.work.id}/lock`, new TextEncoder().encode("{bozuk"));
    await expect(handleProjectWorkAction(deps, t.project.id, t.work.id, { action: "redraw-main" })).rejects.toMatchObject({ text: { key: "err.lock.invalid" } });
    await t.store.delete(`projects/${t.project.id}/works/${t.work.id}/lock`);
    const getWork = vi.spyOn(ProjectRepo.prototype, "getWork");
    getWork.mockImplementationOnce(async () => t.work).mockImplementationOnce(async () => null);
    await expect(handleProjectWorkAction(deps, t.project.id, t.work.id, { action: "redraw-main" })).rejects.toMatchObject({ ysHttpStatus: 404 });
    getWork.mockRestore();
    await expect(handleProjectWorkAction(deps, t.project.id, t.work.id, { action: "rebuild" })).rejects.toMatchObject({ ysHttpStatus: 400 });
    expect(startJob).not.toHaveBeenCalled();
  });

  it("açılışta işin kendi yazdığı alanlar alınmaz", () => {
    const input = validateWorkCreateInput("character", "p", { characterId: "mina", slots: ["right"], mainItemId: "m", mainCandidates: ["a"], mainTarget: 9, redraw: { right: {} }, slotRounds: { right: 3 }, describe: "pending", costApproval: { usd: 1, at: "t" } }, []);
    expect(input).toEqual({ characterId: "mina", slots: ["right"], mainItemId: "m", tier: "economy" });
    expect(() => validateWorkCreateInput("character", "p", { characterId: "mina", slots: ["nose"] }, [])).toThrow();
  });
});


describe("oyun varlığı: seçmeli onay ve tek tek yeniden çizim (F13)", () => {
  async function waiting() {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-game-approve-")));
    const repo = new ProjectRepo(store);
    const project = await repo.create("Oyun");
    const work = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["a", "b"], count: 2, styleDescription: "pixel", maxCostMicroUsd: 100 });
    work.items = [
      { index: 0, idempotencyKey: "a", status: "done", paidImageCostMicroUsd: 0, transparencyKey: "gallery/blobs/a.png", transparencyStatus: "ready" },
      { index: 1, idempotencyKey: "b", status: "failed", paidImageCostMicroUsd: 0 },
    ];
    work.waitingFor = "review";
    await repo.saveWork(work);
    const deps = { store, getJob: () => undefined, startJob: vi.fn(async () => ({})) };
    const act = (indices: unknown) => handleProjectWorkAction(deps, project.id, work.id, { action: "approve-items", indices });
    return { store, repo, project, work, act };
  }

  it("seçilenleri onaylar, kalanları sayfanın dışında bırakır", async () => {
    const { act } = await waiting();
    for (const bad of [undefined, ["0"], [1], [5]]) await expect(act(bad)).rejects.toMatchObject({ text: { key: "err.gameAsset.selection" } });
    await expect(act([])).rejects.toMatchObject({ text: { key: "err.gameAsset.noneSelected" } });
    const { work } = await act([0]);
    expect(work.items!.map((item) => item.excluded ?? false)).toEqual([false, true]);
    expect(work.approved.review).toBeTruthy();
    expect(work.waitingFor).toBeUndefined();
    await expect(act([0])).rejects.toMatchObject({ text: { key: "err.gameAsset.notWaiting" } });
  });

  it("toptan onay dışarıda bırakma işaretlerini siler; öğesiz iş de onaylanır", async () => {
    const { repo, project, work, store } = await waiting();
    const approve = () => handleProjectWorkAction({ store, getJob: () => undefined, startJob: vi.fn(async () => ({})) }, project.id, work.id, { gate: "review", approve: "review" });
    const saved = (await repo.getWork(project.id, work.id))!;
    saved.items![0]!.excluded = true;
    await repo.saveWork(saved);
    await approve();
    expect((await repo.getWork(project.id, work.id))!.items!.some((item) => item.excluded)).toBe(false);
    const empty = (await repo.getWork(project.id, work.id))!;
    delete empty.items;
    delete empty.approved.review;
    empty.waitingFor = "review";
    await repo.saveWork(empty);
    // Öğesiz işte de görülen liste karşılaştırılır.
    await expect(handleProjectWorkAction({ store, getJob: () => undefined, startJob: vi.fn(async () => ({})) }, project.id, work.id, { approve: "review", seen: "eski" })).rejects.toMatchObject({ ysHttpStatus: 409 });
    await approve();
    expect((await repo.getWork(project.id, work.id))!.approved.review).toBeTruthy();
  });

  it("görülmeyen yeni çizim onaylanmaz: eskimiş ekranın onayı 409 döner ve hiçbir şey yazılmaz (P3)", async () => {
    const { repo, project, work, store } = await waiting();
    const deps = { store, getJob: () => undefined, startJob: vi.fn(async () => ({})) };
    const seen = gameReviewSeen(work.items!);
    // Başka sekme 0 numarayı yeniden çizdirdi: aynı sıra, yeni görsel.
    const redrawn = (await repo.getWork(project.id, work.id))!;
    redrawn.items![0]!.transparencyKey = "gallery/blobs/new.png";
    await repo.saveWork(redrawn);
    for (const body of [{ action: "approve-items", indices: [0] }, { approve: "review" }]) {
      await expect(handleProjectWorkAction(deps, project.id, work.id, { ...body, seen })).rejects.toMatchObject({ ysHttpStatus: 409, text: { key: "err.gameAsset.reviewChanged" } });
    }
    expect(await repo.getWork(project.id, work.id)).toEqual(redrawn);
    const current = gameReviewSeen(redrawn.items!);
    await handleProjectWorkAction(deps, project.id, work.id, { action: "approve-items", indices: [0], seen: current });
    expect((await repo.getWork(project.id, work.id))!.approved.review).toBeTruthy();
    // Toptan onay da güncel listeyle geçer.
    const again = await waiting();
    await handleProjectWorkAction({ ...deps, store: again.store }, again.project.id, again.work.id, { approve: "review", seen: gameReviewSeen(again.work.items!) });
    expect((await again.repo.getWork(again.project.id, again.work.id))!.approved.review).toBeTruthy();
  });

  it("seçmeli onay: çalışan iş, arada silinen iş ve öğesiz kayıt reddedilir", async () => {
    const { repo, project, work, store, act } = await waiting();
    const running = { store, getJob: () => ({ jobId: "j", episodeId: work.id, label: "x", status: "running" as const, startedAt: "t", log: [] }), startJob: vi.fn(async () => ({})) };
    await expect(handleProjectWorkAction(running, project.id, work.id, { action: "approve-items", indices: [0] })).rejects.toMatchObject({ ysHttpStatus: 409 });
    const stored = (await repo.getWork(project.id, work.id))!;
    const getWork = vi.spyOn(ProjectRepo.prototype, "getWork");
    getWork.mockImplementationOnce(async () => stored).mockImplementationOnce(async () => null);
    await expect(act([0])).rejects.toMatchObject({ ysHttpStatus: 404 });
    getWork.mockRestore();
    delete stored.items;
    await repo.saveWork(stored);
    await expect(act([0])).rejects.toMatchObject({ text: { key: "err.gameAsset.selection" } });
  });

  it("yeniden çizim için açılan iş arada okunamazsa eldeki kayıtla sürdürülür", async () => {
    const { repo, project, work, store } = await waiting();
    const startJob = vi.fn(async () => ({}));
    const real = ProjectRepo.prototype.getWork;
    let reopened = false;
    const getWork = vi.spyOn(ProjectRepo.prototype, "getWork").mockImplementation(async function (this: ProjectRepo, projectId, workId) {
      const found = await real.call(this, projectId, workId);
      // Yeniden açma kaydedildikten sonraki ilk okuma boş döner.
      if (found && !found.waitingFor && !reopened) {
        reopened = true;
        return null;
      }
      return found;
    });
    const result = await createOrResumeProjectWork({ store, providers: [], startJob }, project.id, { workId: work.id, retryItems: [1] });
    getWork.mockRestore();
    expect(reopened).toBe(true);
    expect(result.work.id).toBe(work.id);
    expect(startJob).toHaveBeenCalledOnce();
    expect((await repo.getWork(project.id, work.id))!.items![1]!.redraw).toBe(true);
  });

  it("incelemede yeniden çizilecek öğeyi işi açarak sıraya koyar", async () => {
    const { store, repo, project, work } = await waiting();
    expect(await reopenGameAssetItems(store, project.id, work.id, [])).toBe(false);
    expect(await reopenGameAssetItems(store, project.id, work.id, [1])).toBe(true);
    const saved = (await repo.getWork(project.id, work.id))!;
    expect(saved.items!.map((item) => [item.status, item.redraw ?? false])).toEqual([["done", false], ["pending", true]]);
    expect(saved.waitingFor).toBeUndefined();
    expect(await reopenGameAssetItems(store, project.id, work.id, [1])).toBe(false);
  });
});

describe("3B model onayı yalnız görülen GLB'ye yazılır", () => {
  /** Geçerli GLB başlığı; son bayt iki çıktıyı ayırır. */
  const glb = (mark: number) => {
    const bytes = new Uint8Array(16);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, 16, true);
    bytes[15] = mark;
    return bytes;
  };
  const output = (fileKey: string) => ({ fileKey, mimeType: "model/gltf-binary", bytes: 16, partsCount: 1, groups: [] });

  let rootDir: string;
  let store: FsAssetStore;
  let repo: ProjectRepo;

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), "ys-model-approve-"));
    store = new FsAssetStore(join(rootDir, "assets"));
    repo = new ProjectRepo(store);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(rootDir, { recursive: true, force: true });
  });

  async function waiting() {
    const project = await repo.create("3B onay");
    const work = await repo.createWork(project.id, "model3d", { prompt: "Lamp" });
    await store.put("models/a.glb", glb(1));
    await store.put("models/b.glb", glb(2));
    work.input.model3dOutput = output("models/a.glb");
    work.done = { plan: "t", build: "t" };
    work.waitingFor = "preview";
    await repo.saveWork(work);
    const deps = { store, getJob: () => undefined, startJob: vi.fn(async () => ({})) };
    const load = async () => (await repo.getWork(project.id, work.id))!;
    const act = (body: Record<string, unknown>) => handleProjectWorkAction(deps, project.id, work.id, body);
    return { project, work, load, act };
  }

  it("onay sürerken yeniden üretim araya giremez; eski nesne yeni kaydın üstüne yazılmaz", async () => {
    const t = await waiting();
    const get = store.get.bind(store);
    let raced: Promise<unknown> | undefined;
    vi.spyOn(store, "get").mockImplementation(async (key) => {
      if (key === "models/a.glb" && !raced) {
        raced = t.act({ action: "rebuild" }).then(() => "rebuilt", (e: unknown) => e);
        await raced;
      }
      return get(key);
    });
    await t.act({ action: "approve", fileKey: "models/a.glb" });
    expect(await raced).toMatchObject({ ysHttpStatus: 409 });
    expect(await t.load()).toMatchObject({ approved: { preview: expect.any(String) }, done: { build: "t", review: expect.any(String) }, stats: { review: 1 } });
  });

  it("ekranda görülen model değiştiyse 409 döner ve hiçbir şey yazılmaz", async () => {
    const t = await waiting();
    const changed = await t.load();
    changed.input.model3dOutput = output("models/b.glb");
    await repo.saveWork(changed);
    const before = await t.load();
    await expect(t.act({ action: "approve", fileKey: "models/a.glb" })).rejects.toMatchObject({ text: msg("err.model3d.changed"), ysHttpStatus: 409 });
    expect(await t.load()).toEqual(before);
    await t.act({ action: "approve", fileKey: "models/b.glb" });
    expect((await t.load()).done.review).toBeDefined();
  });

  it("anahtar göndermeyen istemci güncel modeli onaylar; ikinci onay ilk onay anını korur", async () => {
    const t = await waiting();
    const first = await t.act({ action: "approve" });
    expect(first).toMatchObject({ job: null, work: { done: { review: expect.any(String) } } });
    expect((await t.load()).waitingFor).toBeUndefined();
    const at = (await t.load()).approved.preview;
    await t.act({ action: "approve" });
    expect((await t.load()).approved.preview).toBe(at);
  });
});
