import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHARACTER_BANK_ID, CharacterRepository, getInboxProject, ProjectRepo, STAGES, type EpisodeInput, type EpisodeState } from "@ys/pipeline/light";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { lastChild, resetStudio } from "./fakes.ts";

vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/locale", () => ({ getI18n: async () => ({ locale: "tr" }) }));
vi.mock("node:child_process", async (orig) => ({ ...(await orig<object>()), spawn: (await import("./fakes.ts")).spawn }));
vi.mock("@ys/media-gateway", async (orig) => ({
  ...(await orig<object>()),
  createProvidersFromEnv: (await import("./fakes.ts")).createProvidersFromEnv,
}));

const root = await vi.hoisted(async () => {
  const { tempRoot } = await import("./fakes.ts");
  const dir = tempRoot();
  process.env.YS_ROOT = dir;
  delete process.env.STORE;
  delete process.env.LEDGER;
  return dir;
});

const server = await import("../../src/lib/server.ts");
const hubLib = await import("../../src/lib/jobs-hub.ts");
const { HUB_LIMIT } = await import("../../src/lib/jobs-hub-types.ts");
const hubRoute = await import("../../src/app/api/jobs/hub/route.ts");
const workRoute = await import("../../src/app/api/projects/[id]/works/[workId]/route.ts");

const req = (method: string, body?: unknown, headers: Record<string, string> = TR, url = "http://localhost:3100/api/projects") =>
  new Request(url, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });

const TR = { "accept-language": "tr-TR,tr;q=0.9" };
const BASE_INPUT: EpisodeInput = { topic: "Konu", lang: "tr", targetSec: 60, tier: "economy", aiClipRatio: 0.2, budgetUsd: 5, width: 1920, height: 1080, fps: 30 };
const NOW = Date.parse("2026-12-22T10:00:00.000Z");

const RANK: Record<string, number> = { running: 0, error: 1, stalled: 1, waiting: 2, draft: 3, done: 4 };

