import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { formatText, isLocalizedError, WORK_KINDS_BY_ID } from "@ys/core";
import { FsAssetStore, putJson, type AssetStore } from "@ys/storage";
import { GATES, STAGES, type EpisodeState } from "../src/state.ts";
import { summarizeEpisode } from "../src/summaries.ts";
import { addGalleryItem, deleteGalleryItem, deleteProject, isAutoVideoProject, listGallery, projectDeleteImpact, ProjectRepo, projectPrefixes, projectSummaries, queryGallery, runWork, updateGalleryItem, workStatus, type WorkState } from "../src/works.ts";

const store = () => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-works-")));
class GalleryTrackingStore extends FsAssetStore {
  itemLists = 0;
  itemReads = 0;
  failItemRead?: string;
  override async list(prefix: string) {
    if (prefix === "gallery/items/") this.itemLists++;
    return super.list(prefix);
  }
  override async get(key: string) {
    if (key.startsWith("gallery/items/")) this.itemReads++;
    if (key === this.failItemRead) throw new Error("item read failed");
    return super.get(key);
  }
}
const meta = (projectId: string, kind: "photo" | "character" = "photo") => ({
  media: "image" as const, mimeType: "image/png", source: { kind, projectId, workId: "w1", stage: "generate" },
  characterIds: ["c1"], tags: ["t"],
});

describe("WorkKind video mapping", () => {
  it("keeps the published video work equal to the existing stage and gate constants", () => {
    expect(WORK_KINDS_BY_ID.video.stages).toEqual(STAGES);
    expect(WORK_KINDS_BY_ID.video.gates).toEqual(GATES);
  });

  it("marks photo and character work kinds ready while later tools remain planned", () => {
    expect(WORK_KINDS_BY_ID.photo.status).toBe("ready");
    expect(WORK_KINDS_BY_ID.character.status).toBe("ready");
  });
});

describe("ProjectRepo", () => {
  it("creates projects and works at stable store keys and reads sorted lists", async () => {
    const s = store();
    const repo = new ProjectRepo(s);
    const project = await repo.create("İstanbul Test");
    expect(project.id).toMatch(/istanbul-test/);
    expect(await repo.get(project.id)).toEqual(project);
    const work = await repo.createWork(project.id, "photo", { prompt: "x" });
    expect(await repo.getWork(project.id, work.id)).toEqual(work);
    await repo.saveWork({ ...work, input: { prompt: "changed" } });
    expect((await repo.listWorks(project.id))[0]?.input).toEqual({ prompt: "changed" });
    await s.put(`projects/${project.id}/works/bad/state.json`, new TextEncoder().encode("{"));
    await s.put("projects/bad/project.json", new TextEncoder().encode("{"));
    await s.put("projects/older/project.json", new TextEncoder().encode(JSON.stringify({ id: "older", name: "older", createdAt: "2000-01-01T00:00:00.000Z" })));
    await s.put(`projects/${project.id}/works/old/state.json`, new TextEncoder().encode(JSON.stringify({ ...work, id: "old", createdAt: "2000-01-01T00:00:00.000Z" })));
    expect(await repo.list()).toEqual([project, { id: "older", name: "older", createdAt: "2000-01-01T00:00:00.000Z" }]);
    expect(await repo.listWorks(project.id)).toHaveLength(2);
    expect(await repo.get("missing")).toBeNull();
    const video = await repo.createWork(project.id, "video", { episodeId: "2026-test-a1b2c3", preset: "youtube", characterIds: ["a".repeat(32)] });
    expect(video.input).toMatchObject({ episodeId: "2026-test-a1b2c3", preset: "youtube", characterIds: ["a".repeat(32)] });
    await expect(repo.createWork(project.id, "video", { episodeId: "../bad", preset: "youtube", characterIds: [] })).rejects.toThrow("Video işi episode");
    expect(projectPrefixes(project.id)).toEqual([`projects/${project.id}/`]);
  });

  it("does not create work for a missing project", async () => {
    const s = store();
    await expect(new ProjectRepo(s).createWork("missing", "photo")).rejects.toThrow("Proje bulunamadı");
    expect(await s.list("projects/missing/works/")).toEqual([]);
  });

  it("rejects unsafe project and work identifiers and localizes catalog errors", async () => {
    const s = store();
    const repo = new ProjectRepo(s);
    expect((await repo.create("!!!")).id).toContain("-proje-");
    const invalid = ["", "../x", "x/y", "..", "/x", "Upper", null] as unknown[];
    for (const id of invalid) {
      const failure = await Promise.resolve().then(() => projectPrefixes(id as string)).catch((e: unknown) => e);
      expect(isLocalizedError(failure)).toBe(true);
      expect(formatText("en", (failure as { text: never }).text)).toContain("Invalid project or work ID");
      await expect(repo.createWork(id as string, "photo")).rejects.toSatisfy(isLocalizedError);
      await expect(repo.get(id as string)).rejects.toSatisfy(isLocalizedError);
    }
    const unknownKind = await repo.createWork("p", "nope" as never).catch((e: unknown) => e);
    expect(formatText("en", (unknownKind as { text: never }).text)).toBe("Unknown work kind: nope");
    await expect(repo.getWork("../p", "w1")).rejects.toSatisfy(isLocalizedError);
    await expect(repo.getWork("p", "w/1")).rejects.toSatisfy(isLocalizedError);
    await expect(repo.saveWork({ id: "w/1", projectId: "p", kind: "photo", createdAt: "t", input: {}, done: {}, approved: {}, stats: {} })).rejects.toSatisfy(isLocalizedError);
    await expect(repo.listWorks("../p")).rejects.toSatisfy(isLocalizedError);
  });

  it("deletes through the repository facade", async () => {
    const s = store();
    const repo = new ProjectRepo(s);
    const project = await repo.create("Remove");
    const tempWork = await repo.createWork(project.id, "photo");
    await repo.deleteWork(project.id, tempWork.id);
    expect(await repo.getWork(project.id, tempWork.id)).toBeNull();
    expect(await repo.delete(project.id)).toBe(1);
  });
});

