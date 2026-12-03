import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { formatText, isLocalizedError, WORK_KINDS_BY_ID } from "@ys/core";
import { FsAssetStore, putJson } from "@ys/storage";
import { GATES, STAGES } from "../src/state.ts";
import { addGalleryItem, deleteProject, listGallery, ProjectRepo, projectPrefixes, runWork, type WorkState } from "../src/works.ts";

const store = () => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-works-")));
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
    expect(await listGallery(s, { projectId: "missing" })).toEqual([]);
    await s.put("gallery/items/bad.json", new TextEncoder().encode("{"));
    expect(await listGallery(s)).toHaveLength(2);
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
});

describe("deleteProject", () => {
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
