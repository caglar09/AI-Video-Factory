import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { isDrawnCharacter, stylePackOf } from "@ys/core";
import type { MediaGateway } from "@ys/media-gateway";
import { FsAssetStore } from "@ys/storage";
import { applyCharacterWorkAction, CharacterWorkModule } from "../src/character-work.ts";
import { CharacterRepository, identityCardKey } from "../src/characters.ts";
import { acceptDrawing } from "../src/drawings.ts";
import { acquireLockForKey } from "../src/lock.ts";
import { removePhotoLook } from "../src/photo-look.ts";
import { createOrResumeProjectWork } from "../src/service-studio.ts";
import { addGalleryItem, listGallery, ProjectRepo, runWork, type WorkState } from "../src/works.ts";

vi.mock("@ys/agents", () => ({
  AgentError: class extends Error {},
  assetGuess: vi.fn(async () => ({ data: { guess: "Mina", confidence: 9 }, name: "asset-guess", model: "fake", costUsd: 0, durationMs: 1 })),
  assetGate: vi.fn(async () => ({ data: { recognizable: 9, fidelity: null, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 })),
  describeFromPhotos: vi.fn(),
}));

const store = () => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-drawn-")));
const hex = "c5".padEnd(32, "0");
const svgKey = `library/vector/character/${hex}.svg`;

/** Reddedilmiş bir banka çizimi ve kullanıcının "Yine de kullan"ı. */
async function acceptedDrawing(s: FsAssetStore, meta: { pack?: string; artStyle?: string } = { pack: "ottoman-miniature", artStyle: "Ottoman miniature painting, flat gouache" }): Promise<string> {
  const rejected = `library/vector/character/${hex}.rejected.svg`;
  const put = (key: string, value: unknown) => s.put(key, new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value)));
  await put(rejected, "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'><rect width='10' height='10'/></svg>");
  await put(`${rejected}.json`, {
    realHeight: 1.7,
    identity: { name: "Evliya", description: "Turban, red kaftan", lineStyle: "outline", episodes: [], ...meta },
    check: { kind: "character", name: "Evliya", guess: "a man", recognizable: 5, limbs: 5, passed: false, defects: ["arms"], attempts: 3, sources: [], refs: [], rejectedKey: rejected },
    draw: { at: "2026-12-24T10:00:00.000Z", notes: [] },
  });
  await acceptDrawing(s, hex);
  return hex;
}