describe("gallery helpers", () => {
  it("stores content-addressed blobs once and filters gallery entries", async () => {
    const s = store();
    const bytes = new Uint8Array([1, 2, 3]);
    const first = await addGalleryItem(s, bytes, meta("p1"));
    const second = await addGalleryItem(s, bytes, meta("p1", "character"));
    expect(first.key).toBe(second.key);
    expect(first.key).toMatch(/^gallery\/blobs\/[a-f0-9]{64}\.png$/);
    expect(first.bytes).toBe(3);
    expect(await listGallery(s)).toHaveLength(2);
    expect(await listGallery(s, { kind: "photo", projectId: "p1", characterId: "c1" })).toHaveLength(1);
    const searchable = await addGalleryItem(s, new Uint8Array([8]), { ...meta("p1"), title: "İstanbul", stylePack: "ink" });
    const day = searchable.createdAt.slice(0, 10);
    expect(await listGallery(s, { q: "ISTANBUL", stylePack: "ink", from: day, to: day })).toEqual([searchable]);
    expect(await listGallery(s, { from: "9999-12-30" })).toEqual([]);
    expect(await listGallery(s, { projectId: "missing" })).toEqual([]);
    await s.put("gallery/items/bad.json", new TextEncoder().encode("{"));
    expect(await listGallery(s)).toHaveLength(3);
  });

  it("uses MIME fallback extension and rejects unsupported item metadata", async () => {
    const s = store();
    const input = { ...meta("p"), mimeType: "application/octet-stream" };
    const item = await addGalleryItem(s, new Uint8Array(), input);
    expect(item.key.endsWith(".octetstream")).toBe(true);
    const emptyExt = await addGalleryItem(s, new Uint8Array([2]), { ...meta("p"), mimeType: "application/" });
    expect(emptyExt.key.endsWith(".bin")).toBe(true);
    await expect(addGalleryItem(s, new Uint8Array([9]), { ...meta("p"), media: "wrong" as "image" })).rejects.toThrow();
    expect(await s.list("gallery/blobs/")).toHaveLength(2);
    await expect(addGalleryItem(s, new Uint8Array([10]), meta("../p"))).rejects.toSatisfy(isLocalizedError);
    expect(await s.list("gallery/blobs/")).toHaveLength(2);
    await s.put("gallery/items/null.json", new TextEncoder().encode("null"));
    expect(await listGallery(s)).toHaveLength(2);
    await expect(listGallery(s, { projectId: "../p" })).rejects.toSatisfy(isLocalizedError);
  });

  it("filters and pages from the versioned index, exposes scoped options, rebuilds only when absent or stale, and indexes updates/deletes", async () => {
    const s = new GalleryTrackingStore(mkdtempSync(join(tmpdir(), "ys-gallery-index-")));
    const first = await addGalleryItem(s, new Uint8Array([1]), { ...meta("p1"), title: "First", stylePack: "ink" });
    const second = await addGalleryItem(s, new Uint8Array([2]), { ...meta("p1"), title: "Second", stylePack: "noir", characterIds: ["c2"] });
    const third = await addGalleryItem(s, new Uint8Array([3]), { ...meta("p2"), title: "Third", stylePack: "paper", characterIds: ["c3"] });
    await addGalleryItem(s, new Uint8Array([4]), { ...meta("p1"), title: "Fourth", stylePack: "velvet", characterIds: ["c4"] });
    const raw = await s.get("gallery/index.json");
    const indexed = JSON.parse(new TextDecoder().decode(raw!)) as { version: number; items: Record<string, unknown>[] };
    expect(indexed).toMatchObject({ version: 1 });
    expect(indexed.items.find((row) => row.id === first.id)).toMatchObject({ kind: "photo", projectId: "p1", characterIds: ["c1"], style: "ink", status: "completed", title: "First" });

    s.itemLists = 0;
    s.itemReads = 0;
    const page = await queryGallery(s, { projectId: "p1", characterId: "c1", limit: 1 });
    expect(page).toMatchObject({ total: 1, items: [first], characterIds: ["c1", "c2", "c4"], styles: ["ink", "noir", "velvet"] });
    expect(s.itemLists).toBe(0);
    expect(s.itemReads).toBe(1);
    const pastEnd = await queryGallery(s, { projectId: "p1", offset: 40, limit: 1 });
    expect(pastEnd.items).toEqual([]);
    expect(pastEnd.characterIds).toContain("c4");
    expect(pastEnd.styles).toContain("velvet");

    const modified = { ...indexed, items: indexed.items.map((row) => row.id === second.id ? { ...row, status: "waiting" } : row) };
    await s.put("gallery/index.json", new TextEncoder().encode(JSON.stringify(modified)));
    expect((await queryGallery(s, { status: "completed", limit: 10 })).total).toBe(3);
    await updateGalleryItem(s, { ...second, title: "Renamed", stylePack: "updated" });
    expect((await queryGallery(s, { q: "renamed", stylePack: "updated" })).items).toMatchObject([{ id: second.id, title: "Renamed" }]);
    expect(await deleteGalleryItem(s, third.id)).toBe(true);
    expect(await deleteGalleryItem(s, globalThis.crypto.randomUUID())).toBe(false);
    expect((await queryGallery(s, { projectId: "p2" })).total).toBe(0);
    await expect(deleteGalleryItem(s, "invalid")).rejects.toSatisfy(isLocalizedError);
    await expect(updateGalleryItem(s, { ...third, title: "Missing" })).rejects.toSatisfy(isLocalizedError);

    s.failItemRead = `gallery/items/${first.id}.json`;
    expect(await queryGallery(s, { characterId: "c1" })).toMatchObject({ total: 1, items: [] });
    s.failItemRead = undefined;
    await s.put("gallery/items/bad.json", new TextEncoder().encode("{"));
    await s.put("gallery/items/null.json", new TextEncoder().encode("null"));
    await s.delete("gallery/index.json");
    s.itemLists = 0;
    expect((await queryGallery(s)).total).toBe(3);
    expect(s.itemLists).toBe(1);
    await queryGallery(s);
    expect(s.itemLists).toBe(1);
    await s.put("gallery/index.json", new TextEncoder().encode(JSON.stringify({ version: 0, items: [] })));
    s.itemLists = 0;
    expect((await queryGallery(s)).total).toBe(3);
    expect(s.itemLists).toBe(1);
    await s.put("gallery/index.json", new TextEncoder().encode("{"));
    s.itemLists = 0;
    expect((await queryGallery(s)).total).toBe(3);
    expect(s.itemLists).toBe(1);
    await s.put("gallery/index.json", new TextEncoder().encode(JSON.stringify({ version: 1, items: [null] })));
    s.itemLists = 0;
    expect((await queryGallery(s)).total).toBe(3);
    expect(s.itemLists).toBe(1);
  });

  it("keeps concurrent gallery additions in the CAS index", async () => {
    const s = store();
    const created = await Promise.all(Array.from({ length: 12 }, (_, i) => addGalleryItem(s, new Uint8Array([i]), { ...meta("p1"), title: `Output ${i}` })));
    const result = await queryGallery(s, { limit: 24 });
    expect(result.total).toBe(12);
    expect(result.items.map((item) => item.id).sort()).toEqual(created.map((item) => item.id).sort());
  });

  it("fails closed when the backing store cannot atomically write the index", async () => {
    const inner = store();
    const noCas: AssetStore = {
      put: (key, bytes) => inner.put(key, bytes),
      get: (...args) => inner.get(...args),
      list: (...args) => inner.list(...args),
      delete: (...args) => inner.delete(...args),
    };
    await expect(queryGallery(noCas)).rejects.toSatisfy(isLocalizedError);
    await expect(addGalleryItem(noCas, new Uint8Array([1]), meta("p1"))).rejects.toSatisfy(isLocalizedError);
    expect(await inner.list("gallery/items/")).toEqual([]);
  });

  it("retries a contended index CAS a bounded number of times and fails closed", async () => {
    const inner = store();
    const conflicted: AssetStore = {
      put: (key, bytes) => inner.put(key, bytes),
      get: (key) => inner.get(key),
      list: (prefix) => inner.list(prefix),
      delete: (key) => inner.delete(key),
      compareAndSwap: async () => false,
    };
    await expect(queryGallery(conflicted)).rejects.toSatisfy(isLocalizedError);
    await expect(addGalleryItem(conflicted, new Uint8Array([2]), meta("p1"))).rejects.toSatisfy(isLocalizedError);
    expect(await inner.list("gallery/items/")).toEqual([]);
  });

  it("restores the index entry if deleting an output record fails", async () => {
    class DeleteOnceStore extends FsAssetStore {
      failKey = "";
      override async delete(key: string): Promise<void> {
        if (key === this.failKey) {
          this.failKey = "";
          throw new Error("delete failed");
        }
        return super.delete(key);
      }
    }
    const s = new DeleteOnceStore(mkdtempSync(join(tmpdir(), "ys-gallery-delete-")));
    const item = await addGalleryItem(s, new Uint8Array([3]), meta("p1"));
    s.failKey = `gallery/items/${item.id}.json`;
    await expect(deleteGalleryItem(s, item.id)).rejects.toThrow("delete failed");
    expect((await queryGallery(s)).items).toMatchObject([{ id: item.id }]);
  });

  it("propagates failed deletes when the item is missing or its metadata is unreadable", async () => {
    class DeleteFailStore extends FsAssetStore {
      failKey = "";
      override async delete(key: string): Promise<void> {
        if (key === this.failKey) throw new Error("delete failed");
        return super.delete(key);
      }
    }
    const missingStore = new DeleteFailStore(mkdtempSync(join(tmpdir(), "ys-gallery-delete-missing-")));
    const missingId = globalThis.crypto.randomUUID();
    missingStore.failKey = `gallery/items/${missingId}.json`;
    await expect(deleteGalleryItem(missingStore, missingId)).rejects.toThrow("delete failed");

    const unreadableStore = new DeleteFailStore(mkdtempSync(join(tmpdir(), "ys-gallery-delete-unreadable-")));
    const item = await addGalleryItem(unreadableStore, new Uint8Array([4]), meta("p1"));
    const key = `gallery/items/${item.id}.json`;
    await unreadableStore.put(key, new TextEncoder().encode("{"));
    unreadableStore.failKey = key;
    await expect(deleteGalleryItem(unreadableStore, item.id)).rejects.toThrow("delete failed");
    expect((await queryGallery(unreadableStore)).total).toBe(0);
  });
});

