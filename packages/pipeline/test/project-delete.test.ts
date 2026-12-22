import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FsAssetStore, putJson } from "@ys/storage";
import { EpisodeRepo } from "../src/actions.ts";
import { acquireLockForKey, liveLockForKey } from "../src/lock.ts";
import { deleteProjectById, getProjectDeleteImpact, type ProjectDeleteDeps } from "../src/service.ts";
import { deleteProject, ProjectRepo } from "../src/works.ts";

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
