import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CharacterIdentityCard, msg, withCardSlots } from "@ys/core";
import { FsAssetStore, putJson } from "@ys/storage";
import { EpisodeRepo } from "../src/actions.ts";
import { CharacterRepository } from "../src/characters.ts";
import { acquireLock, acquireLockForKey, liveLock, liveLockForKey } from "../src/lock.ts";
import { readMembers, updateLinks } from "../src/members.ts";
import { deleteProjectById, getProjectDeleteImpact, type ProjectDeleteDeps } from "../src/service.ts";
import { addGalleryItem, deleteProject, ProjectRepo } from "../src/works.ts";

/** Studio, MCP ve CLI'nin ortak silme yolu: çalışan iş algısı ve video silme hataları. */
describe("deleteProjectById", () => {
  let dir: string;
  let store: FsAssetStore;
  let repo: ProjectRepo;
  const deps = (over: Partial<ProjectDeleteDeps> = {}): ProjectDeleteDeps => ({
    store,
    repo: new EpisodeRepo(store),
    workDirOf: (id) => join(dir, "episodes", id),
    forgetJob: () => {},
    isBusy: async () => false,
    getJob: () => undefined,
    ...over,
  });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "ys-proje-sil-"));
    store = new FsAssetStore(join(dir, "assets"));
    repo = new ProjectRepo(store);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const text = (value: string) => new TextEncoder().encode(value);
  const snapshot = async () => Object.fromEntries(await Promise.all(
    (await store.list("")).filter((key) => !key.endsWith("lock") && !key.endsWith("lock.json")).map(async (key) => [key, Buffer.from((await store.get(key))!).toString("base64")] as const),
  ));
  const output = (projectId: string, workId: string, title: string) => addGalleryItem(store, text(title), {
    media: "image", mimeType: "image/png", tags: [], characterIds: [], title,
    source: { kind: "photo", projectId, workId, stage: "generate" },
  });
  const hasItem = async (id: string) => Boolean(await store.get(`gallery/items/${id}.json`));
  const video = async (projectId: string, episodeId: string) => {
    await putJson(store, `episodes/${episodeId}/state.json`, { id: episodeId, createdAt: "2026-12-22T00:00:00.000Z", input: { topic: "t" }, done: {} });
    return repo.createWork(projectId, "video", { episodeId, preset: "youtube", characterIds: [] });
  };

  it("okunamayan karakter kaydı with-works'ü durdurur, hiçbir şey silinmez", async () => {
    const project = await repo.create("Karakterli");
    const work = await repo.createWork(project.id, "photo", { prompt: "x" });
    const front = await output(project.id, work.id, "on");
    await video(project.id, "2026-video");
    for (const [character, file] of [["mina", "identity-card.json"], ["ada", "character.json"]] as const) {
      const key = `library/characters/${character}/${file}`;
      await store.put(key, text(`{"views":{"front":"${front.id}"`));
      const before = await snapshot();
      await expect(deleteProject(store, project.id, "with-works")).rejects.toMatchObject({
        ysHttpStatus: 409, text: { key: "err.project.characterUnreadable", params: { files: `${character}/${file}` } },
      });
      expect(await snapshot()).toEqual(before);
      await store.delete(key);
    }
    // Üretimleri koruyan kip hiçbir görsel silmez; bozuk dosya onu engellemez.
    await store.put("library/characters/mina/identity-card.json", text("{"));
    expect((await getProjectDeleteImpact(deps(), project.id))?.keep.moved).toBe(2);
    await deleteProject(store, project.id, "keep");
    expect(await hasItem(front.id)).toBe(true);
  });

  it("karakter dosyalarındaki bütün görsel kimlikleri korunur (bilinmeyen alanlar dahil)", async () => {
    const project = await repo.create("Yuvalı");
    const work = await repo.createWork(project.id, "photo", { prompt: "x" });
    const [left, custom, flawed, later, unused] = [
      await output(project.id, work.id, "sol"), await output(project.id, work.id, "ozel"), await output(project.id, work.id, "kusurlu"),
      await output(project.id, work.id, "sonraki"), await output(project.id, work.id, "bos"),
    ];
    // F5 kartının `slots[]` biçimi: eski alanlarda hiç görünmeyen sol, özel ve kabul edilmemiş kusurlu görünümler.
    await putJson(store, "library/characters/mina/identity-card.json", {
      id: "kart", characterId: "mina", views: {}, expressions: [], poses: [], status: "draft",
      slots: [
        { slotId: "left", group: "direction", label: "left", itemId: left.id },
        { slotId: "custom-1", group: "custom", label: "şapka", itemId: custom.id },
        { slotId: "back", group: "direction", label: "back", itemId: flawed.id, issues: [{ code: "cut_off" }] },
      ],
    });
    await putJson(store, "library/characters/mina/ek.json", { sonrakiAlan: { [later.id]: true } });
    await deleteProject(store, project.id, "with-works");
    for (const item of [left, custom, flawed, later]) expect(await hasItem(item.id)).toBe(true);
    expect(await hasItem(unused.id)).toBe(false);
  });

  it("gerçek slots[] kartının yalnız yuvada duran görsellerini de korur", async () => {
    const project = await repo.create("Kartlı");
    const work = await repo.createWork(project.id, "character", { characterId: "x" });
    const [front, left, custom, flawed, unused] = [
      await output(project.id, work.id, "on"), await output(project.id, work.id, "sol"), await output(project.id, work.id, "ozel"),
      await output(project.id, work.id, "kusurlu"), await output(project.id, work.id, "bos"),
    ];
    const characters = new CharacterRepository(store);
    const mina = await characters.create({ name: "Mina", description: "x" });
    const now = "2026-12-22T00:00:00.000Z";
    const empty = CharacterIdentityCard.parse({ id: "kart", characterId: mina.id, views: {}, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
    await characters.saveIdentityCard(mina.id, withCardSlots(empty, [
      { slotId: "front", group: "direction", label: "front", itemId: front.id },
      { slotId: "left", group: "direction", label: "left", itemId: left.id },
      { slotId: "custom-1", group: "custom", label: "şapka", itemId: custom.id },
      { slotId: "back", group: "direction", label: "back", itemId: flawed.id, issues: [{ code: "cut_off", text: msg("err.character.cardMismatch") }] },
    ], now));
    const card = await characters.getIdentityCard(mina.id);
    // Sol, özel ve kusurlu görünüm eski alanlarda yoktur: koruma yalnız `slots[]` sayesinde.
    expect(card!.views).toEqual({ front: front.id });
    await deleteProject(store, project.id, "with-works");
    for (const item of [front, left, custom, flawed]) expect(await hasItem(item.id)).toBe(true);
    expect(await hasItem(unused.id)).toBe(false);
    expect(await characters.getIdentityCard(mina.id)).toEqual(card);
  });

  it("silme sürerken istenen bağ beklenir ve silinen üretim için reddedilir", async () => {
    const source = await repo.create("Silinen");
    const target = await repo.create("Kalan");
    const work = await repo.createWork(source.id, "photo", { prompt: "x" });
    const item = await output(source.id, work.id, "cikti");
    let link: Promise<unknown> | undefined;
    const remove = store.delete.bind(store);
    store.delete = async (key: string) => {
      if (!link) {
        link = updateLinks(store, { targets: [{ type: "item", id: item.id }], add: [target.id] });
        link.catch(() => undefined);
        // Kilit olmasaydı bağ bu sürede yazılır, sonra bağlanan çıktı silinirdi.
        await Promise.race([link, new Promise((done) => setTimeout(done, 200))]);
      }
      await remove(key);
    };
    await deleteProject(store, source.id, "with-works");
    await expect(link).rejects.toMatchObject({ ysHttpStatus: 404 });
    expect((await readMembers(store, target.id)).added).toEqual([]);
  });

  it("bağlama sürerken başlayan silme onu bekler; bağlanan üretim silinmez", async () => {
    const source = await repo.create("Silinen");
    const target = await repo.create("Kalan");
    const work = await repo.createWork(source.id, "photo", { prompt: "x" });
    const item = await output(source.id, work.id, "cikti");
    let deleted: Promise<unknown> | undefined;
    const swap = store.compareAndSwap.bind(store);
    store.compareAndSwap = async (key: string, previous: Uint8Array | null, next: Uint8Array) => {
      const won = await swap(key, previous, next);
      // Silme, bağlama kilidi aldığı anda başlar.
      if (won && !deleted && key === "projects/.links.lock") deleted = deleteProject(store, source.id, "with-works");
      return won;
    };
    await updateLinks(store, { targets: [{ type: "item", id: item.id }], add: [target.id] });
    expect(deleted).toBeDefined();
    await deleted;
    expect(await hasItem(item.id)).toBe(true);
  });

  it("bağ kilidi bırakılmazsa bağlama ve silme beklemeyi keser", async () => {
    const project = await repo.create("Bekleyen");
    const work = await repo.createWork(project.id, "photo", { prompt: "x" });
    const release = await acquireLockForKey(store, "links", "projects/.links.lock");
    const request = { targets: [{ type: "work" as const, id: work.id }], remove: [project.id] };
    await expect(updateLinks(store, request, { waitMs: 60 })).rejects.toMatchObject({ ysHttpStatus: 409, text: { key: "err.members.busy" } });
    await release();
    await store.put("projects/.links.lock", text("{"));
    await expect(updateLinks(store, request)).rejects.toMatchObject({ text: { key: "err.lock.invalid" } });
  });

  it("bağ kilidi hep başkasına giderse beklemeyi keser; bırakma hatası sonucu bozmaz", async () => {
    const project = await repo.create("Yarışan");
    const work = await repo.createWork(project.id, "photo", { prompt: "x" });
    const request = { targets: [{ type: "work" as const, id: work.id }], remove: [project.id] };
    const swap = store.compareAndSwap.bind(store);
    store.compareAndSwap = async (key: string, previous: Uint8Array | null, next: Uint8Array) => key !== "projects/.links.lock" && swap(key, previous, next);
    await expect(updateLinks(store, request, { waitMs: 60 })).rejects.toMatchObject({ text: { key: "err.members.busy" } });
    store.compareAndSwap = async (key: string, previous: Uint8Array | null, next: Uint8Array) => {
      if (key === "projects/.links.lock" && new TextDecoder().decode(next) === "null") throw new Error("disk");
      return swap(key, previous, next);
    };
    await expect(updateLinks(store, request)).resolves.toEqual([{ type: "work", id: work.id, projects: [] }]);
    // Depo hatası "meşgul" sayılmaz, olduğu gibi çıkar. (Bırakılamayan kilit elle kaldırılır.)
    await store.delete("projects/.links.lock");
    store.compareAndSwap = async () => { throw new Error("disk"); };
    await expect(updateLinks(store, request)).rejects.toThrow("disk");
  });

  it("bir bölüm kilitliyse hiçbir video silinmez ve alınan kilitler bırakılır", async () => {
    const project = await repo.create("İki video");
    await video(project.id, "2026-bir");
    await video(project.id, "2026-iki");
    const order = (await repo.listWorks(project.id)).map((work) => String(work.input.episodeId));
    const release = await acquireLock(store, order[1]!);
    const before = await snapshot();
    // Özet denetimini geçmiş bir silme: ikinci bölüm bu arada çalışmaya başlamış.
    await expect(deleteProject(store, project.id, "with-works")).rejects.toMatchObject({ ysHttpStatus: 409, text: { key: "api.busy" } });
    // Özet ve galeri indeksi gibi önbellekler sonradan oluşabilir; var olan hiçbir dosya değişmez ya da silinmez.
    expect(await snapshot()).toMatchObject(before);
    expect(await liveLock(store, order[0]!)).toBeUndefined();
    await release();
    await deleteProject(store, project.id, "with-works");
    expect(await store.list("episodes/")).toEqual([]);
    expect(await store.list(`projects/${project.id}/`)).toEqual([]);
  });

  it("ikinci video meşgulse ortak silme yolu da hiçbirini silmez", async () => {
    const project = await repo.create("İki video");
    await video(project.id, "2026-bir");
    await video(project.id, "2026-iki");
    const order = (await repo.listWorks(project.id)).map((work) => String(work.input.episodeId));
    const before = await snapshot();
    const busy = deps({ isBusy: async (episodeId) => episodeId === order[1] });
    await expect(deleteProjectById(busy, project.id, "with-works")).rejects.toMatchObject({ ysHttpStatus: 409, text: { key: "api.busy" } });
    // Özet ve galeri indeksi gibi önbellekler sonradan oluşabilir; var olan hiçbir dosya değişmez ya da silinmez.
    expect(await snapshot()).toMatchObject(before);
    expect(await liveLock(store, order[0]!)).toBeUndefined();
    await deleteProjectById(deps(), project.id, "with-works");
    expect(await store.list("episodes/")).toEqual([]);
  });

  it("okunamayan kilit yalnız aşaması açık işi çalışıyor saydırır", async () => {
    const project = await repo.create("Kilitli");
    const photo = await repo.createWork(project.id, "photo", { prompt: "x" });
    const video = await repo.createWork(project.id, "video", { episodeId: "2026-bozuk", preset: "youtube", characterIds: [] });
    await store.put(`projects/${project.id}/works/${photo.id}/lock`, new TextEncoder().encode("{"));
    await store.put("episodes/2026-bozuk/run.lock.json", new TextEncoder().encode("{"));
    expect((await getProjectDeleteImpact(deps(), project.id))?.hasRunningWork).toBe(false);
    for (const work of [photo, video]) {
      work.activeStage = "generate";
      await repo.saveWork(work);
      expect((await getProjectDeleteImpact(deps(), project.id))?.hasRunningWork).toBe(true);
      delete work.activeStage;
      await repo.saveWork(work);
    }
  });

  it("kilit meşgulse hiçbir şey silinmez ve çalışan sürecin kilidi yerinde kalır", async () => {
    const project = await repo.create("Çalışan");
    const first = await repo.createWork(project.id, "photo", { prompt: "x" });
    const second = await repo.createWork(project.id, "photo", { prompt: "y" });
    for (const running of [first, second]) {
      const id = `${project.id}/${running.id}`;
      const key = `projects/${id.replace("/", "/works/")}/lock`;
      const release = await acquireLockForKey(store, id, key);
      // Özet denetimini geçmiş bir silme: kilit bu arada başka süreçte alınmış.
      await expect(deleteProject(store, project.id, "with-works")).rejects.toMatchObject({ text: { key: "api.busy" } });
      expect(await liveLockForKey(store, id, key)).toBeDefined();
      expect(await repo.listWorks(project.id)).toHaveLength(2);
      await release();
    }
    await deleteProject(store, project.id, "with-works");
    expect(await store.list(`projects/${project.id}/`)).toEqual([]);
  });

  it("video silinemezse hata yukarı çıkar ve proje kalır", async () => {
    const project = await repo.create("Videolu");
    await repo.createWork(project.id, "video", { episodeId: "2026-video", preset: "youtube", characterIds: [] });
    await putJson(store, "episodes/2026-video/state.json", { id: "2026-video", createdAt: "2026-12-22T00:00:00.000Z", input: { topic: "t" }, done: {} });
    const broken = deps({ forgetJob: () => { throw new Error("silinemedi"); } });
    await expect(deleteProjectById(broken, project.id, "with-works")).rejects.toThrow("silinemedi");
    expect((await repo.get(project.id))?.id).toBe(project.id);
  });
});
