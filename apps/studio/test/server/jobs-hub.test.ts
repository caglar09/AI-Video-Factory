import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHARACTER_BANK_ID, CharacterRepository, EpisodeRepo, getInboxProject, ProjectRepo, STAGES, type EpisodeInput, type EpisodeState } from "@ys/pipeline/light";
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
const logsRoute = await import("../../src/app/api/jobs/logs/route.ts");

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
    expect(hub.items.find((item) => item.id === failed.id)?.failureByLocale).toMatchObject({
      tr: { error: "Üretim yarıda kaldı" }, en: { error: "Generate stopped halfway" },
    });
    expect(hub.items.find((item) => item.id === loose.id)).not.toHaveProperty("projectName");
    expect(hub.items.find((item) => item.id === "ep-free")).toMatchObject({ kind: "video", status: "waiting", gate: "script", href: "/videos/ep-free", logHref: "/videos/ep-free/details", activity: [] });
    expect(hub.items.find((item) => item.id === "ep-new")).toMatchObject({ status: "draft", draftReason: "notStarted" });
    expect(hub.items.some((item) => item.id === "ep-idle")).toBe(false);
    expect(hub.items.find((item) => item.id === linked.id)).toMatchObject({ href: "/videos/ep-linked", logHref: "/videos/ep-linked/details", draftReason: "notStarted" });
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
    expect(hub.items.find((item) => item.id === CHARACTER_BANK_ID)).toMatchObject({ status: "running", kind: "character", href: "/?tool=character&kind=video" });
    expect(hub.counts.running).toBeGreaterThan(0);
  });

  it("shows the bank drawing job's process log as its activity", async () => {
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", []);
    lastChild().stderr!.emit("data", Buffer.from("(node:1) ExperimentalWarning: SQLite\n(Use `node --trace-warnings ...` to show)\n"));
    lastChild().stdout!.emit("data", Buffer.from("ajan: likeness-analyst (m)\najan: likeness-analyst alt süreci düştü (x), 2 sn sonra yeniden deneniyor\n"));
    const running = (await hubLib.loadJobsHub("tr", "all", NOW)).items.find((item) => item.id === CHARACTER_BANK_ID);
    expect(running?.activity.map(({ msg, level }) => [msg, level])).toEqual([
      ["ajan: likeness-analyst (m)", "info"],
      ["ajan: likeness-analyst alt süreci düştü (x), 2 sn sonra yeniden deneniyor", "error"],
    ]);
    expect(Date.parse(running!.activity[0]!.at)).not.toBeNaN();
    // Zamanı kaydedilmemiş son satır (çıkış kodu) işin bitiş anını alır.
    lastChild().emit("close", 1);
    hubLib.resetJobsHubCache();
    const failed = (await hubLib.loadJobsHub("tr", "all", NOW)).items.find((item) => item.id === CHARACTER_BANK_ID);
    expect(failed?.activity.at(-1)).toMatchObject({ level: "error", at: failed!.at });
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
    expect(url.pathname).toBe("/");
    expect(Object.fromEntries(url.searchParams)).toEqual({ tool: "character", kind: "video", name: "Mina", description: "Mavi ceket", role: "sunucu", pack: "flat-explainer", lineStyle: "flat", reference: "Mina" });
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

  it("bulk deletion rechecks each work after an earlier deletion", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Yarış");
    const first = await projects.createWork(project.id, "photo", { prompt: "a", budgetUsd: 1 });
    const second = await projects.createWork(project.id, "photo", { prompt: "b", budgetUsd: 1 });
    const original = ProjectRepo.prototype.deleteWork;
    vi.spyOn(ProjectRepo.prototype, "deleteWork").mockImplementation(async function (this: ProjectRepo, projectId, workId) {
      if (workId === first.id) {
        const current = await projects.getWork(project.id, second.id);
        current!.waitingFor = "preview";
        await projects.saveWork(current!);
      }
      return original.call(this, projectId, workId);
    });
    const results = await hubLib.deleteHubItems("tr", [{ id: first.id, projectId: project.id }, { id: second.id, projectId: project.id }]);
    expect(results.map((item) => item.ok)).toEqual([true, false]);
    expect(results[1]?.error).toBeTruthy();
    expect(await projects.getWork(project.id, second.id)).not.toBeNull();
  });

  it("bulk deletion reports an episode that starts before its lock is acquired", async () => {
    const episode = { id: "ep-race", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: {}, agentCostUsd: 0 } as EpisodeState;
    const episodes = server.repo();
    await episodes.save(episode);
    const running = { ...episode, stats: { style: { startedAt: new Date(NOW).toISOString() } } } as EpisodeState;
    const load = vi.spyOn(episodes, "load").mockResolvedValueOnce(episode).mockResolvedValueOnce(running);
    const results = await hubLib.deleteHubItems("tr", [{ id: episode.id }]);
    expect(results[0]).toMatchObject({ ok: false, error: expect.stringContaining("önce") });
    load.mockRestore();
    expect(await episodes.load(episode.id)).toBeDefined();
  });

  it("bulk deletion preserves a bank job restarted after the list was read", async () => {
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", []);
    lastChild().emit("close", 1);
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Yarış");
    const first = await projects.createWork(project.id, "photo", { prompt: "a", budgetUsd: 1 });
    const original = ProjectRepo.prototype.deleteWork;
    vi.spyOn(ProjectRepo.prototype, "deleteWork").mockImplementation(async function (this: ProjectRepo, projectId, workId) {
      server.startJob(CHARACTER_BANK_ID, "job.bankAdd", []);
      return original.call(this, projectId, workId);
    });
    const results = await hubLib.deleteHubItems("tr", [{ id: first.id, projectId: project.id }, { id: CHARACTER_BANK_ID }]);
    expect(results.map((item) => item.ok)).toEqual([true, false]);
    expect(results[1]?.error).toBeTruthy();
    expect(server.getJob(CHARACTER_BANK_ID)?.status).toBe("running");
  });

  it("deletes a waiting job only with `waiting`, never a running one", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Bekleyen");
    const waiting = await projects.createWork(project.id, "photo", { prompt: "b", budgetUsd: 1 });
    waiting.waitingFor = "preview";
    await projects.saveWork(waiting);
    const running = await projects.createWork(project.id, "photo", { prompt: "r", budgetUsd: 1 });
    const release = await acquireLockForKey(server.store(), `${project.id}/${running.id}`, `projects/${project.id}/works/${running.id}/lock`);
    const del = async (body: unknown) => ((await (await hubRoute.DELETE(req("DELETE", body, TR, "http://localhost:3100/api/jobs/hub"))).json()) as { results: { ok: boolean; error?: string }[] }).results;
    const items = [{ id: waiting.id, projectId: project.id }, { id: running.id, projectId: project.id }];

    const refused = await del({ items, done: true });
    expect(refused.map((r) => r.ok)).toEqual([false, false]);
    expect(refused[1]!.error).toContain("önce durdur");
    expect(await projects.getWork(project.id, waiting.id)).not.toBeNull();

    const bulk = await del({ items, done: true, waiting: true });
    expect(bulk.map((r) => r.ok)).toEqual([false, false]);
    const results = await del({ items: [items[0]], done: true, waiting: true });
    expect(results.map((r) => r.ok)).toEqual([true]);
    expect(await projects.getWork(project.id, waiting.id)).toBeNull();
    expect(await projects.getWork(project.id, running.id)).not.toBeNull();
    await release();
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
  expect(download.headers.get("content-disposition")).toBe(`attachment; filename="job-${failed.id}.log"`);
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

it("sends only known failed game items and marks unknown results for explicit selection", async () => {
  resetStudio(); hubLib.resetJobsHubCache();
  const projects = new ProjectRepo(server.store());
  const project = await projects.create("Tekrar dene");
  const work = await projects.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", count: 3, names: ["Altın", "İksir", "Elma"], styleDescription: "düz" });
  work.items = [
    { index: 0, idempotencyKey: "failed", status: "failed", paidImageCostMicroUsd: 0 },
    { index: 1, idempotencyKey: "unknown", status: "unknown", paidImageCostMicroUsd: 0 },
    { index: 2, idempotencyKey: "pending", status: "pending", paidImageCostMicroUsd: 0 },
  ];
  const crashed = await projects.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", count: 1, names: ["Taş"], styleDescription: "düz" });
  crashed.items = [{ index: 0, idempotencyKey: "submitted", status: "submitted", paidImageCostMicroUsd: 0 }];
  await projects.saveWork(crashed);
  work.lastError = { stage: "generate", message: "Öğe 2 başarısız; yeniden denemeyi seçin", text: { key: "err.gameAsset.failed", params: { index: 2 } }, at: "2026-12-22T09:00:00.000Z" };
  await projects.saveWork(work);
  const data = await feedLib.loadStudioFeed("tr", { project: project.id });
  expect(data.items.find(({ id }) => id === work.id)).toMatchObject({ card: "error", retryItems: [0, 2], unknownResult: true });
  expect(data.items.find(({ id }) => id === crashed.id)).toMatchObject({ unknownResult: true });
});

it("sends an exhausted photo work to its own page instead of a plain retry", async () => {
  resetStudio(); hubLib.resetJobsHubCache();
  const projects = new ProjectRepo(server.store());
  const project = await projects.create("Hak doldu");
  const work = await projects.createWork(project.id, "photo", { prompt: "fixture", photoOutputs: [{ index: 0, passed: false, draws: 3 }] });
  work.lastError = { stage: "generate", message: "kalite", text: { key: "err.photo.qualityGate", params: { index: 1 } }, at: "2026-12-22T09:00:00.000Z" };
  await projects.saveWork(work);
  const data = await feedLib.loadStudioFeed("tr", { project: project.id });
  expect(data.items.find(({ id }) => id === work.id)?.choiceHref).toBe(`/projects/${project.id}/works/${work.id}?detail=1`);
});

it("asks for the work page on the Jobs screen when a photo has used up its draws", async () => {
  resetStudio(); hubLib.resetJobsHubCache();
  const projects = new ProjectRepo(server.store());
  const project = await projects.create("Hak doldu");
  const failed = async (draws: number) => {
    const work = await projects.createWork(project.id, "photo", { prompt: "fixture", photoOutputs: [{ index: 0, passed: false, draws }] });
    work.lastError = { stage: "generate", message: "kalite", text: { key: "err.photo.qualityGate", params: { index: 1 } }, at: "2026-12-22T09:00:00.000Z" };
    await projects.saveWork(work);
    return work.id;
  };
  const exhausted = await failed(3);
  const open = await failed(1);
  const hub = await hubLib.loadJobsHub("tr", "all", NOW);
  expect(hub.items.find(({ id }) => id === exhausted)).toMatchObject({ itemRetry: true, href: `/projects/${project.id}/works/${exhausted}?detail=1` });
  expect(hub.items.find(({ id }) => id === open)).not.toHaveProperty("itemRetry");
});

it("flags unfinished game asset items and keeps the atlas failure detail", async () => {
  resetStudio(); hubLib.resetJobsHubCache();
  const projects = new ProjectRepo(server.store());
  const project = await projects.create("Bayraklar");
  const game = await projects.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", count: 1, names: ["İksir"], styleDescription: "düz" });
  game.items = [{ index: 0, idempotencyKey: "k", status: "unknown", paidImageCostMicroUsd: 0 }];
  game.lastError = { stage: "atlas", message: "Atlas yapılamadı", text: { key: "err.gameAsset.atlasMissing" }, at: "2026-12-22T09:00:00.000Z" };
  await projects.saveWork(game);
  const declined = await projects.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", count: 1, names: ["Ok"], styleDescription: "düz" });
  declined.lastError = { stage: "generate", message: "red", text: { key: "gw.fal.contentRejected" }, at: "2026-12-22T09:00:00.000Z" };
  await projects.saveWork(declined);
  const plain = await projects.createWork(project.id, "photo", { prompt: "fixture" });
  const { items } = await hubLib.loadJobsHub("tr", "all", NOW, HUB_LIMIT, { project: project.id });
  expect(items.find(({ id }) => id === game.id)).toMatchObject({ itemRetry: true, failureDetail: "Dışa aktarılacak atlas manifesti bulunamadı" });
  expect(items.find(({ id }) => id === declined.id)).toMatchObject({ failureRecipe: true, failureButton: "Tarifi değiştir" });
  const other = items.find(({ id }) => id === plain.id)!;
  expect([other.itemRetry, other.failureRecipe]).toEqual([undefined, undefined]);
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

const feedLib = await import("../../src/lib/studio-feed.ts");
const dataLib = await import("../../src/lib/studio-data.ts");
const galleryRoute = await import("../../src/app/api/gallery/[itemId]/route.ts");
const { acquireLockForKey, addGalleryItem, listGallery, saveCustomStyle, updateLinks } = await import("@ys/pipeline/light");
const { CharacterIdentityCard, withCardSlots, WORK_KINDS_BY_ID } = await import("@ys/core");

describe("Stüdyo akışı (F10)", () => {
  const png = (n: number) => new Uint8Array([137, 80, 78, 71, n]);
  const finish = (kind: "photo" | "character" | "model3d") => Object.fromEntries(WORK_KINDS_BY_ID[kind].stages.map((stage) => [stage, "2026-12-22T09:00:00.000Z"]));
  const feed = (query: Record<string, string> = {}) => hubRoute.GET(new Request(`http://localhost:3100/api/jobs/hub?${new URLSearchParams({ feed: "1", ...query })}`, { headers: TR }));

  beforeEach(() => { resetStudio(); hubLib.resetJobsHubCache(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("tür süzgeci kart sınırından önce uygulanır ve diğer süzgeçlerle birleşir", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Türler");
    const model = await projects.createWork(project.id, "model3d", { prompt: "Eski model", budgetUsd: 1 });
    model.createdAt = "2026-12-01T10:00:00.000Z";
    model.done = finish("model3d");
    await projects.saveWork(model);
    const photo = await projects.createWork(project.id, "photo", { prompt: "Yeni fotoğraf", budgetUsd: 1 });
    await projects.saveWork(photo);
    const ids = async (query: Parameters<typeof feedLib.loadStudioFeed>[1]) => (await feedLib.loadStudioFeed("tr", query)).items.map((item) => item.id);
    expect(await ids({ project: project.id, limit: 1 })).toEqual([photo.id]);
    expect(await ids({ project: project.id, limit: 1, type: "model3d" })).toEqual([model.id]);
    expect(await ids({ project: project.id, type: "model3d", filter: "done" })).toEqual([model.id]);
    expect(await ids({ project: project.id, type: "model3d", filter: "waiting" })).toEqual([]);
    const body = async (query: Record<string, string>) => ((await (await feed({ project: project.id, ...query })).json()) as { items: { kind: string }[]; empty: boolean });
    expect((await body({ type: "photo" })).items.map((item) => item.kind)).toEqual(["photo"]);
    expect(await body({ type: "video" })).toMatchObject({ items: [], empty: false });
    // Bilinmeyen tür süzmez.
    expect((await body({ type: "toString" })).items).toHaveLength(2);
  });

  it("proje süzgeci: projenin işleri (bağlananlar dahil), projesiz işler, hepsi; durum süzgeci ve en yeni önce", async () => {
    const projects = new ProjectRepo(server.store());
    const a = await projects.create("Akış A");
    const b = await projects.create("Akış B");
    const inbox = await getInboxProject(server.store());
    const first = await projects.createWork(a.id, "photo", { prompt: "Bir", budgetUsd: 1 });
    first.createdAt = "2026-12-20T10:00:00.000Z";
    first.done = finish("photo");
    await projects.saveWork(first);
    const second = await projects.createWork(a.id, "photo", { prompt: "İki", budgetUsd: 1 });
    second.createdAt = "2026-12-21T10:00:00.000Z";
    second.waitingFor = "preview";
    await projects.saveWork(second);
    const other = await projects.createWork(b.id, "photo", { prompt: "Öteki", budgetUsd: 1 });
    await updateLinks(server.store(), { targets: [{ type: "work", id: other.id }], add: [a.id] });
    const loose = await projects.createWork(inbox.id, "photo", { prompt: "Serbest", budgetUsd: 1 });
    await server.repo().save({ id: "ep-feed-free", createdAt: "2026-12-22T08:00:00.000Z", input: BASE_INPUT, done: {}, agentCostUsd: 0 } as EpisodeState);

    const ids = async (query: Record<string, string>) => ((await (await feed(query)).json()) as { items: { id: string }[] }).items.map(({ id }) => id);
    expect(await ids({ project: a.id })).toEqual([other.id, second.id, first.id]);
    expect(await ids({ project: a.id, filter: "done" })).toEqual([first.id]);
    expect(await ids({ project: a.id, filter: "waiting" })).toEqual([second.id]);
    expect(await ids({ project: a.id, filter: "garip" })).toEqual([other.id, second.id, first.id]);
    expect(await ids({ project: b.id })).toEqual([other.id]);
    const unlinked = await ids({ project: "projesiz" });
    expect(unlinked).toEqual(expect.arrayContaining([loose.id, "ep-feed-free"]));
    expect(unlinked).not.toContain(first.id);
    // Proje verilmezse her projenin işi gelir (dosyadaki öteki testlerin kayıtları da var: yalnız en yenisine bakılır).
    expect((await ids({})).length).toBeGreaterThan(5);
    const empty = (await (await feed({ project: "yok-boyle-proje" })).json()) as { items: unknown[]; empty: boolean; running: boolean; truncated: boolean };
    expect(empty).toEqual({ items: [], empty: true, running: false, truncated: false });
    vi.spyOn(hubLib, "scanJobsCached").mockRejectedValueOnce(new Error("disk"));
    hubLib.resetJobsHubCache();
    vi.spyOn(ProjectRepo.prototype, "list").mockRejectedValueOnce(new Error("disk"));
    expect((await feed()).status).toBe(500);
  });

  it("akış en yeni 60 kartı tutar; cevap boyu sınırlı kalır", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Kalabalık");
    for (let i = 0; i < 65; i++) {
      const work = await projects.createWork(project.id, "photo", { prompt: `Tarif ${i} ${"x".repeat(200)}`, budgetUsd: 1 });
      work.createdAt = new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString();
      await projects.saveWork(work);
    }
    const res = await feed({ project: project.id });
    const text = await res.text();
    const body = JSON.parse(text) as { items: { title: string }[]; truncated: boolean };
    expect(body.items).toHaveLength(60);
    expect(body.truncated).toBe(true);
    expect(body.items[0]!.title).toMatch(/^Tarif 64/);
    // 60 kart ve uzun başlıklarla bile cevap 64 KB'ı geçmez (yoklama her 2,5 saniyede bir gelir).
    expect(new TextEncoder().encode(text).byteLength).toBeLessThan(64 * 1024);
  });

  it("kartın görseli ve bilgisi: çıktılar, süren işin ilerlemesi, tutar sorusu, karakter görünümleri, senaryo ve video resmi", async () => {
    const store = server.store();
    const projects = new ProjectRepo(store);
    const project = await projects.create("Zengin");
    const elsewhere = await projects.create("Başka");
    const done = await projects.createWork(project.id, "photo", { prompt: "Demlik tarifi", budgetUsd: 1 });
    done.done = finish("photo");
    await projects.saveWork(done);
    vi.setSystemTime(Date.parse("2026-12-22T09:01:00.000Z"));
    const later = await addGalleryItem(store, png(2), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: done.id, stage: "generate" }, characterIds: [], tags: [] });
    vi.setSystemTime(Date.parse("2026-12-22T09:00:00.000Z"));
    const firstOut = await addGalleryItem(store, png(1), { media: "image", mimeType: "image/png", title: "Kırmızı demlik", source: { kind: "photo", projectId: project.id, workId: done.id, stage: "generate" }, characterIds: [], tags: [] });
    vi.setSystemTime(NOW);
    await addGalleryItem(store, png(3), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: elsewhere.id, workId: done.id, stage: "generate" }, characterIds: [], tags: [] });
    const running = await projects.createWork(project.id, "photo", { prompt: "Süren", budgetUsd: 1 });
    running.done = { prompt: "2026-12-22T09:00:00.000Z" };
    running.heartbeatAt = "2026-12-22T09:59:00.000Z";
    await projects.saveWork(running);
    server.startJob(running.id, "job.script", []);
    const costly = await projects.createWork(project.id, "photo", { prompt: "Tutarlı", budgetUsd: 1 });
    costly.waitingFor = "cost";
    costly.costRequest = { usd: 0.4, at: "2026-12-22T09:00:00.000Z", spentUsd: 0, providerId: "fal:flux", ceilingUsd: 0.5, unknownProviders: [] };
    await projects.saveWork(costly);
    const characters = new CharacterRepository(store);
    const mira = await characters.create({ name: "Mira", description: "A" });
    const front = await addGalleryItem(store, png(4), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: "char-src", stage: "generate" }, characterIds: [], tags: [] });
    const now = new Date().toISOString();
    const blank = CharacterIdentityCard.parse({ id: "mira-card", characterId: mira.id, views: {}, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
    await characters.saveIdentityCard(mira.id, withCardSlots(blank, [{ slotId: "front", group: "direction", label: "Ön", itemId: front.id }, { slotId: "pose-1", group: "pose", label: "Poz", itemId: "kayip-resim" }], now));
    const views = await projects.createWork(project.id, "character", { characterId: mira.id, budgetUsd: 1, slots: [] });
    views.waitingFor = "views";
    await projects.saveWork(views);
    const nocard = await projects.createWork(project.id, "character", { characterId: "kartsiz", budgetUsd: 1 });
    nocard.waitingFor = "views";
    await projects.saveWork(nocard);
    await server.repo().save({ id: "ep-feed-script", createdAt: "2026-12-22T07:00:00.000Z", input: BASE_INPUT, done: { style: "t", story: "t", script: "t" }, waitingFor: "script", script: { scenes: [{ id: "s1", narration: "Gökyüzü mavidir. Neden? Çünkü ışık saçılır! Dördüncü cümle." }] }, concept: { selected: { c1: { key: "assets/ep-thumb.png" } } }, agentCostUsd: 0 } as unknown as EpisodeState);
    await server.repo().save({ id: "ep-feed-blank", createdAt: "2026-12-22T06:00:00.000Z", input: BASE_INPUT, done: { style: "t", story: "t", script: "t" }, waitingFor: "script", script: { scenes: [{ id: "s1", narration: " " }] }, agentCostUsd: 0 } as unknown as EpisodeState);
    // Kilidi tutulan (Stüdyo dışında süren) işler: başlangıç canlılık anından, o da yoksa kayıttan.
    const beat = await projects.createWork(project.id, "photo", { prompt: "Kilitli", budgetUsd: 1 });
    beat.heartbeatAt = "2026-12-22T09:59:50.000Z";
    await projects.saveWork(beat);
    const bare1 = await projects.createWork(project.id, "photo", { prompt: "Kilitli 2", budgetUsd: 1 });
    const releases = await Promise.all([beat, bare1].map((w) => acquireLockForKey(store, `${project.id}/${w.id}`, `projects/${project.id}/works/${w.id}/lock`)));
    const linkedVideo = await projects.createWork(project.id, "video", { episodeId: "ep-feed-linked", preset: "youtube", characterIds: [] });
    await server.repo().save({ id: "ep-feed-linked", createdAt: "2026-12-22T04:00:00.000Z", input: BASE_INPUT, done: { style: "t" }, agentCostUsd: 0 } as EpisodeState);
    await server.repo().save({ id: "ep-feed-run", createdAt: "2026-12-22T05:00:00.000Z", input: BASE_INPUT, done: { style: "t" }, heartbeatAt: new Date(NOW).toISOString(), stats: { story: { startedAt: "2026-12-22T09:58:00.000Z" } }, agentCostUsd: 0 } as unknown as EpisodeState);

    const data = await feedLib.loadStudioFeed("tr", { project: project.id });
    const find = (id: string) => data.items.find((item) => item.id === id)!;
    // Çıktılar en eskiden; kartın adı ilk çıktının adıdır, başka projeye yazılmış çıktı karta girmez.
    expect(find(done.id)).toMatchObject({ card: "done", title: "Kırmızı demlik", outputs: [{ id: firstOut.id, title: "Kırmızı demlik" }, { id: later.id, media: "image" }] });
    expect(find(done.id).outputs).toHaveLength(2);
    expect(find(running.id)).toMatchObject({ card: "running", progress: { done: 1, total: WORK_KINDS_BY_ID.photo.stages.length } });
    expect(find(running.id).startedAt).toEqual(expect.any(String));
    expect(find(costly.id)).toMatchObject({ card: "waiting", gate: "cost", costRequest: { usd: 0.4 } });
    expect(find(views.id).slots).toEqual([front.key, ...Array.from({ length: 11 }, () => null)]);
    expect(find(nocard.id)).not.toHaveProperty("slots");
    expect(data.running).toBe(true);
    const all = await feedLib.loadStudioFeed("tr", { project: "projesiz" });
    const episode = (id: string) => all.items.find((item) => item.id === id)!;
    expect(episode("ep-feed-script")).toMatchObject({ kind: "video", episodeId: "ep-feed-script", card: "waiting", gate: "script", preview: ["Gökyüzü mavidir.", "Neden?", "Çünkü ışık saçılır!"], thumbnail: "assets/ep-thumb.png" });
    expect(episode("ep-feed-blank")).not.toHaveProperty("preview");
    expect(episode("ep-feed-run")).toMatchObject({ card: "running", startedAt: "2026-12-22T09:58:00.000Z", progress: { done: 1, total: STAGES.length } });
    // Yalnız projesiz videolar süren süzgeçte: galeri okunmaz.
    const runningOnly = await feedLib.loadStudioFeed("tr", { project: "projesiz", filter: "running" });
    expect(runningOnly.items.every((item) => !item.projectId)).toBe(true);
    expect(find(beat.id)).toMatchObject({ card: "running", startedAt: "2026-12-22T09:59:50.000Z" });
    expect(find(bare1.id)).toMatchObject({ card: "running", startedAt: bare1.createdAt });
    for (const release of releases) await release();
    // Bağlı video işinin çıktısı galeriden okunmaz; karakter bankası çizimi de akışta görünür.
    expect(find(linkedVideo.id)).toMatchObject({ kind: "video", episodeId: "ep-feed-linked", outputs: [] });
    server.startJob(CHARACTER_BANK_ID, "job.bankAdd", []);
    hubLib.resetJobsHubCache();
    const withBank = await feedLib.loadStudioFeed("tr", { filter: "running" });
    expect(withBank.items.find((item) => item.id === CHARACTER_BANK_ID)).toMatchObject({ kind: "character", projectIds: [], progress: { done: 0 } });
    // Galeri okunamazsa kartlar çıktısız gelir; senaryo okunamazsa önizlemesiz.
    hubLib.resetJobsHubCache();
    const get = store.get.bind(store);
    vi.spyOn(store, "get").mockImplementation(async (key: string) => {
      if (key.startsWith("gallery/")) throw new Error("offline");
      return get(key);
    });
    vi.spyOn(server.repo(), "load").mockRejectedValue(new Error("okunamadı"));
    vi.spyOn(CharacterRepository.prototype, "getIdentityCard").mockRejectedValue(new Error("disk"));
    const bare = await feedLib.loadStudioFeed("tr", { project: project.id });
    expect(bare.items.find((item) => item.id === done.id)!.outputs).toEqual([]);
    expect(bare.items.find((item) => item.id === views.id)).not.toHaveProperty("slots");
    const loose = await feedLib.loadStudioFeed("tr", { project: "projesiz", filter: "waiting" });
    expect(loose.items.find((item) => item.id === "ep-feed-script")).toBeDefined();
    expect(loose.items.find((item) => item.id === "ep-feed-script")).not.toHaveProperty("preview");
  });

  it("Stüdyo kartının Sil'i biten işi de siler; İşler'in toplu silmesi silmez", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Sil biten");
    const done = await projects.createWork(project.id, "photo", { prompt: "Bitti", budgetUsd: 1 });
    done.done = finish("photo");
    await projects.saveWork(done);
    const del = (body: unknown) => hubRoute.DELETE(req("DELETE", body, TR, "http://localhost:3100/api/jobs/hub"));
    const refused = (await (await del({ items: [{ id: done.id, projectId: project.id }] })).json()) as { results: { ok: boolean }[] };
    expect(refused.results[0]!.ok).toBe(false);
    expect(await projects.getWork(project.id, done.id)).not.toBeNull();
    const removed = (await (await del({ items: [{ id: done.id, projectId: project.id }], done: true })).json()) as { results: { ok: boolean }[] };
    expect(removed.results[0]!.ok).toBe(true);
    expect(await projects.getWork(project.id, done.id)).toBeNull();
  });

  it("galeri kaydının adı değişir: kırpılır, boş ad 400, olmayan kayıt 404, beklenmeyen hata 500", async () => {
    const store = server.store();
    const projects = new ProjectRepo(store);
    const project = await projects.create("Ad");
    const item = await addGalleryItem(store, png(9), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: "w-ad", stage: "generate" }, characterIds: [], tags: [] });
    const patch = (id: string, body: unknown) => galleryRoute.PATCH(req("PATCH", body, TR, `http://localhost:3100/api/gallery/${id}`), { params: Promise.resolve({ itemId: id }) });
    const ok = await patch(item.id, { title: `  ${"Uzun ".repeat(40)} ` });
    expect(ok.status).toBe(200);
    expect((await listGallery(store)).find((entry) => entry.id === item.id)!.title).toHaveLength(120);
    expect((await patch(item.id, { title: "  " })).status).toBe(400);
    expect((await patch(item.id, {})).status).toBe(400);
    expect((await patch("00000000-0000-4000-8000-00000000dead", { title: "x" })).status).toBe(404);
    expect((await patch("../kotu", { title: "x" })).status).toBe(404);
    expect((await patch(item.id, "bozuk")).status).toBe(400);
    vi.spyOn(store, "put").mockRejectedValueOnce(new Error("disk"));
    expect((await patch(item.id, { title: "Yeni" })).status).toBe(500);
  });

  it("Stüdyo verisi: karakter kutusunun durumu ve resmi, projelerin varsayılanları, galeri resmi dolgusu", async () => {
    const store = server.store();
    const projects = new ProjectRepo(store);
    const characters = new CharacterRepository(store);
    const card = (id: string, slots: Parameters<typeof withCardSlots>[1], approve = false) => {
      const now = new Date().toISOString();
      const base = withCardSlots(CharacterIdentityCard.parse({ id: `${id}-card`, characterId: id, views: {}, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now }), slots, now);
      return characters.saveIdentityCard(id, approve ? { ...base, approvedAt: now } : base);
    };
    const host = await projects.create("Veri");
    const img = async (n: number, title?: string) => addGalleryItem(store, png(n), { media: "image", mimeType: "image/png", ...(title ? { title } : {}), source: { kind: "photo", projectId: host.id, workId: "w-veri", stage: "generate" }, characterIds: [], tags: [] });
    const [f1, r1, b1, f2, ref] = [await img(11), await img(12), await img(13), await img(14), await img(15, "Örnek ".repeat(30))];
    const dir = (slotId: string, itemId: string) => ({ slotId, group: "direction" as const, label: slotId, itemId });
    vi.setSystemTime(Date.parse("2026-12-22T09:00:00.000Z"));
    const ready = await characters.create({ name: "Hazır", description: "A" });
    vi.setSystemTime(Date.parse("2026-12-22T09:10:00.000Z"));
    const half = await characters.create({ name: "Yarım", description: "A" });
    const making = await characters.create({ name: "Çiziliyor", description: "A", referenceItemIds: [ref.id] });
    const broken = await characters.create({ name: "Bozuk", description: "A" });
    vi.setSystemTime(NOW);
    await card(ready.id, [dir("front", f1.id), dir("right", r1.id), dir("back", b1.id)], true);
    await card(half.id, [dir("front", f2.id)]);
    const run = await projects.createWork(host.id, "character", { characterId: making.id, budgetUsd: 1 });
    server.startJob(run.id, "job.script", []);
    const failed = await projects.createWork(host.id, "character", { characterId: broken.id, budgetUsd: 1 });
    failed.lastError = { stage: "generate", message: "boom", at: "2026-12-22T09:00:00.000Z" };
    await projects.saveWork(failed);
    await projects.update(host.id, { defaultStylePackId: "flat-explainer", defaultCharacterIds: [half.id, ready.id], defaults: { aspect: "9:16" } as never });
    const plain = await projects.create("Düz");
    await projects.createWork(host.id, "character", { budgetUsd: 1 });
    const { putJson } = await import("@ys/storage");
    const dateless = await characters.create({ name: "Tarihsiz", description: "A" });
    const { createdAt: _c, updatedAt: _u, ...rest } = dateless;
    await putJson(store, `library/characters/${dateless.id}/character.json`, rest);
    // Video paneli: karakterin çizgi çizimi (paketi kalkmışsa seçilemez), kendi stiller, seriler ve projenin video ayarları.
    const drawing = async (id: string, pack: string, figurePreview?: string) => {
      const key = `library/vector/character/${id}.svg`;
      await putJson(store, `${key}.json`, { check: { kind: "character", name: "Çizim", recognizable: 8, passed: true }, ...(figurePreview ? { figurePreview } : {}), identity: { name: "Çizim", description: "d", pack, artStyle: "flat", lineStyle: "outline", episodes: [], mascotOf: ["Bilim"] } });
      return key;
    };
    const [d1, d2, d3] = ["1", "2", "3"].map((digit) => digit.repeat(32)) as [string, string, string];
    await drawing(d1, "flat-explainer");
    await drawing(d2, "eski-paket");
    const figureKey = await drawing(d3, "flat-explainer", "library/vector/character/figur.png");
    const linked = await characters.create({ name: "Çizgili", description: "A" });
    await characters.linkVector(linked.id, figureKey);
    await projects.update(host.id, { defaults: { lang: "en", voiceId: "", look: "realistic" } });
    const recipe = { name: "Benim stilim", artStyle: "a", promptPrefix: "p", negativeRules: [], palette: ["#112233", "#445566", "#778899"], lighting: "l", lensLanguage: "l", designNotes: "d", lineStyle: "outline" as const, texture: "none" as const, motionRules: "m", typographyRules: "t", reviewRules: ["r"] };
    const mine = await saveCustomStyle(store, recipe);
    const real = await saveCustomStyle(store, { ...recipe, name: "Gerçek", realistic: true });
    const created = await characters.create({ name: "Yalnız oluşturma", description: "A" });
    const { updatedAt: _u2, ...createdOnly } = created;
    await putJson(store, `library/characters/${created.id}/character.json`, createdOnly);

    const own = await new ProjectRepo(store).create("Kendi");
    await new ProjectRepo(store).update(own.id, { defaultStylePackId: `custom:${mine.id}` });

    const packed = await characters.create({ name: "Paketli", description: "A", stylePack: "flat-explainer" });
    const styled = await characters.create({ name: "Kendi stilli", description: "A", stylePack: "flat-explainer", customStyleId: mine.id });
    const gone = await characters.create({ name: "Paketi kalkmış", description: "A", stylePack: "eski-paket" });

    const data = await dataLib.loadStudioData("tr");
    expect(data.characters.find((c) => c.id === packed.id)).toMatchObject({ style: "flat-explainer" });
    expect(data.characters.find((c) => c.id === styled.id)).toMatchObject({ style: "custom", customStyleId: mine.id });
    expect(data.characters.find((c) => c.id === gone.id)).not.toHaveProperty("style");
    expect(data.projects.find((p) => p.id === own.id)).toMatchObject({ defaultCustomStyleId: mine.id });
    const box = (id: string) => data.characters.find((c) => c.id === id)!;
    expect(box(ready.id)).toMatchObject({ name: "Hazır", state: "ready", usable: true, image: `/api/assets/${f1.key}` });
    expect(box(half.id)).toMatchObject({ state: "incomplete", usable: true, image: `/api/assets/${f2.key}` });
    expect(box(making.id)).toMatchObject({ state: "preparing", usable: false, image: `/api/assets/${ref.key}` });
    expect(box(broken.id)).toMatchObject({ state: "failed", usable: false });
    expect(box(broken.id)).not.toHaveProperty("image");
    expect(box(dateless.id)).toMatchObject({ name: "Tarihsiz", state: "failed" });
    expect(box(d1).drawn).toEqual({ id: d1, pack: "flat-explainer", lineStyle: "outline", image: `/api/assets/library/vector/character/${d1}.svg`, mascotOf: ["Bilim"] });
    expect(box(d2)).not.toHaveProperty("drawn");
    // Görünüm işi olmayan, yalnız çizimi olan karakter hata değildir.
    expect(box(linked.id).state).toBe("drawn");
    expect(box(linked.id).drawn).toMatchObject({ id: d3, image: "/api/assets/library/vector/character/figur.png" });
    expect(new Set(data.characters.map((c) => c.order)).size).toBe(data.characters.length);
    expect(data.projects.find((p) => p.id === host.id)).toEqual({ id: host.id, name: "Veri", image: `/api/assets/${f2.key}`, defaultStylePackId: "flat-explainer", defaultCharacterIds: [half.id, ready.id], aspect: "9:16", lang: "en", voiceId: "", look: "realistic" });
    expect(data.projects.find((p) => p.id === plain.id)).toEqual({ id: plain.id, name: "Düz" });
    expect(data.projects.some((p) => p.id === "projesiz")).toBe(false);
    expect(data.video.customs).toHaveLength(2);
    expect(data.video.customs).toEqual(expect.arrayContaining([{ id: mine.id, name: "Benim stilim", palette: recipe.palette }, { id: real.id, name: "Gerçek", palette: recipe.palette, realistic: true }]));
    expect(data.refOf(ref.id)).toEqual({ id: ref.id, image: `/api/assets/${ref.key}`, title: ref.title!.slice(0, 120) });
    expect(data.refOf(f1.id)).toEqual({ id: f1.id, image: `/api/assets/${f1.key}` });
    expect(data.refOf("yok")).toBeUndefined();
    // Okunamayan karakter listesi, galeri ve stil örnekleri Stüdyo'yu düşürmez.
    hubLib.resetJobsHubCache();
    vi.spyOn(CharacterRepository.prototype, "list").mockRejectedValue(new Error("disk"));
    const get = store.get.bind(store);
    vi.spyOn(store, "get").mockImplementation(async (key: string) => {
      if (key.startsWith("gallery/") || key.includes("style-samples")) throw new Error("offline");
      return get(key);
    });
    const bare = await dataLib.loadStudioData("tr");
    expect(bare.characters).toEqual([]);
    expect(bare.refOf(ref.id)).toBeUndefined();
    vi.restoreAllMocks();
    hubLib.resetJobsHubCache();
    vi.spyOn(CharacterRepository.prototype, "getIdentityCard").mockRejectedValue(new Error("disk"));
    const cardless = await dataLib.loadStudioData("tr");
    expect(cardless.characters.find((c) => c.id === ready.id)).toMatchObject({ state: "failed", usable: false });
    // Çizim kütüphanesi, kendi stiller ve bölüm listesi okunamasa da panel açılır.
    vi.restoreAllMocks();
    const list = store.list.bind(store);
    vi.spyOn(store, "list").mockImplementation(async (prefix: string) => {
      if (prefix.startsWith("library/vector") || prefix.includes("style")) throw new Error("disk");
      return list(prefix);
    });
    vi.spyOn(EpisodeRepo.prototype, "summaries").mockRejectedValueOnce(new Error("disk"));
    const partial = await dataLib.loadStudioData("tr");
    expect(partial.video.customs).toEqual([]);
    expect(partial.characters.every((c) => !c.drawn)).toBe(true);
  });
});