describe("jobs hub", () => {
  // Tüm dosya sabit saatle çalışır: durum ve sıralama gerçek saate bağlı olmasın.
  beforeEach(() => { resetStudio(); hubLib.resetJobsHubCache(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("lists every work with plain status, ranks problems first and counts groups", async () => {
    // Kayıtlar gerçek saatle yazılır; durum ve sıralama sabit NOW'a göre hesaplandığından test saate bağlı değildir.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Hub");
    const character = await new CharacterRepository(server.store()).create({ name: "Evliya", description: "A" });
    const stalled = await projects.createWork(project.id, "character", { characterId: character.id, budgetUsd: 1 });
    stalled.activeStage = "generate";
    stalled.activity = Array.from({ length: 20 }, (_, i) => ({ at: `2026-12-22T09:${String(i).padStart(2, "0")}:00.000Z`, stage: "generate", level: "info" as const, msg: `line ${i}` }));
    await projects.saveWork(stalled);
    const failed = await projects.createWork(project.id, "photo", { prompt: "Bardak", budgetUsd: 1 });
    failed.lastError = { stage: "generate", message: "boom", at: "2026-12-22T09:00:00.000Z" };
    await projects.saveWork(failed);
    await projects.createWork(project.id, "photo", { prompt: "Tabure", budgetUsd: 1 });
    const loose = await projects.createWork((await getInboxProject(server.store())).id, "photo", { prompt: "Serbest", budgetUsd: 1 });
    await server.repo().save({ id: "ep-free", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: { style: "t", story: "t", script: "t" }, waitingFor: "script", agentCostUsd: 0 } as EpisodeState);
    await server.repo().save({ id: "ep-idle", createdAt: "2026-12-01T00:00:00.000Z", input: { ...BASE_INPUT, topic: "render demo" }, done: {}, agentCostUsd: 0 } as EpisodeState);
    await server.repo().save({ id: "ep-new", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: {}, agentCostUsd: 0 } as EpisodeState);
    const linked = await projects.createWork(project.id, "video", { episodeId: "ep-linked", preset: "youtube", characterIds: [] });
    await server.repo().save({ id: "ep-linked", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: {}, agentCostUsd: 0 } as EpisodeState);

    const hub = await hubLib.loadJobsHub("tr", "all", NOW);
    expect(hub.items.find((item) => item.id === stalled.id)).toMatchObject({ title: "Evliya", status: "stalled", projectName: "Hub", href: `/projects/${project.id}/works/${stalled.id}?detail=1`, logHref: `/projects/${project.id}/works/${stalled.id}?detail=1` });
    expect(hub.items.find((item) => item.id === stalled.id)!.activity).toHaveLength(12);
    expect(hub.items.find((item) => item.id === failed.id)).toMatchObject({ status: "error", error: expect.any(String) });
    expect(hub.items.find((item) => item.id === loose.id)).not.toHaveProperty("projectName");
    expect(hub.items.find((item) => item.id === "ep-free")).toMatchObject({ kind: "video", status: "waiting", gate: "script", href: "/videos/ep-free", logHref: "/videos/ep-free#activity", activity: [] });
    expect(hub.items.find((item) => item.id === "ep-new")).toMatchObject({ status: "draft", draftReason: "notStarted" });
    expect(hub.items.some((item) => item.id === "ep-idle")).toBe(false);
    expect(hub.items.find((item) => item.id === linked.id)).toMatchObject({ href: "/videos/ep-linked", logHref: "/videos/ep-linked#activity", draftReason: "notStarted" });
    expect(hub.items.some((item) => item.id === "ep-linked")).toBe(false);
    // Hata ve durdu aynı sırada sayılır.
    const ranks = hub.items.map((item) => RANK[item.status]!);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(hub.counts).toMatchObject({ running: 0, waiting: 1, error: 2, draft: 4, done: 0, total: hub.items.length });
    expect(hub.truncated).toBe(false);
  });

  it("takes a video's failure reason from the episode and tells orphaned, abandoned and unstarted drafts apart", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Videos");
    const failedWork = await projects.createWork(project.id, "video", { episodeId: "ep-failed", preset: "youtube", characterIds: [] });
    await server.repo().save({ id: "ep-failed", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: { style: "t" }, lastError: { stage: "story", message: "Hikâye yazılamadı", at: "2026-12-22T09:00:00.000Z" }, agentCostUsd: 0 } as EpisodeState);
    await server.repo().save({ id: "ep-loose", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: { style: "t" }, lastError: { stage: "story", message: "Boşta hata", at: "2026-12-22T09:00:00.000Z" }, agentCostUsd: 0 } as EpisodeState);
    await server.repo().save({ id: "ep-half", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: { style: "t" }, agentCostUsd: 0 } as EpisodeState);
    const half = await projects.createWork(project.id, "video", { episodeId: "ep-half", preset: "youtube", characterIds: [] });
    const gone = await projects.createWork(project.id, "video", { episodeId: "ep-deleted", preset: "youtube", characterIds: [] });
    const photo = await projects.createWork(project.id, "photo", { prompt: "x", budgetUsd: 1 });
    photo.done = { prompt: "t" } as typeof photo.done;
    await projects.saveWork(photo);
    const hub = await hubLib.loadJobsHub("tr", "all", NOW);
    expect(hub.items.find((item) => item.id === failedWork.id)).toMatchObject({ status: "error", error: "Hikâye yarıda kaldı" });
    expect(hub.items.find((item) => item.id === "ep-loose")).toMatchObject({ status: "error", error: "Hikâye yarıda kaldı" });
    expect(hub.items.find((item) => item.id === half.id)).toMatchObject({ status: "draft", draftReason: "abandoned" });
    expect(hub.items.find((item) => item.id === gone.id)).toMatchObject({ status: "draft", draftReason: "videoMissing" });
    expect(hub.items.find((item) => item.id === photo.id)).toMatchObject({ status: "draft", draftReason: "abandoned" });
  });

  it("marks a work with a running Studio job as running and keeps stale errors off non-failed jobs", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Running");
    const work = await projects.createWork(project.id, "photo", { prompt: "x", budgetUsd: 1 });
    work.lastError = { stage: "generate", message: "old failure", at: "2026-12-22T08:00:00.000Z" };
    await projects.saveWork(work);
    server.startJob(work.id, "job.script", []);
    await server.repo().save({ id: "ep-half-alone", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: { style: "t" }, agentCostUsd: 0 } as EpisodeState);
    await server.repo().save({ id: "ep-running", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: { style: "t" }, heartbeatAt: new Date(NOW).toISOString(), stats: { story: { startedAt: new Date(NOW).toISOString() } }, lastError: { stage: "story", message: "old", at: "2026-12-02T00:00:00.000Z" }, agentCostUsd: 0 } as unknown as EpisodeState);
    await server.repo().save({ id: "ep-finished", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: Object.fromEntries(STAGES.map((stage) => [stage, "t"])), agentCostUsd: 0 } as unknown as EpisodeState);
    const hub = await hubLib.loadJobsHub("tr", "all", NOW);
    expect(hub.items.find((item) => item.id === "ep-finished")).toMatchObject({ status: "done" });
    expect(hub.items.find((item) => item.id === work.id)).toMatchObject({ status: "running" });
    expect(hub.items.find((item) => item.id === work.id)?.error).toBeUndefined();
    expect(hub.items.find((item) => item.id === "ep-half-alone")).toMatchObject({ status: "draft", draftReason: "abandoned" });
    expect(hub.items.find((item) => item.id === "ep-running")).toMatchObject({ status: "running", stage: "story" });
    expect(hub.items.find((item) => item.id === "ep-running")?.error).toBeUndefined();
  });

  it("keeps the gate of a work that waits for approval", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Gate");
    const work = await projects.createWork(project.id, "photo", { prompt: "x", budgetUsd: 1 });
    work.waitingFor = "preview";
    await projects.saveWork(work);
    const hub = await hubLib.loadJobsHub("tr", "all", NOW);
    expect(hub.items.find((item) => item.id === work.id)).toMatchObject({ status: "waiting", gate: "preview" });
  });

  it("still lists works when the character list cannot be read", async () => {
    const projects = new ProjectRepo(server.store());
    const characters = new CharacterRepository(server.store());
    const project = await projects.create("Unreadable");
    const character = await characters.create({ name: "Okunmaz", description: "A" });
    const work = await projects.createWork(project.id, "character", { characterId: character.id, budgetUsd: 1 });
    work.done = Object.fromEntries(["brief", "identity", "references", "generate", "review"].map((stage) => [stage, "t"])) as typeof work.done;
    await projects.saveWork(work);
    vi.spyOn(CharacterRepository.prototype, "list").mockRejectedValue(new Error("list down"));
    const hub = await hubLib.loadJobsHub("tr", "all", NOW);
    expect(hub.items.find((item) => item.id === work.id)).toMatchObject({ status: "done" });
  });

  it("lists the character bank drawing job and counts it as running", async () => {
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", []);
    const hub = await hubLib.loadJobsHub("tr", "all", NOW);
    expect(hub.items.find((item) => item.id === CHARACTER_BANK_ID)).toMatchObject({ status: "running", kind: "character", href: "/characters?new=1&kind=video" });
    expect(hub.counts.running).toBeGreaterThan(0);
  });

  it("keeps listing when one lock file cannot be read and does not call that job stopped", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Locks");
    const work = await projects.createWork(project.id, "photo", { prompt: "x", budgetUsd: 1 });
    work.activeStage = "generate";
    await projects.saveWork(work);
    const ok = await projects.createWork(project.id, "photo", { prompt: "y", budgetUsd: 1 });
    const video = await projects.createWork(project.id, "video", { episodeId: "ep-lock", preset: "youtube", characterIds: [] });
    // Bitmiş, hatalı ve taslak işler de okunamayan kilitte "çalışıyor" ya da "durdu" görünmemeli.
    const finished = await projects.createWork(project.id, "photo", { prompt: "z", budgetUsd: 1 });
    finished.done = { ...finished.done, review: "now" };
    finished.waitingFor = undefined;
    await projects.saveWork(finished);
    const failed = await projects.createWork(project.id, "photo", { prompt: "f", budgetUsd: 1 });
    failed.lastError = { stage: "generate", message: "boom" } as never;
    await projects.saveWork(failed);
    const original = server.store().get.bind(server.store());
    vi.spyOn(server.store(), "get").mockImplementation(async (key: string) => {
      // İş kilidi works/<id>/lock, bölüm kilidi run.lock.json olarak saklanır.
      if (key.includes("/works/") && key.endsWith("lock")) throw new Error("lock unreadable");
      if (key.includes("run.lock")) throw new Error("episode lock unreadable");
      return original(key);
    });
    const hub = await hubLib.loadJobsHub("tr", "all", NOW);
    expect(hub.items.map((item) => item.id)).toEqual(expect.arrayContaining([work.id, ok.id, video.id, finished.id, failed.id]));
    const status = (id: string) => hub.items.find((item) => item.id === id)?.status;
    expect(status(work.id)).toBe("running");
    for (const id of [ok.id, video.id, finished.id, failed.id]) expect(["running", "stalled"]).not.toContain(status(id));
    expect(status(failed.id)).toBe("error");
  });

  it("lists a failed character bank drawing job as an error without a log link", async () => {
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", []);
    lastChild().emit("close", 1);
    const hub = await hubLib.loadJobsHub("tr", "all", NOW);
    const failed = hub.items.find((item) => item.id === CHARACTER_BANK_ID);
    expect(failed).toMatchObject({ status: "error", title: "Karakter çizimi (çizgi görünümü)", error: expect.stringContaining("Karakter çizimi") });
    expect(failed?.logHref).toBeUndefined();
  });

  it("PR 64 incelemesi: hata veren çizimin bağlantısı karakterin sayfasına ya da alanları dolu forma gider", async () => {
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", ["bank", "add", "--name", "Mina", "--desc", "Mavi ceket", "--pack", "flat-explainer", "--line", "flat", "--role", "sunucu", "--reference", "Mina", "--models", "{}", "--character-id", "c-1"]);
    lastChild().emit("close", 1);
    const own = (await hubLib.loadJobsHub("tr", "all", NOW)).items.find((item) => item.id === CHARACTER_BANK_ID);
    expect(own?.href).toBe("/characters/c-1");
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", ["bank", "add", "--name", "Mina", "--desc", "Mavi ceket", "--pack", "flat-explainer", "--line", "flat", "--role", "sunucu", "--reference", "Mina"]);
    lastChild().emit("close", 1);
    const form = (await hubLib.loadJobsHub("tr", "all", NOW)).items.find((item) => item.id === CHARACTER_BANK_ID);
    const url = new URL(form!.href, "http://x");
    expect(url.pathname).toBe("/characters");
    expect(Object.fromEntries(url.searchParams)).toEqual({ new: "1", kind: "video", name: "Mina", description: "Mavi ceket", role: "sunucu", pack: "flat-explainer", lineStyle: "flat", reference: "Mina" });
  });

  it("PR 57 incelemesi: kullanıcının iptal ettiği karakter çizimi hata olarak listelenmez", async () => {
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", []);
    server.cancelJob(CHARACTER_BANK_ID);
    lastChild().emit("close", null, "SIGTERM");
    const hub = await hubLib.loadJobsHub("tr", "all", NOW);
    expect(hub.items.some((item) => item.id === CHARACTER_BANK_ID)).toBe(false);
  });

  it("deletes a failed character bank drawing job by dropping it from the list", async () => {
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", []);
    lastChild().emit("close", 1);
    const res = await hubRoute.DELETE(req("DELETE", { items: [{ id: CHARACTER_BANK_ID }] }, TR, "http://localhost:3100/api/jobs/hub"));
    expect((await res.json()).results).toEqual([{ id: CHARACTER_BANK_ID, ok: true }]);
    hubLib.resetJobsHubCache();
    expect((await hubLib.loadJobsHub("tr", "all", NOW)).items.some((item) => item.id === CHARACTER_BANK_ID)).toBe(false);
  });

  it("shares a running scan and starts the cache time when it ends", async () => {
    const list = vi.spyOn(ProjectRepo.prototype, "list");
    const [a, b] = await Promise.all([hubLib.loadJobsHubCached("tr"), hubLib.loadJobsHubCached("tr", "done")]);
    expect(list).toHaveBeenCalledTimes(1);
    expect(a.counts).toEqual(b.counts);
    list.mockRejectedValueOnce(new Error("store down"));
    vi.setSystemTime(NOW + 3000);
    await expect(hubLib.loadJobsHubCached("tr")).rejects.toThrow("store down");
    await expect(hubLib.loadJobsHubCached("tr")).resolves.toBeTruthy();
  });

  it("includes a requested job outside the first page without changing the count", async () => {
    const full = await hubLib.loadJobsHubCached("tr");
    const last = full.items.at(-1)!;
    for (const [job, expected] of [[last.id, last.id], ["missing", full.items[0]!.id], [full.items[0]!.id, full.items[0]!.id]]) {
      const pinned = await hubLib.loadJobsHubCached("tr", "all", 1, { job });
      expect(pinned.items.map((item) => item.id)).toEqual([expected]);
      expect(pinned.counts).toEqual(full.counts);
    }
  });

  it("returns more jobs when a larger limit is asked", async () => {
    const hub = await hubLib.loadJobsHub("tr", "all", NOW, 1);
    expect(hub.items).toHaveLength(1);
    expect(hub.truncated).toBe(hub.counts.total > 1);
  });

  it.each([300, 1000])("cuts to the limit only after filtering and says so when truncated (%i works)", async (total) => {
    const projects = new ProjectRepo(server.store());
    const before = (await hubLib.loadJobsHub("tr", "all", NOW)).counts.total;
    const project = await projects.create("Many");
    const ids: string[] = [];
    for (let start = 0; start < total; start += 50) {
      const batch = await Promise.all(Array.from({ length: Math.min(50, total - start) }, () => projects.createWork(project.id, "photo", { prompt: "x", budgetUsd: 1 })));
      ids.push(...batch.map((work) => work.id));
    }
    // Birkaç iş "bitti": sıralamada en sonda oldukları için süzgeçsiz ilk 200'e girmezler.
    for (const id of ids.slice(0, 5)) {
      const work = (await projects.getWork(project.id, id))!;
      work.done = Object.fromEntries(["prompt", "generate"].map((stage) => [stage, "t"])) as typeof work.done;
      await projects.saveWork(work);
    }
    const all = await hubLib.loadJobsHub("tr", "all", NOW);
    expect(all.items).toHaveLength(HUB_LIMIT);
    expect(all.truncated).toBe(true);
    expect(all.counts.total - before).toBe(total);
    const done = await hubLib.loadJobsHub("tr", "done", NOW);
    expect(done.items.length).toBe(done.counts.done);
    expect(done.truncated).toBe(false);
    const drafts = await hubLib.loadJobsHub("tr", "draft", NOW);
    expect(drafts.items).toHaveLength(HUB_LIMIT);
    expect(drafts.truncated).toBe(true);
  }, 120_000);

  it("serves the hub, a filter and a counts-only summary, caches the scan briefly and maps failures to 500", async () => {
    const get = (query = "") => hubRoute.GET(new Request(`http://localhost:3100/api/jobs/hub${query}`, { headers: TR }));
    const res = await get();
    expect(Object.keys(await res.json())).toEqual(["items", "truncated", "projects", "approvalCount", "counts"]);
    const summary = await (await get("?summary=1")).json();
    expect(Object.keys(summary)).toEqual(["counts", "approvalCount"]);
    const projectsList = vi.spyOn(ProjectRepo.prototype, "list");
    await get("?filter=done");
    expect((await (await get("?limit=1")).json()).items.length).toBeLessThanOrEqual(1);
    await get("?limit=abc");
    await get("?limit=999999");
    await get("?filter=nonsense");
    expect(projectsList).not.toHaveBeenCalled();
    hubLib.resetJobsHubCache();
    projectsList.mockRejectedValueOnce(new Error("store down"));
    expect((await get()).status).toBe(500);
  });

  it("reloads the cached list after it expires or when the language changes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const list = vi.spyOn(ProjectRepo.prototype, "list");
    await hubLib.loadJobsHubCached("tr");
    await hubLib.loadJobsHubCached("tr", "running");
    expect(list).toHaveBeenCalledTimes(1);
    await hubLib.loadJobsHubCached("en");
    expect(list).toHaveBeenCalledTimes(2);
    vi.setSystemTime(NOW + 3000);
    await hubLib.loadJobsHubCached("en");
    expect(list).toHaveBeenCalledTimes(3);
  });

  it("PR 57 incelemesi: önbellek dil başınadır; iki dil birbirini düşürmez", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const list = vi.spyOn(ProjectRepo.prototype, "list");
    await hubLib.loadJobsHubCached("tr");
    await hubLib.loadJobsHubCached("en");
    await hubLib.loadJobsHubCached("tr");
    await hubLib.loadJobsHubCached("en");
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("PR 57 incelemesi: takılan tarama zaman aşımıyla hata verir", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOW);
    vi.spyOn(ProjectRepo.prototype, "list").mockImplementationOnce(() => new Promise(() => undefined));
    const pending = hubLib.loadJobsHubCached("tr");
    const assertion = expect(pending).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(hubLib.HUB_SCAN_MS + 1);
    await assertion;
  });

  it("deletes only failed, stopped and draft jobs in bulk and reports each result", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Sil");
    const failed = await projects.createWork(project.id, "photo", { prompt: "a", budgetUsd: 1 });
    failed.lastError = { stage: "generate", message: "boom", at: "2026-12-22T09:00:00.000Z" };
    await projects.saveWork(failed);
    const waiting = await projects.createWork(project.id, "photo", { prompt: "b", budgetUsd: 1 });
    waiting.waitingFor = "preview";
    await projects.saveWork(waiting);
    const linked = await projects.createWork(project.id, "video", { episodeId: "ep-del-linked", preset: "youtube", characterIds: [] });
    await server.repo().save({ id: "ep-del-linked", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: { style: "t" }, agentCostUsd: 0 } as EpisodeState);
    await server.repo().save({ id: "ep-del-free", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: {}, agentCostUsd: 0 } as EpisodeState);
    const del = (body: unknown, headers = TR) => hubRoute.DELETE(req("DELETE", body, headers, "http://localhost:3100/api/jobs/hub"));

    const res = await del({ items: [
      { id: failed.id, projectId: project.id },
      { id: waiting.id, projectId: project.id },
      { id: linked.id, projectId: project.id },
      { id: "ep-del-free" },
      { id: "already-gone" },
      { id: "../kotu" },
    ] });
    const { results } = (await res.json()) as { results: { id: string; ok: boolean; error?: string }[] };
    expect(results.map((r) => r.ok)).toEqual([true, false, true, true, false, false]);
    expect(results[4]).toMatchObject({ title: "already-gone", error: expect.stringContaining("Bulunamadı") });
    expect(results[1]!.error).toContain("Yalnız hatalı");
    expect(await projects.getWork(project.id, failed.id)).toBeNull();
    expect(await projects.getWork(project.id, waiting.id)).not.toBeNull();
    expect(await projects.getWork(project.id, linked.id)).toBeNull();
    await expect(server.repo().load("ep-del-linked")).rejects.toThrow();
    await expect(server.repo().load("ep-del-free")).rejects.toThrow();

    // Silinebilir işte sunucu hatası (kilit vb.) yalnız o işi başarısız yapar.
    const stuck = await projects.createWork(project.id, "photo", { prompt: "c", budgetUsd: 1 });
    stuck.lastError = { stage: "generate", message: "boom", at: "2026-12-22T09:00:00.000Z" };
    await projects.saveWork(stuck);
    vi.spyOn(ProjectRepo.prototype, "deleteWork").mockRejectedValueOnce(new Error("disk"));
    const partial = await (await del({ items: [{ id: stuck.id, projectId: project.id }] })).json() as { results: { ok: boolean; error?: string }[] };
    expect(partial.results[0]).toMatchObject({ ok: false, error: "disk", title: expect.any(String) });
  });

  it("rejects malformed bulk-delete bodies with 400 and maps unexpected failures to 500", async () => {
    const del = (body: unknown) => hubRoute.DELETE(req("DELETE", body, TR, "http://localhost:3100/api/jobs/hub"));
    expect((await del("nope")).status).toBe(400);
    expect((await del({})).status).toBe(400);
    expect((await del({ items: [] })).status).toBe(400);
    expect((await del({ items: [null] })).status).toBe(400);
    expect((await del({ items: [{ id: 5 }] })).status).toBe(400);
    expect((await del({ items: [{ id: "x", projectId: 5 }] })).status).toBe(400);
    expect((await del({ items: Array.from({ length: 201 }, (_, i) => ({ id: `e${i}` })) })).status).toBe(400);
    vi.spyOn(ProjectRepo.prototype, "list").mockRejectedValueOnce(new Error("store down"));
    expect((await del({ items: [{ id: "x" }] })).status).toBe(500);
  });

  it("tells the client the project is gone when it can no longer be read after the deletion", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Okunamaz");
    const work = await projects.createWork(project.id, "photo", { prompt: "a", budgetUsd: 1 });
    const get = vi.spyOn(ProjectRepo.prototype, "get").mockRejectedValue(new Error("offline"));
    const res = await workRoute.DELETE(req("DELETE", {}, TR, "http://localhost:3100/x"), { params: Promise.resolve({ id: project.id, workId: work.id }) });
    get.mockRestore();
    expect(await res.json()).toEqual({ ok: true, projectGone: true });
    expect(await projects.getWork(project.id, work.id)).toBeNull();
  });

  it("deletes a single work through its own route: 404 when missing, 409 while running, 400 for a bad id", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Tek");
    const work = await projects.createWork(project.id, "photo", { prompt: "a", budgetUsd: 1 });
    const call = (id: string, workId: string) => workRoute.DELETE(req("DELETE", {}, TR, "http://localhost:3100/x"), { params: Promise.resolve({ id, workId }) });
    expect((await call(project.id, "bulunmayan")).status).toBe(404);
    expect((await call("../kotu", work.id)).status).toBe(400);
    server.startJob(work.id, "job.script", []);
    expect((await call(project.id, work.id)).status).toBe(409);
    server.forgetJob(work.id);
    const done = await call(project.id, work.id);
    expect(done.status).toBe(200);
    expect(await done.json()).toEqual({ ok: true, projectGone: false });
    expect(await projects.getWork(project.id, work.id)).toBeNull();
    // Otomatik proje son işiyle gider; yanıt bunu bildirir.
    const auto = await projects.create("Oto");
    await projects.update(auto.id, { kind: "auto-video" });
    await server.repo().save({ id: "ep-auto-gone", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: {}, agentCostUsd: 0 } as EpisodeState);
    const video = await projects.createWork(auto.id, "video", { episodeId: "ep-auto-gone", preset: "youtube", characterIds: [], projectCreatedForEpisode: true });
    expect(await (await call(auto.id, video.id)).json()).toEqual({ ok: true, projectGone: true });
    vi.spyOn(ProjectRepo.prototype, "getWork").mockRejectedValueOnce(new Error("disk"));
    expect((await call(project.id, work.id)).status).toBe(500);
  });
});

