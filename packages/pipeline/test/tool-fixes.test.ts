// Araç incelemesinde bulunan hataların testleri (fotoğraf, tahmin, oyun varlığı, 3D). Sağlayıcıya çağrı yapılmaz.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CharacterIdentityCard, exhaustedPhotoIndices, gameAssetIdempotencyKey, PhotoWorkInput, photoDrawLimit, withExtraPhotoDraw } from "@ys/core";
import { CostApprovalRequiredError, hashRequest, type MediaGateway } from "@ys/media-gateway";
import { FsAssetStore } from "@ys/storage";
import { CharacterRepository } from "../src/characters.ts";
import { runGameAssetItems, reopenGameAssetItems } from "../src/game-asset.ts";
import { GameAssetWorkModule } from "../src/game-asset-work.ts";
import { acquireLockForKey } from "../src/lock.ts";
import { Model3dWorkModule } from "../src/model3d.ts";
import { PhotoWorkModule } from "../src/photo.ts";
import { characterViewCounts, estimateProduction } from "../src/service.ts";
import { createOrResumeProjectWork, handleProjectWorkAction } from "../src/service-studio.ts";
import { addGalleryItem, listGallery, ProjectRepo, runWork, type WorkState } from "../src/works.ts";

const gate = vi.hoisted(() => ({ score: 8 }));
const recipe = vi.hoisted(() => ({ color: "#8b5a2b" }));
vi.mock("@ys/agents", () => ({
  improvePhotoPrompt: vi.fn(),
  assetGuess: vi.fn(async () => ({ data: { guess: "Mina", confidence: 9 }, name: "asset-guess", model: "fake", costUsd: 0, durationMs: 1 })),
  assetGate: vi.fn(async () => ({ data: { recognizable: gate.score, fidelity: 8, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 })),
  designModel3d: vi.fn(async () => ({
    title: "Box", summary: "A box.",
    parts: [{ name: "base", kind: "box", position: { x: 0, y: 0.25, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 0.5, z: 1 }, color: recipe.color, roughness: 0.5, metalness: 0 }],
  })),
}));

beforeEach(() => {
  gate.score = 8;
  recipe.color = "#8b5a2b";
});

const newStore = () => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-tool-fix-")));

async function newWork(store: FsAssetStore, kind: "photo" | "game-asset" | "model3d", input: Record<string, unknown>) {
  const repo = new ProjectRepo(store);
  const project = await repo.create("Araç");
  const work = await repo.createWork(project.id, kind, { ...(kind === "game-asset" ? { projectId: project.id } : {}), ...input });
  return { repo, project, work };
}

function imageGateway(store: FsAssetStore, cost = 0) {
  let n = 0;
  const generate = vi.fn(async () => {
    const key = `assets/fake/${++n}.png`;
    await store.put(key, new Uint8Array([n]));
    return { providerId: "fake:image", requestHash: `h${n}`, costMicros: cost * n, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
  });
  return { generate } as unknown as Pick<MediaGateway, "generate"> & { generate: typeof generate };
}

async function character(store: FsAssetStore, projectId: string) {
  const characters = new CharacterRepository(store);
  const made = await characters.create({ name: "Mina", description: "Short dark hair", distinctive: [] });
  const ids: string[] = [];
  for (let i = 0; i < 3; i++) {
    ids.push((await addGalleryItem(store, new Uint8Array([200 + i]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId, workId: "src", stage: "generate" }, characterIds: [made.id], tags: [] })).id);
  }
  const now = new Date().toISOString();
  await characters.saveIdentityCard(made.id, CharacterIdentityCard.parse({
    id: "card", characterId: made.id, views: { front: ids[0], side: ids[1], back: ids[2] }, expressions: Array.from({ length: 4 }, (_, i) => ({ id: `e${i}`, label: `e${i}`, itemId: ids[0]! })), poses: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, label: `p${i}`, itemId: ids[0]! })), status: "ready", createdAt: now, updatedAt: now,
  }));
  return made;
}

async function deps(store: FsAssetStore, over: Partial<Parameters<typeof createOrResumeProjectWork>[0]> = {}) {
  return { store, providers: [], startJob: vi.fn(async () => ({})), ...over } as Parameters<typeof createOrResumeProjectWork>[0];
}