function fakeGateway(s: FsAssetStore) {
  let n = 0;
  const generate = vi.fn(async (_request: { capability: string; prompt: string; refs?: unknown[] }) => {
    const key = `assets/drawn/${n++}.png`;
    await s.put(key, new Uint8Array([n]));
    return { providerId: "fake", costMicros: 0, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
  });
  return { generate, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> };
}

const deps = (s: FsAssetStore) => ({ store: s, providers: [], startJob: async () => undefined });
const start = (s: FsAssetStore, projectId: string, input: Record<string, unknown>) =>
  createOrResumeProjectWork(deps(s), projectId, { kind: "character", input }, { startRun: false });

describe("çizilmiş karakter: fotoğraf görünümü yalnız onayla", () => {
  it("bankaya kabul edilen çizimle onaysız karakter işi açılamaz ve hiçbir iş yazılmaz", async () => {
    const s = store();
    const id = await acceptedDrawing(s);
    const character = await new CharacterRepository(s).get(id);
    expect(isDrawnCharacter(character!)).toBe(true);
    const repo = new ProjectRepo(s);
    const project = await repo.create("P");
    await expect(repo.createWork(project.id, "character", { characterId: id, slots: [] })).rejects.toMatchObject({ ysHttpStatus: 409, text: { key: "err.character.photoLookUnconfirmed" } });
    await expect(start(s, project.id, { characterId: id, slots: [] })).rejects.toMatchObject({ text: { key: "err.character.photoLookUnconfirmed" } });
    expect(await repo.listWorks(project.id)).toEqual([]);
  });

  it("çizim stiliyle onaylanan iş karakterin paketini taşır ve istem çizim stilini ister", async () => {
    const s = store();
    const id = await acceptedDrawing(s);
    const project = await new ProjectRepo(s).create("P");
    const { work } = await start(s, project.id, { characterId: id, slots: [], photoLook: "drawing" });
    expect(work.input).toMatchObject({ photoLook: "drawing", stylePackId: "ottoman-miniature" });
    const { gateway, generate } = fakeGateway(s);
    await runWork(s, work, CharacterWorkModule({ store: s, gateway }));
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[0]![0].prompt).toContain("Art style: Ottoman miniature painting, flat gouache.");
  });

  it("çizimde kayıtlı stil cümlesi yoksa paketinki, o da yoksa çizim olduğunu söyleyen cümle gider", async () => {
    for (const [meta, expected] of [
      [{ pack: "ottoman-miniature", artStyle: "" }, stylePackOf("ottoman-miniature")!.promptPrefix],
      [{ pack: "removed-pack", artStyle: "" }, "hand-drawn illustration, not a photograph"],
    ] as const) {
      const s = store();
      const id = await acceptedDrawing(s, meta);
      const project = await new ProjectRepo(s).create("P");
      const work = await new ProjectRepo(s).createWork(project.id, "character", { characterId: id, slots: [], photoLook: "drawing" });
      const { gateway, generate } = fakeGateway(s);
      await runWork(s, work, CharacterWorkModule({ store: s, gateway }));
      expect(generate.mock.calls[0]![0].prompt).toContain(`Art style: ${expected}`);
    }
  });

  it("gerçekçi seçilirse çizim stili gitmez, istem fotoğraf ister ve iş stil taşımaz", async () => {
    const s = store();
    const id = await acceptedDrawing(s);
    const project = await new ProjectRepo(s).create("P");
    const work = await new ProjectRepo(s).createWork(project.id, "character", { characterId: id, slots: [], photoLook: "realistic", stylePackId: "ottoman-miniature" });
    expect(work.input.stylePackId).toBeUndefined();
    const { gateway, generate } = fakeGateway(s);
    await runWork(s, work, CharacterWorkModule({ store: s, gateway }));
    expect(generate.mock.calls[0]![0].prompt).toContain("Art style: photorealistic photograph.");
    expect(generate.mock.calls[0]![0].prompt).not.toContain("Ottoman");
  });

  it("çağıranın seçtiği stil çizim onayında korunur", async () => {
    const s = store();
    const id = await acceptedDrawing(s, { artStyle: "gouache" });
    const project = await new ProjectRepo(s).create("P");
    const work = await new ProjectRepo(s).createWork(project.id, "character", { characterId: id, slots: [], photoLook: "drawing", stylePackId: "ottoman-miniature" });
    expect(work.input.stylePackId).toBe("ottoman-miniature");
  });

  it("karma (stüdyo kaydı + çizim) ve yalnız fotoğraf karakterleri eskisi gibi: onay istenmez, alan atılır", async () => {
    const s = store();
    await acceptedDrawing(s);
    const characters = new CharacterRepository(s);
    const mixed = await characters.create({ name: "Karma", description: "Blue coat" });
    await characters.linkVector(mixed.id, svgKey);
    const photo = await characters.create({ name: "Foto", description: "Red coat" });
    const project = await new ProjectRepo(s).create("P");
    for (const character of [mixed, photo]) {
      expect(isDrawnCharacter((await characters.get(character.id))!)).toBe(false);
      const { work } = await start(s, project.id, { characterId: character.id, slots: [], photoLook: "realistic", stylePackId: "ottoman-miniature" });
      expect(work.input.photoLook).toBeUndefined();
      expect(work.input.stylePackId).toBe("ottoman-miniature");
    }
  });

  it("okunamayan ya da olmayan karakter kimliğinde iş eskisi gibi açılır (hata aşamada verilir)", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("P");
    const repo = new ProjectRepo(s);
    await expect(repo.createWork(project.id, "character", { characterId: "yok-boyle" })).resolves.toBeDefined();
    await expect(repo.createWork(project.id, "character", { characterId: "../x" })).resolves.toBeDefined();
    await expect(repo.createWork(project.id, "character", {})).resolves.toBeDefined();
  });

  it("onaydan önce açılmış iş yeniden onay istemeden sürer", async () => {
    const s = store();
    const id = await acceptedDrawing(s);
    const project = await new ProjectRepo(s).create("P");
    const repo = new ProjectRepo(s);
    const work = await repo.createWork(project.id, "character", { characterId: id, slots: [], photoLook: "drawing" });
    delete work.input.photoLook;
    delete work.input.stylePackId;
    await repo.saveWork(work);
    const resumed = await createOrResumeProjectWork(deps(s), project.id, { kind: "character", workId: work.id }, { startRun: false });
    expect(resumed.status).toBe(200);
    const { gateway, generate } = fakeGateway(s);
    await runWork(s, resumed.work, CharacterWorkModule({ store: s, gateway }));
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("sonucu bilinmeyen çizim işareti yalnız açık sürdürmede kalkar", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("P");
    const repo = new ProjectRepo(s);
    const character = await new CharacterRepository(s).create({ name: "Ada", description: "d" });
    const work = await repo.createWork(project.id, "character", { characterId: character.id, slots: [] });
    work.input.unknownDraws = { main: { jobId: "job-7", at: "2026-12-24T10:00:00.000Z" } };
    await repo.saveWork(work);
    // Başlatmayan hazırlık işarete dokunmaz; yalnız gerçek "Devam et" kaldırır.
    await createOrResumeProjectWork(deps(s), project.id, { kind: "character", workId: work.id }, { startRun: false });
    expect((await repo.getWork(project.id, work.id))!.input.unknownDraws).toBeTruthy();
    await createOrResumeProjectWork(deps(s), project.id, { kind: "character", workId: work.id });
    expect((await repo.getWork(project.id, work.id))!.input.unknownDraws).toBeUndefined();
  });

  it("eski onaysız iş ekrandaki onayla stil kazanır ve hiçbir şey çizdirmez", async () => {
    const s = store();
    const id = await acceptedDrawing(s);
    const project = await new ProjectRepo(s).create("P");
    const repo = new ProjectRepo(s);
    const legacy = async (): Promise<WorkState> => {
      const work = await repo.createWork(project.id, "character", { characterId: id, slots: [], photoLook: "drawing" });
      delete work.input.photoLook;
      delete work.input.stylePackId;
      work.waitingFor = "views";
      return work;
    };
    const drawn = await applyCharacterWorkAction(s, await legacy(), { action: "confirm-photo-look", look: "drawing" });
    expect(drawn.run).toBe(false);
    expect(drawn.work.waitingFor).toBe("views");
    expect(drawn.work.input).toMatchObject({ photoLook: "drawing", stylePackId: "ottoman-miniature" });
    const real = await applyCharacterWorkAction(s, await legacy(), { action: "confirm-photo-look", look: "realistic" });
    expect(real.work.input).toMatchObject({ photoLook: "realistic" });
    expect(real.work.input.stylePackId).toBeUndefined();
    await expect(applyCharacterWorkAction(s, await legacy(), { action: "confirm-photo-look" })).rejects.toMatchObject({ ysHttpStatus: 400 });
    const mixed = await new CharacterRepository(s).create({ name: "K", description: "d" });
    const other = await repo.createWork(project.id, "character", { characterId: mixed.id, slots: [] });
    await expect(applyCharacterWorkAction(s, other, { action: "confirm-photo-look", look: "drawing" })).rejects.toMatchObject({ ysHttpStatus: 400 });
  });
});