describe("deleteProject", () => {
  it("prunes indexed entries whose metadata disappeared before project deletion", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Missing output metadata");
    const item = await addGalleryItem(s, new Uint8Array([1]), meta(project.id));
    await s.delete(`gallery/items/${item.id}.json`);
    expect(await deleteProject(s, project.id)).toBe(1);
    expect((await queryGallery(s)).total).toBe(0);
  });

  it("removes project files and matching gallery records but keeps shared blobs", async () => {
    const s = store();
    await new ProjectRepo(s).create("A").then(async (p) => addGalleryItem(s, new Uint8Array([7]), meta(p.id)));
    const other = await addGalleryItem(s, new Uint8Array([8]), meta("other"));
    await s.put("gallery/items/no-source.json", new TextEncoder().encode(JSON.stringify({ id: "no-source" })));
    expect(await deleteProject(s, "missing")).toBe(0);
    await expect(deleteProject(s, "")).rejects.toSatisfy(isLocalizedError);
    expect(await new ProjectRepo(s).list()).toHaveLength(1);
    const projects = await new ProjectRepo(s).list();
    const target = projects[0]!;
    await s.put("gallery/items/bad.json", new TextEncoder().encode("{"));
    const removed = await deleteProject(s, target.id);
    expect(removed).toBe(2);
    expect(await s.get(`projects/${target.id}/project.json`)).toBeNull();
    expect((await listGallery(s)).map((item) => item.id)).toEqual([other.id]);
    expect(await s.get(other.key)).not.toBeNull();
  });

  it("deletes gallery references and project files before project.json so a partial delete can retry", async () => {
    class RetryStore extends FsAssetStore {
      failMetadataOnce = true;
      override async delete(key: string): Promise<void> {
        if (key.endsWith("/project.json") && this.failMetadataOnce) {
          this.failMetadataOnce = false;
          throw new Error("retry");
        }
        return super.delete(key);
      }
    }
    const s = new RetryStore(mkdtempSync(join(tmpdir(), "ys-works-retry-")));
    const repo = new ProjectRepo(s);
    const project = await repo.create("Retry");
    const work = await repo.createWork(project.id, "photo");
    const galleryItem = await addGalleryItem(s, new Uint8Array([3]), { ...meta(project.id), source: { ...meta(project.id).source, workId: work.id } });
    await expect(repo.delete(project.id)).rejects.toThrow("retry");
    expect(await s.get(`projects/${project.id}/project.json`)).not.toBeNull();
    expect(await s.get(`projects/${project.id}/works/${work.id}/state.json`)).toBeNull();
    expect(await s.get(`gallery/items/${galleryItem.id}.json`)).toBeNull();
    expect(await s.get(galleryItem.key)).not.toBeNull();
    expect(await repo.delete(project.id)).toBe(1);
    expect(await s.get(`projects/${project.id}/project.json`)).toBeNull();
  });
});