describe("bütün loglar (16)", () => {
  beforeEach(() => { resetStudio(); hubLib.resetJobsHubCache(); });

  it("işleri en yenisi önce, imleçle ve adıyla verir; indirme her sayfayı düz metin yapar", async () => {
    // Önceki testlerin kayıtları listeye karışmasın.
    for (const prefix of ["projects/", "episodes/"]) for (const key of await server.store().list(prefix)) await server.store().delete(key);
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Log");
    for (const [index, prompt] of ["Eski iş", "Yeni iş"].entries()) {
      const work = await projects.createWork(project.id, "photo", { prompt, budgetUsd: 1 });
      work.createdAt = `2026-12-2${index}T09:00:00.000Z`;
      work.activity = [{ at: work.createdAt, stage: "generate", level: "info", msg: `satır ${index}` }];
      await projects.saveWork(work);
    }
    const get = async (query: string) => logsRoute.GET(new Request(`http://localhost:3100/api/jobs/logs?${query}`, { headers: TR }));
    const first = await (await get("view=all&limit=1")).json() as { items: { title: string; key: string }[]; nextCursor?: string };
    const second = await (await get(`view=all&limit=1&cursor=${encodeURIComponent(first.nextCursor!)}`)).json() as { items: { title: string }[]; nextCursor?: string };
    expect([first.items[0]!.title, second.items[0]!.title]).toEqual(["Yeni iş", "Eski iş"]);
    expect(second.nextCursor).toBeUndefined();
    const file = await get("download=1&tz=UTC");
    expect(file.headers.get("content-type")).toContain("text/plain");
    expect(file.headers.get("content-disposition")).toContain("job-logs.log");
    expect(await file.text()).toBe("== Yeni iş ==\n09:00:00  satır 1\n\n== Eski iş ==\n09:00:00  satır 0\n");
  });

  it("logu okunamayan tek iş listeyi düşürmez", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Bozuk log");
    const work = await projects.createWork(project.id, "photo", { prompt: "Okunamayan", budgetUsd: 1 });
    const storage = server.store();
    const get = storage.get.bind(storage);
    vi.spyOn(storage, "get").mockImplementation(async (key) => {
      if (key.includes(work.id) && key.includes("attempts")) throw new Error("EIO");
      return get(key);
    });
    const res = await logsRoute.GET(req("GET", undefined, TR, "http://localhost:3100/api/jobs/logs?view=all"));
    const body = await res.json() as { items: { id: string; attempts: unknown }[] };
    expect(body.items.find(({ id }) => id === work.id)).toMatchObject({ attempts: null });
    vi.restoreAllMocks();
  });
});

