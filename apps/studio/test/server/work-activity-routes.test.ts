import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizedError, msg } from "@ys/core";
import { ACTIVITY_LIMIT, CharacterRepository, ProjectRepo, STALL_AFTER_MS } from "@ys/pipeline/light";
import { FsAssetStore } from "@ys/storage";

const fake = vi.hoisted(() => ({
  store: undefined as unknown as FsAssetStore,
  jobs: new Map<string, { status: "running" | "done" | "error"; label: string; log: string[]; startedAt: string }>(),
  episode: null as Record<string, unknown> | null,
  episodeMissing: false,
  episodeLoadError: false,
}));

vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/server", () => ({
  store: () => fake.store,
  getJob: (id: string) => fake.jobs.get(id),
  startJob: vi.fn(),
  repo: () => ({
    summaries: async () => ({ episodes: [], notices: [] }),
    load: async () => {
      if (fake.episodeLoadError) throw new Error("unexpected episode read error");
      if (fake.episodeMissing || !fake.episode) {
        throw new LocalizedError(msg("err.episode.notFound", { id: "ep-1" }));
      }
      return fake.episode;
    },
  }),
  ledgerEntries: async () => [],
}));

const { GET } = await import("../../src/app/api/projects/[id]/works/[workId]/route.ts");
const { loadDashboardData } = await import("../../src/lib/dashboard.ts");