it("serves redacted logs and downloads, keeps legacy activity, and applies a project filter", async () => {
  const { putJson } = await import("@ys/storage");
  const { GET } = await import("../../src/app/api/jobs/logs/route.ts");
  const storage = server.store();
  const projects = new ProjectRepo(storage);
  const project = await projects.create("F3 logs");
  const legacy = await projects.createWork(project.id, "photo", { prompt: "fixture" });
  legacy.activity = [{ at: "t", stage: "generate", level: "error", msg: "old error Bearer legacy-token" }];
  await projects.saveWork(legacy);
  const failed = await projects.createWork(project.id, "photo", { prompt: "fixture" });
  failed.lastError = { stage: "generate", message: "failed", text: { key: "gw.http", params: { status: 401, url: "https://x", body: "no" } }, at: "2026-12-22T09:00:00.000Z" };
  await projects.saveWork(failed);
  await putJson(storage, `projects/${project.id}/works/${failed.id}/attempts.json`, [
    { id: "a", at: failed.lastError.at, stage: "generate", durationMs: 20, outcome: "failed", httpStatus: 401, providerId: "Demo", raw: "Bearer hidden-token https://x/v1?key=hidden-key prompt: private-prompt" },
    { id: "b", at: failed.lastError.at, stage: "generate", durationMs: 1, outcome: "cached" },
  ]);
  const get = (query: string) => GET(req("GET", undefined, TR, `http://127.0.0.1:3203/api/jobs/logs?${query}`));
  const body = await (await get(`job=${failed.id}&errors=1`)).json();
  expect(body.attempts).toHaveLength(1);
  expect(JSON.stringify(body)).not.toMatch(/hidden-token|hidden-key|private-prompt/);
  expect(body.attempts[0].raw).toContain("[gizli]");
  const download = await get(`job=${failed.id}&download=1`);
  expect(download.headers.get("content-disposition")).toBe('attachment; filename="job-logs.json"');
  expect(await download.text()).not.toMatch(/hidden-token|hidden-key|private-prompt/);
  const older = await (await get(`job=${legacy.id}`)).json();
  expect(older).toMatchObject({ attempts: null, activity: [{ msg: "old error Bearer [gizli]" }] });
  expect((await get("job=missing")).status).toBe(404);
  const first = await (await get("limit=1")).json();
  const next = await (await get(`limit=1&cursor=${encodeURIComponent(first.nextCursor)}`)).json();
  expect(first.items[0].id).not.toBe(next.items[0].id);
  const hub = await hubLib.loadJobsHub("en", "all", NOW, HUB_LIMIT, { project: project.id });
  expect(hub.items.map(({ id }) => id).sort()).toEqual([failed.id, legacy.id].sort());
  expect(hub.items.find(({ id }) => id === failed.id)).toMatchObject({ cardState: "error", error: "Demo rejected the key", failureAction: "connections", failureButton: "Fix in Connections" });
});