it("oyun işi: yalnız gönderilmiş öğede öğe öğe deneme ister; öğesiz ve hazır öğeli işte istemez", async () => {
  resetStudio(); hubLib.resetJobsHubCache();
  const projects = new ProjectRepo(server.store());
  const project = await projects.create("Öğeler");
  const failed = async (items?: { index: number; idempotencyKey: string; status: "done" | "submitted"; paidImageCostMicroUsd: number }[]) => {
    const work = await projects.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", count: 1, names: ["a"], styleDescription: "düz" });
    if (items) work.items = items;
    work.lastError = { stage: "generate", message: "boom", at: "2026-12-22T09:00:00.000Z" };
    await projects.saveWork(work);
    return work.id;
  };
  const sent = await failed([{ index: 0, idempotencyKey: "s", status: "submitted", paidImageCostMicroUsd: 0 }]);
  const ready = await failed([{ index: 0, idempotencyKey: "d", status: "done", paidImageCostMicroUsd: 0 }]);
  const empty = await failed();
  const hub = await hubLib.loadJobsHub("tr", "all", NOW);
  const hubItem = (id: string) => hub.items.find((item) => item.id === id)!;
  expect(hubItem(sent)).toMatchObject({ itemRetry: true });
  expect(hubItem(ready)).not.toHaveProperty("itemRetry");
  const feed = await feedLib.loadStudioFeed("tr", { project: project.id });
  // Gönderilmiş ama sonuçlanmamış öğenin sonucu belirsizdir.
  expect(feed.items.find((item) => item.id === sent)).toMatchObject({ unknownResult: true });
  for (const id of [ready, empty]) {
    const card = feed.items.find((item) => item.id === id)!;
    expect(card).not.toHaveProperty("retryItems");
    expect(card).not.toHaveProperty("unknownResult");
  }
});