const dirs: string[] = [];
afterEach(() => {
  fake.jobs.clear();
  fake.episode = null;
  fake.episodeMissing = false;
  fake.episodeLoadError = false;
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("GET /api/projects/[id]/works/[workId] status", () => {
  it("reports running, stalled, and error workStatus alongside work and job", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ys-work-api-"));
    dirs.push(dir);
    fake.store = new FsAssetStore(dir);
    const repo = new ProjectRepo(fake.store);
    const project = await repo.create("Work API");
    const work = await repo.createWork(project.id, "photo", { mode: "single", prompt: "Hat", budgetUsd: 1 });
    work.activeStage = "generate";
    work.heartbeatAt = new Date(Date.now() - STALL_AFTER_MS - 5000).toISOString();
    await fake.store.put(`projects/${project.id}/works/${work.id}/state.json`, new TextEncoder().encode(JSON.stringify(work)));

    const stalledRes = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: project.id, workId: work.id }) });
    expect(stalledRes.status).toBe(200);
    expect(await stalledRes.json()).toMatchObject({ status: { status: "stalled", stage: "generate" } });

    work.heartbeatAt = new Date().toISOString();
    await repo.saveWork(work);
    fake.jobs.set(work.id, { status: "running", label: "job.photo", log: [], startedAt: new Date().toISOString() });
    const runRes = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: project.id, workId: work.id }) });
    expect(await runRes.json()).toMatchObject({ status: { status: "running", stage: "generate" } });

    const origGet = fake.store.get.bind(fake.store);
    fake.store.get = async (key: string) => {
      if (key.endsWith("/lock")) throw new Error("lock read error");
      return origGet(key);
    };
    const fallbackRes = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: project.id, workId: work.id }) });
    expect(fallbackRes.status).toBe(200);

    fake.store.get = origGet;
    fake.jobs.clear();
    work.activeStage = undefined;
    work.lastError = {
      stage: "generate",
      message: "raw",
      text: msg("gw.noProvider", { capability: "t2i", quality: "standard", tier: "economy" }),
      at: new Date().toISOString(),
    };
    await repo.saveWork(work);
    const dashboard = await loadDashboardData();
    expect(dashboard.errorItems[0]?.errorText?.key).toBe("gw.noProvider");
  });

  it("PR 57 incelemesi: hata veren karakter çizimi ana sayfanın hata sayısına girer; kullanıcı iptali girmez", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ys-dashboard-bank-"));
    dirs.push(dir);
    fake.store = new FsAssetStore(dir);
    fake.jobs.set("character-bank", { status: "error", endedAt: "2026-12-22T10:00:00.000Z" } as never);
    const failed = await loadDashboardData();
    expect(failed.errorCount).toBe(1);
    expect(failed.errorItems[0]).toMatchObject({ kind: "character", titleKey: "jobs.hub.bankFailedTitle", href: "/characters?new=1&kind=video" });
    fake.jobs.set("character-bank", { status: "error", cancelled: true } as never);
    expect((await loadDashboardData()).errorCount).toBe(0);
    fake.jobs.set("character-bank", { status: "error" } as never);
    expect((await loadDashboardData()).errorItems[0]?.at).toBeTruthy();
  });

  it("keeps the dashboard working when the character list cannot be read", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ys-dashboard-chars-"));
    dirs.push(dir);
    fake.store = new FsAssetStore(dir);
    const spy = vi.spyOn(CharacterRepository.prototype, "list").mockRejectedValueOnce(new Error("unreadable"));
    await expect(loadDashboardData()).resolves.toBeTruthy();
    spy.mockRestore();
  });

  it("links a waiting job's character by name on the dashboard data", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ys-dashboard-names-"));
    dirs.push(dir);
    fake.store = new FsAssetStore(dir);
    await new CharacterRepository(fake.store).create({ name: "Mira", description: "kısa saç" });
    const projects = new ProjectRepo(fake.store);
    const project = await projects.create("Adlar");
    const work = await projects.createWork(project.id, "character", {});
    const mira = (await new CharacterRepository(fake.store).list())[0]!;
    work.input = { characterId: mira.id };
    work.lastError = { stage: "generate", message: "x", at: "2026-12-22T10:00:00.000Z" };
    await projects.saveWork(work);
    const dashboard = await loadDashboardData();
    expect(JSON.stringify(dashboard.errorItems[0])).toContain("Mira");
  });

  it("returns bounded read-only episode activity and status for video works", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ys-video-api-"));
    dirs.push(dir);
    fake.store = new FsAssetStore(dir);
    const repo = new ProjectRepo(fake.store);
    const project = await repo.create("Video API");
    const videoWork = await repo.createWork(project.id, "video", { episodeId: "ep-1" });

    fake.episode = {
      id: "ep-1",
      createdAt: "2026-12-04T10:00:00.000Z",
      input: { topic: "Uzay" },
      done: {},
      approved: {},
      stats: {},
      activity: Array.from({ length: 405 }, (_, i) => ({
        at: "2026-12-04T10:00:00.000Z",
        stage: "script",
        level: "info",
        msg: `ep line ${i + 1}`,
      })),
    };
    fake.jobs.set("ep-1", { status: "running", label: "job.episode", log: ["step"], startedAt: "2026-12-04T10:00:00.000Z" });

    const res = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: project.id, workId: videoWork.id }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { activity: Array<{ msg: string }>; status: { status: string }; episodeMissing: boolean; job: { status: string } };
    expect(body.episodeMissing).toBe(false);
    expect(body.status.status).toBe("running");
    expect(body.job.status).toBe("running");
    expect(body.activity).toHaveLength(ACTIVITY_LIMIT);
    expect(body.activity[0]?.msg).toBe("ep line 6");

    fake.jobs.clear();
    fake.episodeMissing = true;
    const missingRes = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: project.id, workId: videoWork.id }) });
    expect(missingRes.status).toBe(200);
    expect(await missingRes.json()).toMatchObject({ episodeMissing: true, activity: [] });

    fake.episodeMissing = false;
    fake.episodeLoadError = true;
    const errRes = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: project.id, workId: videoWork.id }) });
    expect(errRes.status).toBe(500);

    // Episode kilidi okunamadığında hata fırlatmaz, kilitsiz kabul edilir; geçersiz video inputunda standart yanıt döner.
    fake.episodeLoadError = false;
    const origGet2 = fake.store.get.bind(fake.store);
    fake.store.get = async (key: string) => {
      if (key.includes("ep-1")) throw new Error("ep lock fail");
      return origGet2(key);
    };
    const lockFailRes = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: project.id, workId: videoWork.id }) });
    expect(lockFailRes.status).toBe(200);
    fake.store.get = origGet2;

    const badWork = { id: "bad-video", projectId: project.id, kind: "video", createdAt: new Date().toISOString(), input: { invalid: true }, done: {}, approved: {}, stats: {} };
    await fake.store.put(`projects/${project.id}/works/${badWork.id}/state.json`, new TextEncoder().encode(JSON.stringify(badWork)));
    const badRes = await GET(new Request("http://localhost"), { params: Promise.resolve({ id: project.id, workId: badWork.id }) });
    expect(badRes.status).toBe(200);
    expect((await badRes.json() as { activity?: unknown }).activity).toBeUndefined();
  });
});