describe("fotoğraf görünümünü kaldır", () => {
  async function withLook() {
    const s = store();
    const id = await acceptedDrawing(s);
    const repo = new ProjectRepo(s);
    const project = await repo.create("P");
    const item = await addGalleryItem(s, new Uint8Array([1]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: "proj-1", workId: "work-1", stage: "generate" }, characterIds: [id], tags: ["identity-card"] });
    const now = "2026-12-22T00:00:00.000Z";
    await new CharacterRepository(s).saveIdentityCard(id, { id: `${id}-identity-card`, characterId: id, views: { front: item.id }, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now, slots: [{ slotId: "front", group: "direction", label: "front", itemId: item.id }] });
    const waiting = await repo.createWork(project.id, "character", { characterId: id, slots: [], photoLook: "drawing" });
    waiting.waitingFor = "views";
    await repo.saveWork(waiting);
    const failed = await repo.createWork(project.id, "character", { characterId: id, slots: [], photoLook: "drawing" });
    Object.assign(failed, { waitingFor: "cost", costRequest: { unpriced: [] }, lastError: { text: { key: "err.work.cancelled" } } });
    await repo.saveWork(failed);
    const finished = await repo.createWork(project.id, "character", { characterId: id, slots: [], photoLook: "drawing" });
    finished.done = { brief: "2026-12-20T00:00:00.000Z", identity: "2026-12-20T00:00:00.000Z", references: "2026-12-20T00:00:00.000Z", generate: "2026-12-20T00:00:00.000Z", review: "2026-12-20T00:00:00.000Z" };
    await repo.saveWork(finished);
    const otherCharacter = await new CharacterRepository(s).create({ name: "K", description: "d" });
    const untouched = await repo.createWork(project.id, "character", { characterId: otherCharacter.id, slots: [] });
    return { s, id, repo, project, item, waiting, failed, finished, untouched };
  }

  it("kartı ayırır, işleri kapatır; çizim, karakter ve galeri resimleri durur", async () => {
    const { s, id, repo, project, item, waiting, failed, finished, untouched } = await withLook();
    await expect(removePhotoLook(s, id)).resolves.toEqual({ closed: 3 });
    const characters = new CharacterRepository(s);
    expect(await s.get(identityCardKey(id))).toBeNull();
    const character = await characters.get(id);
    expect(character).toMatchObject({ source: { type: "bank", key: svgKey }, name: "Evliya" });
    expect(character!.identityCardId).toBeUndefined();
    expect(await s.get(svgKey)).not.toBeNull();
    expect((await listGallery(s)).map((entry) => entry.id)).toContain(item.id);
    for (const closed of [waiting, failed]) {
      const after = (await repo.getWork(project.id, closed.id))!;
      expect(after.waitingFor).toBeUndefined();
      expect(after.costRequest).toBeUndefined();
      expect(after.lastError).toBeUndefined();
      expect(after.done).toHaveProperty("review");
      expect(after.input.detachedAt).toEqual(expect.any(String));
    }
    const done = (await repo.getWork(project.id, finished.id))!;
    expect(done.done.review).toBe("2026-12-20T00:00:00.000Z");
    expect(done.input.detachedAt).toEqual(expect.any(String));
    expect((await repo.getWork(project.id, untouched.id))!.input.detachedAt).toBeUndefined();
    // İkinci kez çağrılınca kapanacak iş kalmaz.
    await expect(removePhotoLook(s, id)).resolves.toEqual({ closed: 0 });
  });

  it("başlatma kilidinde beklenmeyen hata olduğu gibi yükselir; kilidi bırakamamak sonucu bozmaz", async () => {
    const { s, id } = await withLook();
    const swap = s.compareAndSwap.bind(s);
    const spy = vi.spyOn(s, "compareAndSwap").mockRejectedValueOnce(new Error("disk"));
    await expect(removePhotoLook(s, id)).rejects.toThrow("disk");
    expect(await s.get(identityCardKey(id))).not.toBeNull();
    let taken = false;
    spy.mockImplementation(async (...args) => {
      if (!args[0].endsWith("job-start.lock")) return swap(...args);
      if (taken) throw new Error("disk");
      taken = true;
      return swap(...args);
    });
    await expect(removePhotoLook(s, id)).resolves.toEqual({ closed: 3 });
  });

  it("kapanan iş eylemle ya da yeniden çalıştırmayla kartı geri yazmaz", async () => {
    const { s, id, repo, project, waiting } = await withLook();
    await removePhotoLook(s, id);
    const closed = (await repo.getWork(project.id, waiting.id))!;
    await expect(applyCharacterWorkAction(s, closed, { action: "redraw-main" })).rejects.toMatchObject({ ysHttpStatus: 409, text: { key: "err.character.photoLookRemoved" } });
    delete closed.done.generate;
    await repo.saveWork(closed);
    const { gateway, generate } = fakeGateway(s);
    const removed = { text: { key: "err.character.photoLookRemoved" } };
    await expect(runWork(s, closed, CharacterWorkModule({ store: s, gateway }))).rejects.toMatchObject(removed);
    delete closed.done.identity;
    await repo.saveWork(closed);
    await expect(runWork(s, closed, CharacterWorkModule({ store: s, gateway }))).rejects.toMatchObject(removed);
    expect(generate).not.toHaveBeenCalled();
    expect(await s.get(identityCardKey(id))).toBeNull();
  });

  it("iş sürerken, başka bir başlatma sürerken, karma ya da olmayan karakterde reddeder", async () => {
    const { s, id, project, waiting } = await withLook();
    await expect(removePhotoLook(s, id, { isBusy: async (workId) => workId === waiting.id })).rejects.toMatchObject({ ysHttpStatus: 409, text: { key: "api.busy" } });
    const release = await acquireLockForKey(s, `character-${id}`, `characters/${id}/job-start.lock`);
    await expect(removePhotoLook(s, id)).rejects.toMatchObject({ ysHttpStatus: 409, text: { key: "api.busy" } });
    await release();
    const workLock = await acquireLockForKey(s, `${project.id}/${waiting.id}`, `projects/${project.id}/works/${waiting.id}/lock`);
    await expect(removePhotoLook(s, id)).rejects.toMatchObject({ ysHttpStatus: 409 });
    await workLock();
    expect(await s.get(identityCardKey(id))).not.toBeNull();
    const mixed = await new CharacterRepository(s).create({ name: "K", description: "d" });
    await expect(removePhotoLook(s, mixed.id)).rejects.toMatchObject({ ysHttpStatus: 400, text: { key: "err.character.photoLookDrawingOnly" } });
    await expect(removePhotoLook(s, "yok")).rejects.toMatchObject({ ysHttpStatus: 404 });
    // Geçersiz kimlik de "bulunamadı" sayılır.
    await expect(removePhotoLook(s, "../x")).rejects.toMatchObject({ ysHttpStatus: 404 });
  });
});