it("shows a stopped job and a stopped video as stopped after Studio restarts, and groups works outside projects", async () => {
  resetStudio(); hubLib.resetJobsHubCache();
  const projects = new ProjectRepo(server.store());
  const project = await projects.create("Durdurulan");
  const stopped = await projects.createWork(project.id, "photo", { prompt: "fixture" });
  Object.assign(stopped, { stoppedAt: "2026-12-22T09:30:00.000Z", lastError: { stage: "generate", message: "SIGTERM", at: "2026-12-22T09:30:00.000Z" } });
  await projects.saveWork(stopped);
  const loose = await projects.createWork((await getInboxProject(server.store())).id, "photo", { prompt: "serbest" });
  const episode = (id: string, over: object) => server.repo().save({ id, createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: { style: "t" }, agentCostUsd: 0, ...over } as EpisodeState);
  await episode("ep-stopped", { stoppedAt: "2026-12-22T09:30:00.000Z" });
  await episode("ep-broken", { lastError: { stage: "story", message: "boom", at: "2026-12-22T09:30:00.000Z" } });
  // Deneme dosyası okunamayan iş (aynı adda klasör) listeyi düşürmez.
  await mkdir(join(root, ".data/assets/episodes/ep-broken/attempts.json"), { recursive: true });

  const hub = await hubLib.loadJobsHub("tr", "all", NOW, 5000);
  const find = (id: string) => hub.items.find((item) => item.id === id)!;
  expect(find(stopped.id)).toMatchObject({ status: "draft", cardState: "stopped", draftReason: "abandoned" });
  expect(find(stopped.id)).not.toHaveProperty("error");
  expect(find("ep-stopped")).toMatchObject({ status: "draft", cardState: "stopped", draftReason: "abandoned" });
  expect(find("ep-broken")).toMatchObject({ cardState: "error", error: "Hikâye yarıda kaldı", failureAction: "retry", failureButton: "Tekrar dene" });

  const inbox = await hubLib.loadJobsHub("tr", "all", NOW, 5000, { project: "projesiz" });
  expect(inbox.items.map(({ id }) => id)).toEqual(expect.arrayContaining([loose.id, "ep-stopped"]));
  expect(inbox.items.some(({ id }) => id === stopped.id)).toBe(false);
  // İstenen iş yalnız seçili projedeyse listeye girer.
  const pick = async (job: string) => (await hubLib.loadJobsHub("tr", "all", NOW, 1, { project: "projesiz", job })).items.map(({ id }) => id);
  expect(await pick(inbox.items.at(-1)!.id)).toEqual([inbox.items.at(-1)!.id]);
  expect(await pick(stopped.id)).toEqual([inbox.items[0]!.id]);
  const res = await hubRoute.GET(new Request(`http://127.0.0.1:3203/api/jobs/hub?project=${project.id}`, { headers: TR }));
  expect((await res.json()).items.map(({ id }: { id: string }) => id)).toEqual([stopped.id]);
});