describe("1: geri çevrilen devam isteği iz bırakmaz", () => {
  const input = () => PhotoWorkInput.parse({ prompt: "Uçurtma", budgetUsd: 1 }) as Record<string, unknown>;
  const running = { getJob: () => ({ jobId: "j", episodeId: "w", label: "x", status: "running" as const, startedAt: "t", log: [] }), isBusy: async () => true };

  it("çalışan iş reddedilince kayıtlı bütçe değişmez", async () => {
    const store = newStore();
    const { repo, project, work } = await newWork(store, "photo", input());
    await expect(createOrResumeProjectWork(await deps(store, running), project.id, { workId: work.id, budgetUsd: 5 })).rejects.toMatchObject({ ysHttpStatus: 409 });
    expect((await repo.getWork(project.id, work.id))!.input.budgetUsd).toBe(1);
  });

  it("iş başlatılamazsa yazılanlar geri alınır; arada kayıt değiştiyse dokunulmaz", async () => {
    const store = newStore();
    const { repo, project, work } = await newWork(store, "photo", input());
    const fail = vi.fn(async () => { throw new Error("spawn"); });
    await expect(createOrResumeProjectWork(await deps(store, { startJob: fail }), project.id, { workId: work.id, budgetUsd: 5 })).rejects.toThrow("spawn");
    expect((await repo.getWork(project.id, work.id))!.input.budgetUsd).toBe(1);

    const touch = vi.fn(async () => {
      const current = (await repo.getWork(project.id, work.id))!;
      current.input.note = "başka yazar";
      await repo.saveWork(current);
      throw new Error("spawn");
    });
    await expect(createOrResumeProjectWork(await deps(store, { startJob: touch }), project.id, { workId: work.id, budgetUsd: 5 })).rejects.toThrow("spawn");
    expect((await repo.getWork(project.id, work.id))!.input).toMatchObject({ budgetUsd: 5, note: "başka yazar" });
  });

  it("karakter işinin belirsiz çizim işareti yalnız iş başlarsa silinir", async () => {
    const store = newStore();
    const repo = new ProjectRepo(store);
    const project = await repo.create("Araç");
    const made = await character(store, project.id);
    const unknownDraws = { right: { jobId: "job-7", at: "2026-12-24T00:00:00.000Z" } };
    const work = await repo.createWork(project.id, "character", { characterId: made.id, slots: [], budgetUsd: 2, unknownDraws });
    const marks = async () => (await repo.getWork(project.id, work.id))!.input.unknownDraws;
    const fail = vi.fn(async () => { throw new Error("spawn"); });

    await expect(createOrResumeProjectWork(await deps(store, { startJob: fail }), project.id, { workId: work.id })).rejects.toThrow("spawn");
    expect(await marks()).toEqual(unknownDraws);
    await createOrResumeProjectWork(await deps(store), project.id, { workId: work.id }, { startRun: false });
    expect(await marks()).toEqual(unknownDraws);
    await createOrResumeProjectWork(await deps(store), project.id, { workId: work.id });
    expect(await marks()).toBeUndefined();
  });

  it("kabul edilen istek başlatmadan da yazar; kilitli ya da silinmiş iş yazılmaz", async () => {
    const store = newStore();
    const { repo, project, work } = await newWork(store, "photo", input());
    await createOrResumeProjectWork(await deps(store), project.id, { workId: work.id, budgetUsd: 3 }, { startRun: false });
    expect((await repo.getWork(project.id, work.id))!.input.budgetUsd).toBe(3);

    const release = await acquireLockForKey(store, `${project.id}/${work.id}`, `projects/${project.id}/works/${work.id}/lock`);
    await expect(createOrResumeProjectWork(await deps(store), project.id, { workId: work.id, budgetUsd: 4 })).rejects.toMatchObject({ ysHttpStatus: 409 });
    await release();
    expect((await repo.getWork(project.id, work.id))!.input.budgetUsd).toBe(3);

    const stored = (await repo.getWork(project.id, work.id))!;
    const spy = vi.spyOn(ProjectRepo.prototype, "getWork");
    spy.mockImplementationOnce(async () => stored).mockImplementationOnce(async () => null);
    await expect(createOrResumeProjectWork(await deps(store), project.id, { workId: work.id, budgetUsd: 4 }, { startRun: false })).rejects.toMatchObject({ ysHttpStatus: 404 });
    spy.mockRestore();
  });
});