it("ana resim bekleyen karakter işinde yalnız galeride bulunan adaylar karta girer", async () => {
  resetStudio(); hubLib.resetJobsHubCache();
  const projects = new ProjectRepo(server.store());
  const project = await projects.create("Adaylar");
  const character = await new CharacterRepository(server.store()).create({ name: "Mina", description: "A" });
  const candidate = await addGalleryItem(server.store(), new Uint8Array([9, 9]), { media: "image", mimeType: "image/png", characterIds: [character.id], tags: [], source: { kind: "character", projectId: project.id, workId: "w", stage: "generate" } });
  const work = await projects.createWork(project.id, "character", { characterId: character.id, slots: [] });
  work.input = { ...work.input, mainCandidates: [candidate.id, "gitti", 7] };
  work.waitingFor = "main";
  await projects.saveWork(work);
  const feed = await feedLib.loadStudioFeed("tr", { project: project.id });
  expect(feed.items.find((item) => item.id === work.id)!.mains).toEqual([{ id: candidate.id, key: candidate.key }]);
});

it("kayıtlı neden kartın cümlesiyle aynıysa ayrıntı yinelenmez", async () => {
  resetStudio(); hubLib.resetJobsHubCache();
  const projects = new ProjectRepo(server.store());
  const project = await projects.create("Yineleme");
  const work = await projects.createWork(project.id, "photo", { prompt: "x", budgetUsd: 1 });
  work.lastError = { stage: "generate", message: "Üretim yarıda kaldı", at: "2026-12-22T09:00:00.000Z" };
  await projects.saveWork(work);
  const item = (await hubLib.loadJobsHub("tr", "all", NOW)).items.find((entry) => entry.id === work.id)!;
  expect(item.error).toBe("Üretim yarıda kaldı");
  expect(item).not.toHaveProperty("failureDetail");
  expect(item.failureByLocale!.tr).not.toHaveProperty("detail");
});

it("içerik reddinde tarifi değiştirme eylemi işaretlenir", async () => {
  resetStudio(); hubLib.resetJobsHubCache();
  const projects = new ProjectRepo(server.store());
  const project = await projects.create("Ret");
  const work = await projects.createWork(project.id, "photo", { prompt: "x", budgetUsd: 1 });
  work.lastError = { stage: "generate", message: "rejected", text: { key: "gw.fal.contentRejected" }, at: "2026-12-22T09:00:00.000Z" };
  await projects.saveWork(work);
  const hub = await hubLib.loadJobsHub("tr", "all", NOW);
  expect(hub.items.find((item) => item.id === work.id)).toMatchObject({ failureRecipe: true, failureAction: "other-model" });
});