describe("runWork", () => {
  const state = (id = "w"): WorkState => ({ id, projectId: "p", kind: "video", createdAt: "2026-12-03T00:00:00.000Z", input: {}, done: {}, approved: {}, stats: {} });

  it("executes and saves stages in order, supports only/until/from", async () => {
    const s = store();
    const seen: string[] = [];
    const module = { kind: "video" as const, stages: Object.fromEntries(WORK_KINDS_BY_ID.video.stages.map((stage) => [stage, async () => { seen.push(stage); }])) };
    const work = state();
    await runWork(s, work, module, { until: "story" });
    expect(seen).toEqual(["style", "story"]);
    await runWork(s, work, module, { only: "review" });
    expect(seen.at(-1)).toBe("review");
    work.done = { style: "x", story: "x", script: "x", review: "x" };
    await new ProjectRepo(s).saveWork(work);
    await runWork(s, work, module, { from: "script", until: "script" });
    expect(work.done.style).toBe("x");
    expect(work.done.script).toBeDefined();
    expect(work.done.review).toBeUndefined();
    expect(await s.get(`projects/p/works/w/state.json`)).not.toBeNull();
  });

  it("rejects planned kinds before invoking their module", async () => {
    const stage = vi.fn(async () => undefined);
    const kind = WORK_KINDS_BY_ID.model3d as { status: "ready" | "planned" };
    kind.status = "planned";
    try {
      await expect(runWork(store(), { ...state(), kind: "model3d" }, { kind: "model3d", stages: { plan: stage } }, { only: "plan" })).rejects.toThrow("henüz hazır değil");
      expect(stage).not.toHaveBeenCalled();
    } finally {
      kind.status = "ready";
    }
  });

  it("holds a project and work scoped lock for the full run", async () => {
    const s = store();
    let finish!: () => void;
    const running = new Promise<void>((resolve) => { finish = resolve; });
    let started!: () => void;
    const entered = new Promise<void>((resolve) => { started = resolve; });
    let calls = 0;
    const module = { kind: "video" as const, stages: { style: async () => { if (++calls === 1) { started(); await running; } } } };
    const work = state();
    const first = runWork(s, work, module, { only: "style" });
    await entered;
    const second = runWork(s, work, module, { only: "style" }).then(() => undefined, (error: unknown) => error);
    finish();
    await first;
    expect(await second).toMatchObject({ message: expect.stringContaining("zaten çalışıyor") });
    const lock = await s.get("projects/p/works/w/lock");
    expect(lock).not.toBeNull();
    expect(new TextDecoder().decode(lock!)).toBe("null");
  });

  it("reloads the latest persisted work after acquiring the lock", async () => {
    const s = store();
    const work = { ...state(), input: { prompt: "stale" }, stale: "old key" } as WorkState & { stale?: string };
    const latest = { ...work, input: { prompt: "disk" } } as WorkState & { stale?: string };
    delete latest.stale;
    await putJson(s, `projects/${work.projectId}/works/${work.id}/state.json`, latest);
    const seen: string[] = [];
    await runWork(s, work, { kind: "video", stages: { style: async (current) => { seen.push(String(current.input.prompt)); } } }, { only: "style" });
    expect(seen).toEqual(["disk"]);
    expect(work.input.prompt).toBe("disk");
    expect(work.stale).toBeUndefined();
  });

  it("skips stages already completed on resume, while from explicitly reopens them", async () => {
    const s = store();
    const work = state();
    const seen: string[] = [];
    const module = { kind: "video" as const, stages: { style: async () => { seen.push("style"); }, story: async () => { seen.push("story"); } } };
    await runWork(s, work, module, { until: "story" });
    await runWork(s, work, module, { until: "story" });
    expect(seen).toEqual(["style", "story"]);
    await runWork(s, work, module, { from: "story", only: "story" });
    expect(seen).toEqual(["style", "story", "story"]);
  });

  it("fails closed when the persisted identity does not match the locked key", async () => {
    const s = store();
    const work = state();
    await putJson(s, `projects/${work.projectId}/works/${work.id}/state.json`, { ...work, id: "other" });
    await expect(runWork(s, work, { kind: "video", stages: { style: async () => undefined } }, { only: "style" })).rejects.toThrow("Kaydedilmiş iş kimliği eşleşmiyor");
  });

  it("waits at a video approval gate and validates modules, stages, cancellation and failures", async () => {
    const s = store();
    const work = { ...state(), kind: "video" as const };
    const video = { kind: "video" as const, stages: Object.fromEntries(STAGES.map((stage) => [stage, async () => undefined])) };
    const waiting = await runWork(s, work, video, { until: "cast" });
    expect(waiting.waitingFor).toBe("script");
    work.approved.script = "now";
    await new ProjectRepo(s).saveWork(work);
    await runWork(s, work, video, { only: "cast" });
    expect(work.done.cast).toBeDefined();
    await expect(runWork(s, work, { ...video, kind: "photo" }, {})).rejects.toThrow("eşleşmiyor");
    await expect(runWork(s, { ...state(), projectId: "../p" }, { kind: "video", stages: {} }, {})).rejects.toSatisfy(isLocalizedError);
    await expect(runWork(s, { ...state(), id: "w/1" }, { kind: "video", stages: {} }, {})).rejects.toSatisfy(isLocalizedError);
    await expect(runWork(s, { ...state(), kind: "invalid" as never }, { kind: "video", stages: {} }, {})).rejects.toSatisfy(isLocalizedError);
    await expect(runWork(s, state(), { kind: "video", stages: {} }, { only: "nope" })).rejects.toSatisfy(isLocalizedError);
    await expect(runWork(s, state("missing-stage"), { kind: "video", stages: {} }, { only: "style" })).rejects.toSatisfy(isLocalizedError);
    const controller = new AbortController(); controller.abort(new Error("stop"));
    await expect(runWork(s, state("cancel-stage"), { kind: "video", stages: { style: async () => undefined } }, { only: "style", signal: controller.signal })).rejects.toThrow("stop");
    await expect(runWork(s, state("pre-abort-stage"), { kind: "video", stages: { style: async () => undefined } }, { only: "style", signal: { aborted: true } as AbortSignal })).rejects.toSatisfy(isLocalizedError);
    await expect(runWork(s, state("string-failure"), { kind: "video", stages: { style: async () => { throw "bad"; } } }, { only: "style" })).rejects.toBe("bad");
    await expect(runWork(s, state("error-failure"), { kind: "video", stages: { style: async () => { throw new Error("failed"); } } }, { only: "style" })).rejects.toThrow("failed");
  });
});