describe("yazma ve okuma kenarları", () => {
  it("kilitli 3D işi yeniden kurulmaz; kilidi tutan başlatma hatası kaydı geri almaz", async () => {
    const store = newStore();
    const { repo, project, work } = await newWork(store, "model3d", { prompt: "Kutu" });
    const lock = () => acquireLockForKey(store, `${project.id}/${work.id}`, `projects/${project.id}/works/${work.id}/lock`);
    const action = (startJob: () => Promise<unknown>) => handleProjectWorkAction({ store, getJob: () => undefined, startJob }, project.id, work.id, { action: "rebuild" });
    work.input.model3dOutput = { fileKey: "k.glb" };
    await repo.saveWork(work);
    let release = await lock();
    await expect(action(async () => ({}))).rejects.toMatchObject({ ysHttpStatus: 409 });
    await release();
    await expect(action(async () => { release = await lock(); throw new Error("spawn"); })).rejects.toThrow("spawn");
    await release();
    expect((await repo.getWork(project.id, work.id))!.input.model3dOutput).toBeUndefined();
  });

  it("okunamayan kart yön sayısını bozmaz", async () => {
    const spy = vi.spyOn(CharacterRepository.prototype, "getIdentityCard").mockRejectedValueOnce(new Error("bozuk"));
    await expect(characterViewCounts(newStore(), { kind: "game-asset", characterId: "mina" } as never)).resolves.toEqual({});
    spy.mockRestore();
  });

  it("galeriye yazılmış ama işe bağlanmamış fotoğraf kaydı yeniden eklenmez", async () => {
    const store = newStore();
    const { repo, project, work } = await newWork(store, "photo", PhotoWorkInput.parse({ prompt: "a", budgetUsd: 1 }) as Record<string, unknown>);
    const module = PhotoWorkModule({ store, gateway: imageGateway(store) });
    await runWork(store, work, module);
    const saved = (await repo.getWork(project.id, work.id))!;
    delete (saved.input.photoOutputs as { galleryItemId?: string }[])[0]!.galleryItemId;
    await repo.saveWork(saved);
    await runWork(store, saved, module, { from: "generate" });
    expect(await listGallery(store, { kind: "photo", projectId: project.id })).toHaveLength(1);
    expect((saved.input.photoOutputs as { galleryItemId?: string }[])[0]!.galleryItemId).toBeTruthy();
  });

  it("tutarı bilinmeyen çizim ve eski öğe kaydı galeride $0 görünmez", async () => {
    for (const legacy of [true, false]) {
      const store = newStore();
      const { project, work } = await newWork(store, "game-asset", { assetType: "icon", names: ["a"], count: 1, styleDescription: "pixel", maxCostMicroUsd: 1000 });
      const generate = vi.fn(async () => ({ files: [{ key: "x.png", uri: "x.png", mimeType: "image/png" }], requestHash: "h", providerId: "fake", costMicros: 0, priceKnown: false as const, cacheHit: false }));
      const module = GameAssetWorkModule({ store, gateway: { generate } });
      await module.stages.brief!(work, {});
      await module.stages.prompt!(work, {});
      // Çıktı dosyası henüz yok: öğe biter, galeri kaydı yazılamaz.
      await expect(module.stages.generate!(work, {})).rejects.toThrow("depoda bulunamadı");
      await store.put("x.png", new Uint8Array([1]));
      // Eski sürümün kaydında son çizim alanları yoktur.
      if (legacy) { delete work.items![0]!.drawCostMicroUsd; delete work.items![0]!.drawPriceUnknown; }
      await module.stages.generate!(work, {});
      expect((await listGallery(store, { kind: "game-asset", projectId: project.id }))[0]).toMatchObject({ priceKnown: false });
    }
  });
});

describe("2: stil referanslı toplu fotoğraf", () => {
  it("sürdürme bitmiş kareyi yeniden çizmez; eski çift kayıtlar tek sayılır", async () => {
    const store = newStore();
    const { repo, project, work } = await newWork(store, "photo", PhotoWorkInput.parse({ mode: "batch", prompt: "", batchPrompts: ["a", "b"], budgetUsd: 1 }) as Record<string, unknown>);
    const ref = await addGalleryItem(store, new Uint8Array([99]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: "y", stage: "upload" }, characterIds: [], tags: [] });
    work.input.referenceItemIds = [ref.id];
    await repo.saveWork(work);
    const gateway = imageGateway(store);
    const module = PhotoWorkModule({ store, gateway });
    await runWork(store, work, module);
    await runWork(store, work, module, { from: "generate" });
    expect(gateway.generate).toHaveBeenCalledTimes(2);
    expect((await listGallery(store, { kind: "photo", projectId: project.id })).filter((item) => item.source.workId === work.id)).toHaveLength(2);

    const saved = (await repo.getWork(project.id, work.id))!;
    const outputs = saved.input.photoOutputs as object[];
    saved.input.photoOutputs = [...outputs, outputs[0]];
    await repo.saveWork(saved);
    await runWork(store, saved, module, { from: "generate" });
    expect(saved.input.photoOutputs).toHaveLength(2);
    expect(gateway.generate).toHaveBeenCalledTimes(2);
  });
});

describe("6: üç reddedilen çizimden sonra yeni deneme", () => {
  async function exhausted() {
    const store = newStore();
    const repo = new ProjectRepo(store);
    const project = await repo.create("Foto");
    const mina = await character(store, project.id);
    const work = await repo.createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina", characterId: mina.id, budgetUsd: 1 }) as Record<string, unknown>);
    const gateway = imageGateway(store);
    const module = PhotoWorkModule({ store, gateway });
    gate.score = 3;
    await expect(runWork(store, work, module)).rejects.toThrow("kalite kapısını geçemedi");
    return { store, repo, project, gateway, module, work: (await repo.getWork(project.id, work.id))! };
  }

  it("olağan sürdürme sayacı korur, açık seçim bir çizim daha ekler", async () => {
    const { store, repo, project, gateway, module, work } = await exhausted();
    expect(gateway.generate).toHaveBeenCalledTimes(3);
    expect(exhaustedPhotoIndices(work.input)).toEqual([0]);
    await expect(runWork(store, work, module)).rejects.toThrow("kalite kapısını geçemedi");
    expect(gateway.generate).toHaveBeenCalledTimes(3);

    await createOrResumeProjectWork(await deps(store), project.id, { workId: work.id, newAttempt: true }, { startRun: false });
    const next = (await repo.getWork(project.id, work.id))!;
    expect(photoDrawLimit(next.input, 0)).toBe(4);
    gate.score = 8;
    await runWork(store, next, module);
    expect(gateway.generate).toHaveBeenCalledTimes(4);
    const output = (next.input.photoOutputs as { galleryItemId: string; fileKey: string }[])[0]!;
    const item = (await listGallery(store, { kind: "photo", projectId: project.id })).find((entry) => entry.id === output.galleryItemId)!;
    expect(item.tags).toContain("quality:passed");
  });

  it("hakkı dolmamış işte, yeni işte ve başka türde yeni deneme reddedilir", async () => {
    const store = newStore();
    const { project, work } = await newWork(store, "photo", PhotoWorkInput.parse({ prompt: "a", budgetUsd: 1 }) as Record<string, unknown>);
    const refused = { text: { key: "err.photo.noNewAttempt" } };
    await expect(createOrResumeProjectWork(await deps(store), project.id, { workId: work.id, newAttempt: true })).rejects.toMatchObject(refused);
    await expect(createOrResumeProjectWork(await deps(store), project.id, { kind: "photo", input: { prompt: "a", budgetUsd: 1 }, newAttempt: true })).rejects.toMatchObject(refused);
  });

  it("hak hesabı eski kayıtlarda da çalışır", () => {
    expect(exhaustedPhotoIndices({})).toEqual([]);
    const input = { photoOutputs: [{ index: 0, passed: false, attempts: 3 }, { index: 1, passed: false }, { index: 2, passed: true, draws: 3 }] };
    expect(exhaustedPhotoIndices(input)).toEqual([0]);
    const once = withExtraPhotoDraw(input);
    expect(exhaustedPhotoIndices(once)).toEqual([]);
    once.photoOutputs = [{ index: 0, passed: false, draws: 4 }];
    expect(photoDrawLimit(withExtraPhotoDraw(once), 0)).toBe(5);
  });
});