describe("Project updates, status, summaries and delete impact", () => {
  const baseEpisode = (id: string, over: Partial<EpisodeState> = {}): EpisodeState => ({
    id,
    createdAt: "2026-12-01T00:00:00.000Z",
    input: { topic: "Test", lang: "tr", targetSec: 60, tier: "economy", aiClipRatio: 0.2, budgetUsd: 5, width: 1920, height: 1080, fps: 30 },
    done: {},
    agentCostUsd: 0,
    ...over,
  } as EpisodeState);

  it("updates project name and kind and classifies auto-video projects", async () => {
    const s = store();
    const repo = new ProjectRepo(s);
    const auto = await repo.create("Auto", { kind: "auto-video" });
    expect(auto.kind).toBe("auto-video");
    expect(await repo.update("missing", { name: "X" })).toBeNull();
    await expect(repo.update(auto.id, { name: "   " })).rejects.toSatisfy(isLocalizedError);
    const renamedKeep = await repo.update(auto.id, { name: "  Auto 2 " });
    expect(renamedKeep).toMatchObject({ id: auto.id, name: "Auto 2", kind: "auto-video" });
    const promoted = await repo.update(auto.id, { kind: "standard" });
    expect(promoted).toMatchObject({ id: auto.id, name: "Auto 2", kind: "standard" });

    const plain = await repo.create("Plain");
    expect(await repo.update(plain.id, { name: "Plain 2" })).toEqual({ id: plain.id, name: "Plain 2", createdAt: plain.createdAt });

    const legacyAuto = await repo.create("Legacy Auto");
    const legacyWork = await repo.createWork(legacyAuto.id, "video", { episodeId: "e1", preset: "youtube", characterIds: [], projectCreatedForEpisode: true });
    expect(isAutoVideoProject(auto, [])).toBe(true);
    expect(isAutoVideoProject(promoted!, [legacyWork])).toBe(false);
    expect(isAutoVideoProject(legacyAuto, [legacyWork])).toBe(true);
    expect(isAutoVideoProject(legacyAuto, [])).toBe(false);
  });

  it("computes unified workStatus for video and tool works", () => {
    const makeWork = (kind: WorkState["kind"], patch: Partial<WorkState> = {}): WorkState => ({
      id: "w1", projectId: "p1", kind, createdAt: "2026-12-01T00:00:00.000Z", input: {}, done: {}, approved: {}, stats: {}, ...patch,
    });
    expect(workStatus(makeWork("video"))).toEqual({ status: "draft" });
    expect(workStatus(makeWork("video"), { jobStatus: "running" })).toEqual({ status: "running" });
    expect(workStatus(makeWork("video"), { locked: true })).toEqual({ status: "running" });
    expect(workStatus(makeWork("video", { lastError: { stage: "voice", message: "err", at: "t" } }))).toEqual({ status: "error", stage: "voice" });
    expect(workStatus(makeWork("video", { waitingFor: "script" }))).toEqual({ status: "waiting", gate: "script" });
    expect(workStatus(makeWork("video", { done: { render: "t" } }))).toEqual({ status: "done" });
    expect(workStatus(makeWork("video", { done: { review: "t" } }))).toEqual({ status: "done" });

    const idleEp = summarizeEpisode(baseEpisode("e1"));
    const waitEp = summarizeEpisode(baseEpisode("e2", { done: { style: "t", story: "t", script: "t" }, waitingFor: "script" }));
    const runEp = summarizeEpisode(baseEpisode("e3", { stats: { style: { startedAt: new Date().toISOString() } }, heartbeatAt: new Date().toISOString() }));
    const errEp = summarizeEpisode(baseEpisode("e4", { lastError: { stage: "voice", message: "fail", at: "t" } }));
    const doneEp = summarizeEpisode(baseEpisode("e5", { render: { path: "out.mp4", at: "2026-12-02T00:00:00.000Z" }, done: { render: "t" } }));
    expect(workStatus(makeWork("video"), { episode: idleEp })).toEqual({ status: "draft", stage: "style" });
    expect(workStatus(makeWork("video"), { jobStatus: "running", episode: idleEp })).toEqual({ status: "running", stage: "style" });
    expect(workStatus(makeWork("video"), { jobStatus: "running", episode: doneEp })).toEqual({ status: "running" });
    expect(workStatus(makeWork("video"), { episode: waitEp })).toEqual({ status: "waiting", stage: "cast", gate: "script" });
    expect(workStatus(makeWork("video"), { episode: runEp })).toEqual({ status: "running", stage: "style" });
    expect(workStatus(makeWork("video"), { episode: errEp })).toEqual({ status: "error", stage: "voice" });
    expect(workStatus(makeWork("video"), { episode: doneEp })).toEqual({ status: "done", stage: undefined });

    expect(workStatus(makeWork("photo"))).toEqual({ status: "draft", stage: "brief" });
    expect(workStatus(makeWork("photo"), { jobStatus: "running" })).toEqual({ status: "running", stage: "brief" });
    expect(workStatus(makeWork("photo"), { locked: true })).toEqual({ status: "running", stage: "brief" });
    expect(workStatus(makeWork("photo", { lastError: { stage: "generate", message: "err", at: "t" } }))).toEqual({ status: "error", stage: "generate" });
    expect(workStatus(makeWork("model3d", { waitingFor: "preview" }))).toEqual({ status: "waiting", gate: "preview" });
    expect(workStatus(makeWork("model3d", { done: { plan: "t", build: "t", review: "t" } }))).toEqual({ status: "done" });
  });

  it("summarizes projects with kind counts, outputs, costs, and delete impact", async () => {
    const s = store();
    const repo = new ProjectRepo(s);
    const empty = await repo.create("Empty");
    const rich = await repo.create("Rich");
    const auto = await repo.create("Auto Video", { kind: "auto-video" });

    const photoDone = await repo.createWork(rich.id, "photo", { prompt: "x" });
    photoDone.done = { brief: "t", prompt: "t", generate: "t", review: "t" };
    await repo.saveWork(photoDone);
    const photoErr = await repo.createWork(rich.id, "photo", { prompt: "y" });
    photoErr.lastError = { stage: "generate", message: "quota", at: "t" };
    await repo.saveWork(photoErr);
    const modelWait = await repo.createWork(rich.id, "model3d", { prompt: "chair" });
    modelWait.waitingFor = "preview";
    await repo.saveWork(modelWait);
    const charRun = await repo.createWork(rich.id, "character", { characterId: "c1", budgetUsd: 1 });
    const stalledEp = summarizeEpisode(baseEpisode("ep-stalled", {
      stats: { style: { startedAt: "2020-01-01T00:00:00.000Z" } },
      heartbeatAt: "2020-01-01T00:00:00.000Z",
    }));
    const videoStalled = await repo.createWork(rich.id, "video", { episodeId: "ep-stalled", preset: "youtube", characterIds: [] });

    const doneEp = summarizeEpisode(baseEpisode("ep-done", {
      render: { path: "v.mp4", at: "2026-12-03T12:00:00.000Z" },
      done: { render: "t" },
    }));
    await repo.createWork(auto.id, "video", { episodeId: "ep-done", preset: "tiktok", characterIds: [], projectCreatedForEpisode: true });

    const g1 = await addGalleryItem(s, new Uint8Array([1, 2]), {
      media: "image", mimeType: "image/png",
      source: { kind: "photo", projectId: rich.id, workId: photoDone.id, stage: "generate" },
      characterIds: [], tags: [],
    });
    const g2 = await addGalleryItem(s, new Uint8Array([3, 4]), {
      media: "model3d", mimeType: "model/gltf-binary",
      source: { kind: "model3d", projectId: rich.id, workId: modelWait.id, stage: "build" },
      characterIds: [], tags: [],
    });
    // Eski tarihli bir galeri öğesi ve gelecek tarihli bir proje ile tarih karşılaştırma dallarını zorla.
    await putJson(s, `gallery/items/${g2.id}.json`, { ...g2, createdAt: "2020-01-01T00:00:00.000Z" });
    const future = await repo.create("Future");
    await putJson(s, `projects/${future.id}/project.json`, { ...future, createdAt: "2099-01-01T00:00:00.000Z" });
    await repo.createWork(future.id, "photo", { prompt: "old" });
    expect(await listGallery(s, { kinds: ["photo"] })).toHaveLength(1);
    expect(await listGallery(s, { kinds: ["photo", "model3d"] })).toHaveLength(2);

    const emptySummaries = await projectSummaries(s);
    expect(emptySummaries.length).toBeGreaterThan(0);
    expect(await projectDeleteImpact(s, rich.id)).toMatchObject({ worksCount: 5 });

    const summaries = await projectSummaries(s, {
      episodes: [stalledEp, doneEp],
      runningWorkIds: new Set([charRun.id]),
      costs: [
        { episodeId: photoDone.id, capability: "t2i", estimateMicros: 40_000, cacheHit: false },
        { episodeId: photoDone.id, capability: "t2i", estimateMicros: 99_000, cacheHit: true },
        { workId: modelWait.id, capability: "llm", estimateMicros: 12_000, cacheHit: false },
        { workId: "other-work", episodeId: "other-ep", capability: "t2i", estimateMicros: 77_000, cacheHit: false },
        { projectId: rich.id, capability: "i2i_multiref", estimateMicros: 5_000, cacheHit: false },
        { episodeId: "ep-done", capability: "tts", estimateMicros: 15_000, cacheHit: false },
      ],
    });
    const byId = new Map(summaries.map((item) => [item.project.id, item]));
    expect(byId.get(empty.id)).toMatchObject({
      autoVideo: false, totalWorks: 0, totalOutputs: 0, running: 0, waiting: 0, error: 0, done: 0,
      cost: { mediaMicros: 0, agentMicros: 0, totalMicros: 0 },
    });
    expect(byId.get(rich.id)).toMatchObject({
      autoVideo: false,
      totalWorks: 5,
      totalOutputs: 2,
      running: 1,
      waiting: 1,
      error: 2,
      done: 1,
      cost: { mediaMicros: 45_000, agentMicros: 12_000, totalMicros: 57_000 },
    });
    expect(byId.get(rich.id)!.lastOutputAt).toBe(g1.createdAt);
    expect(byId.get(future.id)!.lastActivityAt).toBe("2099-01-01T00:00:00.000Z");
    expect(byId.get(auto.id)).toMatchObject({
      autoVideo: true,
      totalWorks: 1,
      totalOutputs: 1,
      done: 1,
      lastOutputAt: "2026-12-03T12:00:00.000Z",
      cost: { mediaMicros: 15_000, agentMicros: 0, totalMicros: 15_000 },
    });

    expect(await projectDeleteImpact(s, "missing")).toBeNull();
    const impact = await projectDeleteImpact(s, rich.id, {
      episodes: [stalledEp],
      runningWorkIds: new Set([charRun.id]),
    });
    expect(impact).toMatchObject({
      worksCount: 5,
      galleryItemsCount: 2,
      videoWorksCount: 1,
      episodeIds: ["ep-stalled"],
      hasRunningWork: true,
    });
    const autoImpact = await projectDeleteImpact(s, auto.id, { episodes: [doneEp] });
    expect(autoImpact?.hasRunningWork).toBe(false);
    expect(videoStalled.kind).toBe("video");
  });
});