describe("4 ve 5: tahmin, gerçekten giden referansları sayar", () => {
  const adapter = (id: string, capabilities: string[], maxRefs: number | undefined, usdPrice = 0.02) => ({
    id, local: false, capabilities, limits: maxRefs === undefined ? {} : { maxRefs }, qualityPrior: 0.8, price: { unit: "per_output", usd: usdPrice }, generate: async () => { throw new Error("yok"); },
  });
  const estimate = (body: object, providers: unknown[], characterViews: Record<string, number> = {}) =>
    estimateProduction(body as never, { providers: providers as never, latency: {}, models: {}, characterViews }) as unknown as Record<string, unknown>;
  const one = adapter("tek", ["i2i_multiref"], 1);

  it("tek karakterli fotoğraf ve oyun varlığı bütün yönleri gönderir; model almıyorsa önceden söylenir", () => {
    for (const kind of ["photo", "game-asset"]) {
      expect(estimate({ kind, characterIds: ["m"], providerId: "tek" }, [one], { m: 3 })).toMatchObject({ totalUsd: null, providerId: null, tooManyRefs: { needed: 3, max: 1 } });
      expect(estimate({ kind, characterIds: ["m"] }, [one], { m: 3 })).toMatchObject({ tooManyRefs: { needed: 3 } });
      expect(estimate({ kind, characterIds: ["m"] }, [one])).toMatchObject({ providerId: "tek" });
    }
    expect(estimate({ kind: "photo", characterIds: ["m"], referenceItemIds: ["r"] }, [one], { m: 3 })).toMatchObject({ tooManyRefs: { needed: 2 } });
  });

  it("kartın yön sayısı depodan okunur", async () => {
    const store = newStore();
    const mina = await character(store, "p");
    await expect(characterViewCounts(store, { kind: "photo", characterIds: [mina.id], characterId: "yok" } as never)).resolves.toEqual({ [mina.id]: 3 });
    await expect(characterViewCounts(store, { kind: "character", characterId: mina.id } as never)).resolves.toEqual({});
  });

  it("fotoğrafsız karakterin iki adayı yazıdan resme, kalanı referanslı fiyatlanır", () => {
    const text = adapter("yazidan", ["t2i"], undefined, 0.01);
    const refs = adapter("referansli", ["i2i_multiref"], 3, 0.1);
    expect(estimate({ kind: "character", slots: ["right"] }, [text, refs])).toMatchObject({ count: 3, unitUsd: null, totalUsd: 0.12 });
    // Adayların servisi yoksa tutar yazılmaz.
    expect(estimate({ kind: "character", slots: ["right"] }, [refs])).toMatchObject({ providerId: null, totalUsd: null });
    // Bilinmeyen fiyatlı kısım toplamdan düşülür, $0 sayılmaz.
    const unknown = { ...adapter("bilinmeyen", ["t2i"], undefined), price: { unit: "unknown" } };
    expect(estimate({ kind: "character", slots: ["right"] }, [unknown, refs])).toMatchObject({ totalUsd: 0.1, priceKnown: false });
  });
});

describe("7 ve 8: oyun varlığı", () => {
  const input = { assetType: "icon", names: ["a", "b"], count: 2, styleDescription: "pixel", maxCostMicroUsd: 1000 };
  const requests = ["one", "two"].map((prompt) => ({ capability: "t2i" as const, quality: "standard" as const, prompt }));

  it("yeniden çizilen öğenin galeri tutarı yalnız yeni çizimdir", async () => {
    const store = newStore();
    const { repo, project, work } = await newWork(store, "game-asset", { ...input, names: ["a"], count: 1 });
    const gateway = imageGateway(store, 10);
    const module = GameAssetWorkModule({ store, gateway });
    await module.stages.brief!(work, {});
    await module.stages.prompt!(work, {});
    await module.stages.generate!(work, {});
    work.waitingFor = "review";
    await repo.saveWork(work);
    await reopenGameAssetItems(store, project.id, work.id, [0]);
    const reopened = (await repo.getWork(project.id, work.id))!;
    await module.stages.generate!(reopened, {});
    expect(reopened.items![0]!.paidImageCostMicroUsd).toBe(30);
    const costs = (await listGallery(store, { kind: "game-asset", projectId: project.id })).map((item) => item.costMicros).sort();
    expect(costs).toEqual([10, 20]);
  });

  const unknownItems = (work: WorkState) => requests.map((request, index) => ({ index, idempotencyKey: gameAssetIdempotencyKey(work.id, index, hashRequest(request)), status: "unknown" as const, paidImageCostMicroUsd: 0 }));

  it("onaya takılan açık seçim onaydan sonra sürer, öteki belirsiz öğe gönderilmez", async () => {
    const store = newStore();
    const { repo, project, work } = await newWork(store, "game-asset", input);
    work.items = unknownItems(work);
    await repo.saveWork(work);
    const generate = vi.fn()
      .mockRejectedValueOnce(new CostApprovalRequiredError("fake:image", "t2i", 1, 0))
      .mockResolvedValue({ files: [{ key: "blob" }], costMicros: 10 });
    const gateway = { generate };
    await expect(runGameAssetItems(work, { store, gateway, requests, retryItems: [1] })).rejects.toBeInstanceOf(CostApprovalRequiredError);
    const waiting = (await repo.getWork(project.id, work.id))!;
    // Seçilen çizilir; öteki belirsiz öğe gönderilmediği için iş tamamlanmış sayılmaz.
    await expect(runGameAssetItems(waiting, { store, gateway, requests })).rejects.toThrow("tamamlanmadı");
    expect(generate).toHaveBeenCalledTimes(2);
    expect(waiting.items!.map((item) => item.status)).toEqual(["unknown", "done"]);
    expect(generate.mock.calls[1]![0]).toMatchObject({ prompt: "two" });
  });

  it("başka bir duruşta seçim düşer", async () => {
    const store = newStore();
    const { repo, work, project } = await newWork(store, "game-asset", input);
    work.items = unknownItems(work);
    await repo.saveWork(work);
    const gateway = { generate: vi.fn(async () => { throw new Error("lost"); }) };
    await expect(runGameAssetItems(work, { store, gateway, requests, retryItems: [0, 1] })).rejects.toThrow("lost");
    expect((await repo.getWork(project.id, work.id))!.items!.some((item) => item.retry)).toBe(false);
  });
});

describe("9 ve 10: 3D yeniden kurma", () => {
  async function built() {
    const store = newStore();
    const { repo, project, work } = await newWork(store, "model3d", { prompt: "Kutu" });
    await runWork(store, work, Model3dWorkModule({ store }));
    const action = (name: string, startJob: (id: string) => Promise<unknown> = async () => ({})) =>
      handleProjectWorkAction({ store, getJob: () => undefined, startJob }, project.id, work.id, { action: name });
    return { store, repo, project, work, action };
  }

  it("yeni tarif galeride ayrı kayıt olur, eskisi durur", async () => {
    const { store, repo, project, work, action } = await built();
    await action("rebuild");
    recipe.color = "#112233";
    const next = (await repo.getWork(project.id, work.id))!;
    await runWork(store, next, Model3dWorkModule({ store }));
    const items = await listGallery(store, { kind: "model3d", sourceProjectId: project.id });
    expect(items).toHaveLength(2);
    const output = next.input.model3dOutput as { fileKey: string; galleryItemId: string };
    expect(items.find((item) => item.id === output.galleryItemId)!.key).toBe(output.fileKey);
  });

  it("yeniden kurma başlatılamazsa onay ve çıktı kalır", async () => {
    const { repo, project, work, action } = await built();
    await action("approve");
    const before = (await repo.getWork(project.id, work.id))!;
    await expect(action("rebuild", async () => { throw new Error("spawn"); })).rejects.toThrow("spawn");
    const after = (await repo.getWork(project.id, work.id))!;
    expect(after.approved.preview).toBe(before.approved.preview);
    expect(after.input.model3dOutput).toEqual(before.input.model3dOutput);
    expect(after.done).toEqual(before.done);
  });
});
