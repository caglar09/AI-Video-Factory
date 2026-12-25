import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { updateModelSettingsForService } from "@ys/pipeline/service";
import { CharacterIdentityCard, STYLE_CUSTOM, STYLE_PACK_IDS, Timeline, withCardSlots } from "@ys/core";
import { LocalizedError, msg } from "@ys/core/messages";
import { JsonlLedger } from "@ys/media-gateway";
import { acquireLockForKey, addGalleryItem, CHARACTER_BANK_ID, CharacterRepository, getInboxProject, loadResearch, researchKey, ProjectRepo, type EpisodeInput, type EpisodeState } from "@ys/pipeline/light";
import { FsAssetStore, getJson, putJson, type AssetStore } from "@ys/storage";
import { fakeProvider, lastChild, registry, resetStudio, spawn } from "./fakes.ts";

vi.mock("server-only", () => ({}));
const failStat = vi.hoisted(() => ({ once: false }));
vi.mock("node:fs/promises", async (original) => {
  const actual = await original<typeof import("node:fs/promises")>();
  return { ...actual, stat: (...args: Parameters<typeof actual.stat>) => {
    if (failStat.once) { failStat.once = false; return Promise.reject(new Error("removed")); }
    return actual.stat(...args);
  } };
});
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
const assets = await import("../../src/app/api/assets/[...key]/route.ts");
const thumb = await import("../../src/app/api/gallery/thumb/route.ts");
const episodes = await import("../../src/app/api/episodes/route.ts");
const episodeIndex = await import("../../src/app/api/episodes/index/route.ts");
const episode = await import("../../src/app/api/episodes/[id]/route.ts");
const action = await import("../../src/app/api/episodes/[id]/action/route.ts");
const video = await import("../../src/app/api/episodes/[id]/video/route.ts");
const timelineRoute = await import("../../src/app/api/episodes/[id]/timeline/route.ts");
const versionsRoute = await import("../../src/app/api/episodes/[id]/versions/route.ts");
const oldRender = await import("../../src/app/api/episodes/[id]/renders/[renderId]/route.ts");
const renderAudit = await import("../../src/app/api/episodes/[id]/audit/route.ts");
const sources = await import("../../src/app/api/episodes/[id]/sources/route.ts");
const edits = await import("../../src/app/api/episodes/[id]/edits/route.ts");
const archiveImages = await import("../../src/app/api/archive/[id]/image/route.ts");
const estimate = await import("../../src/app/api/estimate/route.ts");
const models = await import("../../src/app/api/settings/models/route.ts");
const characters = await import("../../src/app/api/characters/route.ts");
const studioCharacters = await import("../../src/app/api/characters/studio/route.ts");
const allCharacters = await import("../../src/app/api/characters/all/route.ts");
const hubLib = await import("../../src/lib/jobs-hub.ts");
const vectorDrawing = await import("../../src/app/api/characters/studio/[id]/vector/route.ts");
const usageRoute = await import("../../src/app/api/characters/studio/[id]/usage/route.ts");
const identityCard = await import("../../src/app/api/characters/studio/[id]/identity-card/route.ts");
const characterReferences = await import("../../src/app/api/characters/studio/[id]/references/route.ts");
const mascot = await import("../../src/app/api/characters/mascot/route.ts");
const styleSample = await import("../../src/app/api/styles/[pack]/sample/route.ts");
const projects = await import("../../src/app/api/projects/route.ts");
const works = await import("../../src/app/api/projects/[id]/works/route.ts");
const work = await import("../../src/app/api/projects/[id]/works/[workId]/route.ts");
const atlasFiles = await import("../../src/app/api/projects/[id]/works/[workId]/atlas/[file]/route.ts");
const gallery = await import("../../src/app/api/gallery/route.ts");

/** Karakter bankasına onaylı karakter koyar (kütüphane kimliği = anahtarın hash'i). */
async function bankCharacter(id: string, name: string, identity: object = {}) {
  const key = `library/vector/character/${id}.svg`;
  await server.store().put(key, new TextEncoder().encode("<svg/>"), "image/svg+xml");
  await putJson(server.store(), `${key}.json`, {
    check: { kind: "character", name, recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
    identity: { name, description: "d", pack: "flat-explainer", artStyle: "a", lineStyle: "ink", episodes: [], ...identity },
  });
}

const INPUT: EpisodeInput = { topic: "Fatih", lang: "tr", targetSec: 120, tier: "economy", aiClipRatio: 0.2, budgetUsd: 5, width: 1920, height: 1080, fps: 30 };

async function saveEpisode(id: string, over: Partial<EpisodeState> = {}, input: Partial<EpisodeInput> = {}): Promise<EpisodeState> {
  const state = { id, createdAt: "2026-10-31T09:00:00.000Z", input: { ...INPUT, ...input }, done: {}, agentCostUsd: 0, ...over } as EpisodeState;
  await server.repo().save(state);
  return state;
}
const load = (id: string) => server.repo().load(id);
const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
/** Türkçe tarayıcı: hata metinleri isteğin dilinde döner (İngilizcesi ayrı testte). */
const TR = { "accept-language": "tr-TR,tr;q=0.9" };
const post = (body: unknown, headers: Record<string, string> = TR) =>
  new Request("http://localhost:3100/api", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const act = (id: string, body: unknown) => action.POST(post(body), params({ id }));
const lockOf = (id: string, pid: number) => putJson(server.store(), `episodes/${id}/run.lock.json`, { pid, host: hostname(), startedAt: "t" });
const DEAD_PID = 2 ** 22 + 12345;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

describe("game asset atlas downloads", () => {
  beforeEach(() => resetStudio());
  afterEach(async () => {
    const repo = new ProjectRepo(server.store());
    for (const project of await repo.list()) if (project.name === "Atlas downloads") await repo.delete(project.id, "with-works");
  });

  it("streams only the saved work atlas files with safe response headers", async () => {
    const repo = new ProjectRepo(server.store());
    const project = await repo.create("Atlas downloads");
    const work = await repo.createWork(project.id, "game-asset", {});
    const manifestKey = `projects/${project.id}/works/${work.id}/atlas/test/manifest.json`;
    const sheetKey = `projects/${project.id}/works/${work.id}/atlas/test/sheet.png`;
    const previewKey = `projects/${project.id}/works/${work.id}/atlas/test/preview.png`;
    work.input = { atlasId: "test", atlasManifestKey: manifestKey, atlasSheetKey: sheetKey, atlasPreviewKey: previewKey };
    await repo.saveWork(work);
    await server.store().put(manifestKey, new TextEncoder().encode("{}"), "application/json");
    await server.store().put(sheetKey, new Uint8Array([1, 2, 3]), "image/png");
    await server.store().put(previewKey, new Uint8Array([4, 5, 6]), "image/png");
    const get = (file: string, workId = work.id, projectId = project.id) => atlasFiles.GET(new Request("http://localhost/api/atlas"), params({ id: projectId, workId, file }));
    const manifest = await get("manifest");
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get("content-type")).toBe("application/json");
    expect(manifest.headers.get("content-disposition")).toContain("manifest.json");
    expect(await manifest.text()).toBe("{}");
    const sheet = await get("sheet");
    expect(sheet.headers.get("content-disposition")).toContain("sheet.png");
    expect(new Uint8Array(await sheet.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    const preview = await get("preview");
    expect(preview.headers.get("content-disposition")).toBe("inline");
    expect((await get("unknown")).status).toBe(404);
    expect((await get("sheet", "missing-work")).status).toBe(404);
    expect((await get("sheet", work.id, "bad id")).status).toBe(404);
    const wrongKind = await repo.createWork(project.id, "photo", {});
    expect((await get("sheet", wrongKind.id)).status).toBe(404);
    work.input = {};
    await repo.saveWork(work);
    expect((await get("sheet")).status).toBe(404);
    work.input = { atlasId: "other", atlasSheetKey: sheetKey };
    await repo.saveWork(work);
    expect((await get("sheet")).status).toBe(404);
    work.input = { atlasId: "test", atlasSheetKey: sheetKey };
    await repo.saveWork(work);
    await server.store().delete(sheetKey);
    expect((await get("sheet")).status).toBe(404);
    await addGalleryItem(server.store(), new Uint8Array([7]), { media: "atlas", mimeType: "image/png", source: { kind: "game-asset", projectId: project.id, workId: work.id, stage: "atlas" }, characterIds: [], tags: ["atlas:test", "atlas:sheet"] });
    await addGalleryItem(server.store(), new Uint8Array([8]), { media: "image", mimeType: "image/png", source: { kind: "game-asset", projectId: project.id, workId: work.id, stage: "atlas" }, characterIds: [], tags: ["atlas:test", "atlas:preview"] });
    await addGalleryItem(server.store(), new Uint8Array([9]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: work.id, stage: "generate" }, characterIds: [], tags: ["character:test"] });
    const listed = await (await gallery.GET(new Request(`http://localhost/api/gallery?projectId=${project.id}`))).json();
    expect(listed.items).toHaveLength(3);
    expect((await (await gallery.GET(new Request(`http://localhost/api/gallery?projectId=${project.id}&kind=game-asset`))).json()).items).toHaveLength(2);
    expect((await (await gallery.GET(new Request(`http://localhost/api/gallery?projectId=${project.id}&kind=character`))).json()).items).toMatchObject([expect.objectContaining({ tags: expect.arrayContaining(["character:test"]) })]);
    expect((await (await gallery.GET(new Request(`http://localhost/api/gallery?projectId=${project.id}&kind=photo`))).json()).items).toEqual([]);
    expect((await gallery.GET(new Request(`http://localhost/api/gallery?projectId=${project.id}&kind=invalid`))).status).toBe(400);
    const corrupted = await repo.createWork(project.id, "game-asset", {});
    await server.store().put(`projects/${project.id}/works/${corrupted.id}/state.json`, new TextEncoder().encode("{"), "application/json");
    expect((await get("manifest", corrupted.id)).status).toBe(500);
  });
});
/** Stil aşaması süren (durum dosyasına göre "çalışıyor") bölüm; heartbeat verilen kadar önce. */
const runningFor = (heartbeatAgoMs: number): Partial<EpisodeState> => ({
  stats: { style: { startedAt: ago(heartbeatAgoMs) } },
  heartbeatAt: ago(heartbeatAgoMs),
});

describe("photo work API", () => {
  it("creates, waits, explicitly retries and approves game asset works", async () => {
    const repo = new ProjectRepo(server.store());
    const project = await repo.create("Game API");
    const input = { projectId: project.id, assetType: "icon", names: ["potion"], count: 1, styleDescription: "pixel", maxCostMicroUsd: 100 };
    expect((await works.POST(post({ workId: "missing" }), params({ id: project.id }))).status).toBe(404);
    const unsupported = await repo.createWork(project.id, "video", { episodeId: "e-unsupported", preset: "youtube", characterIds: [] });
    expect((await works.POST(post({ workId: unsupported.id }), params({ id: project.id }))).status).toBe(404);
    const started = await works.POST(post({ kind: "game-asset", input }), params({ id: project.id }));
    expect(started.status).toBe(201);
    const { work: state } = await started.json();
    expect(state.kind).toBe("game-asset");
    expect(spawn).toHaveBeenCalledWith(expect.any(String), expect.arrayContaining(["game-asset", "run", project.id, state.id]), expect.any(Object));
    expect((await work.POST(post({ approve: "review" }), params({ id: project.id, workId: state.id }))).status).toBe(409);
    lastChild().emit("exit", 0);
    state.waitingFor = "review";
    await repo.saveWork(state);
    const waiting = await works.POST(post({ workId: state.id }), params({ id: project.id }));
    expect((await waiting.json()).job).toBeNull();
    expect((await works.POST(post({ workId: state.id, retryItems: [1] }), params({ id: project.id }))).status).toBe(400);
    expect((await works.POST(post({ kind: "game-asset", input: { ...input, projectId: "wrong" } }), params({ id: project.id }))).status).toBe(400);
    const mismatched = await repo.createWork(project.id, "game-asset", { ...input, projectId: "wrong" });
    expect((await works.POST(post({ workId: mismatched.id }), params({ id: project.id }))).status).toBe(400);
    const failingRead = vi.spyOn(server.store(), "get").mockRejectedValueOnce(new Error("storage unavailable"));
    expect((await works.POST(post({ workId: state.id }), params({ id: project.id }))).status).toBe(500);
    failingRead.mockRestore();
    expect((await work.POST(post({ approve: "nope" }), params({ id: project.id, workId: state.id }))).status).toBe(400);
    const lockKey = `projects/${project.id}/works/${state.id}/lock`;
    await putJson(server.store(), lockKey, { pid: process.pid, host: hostname(), startedAt: new Date().toISOString(), token: "held" });
    expect((await work.POST(post({ approve: "review" }), params({ id: project.id, workId: state.id }))).status).toBe(409);
    await server.store().delete(lockKey);
    expect((await work.POST(post({ approve: "review" }), params({ id: project.id, workId: state.id }))).status).toBe(200);
    state.waitingFor = "review";
    state.approved.review = new Date().toISOString();
    await repo.saveWork(state);
    const photo = await repo.createWork(project.id, "photo", {});
    expect((await work.POST(post({ approve: "review" }), params({ id: project.id, workId: photo.id }))).status).toBe(404);
    expect((await work.POST(post({ approve: "review" }), params({ id: "bad/id", workId: state.id }))).status).toBe(404);
    const failedApproval = vi.spyOn(server.store(), "get").mockRejectedValueOnce(new Error("storage unavailable"));
    expect((await work.POST(post({ approve: "review" }), params({ id: project.id, workId: state.id }))).status).toBe(500);
    failedApproval.mockRestore();
    const compareAndSwap = server.store().compareAndSwap;
    server.store().compareAndSwap = undefined;
    expect((await work.POST(post({ approve: "review" }), params({ id: project.id, workId: state.id }))).status).toBe(400);
    server.store().compareAndSwap = compareAndSwap;
    const resumed = await works.POST(post({ workId: state.id, retryItems: [0] }), params({ id: project.id }));
    expect(resumed.status).toBe(200);
    expect(spawn).toHaveBeenLastCalledWith(expect.any(String), expect.arrayContaining(["game-asset", "run", project.id, state.id, "--retry-item", "0"]), expect.any(Object));
    lastChild().emit("exit", 0);
    await repo.delete(project.id, "with-works");
  });

  it("records review approval only after the work has reached its gate", async () => {
    const repo = new ProjectRepo(server.store());
    const project = await repo.create("Game review");
    const state = await repo.createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["potion"], count: 1, styleDescription: "pixel", maxCostMicroUsd: 100 });
    expect((await work.POST(post({ approve: "review" }), params({ id: project.id, workId: state.id }))).status).toBe(409);
    state.waitingFor = "review";
    await repo.saveWork(state);
    const approved = await work.POST(post({ approve: "review" }), params({ id: project.id, workId: state.id }));
    expect(approved.status).toBe(200);
    expect((await repo.getWork(project.id, state.id))?.approved.review).toEqual(expect.any(String));
    expect((await work.POST(post({ approve: "review" }), params({ id: project.id, workId: "missing" }))).status).toBe(404);
    const stale = (await repo.getWork(project.id, state.id))!;
    stale.waitingFor = "review";
    await repo.saveWork(stale);
    const racedRead = vi.spyOn(ProjectRepo.prototype, "getWork").mockResolvedValueOnce(stale).mockResolvedValueOnce(null);
    expect((await work.POST(post({ approve: "review" }), params({ id: project.id, workId: state.id }))).status).toBe(404);
    racedRead.mockRestore();
    await repo.delete(project.id, "with-works");
  });

  it("creates projects, validates and starts photo work, returns status and shared gallery", async () => {
    expect((await projects.GET(new Request("http://localhost"))).status).toBe(200);
    expect((await projects.POST(post({ name: "  " }))).status).toBe(400);
    expect((await projects.POST(post({ name: 4 }))).status).toBe(400);
    expect((await projects.POST(post(null))).status).toBe(400);
    const created = await projects.POST(post({ name: "  Product photos  " }));
    expect(created.status).toBe(201);
    const project = (await created.json()).project as { id: string; name: string };
    expect(project.name).toBe("Product photos");
    expect(await (await projects.GET(new Request("http://localhost"))).json()).toMatchObject({ projects: [expect.objectContaining({ id: project.id })] });

    expect((await works.POST(post({ input: { prompt: "" } }), params({ id: project.id }))).status).toBe(400);
    expect((await works.POST(post(null), params({ id: project.id }))).status).toBe(400);
    const started = await works.POST(post({ input: { mode: "single", prompt: "A chair", aspectRatio: "1:1", budgetUsd: 1 } }), params({ id: project.id }));
    expect(started.status).toBe(201);
    const { work: photoWork, job } = await started.json();
    expect(photoWork).toMatchObject({ projectId: project.id, kind: "photo", input: { prompt: "A chair", mode: "single" } });
    expect(job.status).toBe("running");
    expect(spawn).toHaveBeenCalledWith(expect.any(String), expect.arrayContaining(["photo", "run", project.id, photoWork.id]), expect.objectContaining({ cwd: root }));
    expect(await (await works.GET(new Request("http://localhost"), params({ id: project.id }))).json()).toMatchObject({ works: [expect.objectContaining({ id: photoWork.id })] });
    expect((await works.GET(new Request("http://localhost"), params({ id: "invalid/id" }))).status).toBe(404);
    expect(await (await work.GET(new Request("http://localhost"), params({ id: project.id, workId: photoWork.id }))).json()).toMatchObject({ work: { id: photoWork.id }, job: { status: "running" } });
    const idle = await new ProjectRepo(server.store()).createWork(project.id, "photo", { prompt: "idle" });
    expect(await (await work.GET(new Request("http://localhost"), params({ id: project.id, workId: idle.id }))).json()).toMatchObject({ work: { id: idle.id }, job: null });
    expect((await work.GET(new Request("http://localhost"), params({ id: project.id, workId: "missing" }))).status).toBe(404);
    expect((await work.GET(new Request("http://localhost"), params({ id: "invalid/id", workId: "x" }))).status).toBe(404);
    expect((await gallery.GET(new Request(`http://localhost/api/gallery?projectId=${project.id}`))).status).toBe(200);
    expect((await gallery.GET(new Request("http://localhost/api/gallery"))).status).toBe(200);
    expect((await gallery.GET(new Request("http://localhost/api/gallery?projectId=not-found"))).status).toBe(404);
    expect((await gallery.GET(new Request("http://localhost/api/gallery?projectId=invalid%2Fid"))).status).toBe(404);

    expect((await works.POST(post({ workId: photoWork.id }), params({ id: project.id }))).status).toBe(409);
    lastChild().emit("exit", 0);
    const resumed = await works.POST(post({ workId: photoWork.id }), params({ id: project.id }));
    expect(resumed.status).toBe(200);
    expect((await resumed.json()).work.id).toBe(photoWork.id);

    const character = await new ProjectRepo(server.store()).createWork(project.id, "character", { prompt: "x" });
    expect((await works.POST(post({ workId: character.id }), params({ id: project.id }))).status).toBe(400);
  });

  it("cleans up a new work if its CLI process cannot start and maps missing project IDs to 404", async () => {
    const project = await new ProjectRepo(server.store()).create("Start failure");
    const repo = new ProjectRepo(server.store());
    const create = vi.spyOn(ProjectRepo.prototype, "createWork");
    spawn.mockImplementationOnce(() => { throw new Error("spawn failed"); });
    const failed = await works.POST(post({ input: { mode: "single", prompt: "A chair", budgetUsd: 1 } }), params({ id: project.id }));
    expect(failed.status).toBe(409);
    const created = await create.mock.results[0]!.value;
    expect(await repo.getWork(project.id, created.id)).toBeNull();
    expect((await works.GET(new Request("http://localhost"), params({ id: "missing" }))).status).toBe(404);
  });

  it("wraps project listing failures in an API response", async () => {
    const list = vi.spyOn(ProjectRepo.prototype, "list").mockRejectedValueOnce(new Error("store failed"));
    expect((await projects.GET(new Request("http://localhost"))).status).toBe(500);
    list.mockRestore();
  });

  it("maps work and gallery store failures to server errors", async () => {
    const project = await new ProjectRepo(server.store()).create("Store errors");
    const listWorks = vi.spyOn(ProjectRepo.prototype, "listWorks").mockRejectedValueOnce(new Error("work store failed"));
    expect((await works.GET(new Request("http://localhost"), params({ id: project.id }))).status).toBe(500);
    listWorks.mockRestore();
    const getWork = vi.spyOn(ProjectRepo.prototype, "getWork").mockRejectedValueOnce(new Error("work store failed"));
    expect((await work.GET(new Request("http://localhost"), params({ id: project.id, workId: "some-work" }))).status).toBe(500);
    getWork.mockRestore();
    const galleryGet = vi.spyOn(server.store(), "get").mockRejectedValueOnce(new Error("gallery store failed"));
    expect((await gallery.GET(new Request("http://localhost/api/gallery"))).status).toBe(500);
    galleryGet.mockRestore();
  });

  it("reports missing projects when creating photo work", async () => {
    expect((await works.POST(post({ input: { mode: "single", prompt: "A chair", budgetUsd: 1 } }), params({ id: "not-found" }))).status).toBe(404);
  });

  it("creates and resumes photo work without a budget cap, without inventing one", async () => {
    const repo = new ProjectRepo(server.store());
    const project = await repo.create("Photo cap required");
    const create = await works.POST(post({ input: { mode: "single", prompt: "A chair" } }), params({ id: project.id }));
    expect(create.status).toBe(201);
    expect((await repo.listWorks(project.id))[0]?.input).not.toHaveProperty("budgetUsd");

    const legacy = await repo.createWork(project.id, "photo", { mode: "single", prompt: "A lamp" });
    const resume = await works.POST(post({ workId: legacy.id }), params({ id: project.id }));
    expect(resume.status).toBe(200);
    expect((await repo.getWork(project.id, legacy.id))?.input).not.toHaveProperty("budgetUsd");
  });

  it("adds a user-entered budget before resuming a legacy photo work", async () => {
    const repo = new ProjectRepo(server.store());
    const project = await repo.create("Legacy photo resume");
    const originalInput = {
      mode: "single", prompt: "A chair", resolvedPrompts: ["A chair"],
      photoOutputs: [{ index: 0, prompt: "A chair", fileKey: "assets/partial.png", mimeType: "image/png", providerId: "fake:image", costMicros: 12, cacheHit: false, attempts: 3, draws: 3, scores: { recognizable: 4 }, passed: false }],
    };
    const legacy = await repo.createWork(project.id, "photo", originalInput);

    const response = await works.POST(post({ workId: legacy.id, budgetUsd: 0.75 }), params({ id: project.id }));
    expect(response.status).toBe(200);
    const resumed = await response.json();
    expect(resumed.work.input).toEqual({ ...originalInput, budgetUsd: 0.75 });
    expect(spawn).toHaveBeenCalledWith(expect.any(String), expect.arrayContaining(["photo", "run", project.id, legacy.id]), expect.any(Object));
  });

  it("creates shared characters and starts validated identity-card work", async () => {
    const project = await new ProjectRepo(server.store()).create("Identity cards");
    expect((await studioCharacters.POST(post({ name: "Mina", description: "Short hair, blue jacket" }))).status).toBe(201);
    const list = await studioCharacters.GET(new Request("http://localhost/api/characters/studio"));
    const character = (await list.json()).characters[0];
    expect(character).toMatchObject({ name: "Mina", identityCard: null });
    expect((await works.POST(post({ kind: "character", input: { characterId: character.id, budgetUsd: 0 } }), params({ id: project.id }))).status).toBe(400);
    const started = await works.POST(post({ kind: "character", input: { characterId: character.id, budgetUsd: 1 } }), params({ id: project.id }));
    expect(started.status).toBe(201);
    const { work: characterWork } = await started.json();
    expect(characterWork.kind).toBe("character");
    expect(spawn).toHaveBeenCalledWith(expect.any(String), expect.arrayContaining(["character", "run", project.id, characterWork.id]), expect.any(Object));
    expect((await works.POST(post({ workId: characterWork.id }), params({ id: project.id }))).status).toBe(409);
    lastChild().emit("exit", 0);
    const resumed = await works.POST(post({ workId: characterWork.id }), params({ id: project.id }));
    expect(resumed.status).toBe(200);
    const notReady = await identityCard.POST(post({ status: "ready" }), params({ id: character.id }));
    expect(notReady.status).toBe(404);
    expect((await identityCard.GET(new Request("http://localhost"), params({ id: "bad/id" }))).status).toBe(404);
    expect((await identityCard.POST(post({ status: "draft" }), params({ id: character.id }))).status).toBe(400);

    const repository = new CharacterRepository(server.store());
    const characterRecord = await repository.get(character.id);
    const identityWork = await new ProjectRepo(server.store()).createWork(project.id, "character", {});
    const ids: string[] = [];
    for (let i = 0; i < 11; i++) {
      const item = await addGalleryItem(server.store(), new Uint8Array([i + 20]), {
        media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: identityWork.id, stage: "generate" },
        characterIds: [character.id], tags: [`identity:${i}`],
      });
      ids.push(item.id);
    }
    const now = new Date().toISOString();
    await repository.saveIdentityCard(character.id, CharacterIdentityCard.parse({ id: "mina-card", characterId: character.id, views: {}, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now }));
    lastChild().emit("exit", 0);
    expect((await identityCard.POST(post({ status: "ready" }), params({ id: character.id }))).status).toBe(400);
    const card = CharacterIdentityCard.parse({ id: "mina-card", characterId: character.id, views: { front: ids[0], side: ids[1], back: ids[2] },
      expressions: ids.slice(3, 7).map((itemId, i) => ({ id: `e${i}`, label: `e${i}`, itemId })), poses: ids.slice(7).map((itemId, i) => ({ id: `p${i}`, label: `p${i}`, itemId })),
      status: "draft", createdAt: now, updatedAt: now });
    await repository.saveIdentityCard(character.id, card);
    expect((await (await identityCard.GET(new Request("http://localhost"), params({ id: character.id }))).json()).items).toHaveLength(11);
    expect((await identityCard.POST(post({ status: "ready" }), params({ id: character.id }))).status).toBe(200);
    expect((await identityCard.POST(post({ status: "ready" }), params({ id: "bad/id" }))).status).toBe(404);
    const assetStore = server.store();
    const originalGet = assetStore.get.bind(assetStore);
    const galleryGet = vi.spyOn(assetStore, "get").mockImplementation((key) => key === "gallery/index.json" ? Promise.reject(new Error("identity gallery failed")) : originalGet(key));
    expect((await identityCard.GET(new Request("http://localhost"), params({ id: character.id }))).status).toBe(500);
    galleryGet.mockRestore();
    const finalCharacters = (await (await studioCharacters.GET(new Request("http://localhost"))).json()).characters;
    expect(finalCharacters[0]?.identityCard.status).toBe("ready");
    expect(finalCharacters[0]?.identityItems).toHaveLength(11);
    expect(characterRecord?.name).toBe("Mina");
    const invalidKind = await new ProjectRepo(server.store()).createWork(project.id, "game-asset", { prompt: "x" });
    expect((await works.POST(post({ workId: invalidKind.id }), params({ id: project.id }))).status).toBe(400);
  });

  it("approves an incomplete identity card, returns the missing list and keeps flawed views out of the drawing references", async () => {
    const project = await new ProjectRepo(server.store()).create("Front only");
    const repository = new CharacterRepository(server.store());
    const character = await repository.create({ name: "Evliya", description: "Old traveller", stylePack: "flat-explainer" });
    const source = await new ProjectRepo(server.store()).createWork(project.id, "character", {});
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const item = await addGalleryItem(server.store(), new Uint8Array([i + 90]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: project.id, workId: source.id, stage: "generate" }, characterIds: [character.id], tags: [] });
      ids.push(item.id);
    }
    const now = new Date().toISOString();
    const blank = CharacterIdentityCard.parse({ id: "evliya-card", characterId: character.id, views: {}, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
    await repository.saveIdentityCard(character.id, withCardSlots(blank, [
      { slotId: "front", group: "direction", label: "front", itemId: ids[0]! },
      { slotId: "right", group: "direction", label: "right", itemId: ids[1]!, issues: [{ code: "wrong_person", text: msg("err.character.cardMismatch") }] },
    ], now));
    expect((await (await identityCard.GET(new Request("http://localhost"), params({ id: character.id }))).json()).items).toHaveLength(2);
    const response = await identityCard.POST(post({ status: "ready" }), params({ id: character.id }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.card).toMatchObject({ status: "draft", approvedAt: expect.any(String) });
    expect(body.missing).toHaveLength(11);
    expect(body.missing.slice(0, 3)).toEqual(["right", "left", "back"]);
    // Ekranda görülmeyen bir resim varsa onay reddedilir; görülenler tamamsa geçer.
    const unseen = await identityCard.POST(post({ status: "ready", items: [ids[0]] }), params({ id: character.id }));
    expect(unseen.status).toBe(409);
    expect((await identityCard.POST(post({ status: "ready", items: ids }), params({ id: character.id }))).status).toBe(200);
    expect((await identityCard.POST(post({ status: "ready", items: "x" }), params({ id: character.id }))).status).toBe(400);

    const drawing = await vectorDrawing.POST(post({ confirmed: true }), params({ id: character.id }));
    expect(drawing.status).toBe(202);
    const args = spawn.mock.calls.at(-1)![1] as string[];
    expect(JSON.parse(args[args.indexOf("--reference-images") + 1]!)).toHaveLength(1);
    lastChild().emit("exit", 0);
  });

  it("rejects identity-card approval while its character work is running", async () => {
    const project = await new ProjectRepo(server.store()).create("Busy identity card");
    const character = await new CharacterRepository(server.store()).create({ name: "Mina", description: "Short hair" });
    const ids = Array.from({ length: 11 }, (_, index) => `busy-item-${index}`);
    const now = new Date().toISOString();
    await new CharacterRepository(server.store()).saveIdentityCard(character.id, CharacterIdentityCard.parse({
      id: "busy-card", characterId: character.id, views: { front: ids[0], side: ids[1], back: ids[2] },
      expressions: ids.slice(3, 7).map((itemId, index) => ({ id: `e${index}`, label: `expression ${index}`, itemId })),
      poses: ids.slice(7).map((itemId, index) => ({ id: `p${index}`, label: `pose ${index}`, itemId })),
      status: "draft", createdAt: now, updatedAt: now,
    }));
    const started = await works.POST(post({ kind: "character", input: { characterId: character.id, budgetUsd: 1 } }), params({ id: project.id }));
    expect(started.status).toBe(201);

    const approval = await identityCard.POST(post({ status: "ready" }), params({ id: character.id }));
    expect(approval.status).toBe(409);
    expect(await approval.json()).toEqual({ error: "Önce çalışan iş bitmeli" });
  });

  const cardFor = (id: string, rest: object = {}) => CharacterIdentityCard.parse({ id: `${id}-card`, characterId: id, views: {}, expressions: [], poses: [], status: "draft", createdAt: "2026-12-22T00:00:00.000Z", updatedAt: "2026-12-22T00:00:00.000Z", ...rest });
  const swapStore = () => server.store() as Required<AssetStore>;
  const frontOnly = async (name = "Evliya") => {
    const repository = new CharacterRepository(server.store());
    const character = await repository.create({ name, description: "Old traveller", stylePack: "flat-explainer" });
    await repository.saveIdentityCard(character.id, cardFor(character.id, { views: { front: "item-1" } }));
    return { repository, id: character.id, key: `library/characters/${character.id}/identity-card.json` };
  };

  it("refuses a card without a character record and reports a failed approval write", async () => {
    await putJson(server.store(), "library/characters/orphan/identity-card.json", cardFor("orphan"));
    const refused = await identityCard.POST(post({ status: "ready" }), params({ id: "orphan" }));
    expect(refused.status).toBe(404);
    expect((await refused.json()).error).toContain("orphan");

    const { id } = await frontOnly();
    const write = vi.spyOn(swapStore(), "compareAndSwap").mockRejectedValueOnce(new Error("disk full"));
    expect((await identityCard.POST(post({ status: "ready" }), params({ id }))).status).toBe(400);
    write.mockRestore();
    expect((await identityCard.POST(post({ status: "ready" }), params({ id }))).status).toBe(200);
  });

  it("refuses approval while a character work started outside Studio (CLI, MCP) holds its lock", async () => {
    const { repository, id } = await frontOnly();
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("CLI run");
    const work = await projects.createWork(project.id, "character", { characterId: id, budgetUsd: 1 });
    const release = await acquireLockForKey(server.store(), `${project.id}/${work.id}`, `projects/${project.id}/works/${work.id}/lock`);
    const approval = await identityCard.POST(post({ status: "ready" }), params({ id }));
    expect(approval.status).toBe(409);
    expect((await repository.getIdentityCard(id))!.approvedAt).toBeUndefined();
    await release();
    // Onay durağında bekleyen seçmeli iş, kart buradan onaylanınca biter.
    work.waitingFor = "review";
    await projects.saveWork(work);
    expect((await identityCard.POST(post({ status: "ready" }), params({ id }))).status).toBe(200);
    expect((await projects.getWork(project.id, work.id))!).toMatchObject({ done: { review: expect.any(String) } });
    expect((await projects.getWork(project.id, work.id))!.waitingFor).toBeUndefined();
  });

  it("F6: karakter işi eylemi iş ucundan çalışır; eksik ya da bozuk eylem açık hata verir", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Character actions API");
    const { id } = await frontOnly("Mina");
    const work = await projects.createWork(project.id, "character", { characterId: id, slots: [] });
    const route = await import("../../src/app/api/projects/[id]/works/[workId]/route.ts");
    const added = await route.POST(post({ action: "add-slot", label: "on horseback" }), params({ id: project.id, workId: work.id }));
    expect(added.status).toBe(200);
    expect(await added.json()).toMatchObject({ slotId: "custom-1" });
    const bad = await route.POST(post({ action: "generate-slots", slots: ["nose"] }), params({ id: project.id, workId: work.id }));
    expect(bad.status).toBe(400);
  });

  it("does not approve a card that changed between reading and writing", async () => {
    const { repository, id } = await frontOnly();
    const swap = swapStore().compareAndSwap.bind(swapStore());
    const race = vi.spyOn(swapStore(), "compareAndSwap").mockImplementationOnce(async (...args) => {
      await repository.saveIdentityCard(id, cardFor(id, { views: { front: "item-2" } }));
      return swap(...args);
    });
    const approval = await identityCard.POST(post({ status: "ready" }), params({ id }));
    race.mockRestore();
    expect(approval.status).toBe(409);
    expect((await approval.json()).error).toContain("değişti");
    const card = (await repository.getIdentityCard(id))!;
    expect(card.views.front).toBe("item-2");
    expect(card.approvedAt).toBeUndefined();
  });

  it("reports an unreadable card instead of replacing it", async () => {
    const { id, key } = await frontOnly();
    await server.store().put(key, new TextEncoder().encode("{"), "application/json");
    const approval = await identityCard.POST(post({ status: "ready" }), params({ id }));
    expect(approval.status).toBe(400);
    expect((await approval.json()).error).toContain("okunamadı");
    expect(new TextDecoder().decode((await server.store().get(key))!)).toBe("{");
  });

  it("starts a drawn look only from a usable front view and says which one is missing", async () => {
    const { repository, id } = await frontOnly();
    const calls = spawn.mock.calls.length;
    await repository.saveIdentityCard(id, cardFor(id, { views: { back: "item-3" } }));
    const noFront = await vectorDrawing.POST(post({ confirmed: true }), params({ id }));
    expect(noFront.status).toBe(409);
    expect((await noFront.json()).error).toContain("ön görünüş");

    // Ön görünüşün galeri öğesi silinmişse öteki görsellerle yetinilmez.
    await repository.saveIdentityCard(id, cardFor(id, { views: { front: "gone" } }));
    const gone = await vectorDrawing.POST(post({ confirmed: true }), params({ id }));
    expect(gone.status).toBe(409);
    expect((await gone.json()).error).toContain("gone");
    expect(spawn.mock.calls.length).toBe(calls);
  });

  it("maps shared character API store and validation failures", async () => {
    const list = vi.spyOn(CharacterRepository.prototype, "list").mockRejectedValueOnce(new Error("characters failed"));
    expect((await studioCharacters.GET(new Request("http://localhost"))).status).toBe(500);
    list.mockRestore();
    expect((await studioCharacters.POST(post({ name: "", description: "" }))).status).toBe(400);
    expect((await studioCharacters.POST(post(null))).status).toBe(400);
    expect((await identityCard.GET(new Request("http://localhost"), params({ id: "missing" }))).status).toBe(404);
  });

  it("creates, resumes, approves and rebuilds model3d works and filters gallery by kind", async () => {
    const { exportModel3dGlb } = await import("@ys/pipeline/model3d-glb");
    const project = await new ProjectRepo(server.store()).create("3D Models");
    expect((await works.POST(post({ kind: "model3d", input: { prompt: "Chest", stylePackId: "nope" } }), params({ id: project.id }))).status).toBe(400);
    const started = await works.POST(post({ kind: "model3d", input: { prompt: "Wooden chest", stylePackId: "flat-explainer" } }), params({ id: project.id }));
    expect(started.status).toBe(201);
    const { work: modelWork } = await started.json();
    expect(modelWork.kind).toBe("model3d");
    expect(spawn).toHaveBeenCalledWith(expect.any(String), expect.arrayContaining(["model3d", "run", project.id, modelWork.id]), expect.any(Object));
    expect((await work.POST(post({ action: "approve" }), params({ id: project.id, workId: modelWork.id }))).status).toBe(409);

    lastChild().emit("exit", 0);
    const resumed = await works.POST(post({ workId: modelWork.id }), params({ id: project.id }));
    expect(resumed.status).toBe(200);
    lastChild().emit("exit", 0);

    // GLB üretilmeden veya bozuk GLB ile onay 400 döner ve approval alanı kaydedilmez.
    const repo = new ProjectRepo(server.store());
    expect((await work.POST(post({ action: "approve" }), params({ id: project.id, workId: modelWork.id }))).status).toBe(400);
    expect((await repo.getWork(project.id, modelWork.id))?.approved.preview).toBeUndefined();

    const invalidKey = `gallery/blobs/${"c".repeat(64)}.glb`;
    await server.store().put(invalidKey, new Uint8Array([1, 2, 3, 4]), "model/gltf-binary");
    const withBadGlb = (await repo.getWork(project.id, modelWork.id))!;
    withBadGlb.input.model3dOutput = { fileKey: invalidKey, mimeType: "model/gltf-binary", bytes: 4, partsCount: 1, groups: [] };
    await repo.saveWork(withBadGlb);
    expect((await work.POST(post({ action: "approve" }), params({ id: project.id, workId: modelWork.id }))).status).toBe(400);
    expect((await repo.getWork(project.id, modelWork.id))?.approved.preview).toBeUndefined();

    const glb = await exportModel3dGlb({
      title: "Chest",
      summary: "Wooden chest",
      parts: [{ name: "box1", kind: "box", position: { x: 0, y: 0.25, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 0.8, y: 0.5, z: 0.6 }, color: "#8b5a2b", roughness: 0.7, metalness: 0.1 }],
    });
    const item = await addGalleryItem(server.store(), glb, {
      media: "model3d",
      mimeType: "model/gltf-binary",
      source: { kind: "model3d", projectId: project.id, workId: modelWork.id, stage: "build" },
      characterIds: [],
      tags: ["model3d"],
    });
    const stored = (await repo.getWork(project.id, modelWork.id))!;
    stored.input.model3dOutput = { fileKey: item.key, mimeType: "model/gltf-binary", bytes: glb.byteLength, partsCount: 1, groups: [], galleryItemId: item.id };
    stored.done = { plan: "t", build: "t" };
    stored.waitingFor = "preview";
    await repo.saveWork(stored);

    // Başka bir modeli görmüş ekranın onayı 409 döner; kayıt değişmez.
    const unseen = await work.POST(post({ action: "approve", fileKey: invalidKey }), params({ id: project.id, workId: modelWork.id }));
    expect(unseen.status).toBe(409);
    expect((await repo.getWork(project.id, modelWork.id))?.approved.preview).toBeUndefined();

    const approved = await work.POST(post({ action: "approve" }), params({ id: project.id, workId: modelWork.id }));
    expect(approved.status).toBe(200);
    expect((await approved.json()).work.done.review).toBeDefined();

    // Bellek içi işi olmayan (ör. CLI'dan gelen) bir işin onayı da job: null ile 200 döner.
    const cliWork = await repo.createWork(project.id, "model3d", { prompt: "Chair" });
    cliWork.input.model3dOutput = stored.input.model3dOutput;
    await repo.saveWork(cliWork);
    const cliApproved = await work.POST(post({ action: "approve" }), params({ id: project.id, workId: cliWork.id }));
    expect(cliApproved.status).toBe(200);
    expect((await cliApproved.json()).job).toBeNull();
    expect(await (await gallery.GET(new Request(`http://localhost/api/gallery?projectId=${project.id}&kind=model3d`))).json()).toMatchObject({ items: [expect.objectContaining({ id: item.id })] });
    expect(await (await gallery.GET(new Request(`http://localhost/api/gallery?projectId=${project.id}`))).json()).toMatchObject({ items: [expect.objectContaining({ id: item.id })] });
    expect((await gallery.GET(new Request("http://localhost/api/gallery?kind=nope"))).status).toBe(400);

    // Yeniden üretim eski çıktıyı temizleyip yeni iş başlatır; spawn hatası 409 döner.
    const rebuilt = await work.POST(post({ action: "rebuild" }), params({ id: project.id, workId: modelWork.id }));
    expect(rebuilt.status).toBe(200);
    expect((await rebuilt.json()).work.done.build).toBeUndefined();
    lastChild().emit("exit", 0);
    spawn.mockImplementationOnce(() => { throw new Error("spawn failed"); });
    expect((await work.POST(post({ action: "rebuild" }), params({ id: project.id, workId: modelWork.id }))).status).toBe(409);

    // Geçersiz eylem, bulunmayan/yanlış tür iş ve geçersiz kimlikler özel yerel hata döndürür.
    const badAction = await work.POST(post({ action: "bad" }), params({ id: project.id, workId: modelWork.id }));
    expect(badAction.status).toBe(400);
    expect((await badAction.json()).error).toContain("Bilinmeyen 3D model eylemi");
    const missingAction = await work.POST(post({ approve: "review" }), params({ id: project.id, workId: modelWork.id }));
    expect(missingAction.status).toBe(400);
    expect((await work.POST(post({ action: "approve" }), params({ id: project.id, workId: "missing" }))).status).toBe(404);
    expect((await work.POST(post({ action: "approve" }), params({ id: "bad/id", workId: modelWork.id }))).status).toBe(404);
    const photo = await repo.createWork(project.id, "photo", { mode: "single", prompt: "x", budgetUsd: 1 });
    const wrongKind = await work.POST(post({ action: "approve" }), params({ id: project.id, workId: photo.id }));
    expect(wrongKind.status).toBe(400);
    expect((await wrongKind.json()).error).toContain("Bu iş türü bu eylemi desteklemiyor");
  });
});

beforeEach(async () => {
  resetStudio();
  registry.providers = [];
  registry.skipped = [];
  const repo = new ProjectRepo(new FsAssetStore(join(root, ".data", "assets")));
  for (const project of await repo.list()) if (project.name === "Game review") await repo.delete(project.id, "with-works");
});
afterEach(() => vi.restoreAllMocks());

describe("revisioned episode summaries and panel reads", () => {
  it("includes canonical main/Short identities and the source revision in the shared shot payload", async () => {
    const state = await saveEpisode("d-outputs", { render: { path: "legacy.mp4", at: "legacy-at" }, short: { path: "short.mp4", at: "short-at", exportId: "short-id", title: "Short", scenes: ["s1"], sec: 5 } });
    const { exportIdentity, episodeRevision } = await import("@ys/pipeline/light");
    const result = await (await episode.GET(new Request("http://localhost/api", { headers: { "x-ys-panel": "shots" } }), params({ id: state.id }))).json();
    expect(result.outputVersions).toEqual({ main: exportIdentity(state.render!), short: "short-id" });
    expect(result.sourceRevision).toBe(episodeRevision(state)); expect(result.state.short.exportId).toBe("short-id");
  });
  it("combines style and approval queue filters without starting generation or modifying state", async () => {
    const state = await saveEpisode("c-queue", { done: { style: "t", story: "t", script: "t" } }, { topic: "Queue test", stylePack: "flat-explainer" });
    const get = vi.spyOn(server.store(), "get");
    const response = await episodes.GET(new Request("http://localhost/api/episodes?q=Queue&style=flat-explainer&queue=script&sort=oldest"));
    expect((await response.json()).episodes.map((e: EpisodeState) => e.id)).toEqual([state.id]);
    expect(get.mock.calls.some(([key]) => key.endsWith("/state.json"))).toBe(false);
    expect(spawn).not.toHaveBeenCalled();
    expect((await episodes.GET(new Request("http://localhost/api/episodes?queue=invalid"))).status).toBe(400);
    expect(await load(state.id)).toEqual(state);
  });
  it("updates live progress estimates without changing or reloading the source revision", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const now = Date.UTC(2026, 10, 16, 12, 0, 10); vi.setSystemTime(now);
    try {
      const scene = { id: "s1", beatId: "b", narration: "Speech", emotion: "calm", visualIntent: "", location: "room" };
      await saveEpisode("progress-clock", { stats: { voice: { startedAt: new Date(now - 2000).toISOString() } }, heartbeatAt: new Date(now).toISOString(),
        script: { scenes: [scene, { ...scene, id: "s2" }] }, voice: { s1: { key: "voice", mimeType: "audio/wav", durationMs: 1000, words: [], estimatedTiming: false } } });
      const request = () => episode.GET(new Request("http://localhost/api", { headers: { "x-ys-status": "1" } }), params({ id: "progress-clock" }));
      const first = await (await request()).json(); expect(first.progress.etaSec).toBe(2);
      vi.setSystemTime(now + 8000);
      const next = await (await request()).json(); expect(next.revision).toBe(first.revision); expect(next.progress.etaSec).toBe(10);
    } finally { vi.useRealTimers(); }
  });
  it("returns a bounded warm status without parsing state and binds it to the actual panel response", async () => {
    const id = "summary-heavy";
    await saveEpisode(id, { done: { voice: "t" }, timeline: { vectorAssets: { svg: "x".repeat(500_000) } } as any,
      script: { scenes: [{ id: "s1", beatId: "b", narration: "Narration", emotion: "calm", visualIntent: "", location: "room" }] },
      shots: [{ id: "sh1", sceneId: "s1", kind: "still_motion", startMs: 0, endMs: 1000, description: "Description", imagePrompt: "", motionPrompt: "", camera: "static", vector: { layers: [], texts: [], large: "x".repeat(200_000) } as any }] }, { topic: "t".repeat(100_000) });
    const read = vi.spyOn(server.store(), "get");
    const headers = { "x-ys-status": "1", "x-ys-panel": "script" };
    const status = await episode.GET(new Request("http://localhost/api", { headers }), params({ id }));
    const text = await status.text(), compact = JSON.parse(text);
    expect(text.length).toBeLessThan(25 * 1024); expect(compact.summary.counts.shots).toBe(1);
    expect(read.mock.calls.some(([key]) => key.endsWith("/state.json"))).toBe(false);
    const detail = await (await episode.GET(new Request("http://localhost/api", { headers: { "x-ys-panel": "script" } }), params({ id }))).json();
    expect(detail.revision).toBe(compact.revision); expect(detail.state.script.scenes[0].narration).toBe("Narration");
    expect(detail.state.shots).toBeUndefined(); expect(detail.counts.shots).toBe(1); expect(detail.state.timeline).toBeUndefined();
    const shots = await (await episode.GET(new Request("http://localhost/api", { headers: { "x-ys-panel": "shots" } }), params({ id }))).json();
    expect(shots.state.shots[0].vector).toBeUndefined(); expect(shots.state.shots[0].description).toBe("Description");
    const oldRevision = compact.revision;
    await server.ledger().record({ at: "now", providerId: "local", capability: "tts", estimateMicros: 1, cacheHit: false, requestHash: "h", episodeId: id });
    const changed = await (await episode.GET(new Request("http://localhost/api", { headers }), params({ id }))).json();
    expect(changed.revision).not.toBe(oldRevision);
    const missing = await episode.GET(new Request("http://localhost/api", { headers }), params({ id: "missing-summary" })); expect(missing.status).toBe(404);
    vi.spyOn(server.repo(), "summary").mockRejectedValueOnce(new Error("injected metadata failure"));
    expect((await episode.GET(new Request("http://localhost/api", { headers }), params({ id }))).status).toBe(500);
  });

  it("paginates/filter/sorts list queries while retaining the legacy array response", async () => {
    for (const id of ["page-a", "page-b", "page-c"]) await saveEpisode(id, {}, { topic: id, series: id === "page-c" ? undefined : "Series" });
    const request = (q: string) => episodes.GET(new Request(`http://localhost/api/episodes?${q}`));
    const page = await (await request("limit=1&offset=1&sort=oldest&series=series")).json();
    expect(page.total).toBe(2); expect(page.episodes[0].id).toBe("page-b");
    expect((await (await request("q=page-c&status=idle")).json()).total).toBe(1);
    expect((await (await request("series=-&q=page-")).json()).total).toBe(1);
    for (const q of ["limit=0", "limit=101", "limit=1.5", "offset=-1", "offset=x", "status=invalid"]) expect((await request(q)).status).toBe(400);
    expect(Array.isArray(await (await request("")).json())).toBe(true);
    expect(Array.isArray(await (await episodes.GET()).json())).toBe(true);
  });

  it("rebuilds only the derived index and discloses unreadable records", async () => {
    const original = await saveEpisode("rebuild-good");
    await server.store().put("episodes/rebuild-good/summary.json", new TextEncoder().encode("bad"), "application/json");
    await server.store().put("episodes/rebuild-bad/state.json", new TextEncoder().encode("bad"), "application/json");
    expect((await episodeIndex.POST(post({}))).status).toBe(400);
    expect((await episodeIndex.POST(post(null))).status).toBe(400);
    const result = await (await episodeIndex.POST(post({ rebuild: true }))).json();
    expect(result.notices).toEqual([{ id: "rebuild-bad", reason: "unreadable" }]);
    expect(await load("rebuild-good")).toEqual(original); expect(spawn).not.toHaveBeenCalled();
    await server.store().delete("episodes/rebuild-bad/state.json");
    vi.spyOn(server.repo(), "summaries").mockRejectedValueOnce(new Error("index denied"));
    expect((await episodeIndex.POST(post({ rebuild: true }))).status).toBe(500);
  });
});

describe("narration impact and revision API", () => {
  it("bounds preview requests and estimates a reviewed vector edit with an available voice provider", async () => {
    registry.providers = [fakeProvider({ id: "fake:tts" }), fakeProvider({ id: "fake:image", capabilities: ["t2i", "i2i_multiref"], price: { unit: "per_output", usd: .03 } })];
    const id = "bounded-edit"; await saveEpisode(id, { script: { scenes: [{ id: "s1", beatId: "b", narration: "Old text", visualIntent: "", emotion: "", location: "" }] } }, { motionMode: "vector", music: false, sfx: false });
    for (const body of [null, {}, { type: "undo-preview", editId: 1 }]) expect((await edits.POST(post(body), params({ id }))).status).toBe(400);
    expect((await edits.POST(new Request("http://localhost/", { method: "POST", body: "x".repeat(96001) }), params({ id }))).status).toBe(400);
    expect((await edits.POST(post({ type: "preview", sceneId: "missing", narration: "New" }), params({ id }))).status).toBe(400);
    const response = await edits.POST(post({ type: "preview", sceneId: "s1", narration: "New text" }), params({ id }));
    expect((await response.json()).estimatedUsd).toBeTypeOf("number"); expect(spawn).not.toHaveBeenCalled();
  });
  it("previews without mutation, binds application to reviewed state and restores a saved revision", async () => {
    const id = "reviewed-edit", original = await saveEpisode(id, { script: { scenes: [{ id: "s1", beatId: "b", narration: "Old narration", visualIntent: "", emotion: "", location: "" }] }, done: { voice: "t", render: "t" }, voice: { s1: { key: "old.mp3", mimeType: "audio/mpeg", durationMs: 4000, words: [], estimatedTiming: false } }, render: { path: "old.mp4", at: "old", exportId: "old-export" } });
    const res = await edits.POST(post({ type: "preview", sceneId: "s1", narration: "New narration" }), params({ id }));
    expect(res.status).toBe(200); const preview = await res.json(); expect(preview.regenerateVoice).toEqual(["s1"]);
    expect(await load(id)).toEqual(original); expect(spawn).not.toHaveBeenCalled();
    expect((await act(id, { type: "edit-narration", sceneId: "s1", narration: "New narration", fingerprint: preview.fingerprint })).status).toBe(200);
    const changed = await load(id); expect(changed.narrationEdit).toBeDefined(); expect(changed.done.voice).toBeUndefined(); expect(changed.render).toEqual(original.render);
    expect((await act(id, { type: "edit-narration", sceneId: "s1", narration: "Other", fingerprint: preview.fingerprint })).status).toBe(400);
    const undo = await (await edits.POST(post({ type: "undo-preview", editId: changed.narrationEdit!.id }), params({ id }))).json();
    expect(undo.before).toBeUndefined(); expect(undo.narration).toBe("Old narration");
    expect((await act(id, { type: "undo-narration-edit", editId: undo.editId, fingerprint: undo.fingerprint })).status).toBe(200);
    expect(await load(id)).toEqual(original); expect(spawn).not.toHaveBeenCalled();
  });
  it("rejects malformed previews and running producer edits", async () => {
    const id = "bad-edit"; await saveEpisode(id);
    expect((await edits.POST(post({ type: "preview", sceneId: "s", narration: 42 }), params({ id }))).status).toBe(400);
    expect((await edits.POST(post({ type: "preview", sceneId: "s", narration: "New" }), params({ id: ".." }))).status).toBe(400);
    await lockOf(id, process.pid);
    expect((await edits.POST(post({ type: "preview", sceneId: "s", narration: "New" }), params({ id }))).status).toBe(400);
    expect((await act(id, { type: "edit-narration", sceneId: "s", narration: "New" })).status).toBe(400);
  });
});

describe("archive image actions and source register", () => {
  const candidate = { id: `nasa-${"b".repeat(24)}`, provider: "nasa" as const, title: "Apollo 11", creator: "NASA", date: "1969", sourceId: "apollo", sourceUrl: "https://images.nasa.gov/details/apollo", imageUrl: "https://images-assets.nasa.gov/image/apollo.jpg" };
  it("rejects unknown shots even if releasing producer ownership encounters an I/O error", async () => {
    const id = "archive-missing-shot"; await saveEpisode(id);
    const storage = server.store(), compare = storage.compareAndSwap!.bind(storage);
    vi.spyOn(storage, "compareAndSwap").mockImplementation(async (key, expected, bytes, mime) => { if (new TextDecoder().decode(bytes) === "null") throw new Error("Release unavailable"); return compare(key, expected, bytes, mime); });
    expect((await act(id, { type: "use-archive", shotId: "missing", candidateId: candidate.id })).status).toBe(400); expect(spawn).not.toHaveBeenCalled();
  });
  it("keeps missing source/audit artifacts distinct from load failures", async () => {
    const id = "missing-artifact"; await saveEpisode(id);
    expect((await sources.GET(new Request("http://localhost/"), params({ id }))).status).toBe(404);
    expect((await sources.GET(new Request("http://localhost/"), params({ id: "missing-episode" }))).status).toBe(400);
    await saveEpisode(id, { render: { path: "video", at: "t", audit: { status: "complete", at: "t", findingsCount: 0, findings: [], checks: [], reportKey: `episodes/${id}/render-audits/missing.json` } } });
    expect((await renderAudit.GET(new Request("http://localhost/"), params({ id }))).status).toBe(404);
    expect((await renderAudit.GET(new Request("http://localhost/"), params({ id: "missing-episode" }))).status).toBe(400);
  });
  it("validates export targets and starts an explicit style comparison only with a frozen reference", async () => {
    const id = "export-actions"; await saveEpisode(id);
    expect((await act(id, { type: "audit-render", target: "other" })).status).toBe(400);
    expect((await act(id, { type: "audit-render", target: "short" })).status).toBe(400);
    expect((await act(id, { type: "compare-style" })).status).toBe(400);
    const profile = { version: 1 as const, sha256: "a".repeat(64), width: 1, height: 1, sampledPixels: 1, palette: [{ color: "#ffffff", share: 1 }], tone: { p10: 1, median: 1, p90: 1, darkShare: 0, lightShare: 1 }, contrastSpan: 0, edgeDensity: 0 };
    await saveEpisode(id, { render: { path: "video", at: "t", styleReference: { key: "reference.jpg", profile } } });
    expect((await act(id, { type: "compare-style" })).status).toBe(400);
    await saveEpisode(id, { render: { path: "video", at: "t", styleReference: { key: "reference.jpg", profile }, styleSampling: { eligible: 0, excludedArchive: 0, samples: [] } } });
    expect((await act(id, { type: "compare-style" })).status).toBe(200); expect(lastChild().args).toContain("compare-style");
    lastChild().emit("exit", 0);
    await saveEpisode(id, { render: { path: "video", at: "t", auditRanges: [{ id: "shot", startSec: 0, endSec: 1 }] } });
    expect((await act(id, { type: "audit-render" })).status).toBe(200);
  });
  it("attaches a cached archive image under the episode lock and restores its generated frame", async () => {
    const key = "assets/archive/photo.jpg";
    const image = { key, mimeType: "image/jpeg" as const, source: candidate, width: 2, height: 2, originalSha256: "hash", downloadedAt: "t" };
    await server.store().put(key, new Uint8Array([1, 2, 3]), "image/jpeg");
    await putJson(server.store(), `library/archive/items/${candidate.id}.json`, candidate);
    await putJson(server.store(), `library/archive/imports/${candidate.id}.json`, image);
    await saveEpisode("archive-test", { shots: [{ id: "shot", sceneId: "s1", kind: "still_motion", startMs: 0, endMs: 4000, description: "space", imagePrompt: "", motionPrompt: "", camera: "static" }], keyframes: { shot: { key: "original.png", mimeType: "image/png" } }, done: { timeline: "t", render: "t" } });
    expect((await act("archive-test", { type: "use-archive", shotId: "shot", candidateId: candidate.id })).status).toBe(200);
    const selected = await load("archive-test");
    expect(selected.archives?.shot).toEqual(image);
    expect(selected.done.render).toBeUndefined();
    expect(selected.keyframes?.shot?.key).toBe("original.png");
    expect((await act("archive-test", { type: "remove-archive", shotId: "shot" })).status).toBe(200);
    expect((await load("archive-test")).archives?.shot).toBeUndefined();
    const preview = await archiveImages.GET(new Request("http://localhost/api/archive/x/image"), params({ id: candidate.id }));
    expect(preview.status).toBe(200);
    expect(new Uint8Array(await preview.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });
  it("downloads the successful render's sources rather than pending choices", async () => {
    await saveEpisode("archive-test", { render: { path: "main.mp4", at: "render-t", archiveSources: [{ shotId: "shot", key: "used.jpg", source: candidate }] } });
    const response = await sources.GET(new Request("http://localhost/api/episodes/archive-test/sources"), params({ id: "archive-test" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).images).toEqual([{ shotId: "shot", key: "used.jpg", source: candidate }]);
    expect((await sources.GET(new Request("http://localhost"), params({ id: ".." }))).status).toBe(400);
  });
});

describe("episode rendered-video audit", () => {
  it("starts voice-only analysis through a distinct job", async () => {
    await saveEpisode("voice-audit-test");
    expect((await act("voice-audit-test", { type: "audit-voice" })).status).toBe(200);
    expect(lastChild().args.slice(-3)).toEqual(["episode", "audit-voice", "voice-audit-test"]);
  });
  it("starts an explicit script-only rewrite job rather than generation/render continuation", async () => {
    await saveEpisode("rewrite-test");
    expect((await act("rewrite-test", { type: "rewrite-script" })).status).toBe(200);
    expect(lastChild().args.slice(-3)).toEqual(["episode", "rewrite-script", "rewrite-test"]);
  });
  it("starts a Short-only audit and downloads its distinct report", async () => {
    const key = "episodes/short-audit/render-audits/short-report.json";
    await putJson(server.store(), key, { target: "short" });
    await saveEpisode("short-audit", { short: { path: "short.mp4", at: "t", title: "Short", sec: 6, scenes: [], audit: { status: "complete", at: "a", findingsCount: 0, findings: [], checks: [], reportKey: key } } });
    const downloaded = await renderAudit.GET(new Request("http://localhost/api/episodes/short-audit/audit?short"), params({ id: "short-audit" }));
    expect(await downloaded.json()).toEqual({ target: "short" });
    expect(downloaded.headers.get("content-disposition")).toContain("short-audit.short.audit.json");
    expect((await act("short-audit", { type: "audit-render", target: "short" })).status).toBe(200);
    expect(lastChild().args.slice(-4)).toEqual(["episode", "audit", "short-audit", "--short"]);
  });
  it("starts a free audit job on an old export, without requesting a rerender", async () => {
    const timeline = Timeline.parse({ episodeId: "audit-test", lang: "en", fps: 30, width: 1920, height: 1080, durationInFrames: 120, visuals: [], audio: [] });
    await saveEpisode("audit-test", { render: { path: "main.mp4", at: "t" }, timeline });
    expect((await act("audit-test", { type: "audit-render" })).status).toBe(200);
    expect(lastChild().args.slice(-3)).toEqual(["episode", "audit", "audit-test"]);
  });

  it("rejects an audit without a render or while an episode is locked", async () => {
    await saveEpisode("audit-test");
    expect((await act("audit-test", { type: "audit-render" })).status).toBe(400);
    await lockOf("audit-test", process.pid);
    const locked = await act("audit-test", { type: "audit-render" });
    expect(locked.status).toBe(400);
    expect(await locked.json()).toEqual({ error: "Önce çalışan iş bitmeli" });
  });

  it("downloads only the current episode's report, without immutable caching", async () => {
    const key = "episodes/audit-test/render-audits/abc-123.json";
    await putJson(server.store(), key, { findings: ["evidence"] });
    const state = await saveEpisode("audit-test", { render: { path: "main.mp4", at: "t", audit: { status: "complete", at: "now", findingsCount: 1, findings: [], checks: [], reportKey: key } } });
    const request = () => new Request("http://localhost/api/episodes/audit-test/audit");
    const response = await renderAudit.GET(request(), params({ id: state.id }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ findings: ["evidence"] });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-disposition")).toContain("audit-test.audit.json");
    state.render!.audit!.reportKey = "episodes/another/render-audits/abc-123.json";
    await server.repo().save(state);
    expect((await renderAudit.GET(request(), params({ id: state.id }))).status).toBe(404);
  });

  it("returns missing-report and invalid-id errors explicitly", async () => {
    await saveEpisode("audit-test", { render: { path: "main.mp4", at: "t" } });
    const req = new Request("http://localhost/api/episodes/audit-test/audit");
    expect((await renderAudit.GET(req, params({ id: "audit-test" }))).status).toBe(404);
    expect((await renderAudit.GET(req, params({ id: ".." }))).status).toBe(400);
  });
});

describe("GET /api/styles/[pack]/sample", () => {
  const get = (pack: string, query: string) => styleSample.GET(new Request(`http://x/api/styles/${pack}/sample${query}`), params({ pack }));

  it("bilinmeyen paket ya da tür, dizinde olmayan ya da silinmiş örnek 404", async () => {
    expect((await get("yok", "?kind=character")).status).toBe(404);
    expect((await get("noir", "?kind=prop")).status).toBe(404);
    expect((await get("noir", "")).status).toBe(404);
    expect((await get("noir", "?kind=character")).status).toBe(404);
    await putJson(server.store(), "library/style-samples.json", { noir: { character: "library/vector/character/silinmis.svg", source: "drawn", at: "t" } });
    expect((await get("noir", "?kind=character")).status).toBe(404);
    expect((await get("noir", "?kind=background")).status).toBe(404);
  });

  it("örneği temizleyip paketin çizgi stiliyle, kum havuzu başlıklarıyla sunar; anahtar dizinden okunur", async () => {
    const key = "library/vector/character/n.svg";
    await server.store().put(key, new TextEncoder().encode('<svg viewBox="0 0 10 10"><script>x()</script><rect width="5" height="5" stroke="#000000" stroke-width="2"/></svg>'), "image/svg+xml");
    await putJson(server.store(), "library/style-samples.json", { noir: { character: key, source: "drawn", at: "t" } });
    // İstemcinin verdiği v= başka bir yol olsa da dizindeki anahtar kullanılır.
    const res = await get("noir", "?kind=character&v=episodes%2Fx%2Fstate.json");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    const svg = await res.text();
    expect(svg).not.toContain("script");
    // Kara film paketinin çizgi stili mürekkep: koyu kontur siyah ve kalın.
    expect(svg).toContain('stroke="#111014"');
    expect(svg).toContain('stroke-width="3.0"');
  });
});

describe("GET /api/assets/[...key]", () => {
  it("yalnız assets/, library/ ve gallery/ köklerinden; ayraç, nokta ile başlama ve boş parça yasak", async () => {
    for (const key of [["episodes", "e1", "state.json"], [], ["assets", "..", "x.png"], ["assets", ".gizli"], ["assets", ""], ["assets", "a/b.png"], ["assets", "a\\b.png"], ["library", "a\0b"]]) {
      const res = await assets.GET(new Request("http://x"), params({ key }));
      expect(res.status, key.join("/")).toBe(403);
    }
  });

  it("depodaki varlığı türü ve kalıcı önbellek başlıklarıyla sunar; olmayan 404", async () => {
    await server.store().put("assets/ab/c.PNG", new Uint8Array([1, 2, 3]), "image/png");
    await server.store().put("library/vector/x.svg", new TextEncoder().encode("<svg/>"), "image/svg+xml");
    await server.store().put(`gallery/blobs/${"a".repeat(64)}.svg`, new TextEncoder().encode("<svg/>"), "image/svg+xml");
    await server.store().put(`gallery/blobs/${"b".repeat(64)}.glb`, new Uint8Array([0x67, 0x6c, 0x54, 0x46]), "model/gltf-binary");
    await server.store().put("gallery/items/photo-item.json", new TextEncoder().encode("{\"id\":\"photo-item\"}"), "application/json");
    await server.store().put("assets/ab/bilinmez.xyz", new Uint8Array([9]), "application/octet-stream");

    const glb = await assets.GET(new Request("http://x"), params({ key: ["gallery", "blobs", `${"b".repeat(64)}.glb`] }));
    expect(glb.status).toBe(200);
    expect(glb.headers.get("content-type")).toBe("model/gltf-binary");

    const png = await assets.GET(new Request("http://x"), params({ key: ["assets", "ab", "c.PNG"] }));
    expect(png.status).toBe(200);
    expect(png.headers.get("content-type")).toBe("image/png");
    expect(png.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await png.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));

    const svg = await assets.GET(new Request("http://x"), params({ key: ["library", "vector", "x.svg"] }));
    expect(svg.headers.get("content-type")).toBe("image/svg+xml");
    // Model SVG'si doğrudan açılsa bile betik çalışmaz.
    expect(svg.headers.get("content-security-policy")).toContain("sandbox");
    expect(svg.headers.get("x-content-type-options")).toBe("nosniff");

    const galleryImage = await assets.GET(new Request("http://x"), params({ key: ["gallery", "blobs", `${"a".repeat(64)}.svg`] }));
    expect(galleryImage.status).toBe(200);
    expect(galleryImage.headers.get("content-type")).toBe("image/svg+xml");
    const galleryItem = await assets.GET(new Request("http://x"), params({ key: ["gallery", "items", "photo-item.json"] }));
    expect(galleryItem.status).toBe(200);
    expect(galleryItem.headers.get("content-type")).toBe("application/json");

    const other = await assets.GET(new Request("http://x"), params({ key: ["assets", "ab", "bilinmez.xyz"] }));
    expect(other.headers.get("content-type")).toBe("application/octet-stream");

    expect((await assets.GET(new Request("http://x"), params({ key: ["assets", "yok.png"] }))).status).toBe(404);
  });

  it("oynatıcı için yazı tiplerini video paketinin kurulu dosyasından sunar; bilinmeyen ya da kurulu olmayan 404, başka okuma hatası yukarı çıkar", async () => {
    const { fontAsset, TYPOGRAPHY_PAIRS } = await import("@ys/core/typography");
    const face = TYPOGRAPHY_PAIRS.clear.body;
    const file = fontAsset(face, "latin-ext");
    // Kök (YS_ROOT) geçici klasör: kurulu paketin yeri orada taklit edilir.
    const dir = join(root, "packages", "video", "node_modules", "@fontsource", face.id, "files");
    expect((await assets.GET(new Request("http://x"), params({ key: file.split("/") }))).status).toBe(404);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, file.slice("typography/".length)), new Uint8Array([7, 7, 7]));
    const font = await assets.GET(new Request("http://x"), params({ key: file.split("/") }));
    expect(font.status).toBe(200);
    expect(font.headers.get("content-type")).toBe("font/woff");
    expect([...new Uint8Array(await font.arrayBuffer())]).toEqual([7, 7, 7]);
    // Yalnız bilinen yazı tipi dosyaları; yol kaçışı yine yasak.
    expect((await assets.GET(new Request("http://x"), params({ key: ["typography", "yok.woff"] }))).status).toBe(404);
    expect((await assets.GET(new Request("http://x"), params({ key: ["typography", "..", "x.woff"] }))).status).toBe(403);
    // Dosya yerine klasör (EISDIR): "yok" sayılmaz, hata gizlenmez.
    const other = fontAsset(face, "latin");
    mkdirSync(join(dir, other.slice("typography/".length)), { recursive: true });
    await expect(assets.GET(new Request("http://x"), params({ key: other.split("/") }))).rejects.toThrow();
  });

  it("Range: ses ve klipte ileri sarma için kısmi yanıt", async () => {
    const bytes = Uint8Array.from({ length: 100 }, (_, i) => i);
    await server.store().put("assets/ab/ses.wav", bytes, "audio/wav");
    const get = (range?: string) => assets.GET(new Request("http://x", range ? { headers: { range } } : {}), params({ key: ["assets", "ab", "ses.wav"] }));
    const whole = await get();
    expect(whole.status).toBe(200);
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    expect(whole.headers.get("content-type")).toBe("audio/wav");
    const part = await get("bytes=10-19");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 10-19/100");
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    expect((await get("bytes=95-")).headers.get("content-range")).toBe("bytes 95-99/100");
    expect((await get("bytes=90-500")).headers.get("content-range")).toBe("bytes 90-99/100");
    const tail = await get("bytes=-3");
    expect(tail.headers.get("content-range")).toBe("bytes 97-99/100");
    expect([...new Uint8Array(await tail.arrayBuffer())]).toEqual([97, 98, 99]);
    expect((await get("bytes=-500")).headers.get("content-range")).toBe("bytes 0-99/100");
    // Boş ya da tanınmayan aralık tüm dosya; boyut dışı 416.
    for (const r of ["bytes=-", "items=0-1", "bytes=1-2,5-6"]) expect((await get(r)).status, r).toBe(200);
    for (const r of ["bytes=100-", "bytes=20-10"]) {
      const res = await get(r);
      expect(res.status, r).toBe(416);
      expect(res.headers.get("content-range")).toBe("bytes */100");
    }
  });

  it("Range: depodan yalnız istenen baytlar okunur; geçersiz aralık ve boş dosya yüklenmeden 416", async () => {
    const store = server.store() as import("@ys/storage").FsAssetStore;
    const bytes = Uint8Array.from({ length: 100 }, (_, i) => i);
    await store.put("assets/range/clip.mp4", bytes);
    await store.put("assets/range/bos.mp4", new Uint8Array());
    const full = vi.spyOn(store, "get");
    const read = vi.spyOn(store, "readRange");
    const ask = (range: string, file = "clip.mp4") => assets.GET(new Request("http://x", { headers: { range } }), params({ key: ["assets", "range", file] }));
    const part = async () => (await read.mock.results.at(-1)!.value) as { bytes: Uint8Array | null };

    const res = await ask("bytes=10-19");
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 10-19/100");
    expect(res.headers.get("content-type")).toBe("video/mp4");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes.subarray(10, 20));
    expect((await part()).bytes).toHaveLength(10);
    expect((await ask("bytes=-5")).headers.get("content-range")).toBe("bytes 95-99/100");
    expect((await part()).bytes).toHaveLength(5);
    expect((await ask("bytes=90-")).headers.get("content-range")).toBe("bytes 90-99/100");
    for (const [range, file, total] of [["bytes=100-", "clip.mp4", 100], ["bytes=9-3", "clip.mp4", 100], ["bytes=-0", "clip.mp4", 100], ["bytes=0-", "bos.mp4", 0]] as const) {
      const bad = await ask(range, file);
      expect(bad.status).toBe(416);
      expect(bad.headers.get("content-range")).toBe(`bytes */${total}`);
      expect((await part()).bytes).toBeNull();
    }
    expect((await ask("bytes=0-", "yok.mp4")).status).toBe(404);
    expect(full).not.toHaveBeenCalled();
    // Aralık okuyamayan depo ve çözülemeyen başlık eskisi gibi çalışır.
    read.mockRestore();
    expect((await ask("bytes=-")).status).toBe(200);
    Object.defineProperty(store, "readRange", { value: undefined, configurable: true });
    const fallback = await ask("bytes=10-19");
    expect(fallback.status).toBe(206);
    expect(new Uint8Array(await fallback.arrayBuffer())).toEqual(bytes.subarray(10, 20));
    expect((await ask("bytes=100-")).status).toBe(416);
    delete (store as unknown as Record<string, unknown>).readRange;
    full.mockRestore();
  });
});

describe("GET /api/episodes/[id]/timeline", () => {
  const timeline = Timeline.parse({ episodeId: "t1", lang: "tr", fps: 30, width: 1920, height: 1080, durationInFrames: 60, visuals: [], audio: [], captions: [{ text: "merhaba", startMs: 0, endMs: 900 }] });
  const get = (id: string, headers: Record<string, string> = TR) => timelineRoute.GET(new Request("http://x", { headers }), params({ id }));

  it("render'ın gördüğü zaman çizelgesi: altyazı gömülmeyecekse altyazısız", async () => {
    await saveEpisode("t1", { timeline });
    const res = await get("t1");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual(timeline);
    await saveEpisode("t2", { timeline }, { captions: false });
    expect((await (await get("t2")).json()).captions).toEqual([]);
  });

  it("?words yalnız anlatımın kelime zamanlarını verir; altyazı kapalı olsa da, eski kayıtta altyazıdan", async () => {
    const speech = [{ text: "selam", startMs: 0, endMs: 500 }];
    const words = async (id: string) => (await timelineRoute.GET(new Request("http://x?words", { headers: TR }), params({ id }))).json();
    await saveEpisode("t4", { timeline: { ...timeline, speech } }, { captions: false });
    expect(await words("t4")).toEqual({ words: speech });
    await saveEpisode("t5", { timeline });
    expect(await words("t5")).toEqual({ words: timeline.captions });
    await saveEpisode("t6", { timeline: { ...timeline, speech: undefined, captions: undefined } as unknown as EpisodeState["timeline"] });
    expect(await words("t6")).toEqual({ words: [] });
  });

  it("ses değişikliği üretilemese de önceki taslak ?draft=kept ile oynatılır; vazgeçince yine asıl çizelgedir", async () => {
    const done = { style: "t", story: "t", script: "t", cast: "t", concept: "t", voice: "t", timeline: "t" };
    const script = { title: "t", scenes: [{ id: "s1", narration: "merhaba" }] };
    await saveEpisode("kept-route", { script, done, voice: {}, timeline } as never);
    const kept = () => timelineRoute.GET(new Request("http://x?draft=kept", { headers: TR }), params({ id: "kept-route" }));
    expect((await kept()).status).toBe(404);
    const act = (body: unknown) => action.POST(post(body), params({ id: "kept-route" }));
    expect((await act({ type: "set-voice", providerId: "", voiceId: "nova" })).status).toBe(200);
    expect((await get("kept-route")).status).toBe(404);
    expect(await (await kept()).json()).toEqual(timeline);
  });

  it("sürümler ucu sürümleri ve hazır sesleri verir; ?version o sürümün çizelgesini oynatır, use-voice ona geçer", async () => {
    const done = { style: "t", story: "t", script: "t", cast: "t", concept: "t", voice: "t", timeline: "t" };
    const script = { title: "t", scenes: [{ id: "s1", narration: "merhaba" }] };
    await saveEpisode("surum-route", { script, done, voice: {}, timeline } as never);
    const act = (body: unknown) => action.POST(post(body), params({ id: "surum-route" }));
    expect((await act({ type: "set-voice", providerId: "", voiceId: "nova" })).status).toBe(200);
    const versions = (id: string) => versionsRoute.GET(new Request("http://x", { headers: TR }), params({ id }));
    const res = await versions("surum-route");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ versions: [{ n: 1, current: false }], voices: [], renders: [] });
    const at = (version: string) => timelineRoute.GET(new Request(`http://x?version=${version}`, { headers: TR }), params({ id: "surum-route" }));
    expect(await (await at("1")).json()).toEqual(timeline);
    for (const bad of ["9", "a"]) expect((await at(bad)).status).toBe(404);
    expect((await act({ type: "use-voice", version: 1 })).status).toBe(400);
    expect((await versions("../x")).status).toBe(400);
    expect((await versions("yok")).status).toBe(404);
    vi.spyOn(server.repo(), "load").mockRejectedValueOnce(new Error("disk okunamadı"));
    expect((await versions("surum-route")).status).toBe(500);
  });

  it("geçersiz kimlik 400, olmayan bölüm 404, zaman çizelgesi yoksa 404, başka hata 500", async () => {
    expect((await get("../x")).status).toBe(400);
    const missing = await get("yok", { "accept-language": "en" });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "Episode not found: yok" });
    await saveEpisode("t3");
    const none = await get("t3");
    expect(none.status).toBe(404);
    expect(await none.json()).toEqual({ error: "Zaman çizelgesi yok (önce çekimler ve sesler hazırlanmalı)" });
    vi.spyOn(server.repo(), "load").mockRejectedValueOnce(new Error("disk okunamadı"));
    expect((await get("t3")).status).toBe(500);
  });
});

describe("/api/episodes", () => {
  it("GET bölüm özetlerini listeler", async () => {
    await saveEpisode("e-liste", { story: { title: "Başlık" } as EpisodeState["story"], done: { style: "t" }, waitingFor: "script", render: { path: "x.mp4" } as EpisodeState["render"] });
    await saveEpisode("e-bos", { createdAt: "2026-10-30T00:00:00.000Z" } as Partial<EpisodeState>);
    const list = (await (await episodes.GET()).json()) as { id: string }[];
    expect(list).toEqual(
      expect.arrayContaining([
        { id: "e-liste", createdAt: "2026-10-31T09:00:00.000Z", topic: "Fatih", title: "Başlık", lang: "tr", done: ["style"], waitingFor: "script", hasVideo: true },
        { id: "e-bos", createdAt: "2026-10-30T00:00:00.000Z", topic: "Fatih", lang: "tr", done: [], hasVideo: false },
      ]),
    );
  });

  it("GET listing retains no timelines while the stored state stays complete", async () => {
    const timeline = { vectorAssets: { svg: "x".repeat(256_000) } } as unknown as EpisodeState["timeline"];
    await saveEpisode("e-list-heavy", { timeline });
    const reads = vi.spyOn(server.store(), "get");
    const response = await episodes.GET();
    expect(response.status).toBe(200);
    expect(reads.mock.calls.some(([key]) => key.endsWith("/state.json"))).toBe(false);
    expect((await load("e-list-heavy")).timeline).toEqual(timeline);
  });

  it("POST doğrulama hataları 400", async () => {
    const bad: [object, string][] = [
      [{}, "Konu gerekli"],
      [{ topic: "  " }, "Konu gerekli"],
      [{ topic: "x", minutes: 0.1 }, "Süre 0,5–30 dk olmalı"],
      [{ topic: "x", minutes: "abc" }, "Süre 0,5–30 dk olmalı"],
      [{ topic: "x", minutes: 31 }, "Süre 0,5–30 dk olmalı"],
      [{ topic: "x", budgetUsd: 0 }, "Bütçe pozitif olmalı"],
      [{ topic: "x", budgetUsd: "abc" }, "Bütçe pozitif olmalı"],
      [{ topic: "x", videoPreset: "instagram-feed-4-5" }, "Geçerli bir video platformu ön ayarı seç"],
    ];
    for (const [body, error] of bad) {
      const res = await episodes.POST(post(body));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error });
    }
    expect(spawn).not.toHaveBeenCalled();
  });

  it("POST varsayılanlarla bölümü kaydeder ve senaryo işini başlatır", async () => {
    const res = await episodes.POST(post({ topic: "  Kuşatma  ", lang: "türkçe", motionMode: "uçan", tier: "yok", styleHint: "   ", lineStyle: "", stylePack: "yok-boyle" }));
    const { id } = (await res.json()) as { id: string };
    const s = await load(id);
    expect(s.input).toMatchObject({
      topic: "Kuşatma",
      lang: "tr",
      targetSec: 180,
      tier: "standard",
      motionMode: "animated",
      qa: true,
      realism: true,
      captions: true,
      sfx: true,
      reverseViews: true,
      setDressing: true,
      music: true,
      short: true,
      stylePack: "auto",
      width: 1920,
      height: 1080,
      autoApprove: false,
    });
    expect(s.input.budgetUsd).toBeUndefined();
    expect(s.input.voiceId).toBeUndefined();
    expect(s.input.styleHint).toBeUndefined();
    expect(s.input.lineStyle).toBeUndefined();
    expect(s.input.series).toBeUndefined();
    expect(lastChild().args.slice(2)).toEqual(["episode", "run", id, "--until", "script"]);
    expect(server.getJob(id)?.label).toBe("job.script");
  });

  it("POST tüm seçenekleri uygular", async () => {
    const res = await episodes.POST(
      post({
        topic: "Dikey",
        lang: "en-US",
        minutes: 1.5,
        budgetUsd: 7,
        tier: "premium",
        motionMode: "vector",
        voiceId: "v1",
        styleHint: "x".repeat(400),
        vertical: true,
        qa: false,
        realism: false,
        captions: false,
        sfx: false,
        reverseViews: false,
        setDressing: false,
        world: true,
        music: false,
        short: false,
        lineStyle: "ink",
        stylePack: STYLE_PACK_IDS[0],
        series: "  Osmanlı   Tarihi ",
      }),
    );
    const s = await load(((await res.json()) as { id: string }).id);
    expect(s.input).toMatchObject({ lang: "en-US", targetSec: 90, budgetUsd: 7, tier: "premium", motionMode: "vector", voiceId: "v1", qa: false, realism: false, captions: false, sfx: false, reverseViews: false, setDressing: false, world: true, music: false, short: false, lineStyle: "ink", stylePack: STYLE_PACK_IDS[0], width: 1080, height: 1920 });
    expect(s.input.styleHint).toHaveLength(300);
    expect(s.input.series).toBe("Osmanlı Tarihi");

    // 3D sahne yalnız vektör modunda.
    const still = await episodes.POST(post({ topic: "Resim", motionMode: "still", world: true }));
    expect((await load(((await still.json()) as { id: string }).id)).input.world).toBeUndefined();

    const custom = await episodes.POST(post({ topic: "Özel", stylePack: STYLE_CUSTOM, lineStyle: "bilinmez", voiceId: "" }));
    const c = await load(((await custom.json()) as { id: string }).id);
    expect(c.input.stylePack).toBe(STYLE_CUSTOM);
    expect(c.input.lineStyle).toBeUndefined();
    expect(c.input.voiceId).toBeUndefined();
  });

  it("video ön ayarı mevcut episode hattını kullanır ve work kaydını episode'a bağlar", async () => {
    const id = "a".repeat(32);
    await bankCharacter(id, "Ada");
    const response = await episodes.POST(post({ topic: "Video karakteri", videoPreset: "tiktok", motionMode: "vector", presenter: id, stylePack: "auto", captions: false }));
    expect(response.status).toBe(200);
    const { id: episodeId, workId, projectId } = await response.json() as { id: string; workId: string; projectId: string };
    const state = await load(episodeId);
    expect(state.input).toMatchObject({ width: 1080, height: 1920, captions: false, short: false, presenter: id, stylePack: "flat-explainer", lineStyle: "ink" });
    expect(lastChild().args.slice(2)).toEqual(["episode", "run", episodeId, "--until", "script"]);
    const work = await new ProjectRepo(server.store()).getWork(projectId, workId);
    expect(work).toMatchObject({ kind: "video", input: { episodeId, preset: "tiktok", characterIds: [id], stylePack: "flat-explainer", lineStyle: "ink", projectCreatedForEpisode: false } });
    // Projesiz istekler sistem projesine gider (§7.1).
    expect(projectId).toBe("projesiz");
    const explicit = await episodes.POST(post({ topic: "Explicit TikTok", videoPreset: "tiktok", vertical: false, captions: false, short: true }));
    const explicitEpisode = await load(((await explicit.json()) as { id: string }).id);
    expect(explicitEpisode.input).toMatchObject({ width: 1920, height: 1080, captions: false, short: true });
    const plainResponse = await episodes.POST(post({ topic: "Yatay video", videoPreset: "youtube" }));
    const plain = await plainResponse.json() as { id: string; workId: string; projectId: string };
    expect((await load(plain.id)).input).toMatchObject({ width: 1920, height: 1080, captions: true, short: true });
    expect(await new ProjectRepo(server.store()).getWork(plain.projectId, plain.workId)).toMatchObject({ kind: "video", input: { episodeId: plain.id, preset: "youtube", characterIds: [] } });
  });

  it("video oluşturma hatası hiçbir yarım project, work ya da episode bırakmaz", async () => {
    const projectRepo = new ProjectRepo(server.store());
    const expectNoWrites = async (projects: unknown[], episodesBefore: EpisodeState[]) => {
      expect(await projectRepo.list()).toEqual(projects);
      expect(await server.repo().list()).toEqual(episodesBefore);
    };
    // Sistem projesi kayıtları bir kez açılır; başarısız istekten geriye kalması yazma sayılmaz.
    await getInboxProject(server.store());
    let projectsBefore = await projectRepo.list();
    let episodesBefore = await server.repo().list();
    const readProject = vi.spyOn(ProjectRepo.prototype, "get").mockRejectedValueOnce(new Error("project failed"));
    expect((await episodes.POST(post({ topic: "Project fail", videoPreset: "youtube" }))).status).toBe(500);
    await expectNoWrites(projectsBefore, episodesBefore);
    readProject.mockRestore();

    projectsBefore = await projectRepo.list();
    episodesBefore = await server.repo().list();
    const createWork = vi.spyOn(ProjectRepo.prototype, "createWork").mockRejectedValueOnce(new Error("work failed"));
    expect((await episodes.POST(post({ topic: "Work fail", videoPreset: "youtube" }))).status).toBe(500);
    await expectNoWrites(projectsBefore, episodesBefore);
    createWork.mockRestore();

    projectsBefore = await projectRepo.list();
    episodesBefore = await server.repo().list();
    const saveEpisodeState = server.repo().save.bind(server.repo());
    vi.spyOn(server.repo(), "save").mockImplementationOnce(async (state) => {
      await saveEpisodeState(state);
      throw new Error("episode write failed after storing");
    });
    expect((await episodes.POST(post({ topic: "Save fail", videoPreset: "youtube" }))).status).toBe(500);
    await expectNoWrites(projectsBefore, episodesBefore);

    projectsBefore = await projectRepo.list();
    episodesBefore = await server.repo().list();
    spawn.mockImplementationOnce(() => { throw new Error("spawn failed"); });
    expect((await episodes.POST(post({ topic: "Start fail", videoPreset: "youtube" }))).status).toBe(500);
    await expectNoWrites(projectsBefore, episodesBefore);
  });

  it("old-format episode opens, and ordinary new episodes link a work without changing episode inputs", async () => {
    const oldState = {
      id: "legacy-episode",
      createdAt: "2025-01-01T00:00:00.000Z",
      input: { topic: "Legacy", lang: "tr", targetSec: 60, tier: "economy", aiClipRatio: 0.2, budgetUsd: 2, width: 1920, height: 1080, fps: 30 },
      done: { style: "done" },
      agentCostUsd: 0,
    } as EpisodeState;
    await server.repo().save(oldState);
    expect(await load(oldState.id)).toEqual(oldState);
    const opened = await episode.GET(new Request("http://localhost/api/episodes/legacy-episode"), params({ id: oldState.id }));
    expect(opened.status).toBe(200);
    const openedState = (await opened.json()).state as EpisodeState;
    expect(openedState.input).toEqual(oldState.input);
    expect(Object.hasOwn(openedState.input, "videoPreset")).toBe(false);

    const created = await episodes.POST(post({ topic: "Legacy path" }));
    const response = await created.json() as { id: string; workId?: string; projectId?: string };
    expect(response).toMatchObject({ id: expect.any(String), workId: expect.any(String), projectId: expect.any(String) });
    const projects = new ProjectRepo(server.store());
    expect(response.projectId).toBe("projesiz");
    expect((await projects.getWork(response.projectId!, response.workId!))?.input).toMatchObject({ episodeId: response.id, projectCreatedForEpisode: false });
    expect((await load(response.id)).input).not.toHaveProperty("videoPreset");
    expect(lastChild().args.slice(2)).toEqual(["episode", "run", response.id, "--until", "script"]);
  });

  it("POST beklenmedik depo/durum hatalarında 500 döner (footage, motion ve normal yollarda)", async () => {
    vi.spyOn(server.store(), "list").mockRejectedValueOnce(new Error("store list failed"));
    const normalBankFail = await episodes.POST(post({ topic: "Bank fail", motionMode: "vector", presenter: "c1" }));
    expect(normalBankFail.status).toBe(500);

    const footageKey = `uploads/footage/${"a".repeat(24)}.mp4`;
    vi.spyOn(server.store(), "list").mockRejectedValueOnce(new Error("footage store failed"));
    const footageFail = await episodes.POST(post({ footage: { uploads: [{ key: footageKey, name: "a.mp4" }] } }));
    expect(footageFail.status).toBe(500);

    const motionKey = `uploads/footage/${"b".repeat(24)}.png`;
    vi.spyOn(server.store(), "list").mockRejectedValueOnce(new Error("motion store failed"));
    const motionFail = await episodes.POST(post({ topic: "Motion", motion: { uploads: [{ key: motionKey, name: "b.png" }] } }));
    expect(motionFail.status).toBe(500);
  });
});

describe("/api/characters", () => {
  const HOST = "a".repeat(32);

  it("attaches only photo gallery images as shared character references", async () => {
    const repo = new CharacterRepository(server.store());
    const character = await repo.create({ name: "Mina", description: "Short hair" });
    const project = await new ProjectRepo(server.store()).create("Reference photos");
    const work = await new ProjectRepo(server.store()).createWork(project.id, "photo", {});
    const photo = await addGalleryItem(server.store(), new Uint8Array([1]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: work.id, stage: "generate" }, characterIds: [], tags: [] });
    const game = await addGalleryItem(server.store(), new Uint8Array([2]), { media: "image", mimeType: "image/png", source: { kind: "game-asset", projectId: project.id, workId: work.id, stage: "generate" }, characterIds: [], tags: [] });
    const add = (itemId: unknown, id = character.id) => characterReferences.POST(post({ itemId }), params({ id }));

    expect((await add(undefined)).status).toBe(400);
    expect((await add(photo.id, "missing")).status).toBe(404);
    expect((await add("missing-item")).status).toBe(404);
    expect((await add(game.id)).status).toBe(404);
    expect((await add(photo.id, "bad/id")).status).toBe(404);
    expect((await add(photo.id)).status).toBe(200);
    expect((await add(photo.id)).status).toBe(200);
    expect((await repo.get(character.id))?.referenceItemIds).toEqual([photo.id]);
    vi.spyOn(CharacterRepository.prototype, "get").mockRejectedValueOnce(new Error("character store failed"));
    expect((await add(photo.id)).status).toBe(400);
  });

  it("GET bankadaki karakterleri ve banka işinin durumunu verir", async () => {
    await bankCharacter(HOST, "Ada", { role: "sunucu" });
    const body = (await (await characters.GET()).json()) as { characters: { id: string; role: string }[]; job: unknown };
    expect(body.characters).toEqual([expect.objectContaining({ id: HOST, role: "sunucu", mascotOf: [] })]);
    expect(body.job).toBeNull();
  });

  it("returns one combined character list and starts an explicitly confirmed drawing with card image references", async () => {
    const repository = new CharacterRepository(server.store());
    const studio = await repository.create({ name: "Mina", description: "Mavi ceket", stylePack: "flat-explainer", lineStyle: "ink", reference: "Mina search" });
    const image = await addGalleryItem(server.store(), new Uint8Array([1, 2, 3]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: "project", workId: "work", stage: "identity" }, title: "Mina front", characterIds: [studio.id], tags: [] });
    const now = new Date().toISOString();
    const card = { id: "mina-card", characterId: studio.id, views: { front: image.id }, expressions: [{ id: "e1", label: "happy", itemId: image.id }], poses: [{ id: "p1", label: "standing", itemId: image.id }], status: "draft" as const, createdAt: now, updatedAt: now };
    await repository.saveIdentityCard(studio.id, card);
    const combined = (await (await allCharacters.GET(new Request("http://localhost/api/characters/all"))).json()) as { characters: { id: string; identityCard: { status: string } | null }[] };
    expect(combined.characters).toContainEqual(expect.objectContaining({ id: studio.id, identityCard: expect.objectContaining({ status: "draft" }) }));
    const unconfirmed = await vectorDrawing.POST(post({ confirmed: false, pack: "flat-explainer" }), params({ id: studio.id }));
    expect(unconfirmed.status).toBe(400);
    expect(await unconfirmed.json()).toEqual({ error: "Çizgi görünümü üretmek için açık onay gerekli" });
    const response = await vectorDrawing.POST(post({ confirmed: true }), params({ id: studio.id }));
    expect(response.status).toBe(202);
    expect(lastChild().args.slice(2)).toEqual(["bank", "add", "--name", "Mina", "--desc", "Mavi ceket", "--pack", "flat-explainer", "--character-id", studio.id, "--reference-images", JSON.stringify([{ key: image.key, mimeType: "image/png" }]), "--reference", "Mina search", "--line", "ink"]);
    expect((await vectorDrawing.POST(post({ confirmed: true, pack: "flat-explainer" }), params({ id: studio.id }))).status).toBe(409);
    const linked = await repository.create({ name: "Linked", description: "A" });
    await repository.linkVector(linked.id, `library/vector/character/${"f".repeat(32)}.svg`);
    expect(await (await vectorDrawing.POST(post({ confirmed: true }), params({ id: linked.id }))).json()).toMatchObject({ existing: true });
    expect((await vectorDrawing.POST(post({ confirmed: true }), params({ id: "valid-but-missing" }))).status).toBe(404);
  });

  it("rejects drawing requests without a card, with an unsupported style, or for an invalid character id", async () => {
    const repository = new CharacterRepository(server.store());
    const noCard = await repository.create({ name: "No card", description: "A" });
    const missing = await repository.create({ name: "Missing refs", description: "B", stylePack: "flat-explainer" });
    const noStyle = await repository.create({ name: "No style", description: "C" });
    const now = new Date().toISOString();
    await repository.saveIdentityCard(missing.id, { id: "missing-image-card", characterId: missing.id, views: { front: "no-gallery-item" }, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
    await repository.saveIdentityCard(noStyle.id, { id: "no-style-card", characterId: noStyle.id, views: { front: "no-gallery-item" }, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
    expect((await vectorDrawing.POST(post({ confirmed: true, pack: "bad" }), params({ id: noCard.id }))).status).toBe(409);
    expect((await vectorDrawing.POST(post({ confirmed: true, pack: "flat-explainer" }), params({ id: missing.id }))).status).toBe(409);
    const badStyle = await vectorDrawing.POST(post({ confirmed: true, pack: "not-a-pack" }), params({ id: noStyle.id }));
    expect(badStyle.status).toBe(400);
    expect(await badStyle.json()).toEqual({ error: "Geçersiz karakter çizim stili: not-a-pack" });
    expect((await vectorDrawing.POST(post({ confirmed: true }), params({ id: noStyle.id }))).status).toBe(400);
    expect((await vectorDrawing.POST(post({ confirmed: true, pack: "flat-explainer" }), params({ id: "../unsafe" }))).status).toBe(404);
    resetStudio();
    const noOptionalStyle = await new CharacterRepository(server.store()).create({ name: "Plain", description: "A", stylePack: "flat-explainer" });
    const plainImage = await addGalleryItem(server.store(), new Uint8Array([2]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: "project", workId: "work", stage: "identity" }, characterIds: [noOptionalStyle.id], tags: [] });
    await new CharacterRepository(server.store()).saveIdentityCard(noOptionalStyle.id, { id: "plain-card", characterId: noOptionalStyle.id, views: { front: plainImage.id }, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
    const invalidPack = await vectorDrawing.POST(post({ confirmed: true, pack: "unknown" }), params({ id: noOptionalStyle.id }));
    expect(invalidPack.status).toBe(400);
    expect(await invalidPack.json()).toEqual({ error: "Geçersiz karakter çizim stili: unknown" });
    expect((await vectorDrawing.POST(post({ confirmed: true, pack: "flat-explainer" }), params({ id: noOptionalStyle.id }))).status).toBe(202);
    expect(lastChild().args.slice(-2)).toEqual(["--reference", "Plain"]);
    expect(lastChild().args).not.toContain("--line");
  });

  it("returns a localized error when the combined character repository cannot be read", async () => {
    vi.spyOn(server.store(), "list").mockRejectedValueOnce(new Error("unreadable"));
    const response = await allCharacters.GET(new Request("http://localhost/api/characters/all"));
    expect(response.status).toBe(500);
  });

  it("loads bounded character usage on demand and caches compact episode and work results", async () => {
    const charactersRepo = new CharacterRepository(server.store());
    const character = await charactersRepo.create({ name: "Usage subject", description: "A" });
    const videoId = "1".repeat(32);
    await charactersRepo.linkVector(character.id, `library/vector/character/${videoId}.svg`);
    const projectRepo = new ProjectRepo(server.store());
    const project = await projectRepo.create("Usage project");
    const characterWork = await projectRepo.createWork(project.id, "character", { characterId: character.id, budgetUsd: 1 });
    const namedWork = await projectRepo.createWork(project.id, "character", { characterId: character.id, budgetUsd: 1, name: "Mira portrait" });
    await projectRepo.createWork(project.id, "video", { episodeId: "episode-usage", preset: "youtube", characterIds: [videoId] });
    await putJson(server.store(), "projects/orphan/works/orphan-work/state.json", { id: "orphan-work", projectId: "orphan", kind: "character", input: { characterId: character.id }, done: {}, approved: {}, stats: {}, createdAt: "2026-12-04T12:00:00.000Z" });
    await server.store().put(`projects/${project.id}/works/broken/state.json`, new TextEncoder().encode("{"), "application/json");
    await saveEpisode("episode-usage", {}, { presenter: videoId });
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T13:00:00Z"));
    try {
      const getUsage = () => usageRoute.GET(new Request("http://localhost/api/characters/usage"), params({ id: character.id }));
      const first = await (await getUsage()).json() as { uses: { key: string; title: string; href: string; status?: string }[]; jobs: { key: string; title: string; href: string; status?: string }[]; truncated: boolean };
      // Karakterin kendi üretim işleri "kullanıldığı yer" sayılmaz; log için ayrı listelenir.
      expect(first.uses.map(({ href }) => href)).toContain(`/videos/episode-usage`);
      expect(first.uses.every(({ href }) => !href.includes(characterWork.id))).toBe(true);
      expect(first.jobs.map(({ href }) => href)).toEqual(expect.arrayContaining([`/projects/${project.id}/works/${characterWork.id}?detail=1`, `/projects/${project.id}/works/${namedWork.id}?detail=1`, "/projects/orphan/works/orphan-work?detail=1"]));
      expect(first.jobs.find(({ href }) => href === `/projects/${project.id}/works/${characterWork.id}?detail=1`)?.title).toContain(`Usage project · ${characterWork.id.slice(0, 8)}`);
      expect(first.jobs.find(({ href }) => href === `/projects/${project.id}/works/${namedWork.id}?detail=1`)?.title).toContain("Mira portrait");
      expect(first.jobs.find(({ href }) => href === "/projects/orphan/works/orphan-work?detail=1")?.title).toContain("orphan · orphan-w");
      expect(first.truncated).toBe(false);

      const projectList = vi.spyOn(ProjectRepo.prototype, "list");
      const episodeList = vi.spyOn(server.repo(), "list");
      await getUsage();
      expect(projectList).not.toHaveBeenCalled();
      expect(episodeList).not.toHaveBeenCalled();

      vi.advanceTimersByTime(31_000);
      await getUsage();
      expect(projectList).toHaveBeenCalledOnce();
      expect(episodeList).toHaveBeenCalledOnce();
      expect(episodeList).toHaveBeenCalledWith({ includeTimeline: false });
      projectList.mockRestore(); episodeList.mockRestore();
    } finally { vi.useRealTimers(); }
  });

  it("shows a running character job as running, ignores unrelated works for drawing-less characters and counts card cast videos", async () => {
    const charactersRepo = new CharacterRepository(server.store());
    const character = await charactersRepo.create({ name: "Card only", description: "A" });
    const projectRepo = new ProjectRepo(server.store());
    const project = await projectRepo.create("Running usage");
    const work = await projectRepo.createWork(project.id, "character", { characterId: character.id, budgetUsd: 1 });
    work.activeStage = "generate";
    work.heartbeatAt = new Date().toISOString();
    await projectRepo.saveWork(work);
    await server.store().put(`projects/${project.id}/works/${work.id}/lock`, new TextEncoder().encode(JSON.stringify({ pid: process.pid, host: (await import("node:os")).hostname(), startedAt: new Date().toISOString(), token: "t" })), "application/json");
    // Çizimi olmayan karakterde (videoId undefined) karaktersiz işler eşleşmemeli.
    await projectRepo.createWork(project.id, "photo", { prompt: "no character" });
    await projectRepo.createWork(project.id, "model3d", { prompt: "no character" });
    await projectRepo.createWork(project.id, "photo", { prompt: "with card", cardCharacters: [character.id] });
    await saveEpisode("episode-card", {}, { cardCharacters: [character.id] });
    await saveEpisode("episode-other", {}, {});
    const body = await (await usageRoute.GET(new Request("http://localhost/api/characters/usage"), params({ id: character.id }))).json() as { uses: { href: string; kind: string }[]; jobs: { status?: string }[] };
    expect(body.jobs[0]?.status).toBe("running");
    expect(body.uses.map(({ href }) => href).sort()).toEqual([expect.stringMatching(/\/works\//), "/videos/episode-card"]);
  });

  it("treats a character job with a running Studio job as running even without a lock file", async () => {
    const character = await new CharacterRepository(server.store()).create({ name: "Job only", description: "A" });
    const projectRepo = new ProjectRepo(server.store());
    const project = await projectRepo.create("Job usage");
    const work = await projectRepo.createWork(project.id, "character", { characterId: character.id, budgetUsd: 1 });
    work.activeStage = "generate";
    await projectRepo.saveWork(work);
    const spy = vi.spyOn(server, "getJob").mockImplementation((id: string) => (id === work.id ? { status: "running" } as ReturnType<typeof server.getJob> : undefined));
    const body = await (await usageRoute.GET(new Request("http://localhost/api/characters/usage"), params({ id: character.id }))).json() as { jobs: { status?: string }[] };
    spy.mockRestore();
    expect(body.jobs[0]?.status).toBe("running");
  });

  it("caps work reads and returns 404 for missing or invalid usage IDs", async () => {
    const character = await new CharacterRepository(server.store()).create({ name: "Bounded", description: "A" });
    const storage = server.store();
    const originalList = storage.list.bind(storage);
    const workKeys = Array.from({ length: 501 }, (_, index) => `projects/p1/works/w${index}/state.json`);
    const listSpy = vi.spyOn(storage, "list").mockImplementation(async (prefix) => prefix === "projects/" ? workKeys : originalList(prefix));
    const getUsage = (id: string) => usageRoute.GET(new Request("http://localhost/api/characters/usage"), params({ id }));
    expect(await (await getUsage(character.id)).json()).toEqual({ uses: [], jobs: [], truncated: true });
    expect((await getUsage("missing-usage-character")).status).toBe(404);
    expect((await getUsage("../unsafe")).status).toBe(404);
    listSpy.mockRestore();
  });

  it("includes legacy bank uses and maps unexpected scan failures to 500", async () => {
    const bankId = "f".repeat(32);
    await bankCharacter(bankId, "Legacy host");
    const bankResult = await usageRoute.GET(new Request("http://localhost/api/characters/usage"), params({ id: bankId }));
    expect(await bankResult.json()).toEqual({ uses: [], jobs: [], truncated: false });
    const studio = await new CharacterRepository(server.store()).create({ name: "Read error", description: "A" });
    const listSpy = vi.spyOn(server.store(), "list").mockImplementation(async (prefix) => {
      if (prefix === "projects/") throw new Error("storage unavailable");
      return [];
    });
    expect((await usageRoute.GET(new Request("http://localhost/api/characters/usage"), params({ id: studio.id }))).status).toBe(500);
    listSpy.mockRestore();
  });

  it("POST alanları doğrular, çizim işini CLI'ye verir; iş sürerken 409", async () => {
    for (const [body, error] of [
      [{ name: "A" }, "Ad ve tarif gerekli (çizgi biçimi geçerli olmalı)"],
      [{ name: 5, description: "d" }, "Ad ve tarif gerekli (çizgi biçimi geçerli olmalı)"],
      [{ name: "A", description: "d", pack: "yok" }, "Bilinmeyen stil: yok"],
      [{ name: "A", description: "d", pack: "flat-explainer", lineStyle: "kalın" }, "Ad ve tarif gerekli (çizgi biçimi geçerli olmalı)"],
    ] as const) {
      const res = await characters.POST(post(body));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error });
    }
    const ok = await characters.POST(post({ name: " Ada ", description: " host ", pack: "flat-explainer", lineStyle: "ink", role: "sunucu", reference: "" }));
    expect(ok.status).toBe(200);
    expect(lastChild().args.slice(2)).toEqual(["bank", "add", "--name", "Ada", "--desc", "host", "--pack", "flat-explainer", "--line", "ink", "--role", "sunucu"]);
    expect(server.getJob("character-bank")?.label).toBe("job.bankAdd");
    const busy = await characters.POST(post({ name: "B", description: "d", pack: "flat-explainer" }));
    expect(busy.status).toBe(409);
  });

  it("banka çizimi ajan modeli seçimini --models olarak iletir, geçersizi 400 yapar", async () => {
    const bad = await characters.POST(post({ name: "A", description: "d", pack: "flat-explainer", agentModels: { yok: "x" } }));
    expect(bad.status).toBe(400);
    const empty = await characters.POST(post({ name: "Z", description: "d", pack: "flat-explainer", agentModels: {} }));
    expect(empty.status).toBe(200);
    expect(lastChild().args).not.toContain("--models");
  });

  it("maskot ekler ve çıkarır; bilinmeyen karakter 400", async () => {
    await bankCharacter(HOST, "Ada");
    expect((await mascot.POST(post({ id: HOST, series: "Bilim" }))).status).toBe(200);
    expect(((await (await characters.GET()).json()) as { characters: { mascotOf: string[] }[] }).characters[0]!.mascotOf).toEqual(["Bilim"]);
    expect((await mascot.POST(post({ id: HOST, series: "bilim", on: false }))).status).toBe(200);
    expect(((await (await characters.GET()).json()) as { characters: { mascotOf: string[] }[] }).characters[0]!.mascotOf).toEqual([]);
    const bad = await mascot.POST(post({}));
    expect(bad.status).toBe(400);
  });

  it("bölüm açarken bankadan seçim: bölüm karakterin stiline geçer; geçersiz seçim 400", async () => {
    await bankCharacter(HOST, "Ada");
    const res = await episodes.POST(post({ topic: "Sunuculu", motionMode: "vector", presenter: HOST, bankCast: [HOST, 5, ""], stylePack: "auto" }));
    const s = await load(((await res.json()) as { id: string }).id);
    expect(s.input).toMatchObject({ presenter: HOST, stylePack: "flat-explainer", lineStyle: "ink" });
    expect(s.input.bankCast).toBeUndefined();
    const bad = await episodes.POST(post({ topic: "x", motionMode: "still", presenter: HOST }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "Karakter bankası yalnız vektör modunda kullanılabilir" });
  });
});

describe("/api/characters/all kart özeti (F14)", () => {
  const png = (n: number) => new Uint8Array([137, 80, 78, 71, n]);
  const all = async () => ((await (await allCharacters.GET(new Request("http://localhost/api/characters/all"))).json()) as { characters: { id: string; name: string; role?: string; series?: string[]; summary: Record<string, unknown> }[] }).characters;
  beforeEach(() => hubLib.resetJobsHubCache());

  it("her karaktere durum, eksik sayısı, onay, çizgi çizimi ve bitmemiş işi ekler; banka ve stüdyo kaydı tek kart olur", async () => {
    const store = server.store();
    const characters = new CharacterRepository(store);
    const projects = new ProjectRepo(store);
    const host = await projects.create("Karakter özeti");
    const img = (n: number) => addGalleryItem(store, png(n), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: host.id, workId: "w-ozet", stage: "generate" }, characterIds: [], tags: [] });
    const [front, side, back, e1, e2, e3, e4, p1, p2, p3, p4, half, ref] = await Promise.all(Array.from({ length: 13 }, (_, i) => img(40 + i)));
    const now = new Date().toISOString();
    // Eski 11 resimlik onaylı kart: sol görünüm yok ama "Hazır".
    const legacy = await characters.create({ name: "Eski kart", description: "A" });
    await characters.saveIdentityCard(legacy.id, { id: "legacy-card", characterId: legacy.id, views: { front: front!.id, side: side!.id, back: back!.id }, expressions: [e1, e2, e3, e4].map((item, i) => ({ id: `e${i}`, label: ["happy", "sad", "angry", "surprised"][i]!, itemId: item!.id })), poses: [p1, p2, p3, p4].map((item, i) => ({ id: `p${i}`, label: ["standing", "walking", "sitting", "gesturing"][i]!, itemId: item!.id })), status: "ready", createdAt: now, updatedAt: now });
    // Yalnız önden görünümlü taslak kart, işi bitmiş.
    const draft = await characters.create({ name: "Taslak", description: "B" });
    await characters.saveIdentityCard(draft.id, { id: "draft-card", characterId: draft.id, views: { front: half!.id }, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
    const finished = await projects.createWork(host.id, "character", { characterId: draft.id, budgetUsd: 1 });
    finished.done = Object.fromEntries(["brief", "identity", "references", "generate", "review"].map((stage) => [stage, now])) as typeof finished.done;
    await projects.saveWork(finished);
    // Hata veren, onay bekleyen ve süren işler.
    const broken = await characters.create({ name: "Bozuk", description: "C", referenceItemIds: [ref!.id] });
    const failed = await projects.createWork(host.id, "character", { characterId: broken.id, budgetUsd: 1 });
    failed.lastError = { stage: "generate", message: "boom", at: now };
    await projects.saveWork(failed);
    const waiting = await characters.create({ name: "Bekleyen", description: "D" });
    const gate = await projects.createWork(host.id, "character", { characterId: waiting.id, budgetUsd: 1, slots: [] });
    gate.waitingFor = "views";
    await projects.saveWork(gate);
    const making = await characters.create({ name: "Süren", description: "E" });
    const run = await projects.createWork(host.id, "character", { characterId: making.id, budgetUsd: 1 });
    await server.startJob(run.id, "job.script", []);
    // Banka çizimi ve ona bağlanan stüdyo kaydı aynı kişidir: tek kart, rol ve seri bankadan.
    const bankId = "c".repeat(32);
    await bankCharacter(bankId, "Banka kişisi", { role: "sunucu", mascotOf: ["Tarih serisi"] });
    const linked = await characters.create({ name: "Banka kişisi", description: "F" });
    await characters.linkVector(linked.id, `library/vector/character/${bankId}.svg`);
    // Aynı adlı iki ayrı kayıt iki kart kalır; çizgi çizimi süren karakter "Çiziliyor".
    const twinA = await characters.create({ name: "İkiz", description: "G" });
    const twinB = await characters.create({ name: "İkiz", description: "H" });
    await server.startJob(CHARACTER_BANK_ID, "job.bankAdd", ["bank", "add", "--character-id", twinA.id]);

    const list = await all();
    const of = (id: string) => list.find((entry) => entry.id === id)!;
    expect(of(legacy.id).summary).toMatchObject({ photo: "ready", approved: true, usable: true, missing: 1, vector: "none", image: front!.key });
    expect(of(legacy.id).summary).not.toHaveProperty("work");
    expect(of(draft.id).summary).toMatchObject({ photo: "incomplete", approved: false, usable: true, missing: 11, image: half!.key });
    expect(of(broken.id).summary).toMatchObject({ photo: "failed", usable: false, missing: 0, image: ref!.key, work: { id: failed.id, projectId: host.id, state: "error" } });
    expect(of(waiting.id).summary).toMatchObject({ photo: "waiting", work: { id: gate.id, state: "waiting", gate: "views" } });
    expect(of(making.id).summary).toMatchObject({ photo: "running", work: { id: run.id, state: "running" } });
    expect(of(making.id).summary).not.toHaveProperty("image");
    expect(list.filter((entry) => entry.name === "Banka kişisi")).toHaveLength(1);
    expect(of(linked.id)).toMatchObject({ role: "sunucu", series: ["Tarih serisi"], summary: { photo: "none", vector: "ready", videoId: bankId, drawn: true, image: `library/vector/character/${bankId}.svg` } });
    expect(list.some((entry) => entry.id === bankId)).toBe(false);
    expect(list.filter((entry) => entry.name === "İkiz").map((entry) => entry.id).sort()).toEqual([twinA.id, twinB.id].sort());
    expect(of(twinA.id).summary).toMatchObject({ vector: "drawing" });
    expect(of(twinB.id).summary).toMatchObject({ vector: "none" });
    expect(of(twinB.id)).not.toHaveProperty("role");

    // İş taraması ve galeri okunamazsa kartlar karttan çizilir.
    hubLib.resetJobsHubCache();
    vi.spyOn(hubLib, "scanJobsCached").mockRejectedValueOnce(new Error("disk"));
    const get = store.get.bind(store);
    vi.spyOn(store, "get").mockImplementation(async (key: string) => {
      if (key.startsWith("gallery/")) throw new Error("offline");
      return get(key);
    });
    const bare = await all();
    expect(bare.find((entry) => entry.id === broken.id)!.summary).toMatchObject({ photo: "none" });
    expect(bare.find((entry) => entry.id === broken.id)!.summary).not.toHaveProperty("image");
  });
});

describe("POST /api/estimate", () => {
  it("üç hareket modu ve vektör için tahmin verir; varsayılanlar 3 dk", async () => {
    registry.providers = [fakeProvider({ id: "fake:tts" })];
    const all = (await (await estimate.POST(post({}))).json()) as Record<string, { rows: { stage: string; providerId?: string; quantity: number }[] }>;
    expect(Object.keys(all)).toEqual(["animated", "mixed", "still", "vector"]);
    expect(all.animated!.rows.find((r) => r.stage === "voice")?.providerId).toBe("fake:tts");
    expect(all.animated!.rows.find((r) => r.stage === "render")?.quantity).toBe(180);

    const custom = (await (await estimate.POST(post({ lang: "en", minutes: 1, tier: "premium", motionMode: "still", voiceId: "v", budgetUsd: 3, vertical: true, qa: false }))).json()) as typeof all;
    expect(custom.still!.rows.find((r) => r.stage === "render")?.quantity).toBe(60);
  });

  it("fotoğraf tahmininde referans görselleri varsa i2i_multiref, yoksa t2i olarak fiyatlar", async () => {
    registry.providers = [
      fakeProvider({ id: "fake:t2i", capabilities: ["t2i"], price: { unit: "per_output", usd: 0.02 } }),
      fakeProvider({ id: "fake:i2i", capabilities: ["i2i_multiref"], price: { unit: "per_output", usd: 0.05 }, limits: { maxRefs: 4 } }),
    ];
    resetStudio();

    const t2iRes = await (await estimate.POST(post({ kind: "photo", mode: "single", aspectRatio: "16:9" }))).json();
    expect(t2iRes).toMatchObject({ capability: "t2i", count: 1, providerId: "fake:t2i", unitUsd: 0.02, totalUsd: 0.02 });

    const refRes = await (await estimate.POST(post({ kind: "photo", mode: "variations", count: 3, referenceItemIds: ["ref-1"], characterIds: ["mina"], characterId: "mina", providerId: "fake:i2i" }))).json();
    expect(refRes).toMatchObject({ capability: "i2i_multiref", count: 3, providerId: "fake:i2i", unitUsd: 0.05, totalUsd: 0.15 });

    const modelEstimate = await (await estimate.POST(post({ kind: "photo", mode: "single", agentModels: { "art-director": "claude-haiku-5-5" } }))).json();
    expect(modelEstimate).toMatchObject({ agentModels: { "art-director": "claude-haiku-5-5" } });

    const batchRes = await (await estimate.POST(post({ kind: "photo", mode: "batch", batchPrompts: ["one", "two"], characterId: "mina", aspectRatio: "9:16" }))).json();
    expect(batchRes).toMatchObject({ capability: "i2i_multiref", count: 2, providerId: "fake:i2i", unitUsd: 0.05, totalUsd: 0.1 });

    const tooManyRefs = await (await estimate.POST(post({ kind: "photo", mode: "batch", batchPrompts: [], referenceItemIds: ["r1", "r2", "r3", "r4", "r5"], aspectRatio: "1:1" }))).json();
    expect(tooManyRefs).toMatchObject({ capability: "i2i_multiref", count: 1, providerId: null, unitUsd: null, totalUsd: null });

    const defaultVarCount = await (await estimate.POST(post({ kind: "photo", mode: "variations" }))).json();
    expect(defaultVarCount).toMatchObject({ capability: "t2i", count: 1 });
  });

  it("estimateContext veya estimateEpisode beklenmedik hata attığında 500, geçersiz modelde 400 döner", async () => {
    const bad = await estimate.POST(post({ agentModels: { screenwriter: "invalid-model" } }));
    expect(bad.status).toBe(400);

    vi.spyOn(JsonlLedger.prototype, "all").mockRejectedValueOnce(new Error("ledger unreadable"));
    const failed = await estimate.POST(post({}));
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ error: "ledger unreadable" });
  });
});

/** Modeller formunun göndereceği istek: okuduğu sürümle. */
const modelsPut = async (body: string, revision?: string) =>
  new Request("http://x", { method: "PUT", body, headers: { "x-settings-revision": revision ?? (await models.GET()).headers.get("x-settings-revision")! } });

describe("/api/settings/models", () => {
  it("GET boş ayar; PUT yalnız geçerli seçimleri yazar ve geri okur", async () => {
    expect(await (await models.GET()).json()).toEqual({});
    const put = await models.PUT(await modelsPut(JSON.stringify({ screenwriter: "claude-haiku-5-5", "yok-rol": "claude-haiku-5-5", "story-architect": "gpt" })));
    expect(await put.json()).toEqual({ screenwriter: "claude-haiku-5-5" });
    const read = await models.GET();
    expect(await read.json()).toEqual({ screenwriter: "claude-haiku-5-5" });
    // Yazımın döndürdüğü sürüm sonraki okumayla aynıdır: form yeniden yüklemeden bir daha yazabilir.
    expect(put.headers.get("x-settings-revision")).toBe(read.headers.get("x-settings-revision"));
  });

  it("form okuduktan sonra değişen seçimin (MCP, başka sekme) üstüne yazmaz", async () => {
    const stale = (await models.GET()).headers.get("x-settings-revision")!;
    // MCP `settings_models_set` sürüm istemez ve eskisi gibi yazar.
    await updateModelSettingsForService(server.store(), { "scene-critic": "claude-haiku-5-5" });
    for (const revision of [stale, ""]) {
      const refused = await models.PUT(await modelsPut(JSON.stringify({ "story-architect": "claude-haiku-5-5" }), revision));
      expect(refused.status).toBe(409);
      expect(await refused.json()).toHaveProperty("error");
    }
    expect(await (await models.GET()).json()).toEqual({ "scene-critic": "claude-haiku-5-5" });
  });

  it("sürüm başlığı olmayan yazım reddedilir ve hiçbir şey yazılmaz", async () => {
    const before = await (await models.GET()).json();
    const refused = await models.PUT(new Request("http://x", { method: "PUT", body: JSON.stringify({ screenwriter: "claude-haiku-5-5" }) }));
    expect(refused.status).toBe(409);
    expect(await (await models.GET()).json()).toEqual(before);
  });
});

describe("GET /api/episodes/[id]", () => {
  it("reads one ledger snapshot so spend and breakdowns cannot disagree during an append", async () => {
    await saveEpisode("e-snapshot");
    const entry = { at: "2026-11-06T00:00:00Z", episodeId: "e-snapshot", stage: "voice", providerId: "fake:tts", capability: "tts" as const, estimateMicros: 1_000_000, cacheHit: false, requestHash: "h" };
    const snapshot = [entry, { ...entry, estimateMicros: 500_000, error: "billed failure" }, { ...entry, capability: "llm" as const, providerId: "claude:x", estimateMicros: 250_000 }, { ...entry, cacheHit: true, estimateMicros: 9_000_000 }, { ...entry, episodeId: "other", estimateMicros: 90_000_000 }];
    let reads = 0;
    const all = vi.spyOn(JsonlLedger.prototype, "all").mockImplementation(async () => ++reads === 1 ? snapshot : [...snapshot, { ...entry, estimateMicros: 2_000_000 }]);
    const res = await episode.GET(new Request("http://x", { headers: TR }), params({ id: "e-snapshot" }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.spentUsd).toBe(1.5);
    expect(body.claudeUsd).toBe(0.25);
    expect(body.actual.byProvider.find((g: { key: string }) => g.key === "fake:tts")).toMatchObject({ micros: 1_500_000, failures: 1, cacheHits: 1 });
    expect(all).toHaveBeenCalledTimes(1);
  });

  const get = async (id: string) => {
    const res = await episode.GET(new Request("http://x", { headers: TR }), params({ id }));
    return { res, body: (await res.json()) as Record<string, any> };
  };

  it("ilerleme sorgusu render SVG kaynaklarını taşımaz; depodaki timeline korunur", async () => {
    const timeline = {
      episodeId: "e-heavy",
      vectorAssets: { map: { svg: "x".repeat(2_400_000) } },
    } as unknown as EpisodeState["timeline"];
    await saveEpisode("e-heavy", { timeline, renderPct: 25 });
    const { res, body } = await get("e-heavy");
    expect(res.status).toBe(200);
    expect(JSON.stringify(body).length).toBeLessThan(100_000);
    expect(body.state).not.toHaveProperty("timeline");
    expect(body.state.renderPct).toBe(25);
    expect((await load("e-heavy")).timeline).toEqual(timeline);
  });

  it("geçersiz kimlik 400, olmayan bölüm 404", async () => {
    const bad = await episode.GET(new Request("http://x"), params({ id: "../x" }));
    expect(bad.status).toBe(400);
    const { res, body } = await get("yok");
    expect(res.status).toBe(404);
    expect(body.error).toBe("Bölüm bulunamadı: yok");
  });

  it("Error olmayan hata metne çevrilir; 'bölüm yok' dışındaki hata 404 değil 500'dür", async () => {
    vi.spyOn(server.repo(), "load").mockRejectedValueOnce("dize hata");
    const { res, body } = await get("e1");
    expect(res.status).toBe(500);
    expect(body.error).toBe("dize hata");
    // Okunamayan defter "bölüm bulunamadı" gibi görünmez.
    await saveEpisode("e-defter");
    vi.spyOn(JsonlLedger.prototype, "all").mockRejectedValueOnce(new SyntaxError("Unexpected end of JSON input"));
    const broken = await get("e-defter");
    expect(broken.res.status).toBe(500);
    expect(broken.body.error).toBe("Unexpected end of JSON input");
    // Çevrilebilir ama "bölüm yok" olmayan hata da 500'dür.
    vi.spyOn(server.repo(), "load").mockRejectedValueOnce(new LocalizedError(msg("api.busy")));
    expect((await get("e-defter")).res.status).toBe(500);
  });

  it("öbür modül katmanının fırlattığı 'bölüm yok' hatası da tanınır: 404, isteğin dilinde", async () => {
    // Next.js sayfaları ve uç noktaları ayrı katmanlarda derler; globalThis'teki depo öbür katmanın sınıfıyla hata fırlatır.
    const foreign = () => Object.assign(new Error("Bölüm bulunamadı: yok"), { text: msg("err.episode.notFound", { id: "yok" }) });
    vi.spyOn(server.repo(), "load").mockRejectedValueOnce(foreign());
    const res = await episode.GET(new Request("http://x", { headers: { "accept-language": "en" } }), params({ id: "yok" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Episode not found: yok" });
    vi.spyOn(server.repo(), "load").mockRejectedValueOnce(foreign());
    const clip = await video.GET(new Request("http://x", { headers: { "accept-language": "en" } }), params({ id: "yok" }));
    expect(clip.status).toBe(404);
    expect(await clip.text()).toBe("Episode not found: yok");
  });

  it("tahminler, defter, harcama, kota ve kütüphane tek yanıtta", async () => {
    registry.providers = [fakeProvider({ id: "fake:tts", quotaValue: { unit: "chars", used: 10, limit: 1000 } })];
    mkdirSync(join(root, ".data"), { recursive: true });
    const line = (o: object) => JSON.stringify({ at: "2026-10-31T10:00:00Z", episodeId: "e-tam", stage: "voice", providerId: "fake:tts", capability: "tts", estimateMicros: 1_500_000, cacheHit: false, requestHash: "h", ...o });
    writeFileSync(
      join(root, ".data", "ledger.jsonl"),
      [line({}), line({ capability: "llm", providerId: "claude:x", estimateMicros: 250_000, stage: undefined }), line({ capability: "llm", cacheHit: true }), line({ episodeId: "baska" })].join("\n") + "\n",
    );
    // Kütüphanede aynı stilde onaylı karakter.
    const libKey = `library/vector/character/${"1".padStart(32, "0")}.svg`;
    await putJson(server.store(), `${libKey}.json`, {
      check: { kind: "character", name: "Fatih", recognizable: 8, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: { name: "Fatih", description: "d", artStyle: "noir", lineStyle: "ink", episodes: [] },
    });
    await saveEpisode(
      "e-tam",
      {
        style: { artStyle: "noir" } as EpisodeState["style"],
        cast: { characters: [{ id: "c1", name: "Fatih" }], locations: [] } as unknown as EpisodeState["cast"],
        script: { scenes: [{ id: "s1", narration: "abcd" }, { id: "s2", narration: "efghij" }] } as unknown as EpisodeState["script"],
        voice: { s1: { key: "k", mimeType: "audio/mpeg", durationMs: 1000 } } as unknown as EpisodeState["voice"],
      },
      { motionMode: "vector", lineStyle: "ink" },
    );
    const { res, body } = await get("e-tam");
    expect(res.status).toBe(200);
    expect(Object.keys(body.estimates)).toEqual(["animated", "mixed", "still", "vector"]);
    expect(body.spentUsd).toBe(1.5);
    expect(body.claudeUsd).toBe(0.25);
    expect(body.actual.byStage.map((g: { key: string }) => g.key).sort()).toEqual(["voice", "—"]);
    expect(body.actual.byProvider.map((g: { key: string }) => g.key).sort()).toEqual(["claude:x", "fake:tts"]);
    // Seslendirilmemiş sahnenin karakterleri: "efghij".
    expect(body.quota).toEqual({ providerId: "fake:tts", quota: { unit: "chars", used: 10, limit: 1000 }, needed: 6 });
    expect(body.library.map((c: { name: string }) => c.name)).toEqual(["Fatih"]);
    expect(body.job).toBeNull();
    expect(body.progress).toBeNull();
    expect(body.status).toEqual({ status: "idle", stage: "style" });
  });

  it("kota: senaryo yoksa tahmini miktar; sabit ses sağlayıcısı; ses bittiyse ya da kota yoksa null", async () => {
    registry.providers = [
      fakeProvider({ id: "fake:tts", quotaValue: { unit: "chars", used: 0, limit: 100 } }),
      fakeProvider({ id: "fake:eski", capabilities: ["tts"], quotaValue: { unit: "chars", used: 5, limit: 50 } }),
    ];
    await saveEpisode("e-q1");
    const q1 = (await get("e-q1")).body;
    expect(q1.quota.providerId).toBe("fake:tts");
    expect(q1.quota.needed).toBe(q1.estimates.animated.rows.find((r: { stage: string }) => r.stage === "voice").quantity);
    expect(q1.library).toEqual([]);

    await saveEpisode("e-q2", { voiceProviderId: "fake:eski" });
    expect((await get("e-q2")).body.quota).toMatchObject({ providerId: "fake:eski", quota: { limit: 50 } });

    await saveEpisode("e-q3", { done: { voice: "t" } });
    expect((await get("e-q3")).body.quota).toBeNull();

    registry.providers = [fakeProvider({ id: "fake:kotasiz" })];
    resetStudio();
    await saveEpisode("e-q4");
    expect((await get("e-q4")).body.quota).toBeNull();

    registry.providers = [];
    resetStudio();
    await saveEpisode("e-q5");
    expect((await get("e-q5")).body.quota).toBeNull();
  });

  it("kütüphane yalnız vektör, stil ve kadro hazır ve konsept onaysızken listelenir", async () => {
    await saveEpisode(
      "e-onayli",
      {
        style: { artStyle: "noir" } as EpisodeState["style"],
        cast: { characters: [], locations: [] } as unknown as EpisodeState["cast"],
        approvals: { concept: "t" },
      },
      { motionMode: "vector", realism: false },
    );
    expect((await get("e-onayli")).body.library).toEqual([]);
    await saveEpisode("e-stilsiz", { cast: { characters: [], locations: [] } as unknown as EpisodeState["cast"] }, { motionMode: "vector" });
    expect((await get("e-stilsiz")).body.library).toEqual([]);
    await saveEpisode("e-kadrosuz", { style: { artStyle: "noir" } as EpisodeState["style"] }, { motionMode: "vector" });
    expect((await get("e-kadrosuz")).body.library).toEqual([]);
  });

  it("durum: dosyada 'sürüyor' ama kilit sahibi ölü ve Stüdyo işi yok → boşta", async () => {
    await saveEpisode("e-olu", runningFor(1000));
    await lockOf("e-olu", DEAD_PID);
    const { body } = await get("e-olu");
    expect(body.status).toEqual({ status: "idle", stage: "style" });
    expect(body.progress).not.toBeNull();
  });

  it("durum: dosyada 'sürüyor' ve kilit canlı → sürüyor", async () => {
    await saveEpisode("e-canli", runningFor(1000));
    await lockOf("e-canli", process.ppid);
    expect((await get("e-canli")).body.status).toEqual({ status: "running", stage: "style" });
  });

  it("durum: Stüdyo işi son kayıttan sonra hatayla bitti → hata", async () => {
    await saveEpisode("e-hata", runningFor(60_000));
    server.startJob("e-hata", "job.script", []);
    lastChild().emit("exit", 1, null);
    const { body } = await get("e-hata");
    expect(body.status.status).toBe("error");
    expect(body.job).toMatchObject({ label: "job.script", status: "error" });
    expect(body.job).not.toHaveProperty("child");
  });

  it("durum: takılmış görünen bölüm, canlı kilit ya da çalışan Stüdyo işiyle 'sürüyor'; ikisi de yoksa takıldı", async () => {
    await saveEpisode("e-takili", runningFor(20 * 60_000));
    expect((await get("e-takili")).body.status).toEqual({ status: "stalled", stage: "style" });

    await lockOf("e-takili", process.ppid);
    expect((await get("e-takili")).body.status.status).toBe("running");

    await saveEpisode("e-is", runningFor(20 * 60_000));
    server.startJob("e-is", "job.script", []);
    const { body } = await get("e-is");
    expect(body.status.status).toBe("running");
    expect(body.job.status).toBe("running");
    expect(lastChild().kill).not.toHaveBeenCalled();
  });

  it("pipeline bitmiş ama süreci kapanmamış Stüdyo işi temizlenir", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-10-31T10:00:00Z"));
      server.startJob("e-zombi", "job.produce", []);
      const child = lastChild();
      vi.setSystemTime(new Date("2026-10-31T10:10:00Z"));
      await saveEpisode("e-zombi", { done: { style: "t" }, heartbeatAt: "2026-10-31T10:02:00Z" });
      const { body } = await get("e-zombi");
      expect(child.kill).toHaveBeenCalledTimes(1);
      expect(body.job.status).toBe("error");
      expect(body.status.status).not.toBe("running");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("DELETE /api/episodes/[id]", () => {
  const del = async (id: string) => {
    const res = await episode.DELETE(new Request("http://x", { method: "DELETE", headers: { ...TR, "content-type": "application/json" }, body: "{}" }), params({ id }));
    return { res, body: (await res.json()) as Record<string, any> };
  };
  const bytes = new TextEncoder().encode("x");
  const ids = async () => new Set((await server.repo().list()).map((e) => e.id));

  it("geçersiz kimlik 400, olmayan bölüm 404", async () => {
    expect((await del("../x")).res.status).toBe(400);
    const { res, body } = await del("yok");
    expect(res.status).toBe(404);
    expect(body.error).toBe("Bölüm bulunamadı: yok");
  });

  it("bölüm yoksa 404 döner ve bağlı work temizliği hatasını yutar; başka okuma hatası 500 olur ve işe dokunmaz", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Missing video episode");
    await projects.createWork(project.id, "video", { episodeId: "missing-video-episode", preset: "youtube", characterIds: [] });
    vi.spyOn(ProjectRepo.prototype, "list").mockRejectedValueOnce(new Error("project list failed"));
    expect((await del("missing-video-episode")).res.status).toBe(404);

    const keep = await projects.createWork(project.id, "video", { episodeId: "unreadable-episode", preset: "youtube", characterIds: [] });
    vi.spyOn(server.repo(), "load").mockRejectedValueOnce(new Error("episode read failed"));
    expect((await del("unreadable-episode")).res.status).toBe(500);
    expect(await projects.getWork(project.id, keep.id)).not.toBeNull();
  });

  it("bitmiş ya da yarım bölüm silinir: render klasörü, durum, kareler, efekt ve müzik; kütüphane ve öteki bölüm kalır", async () => {
    await saveEpisode("e-sil", { done: { style: "t" }, render: { path: "v.mp4" } as EpisodeState["render"] });
    await saveEpisode("e-sil-2");
    const dir = server.workDirOf("e-sil");
    mkdirSync(join(dir, ".render-cache"), { recursive: true });
    writeFileSync(join(dir, "e-sil.mp4"), "v");
    writeFileSync(join(dir, ".render-cache", "p1.mp4"), "v");
    for (const key of ["assets/stills/e-sil/s1.jpg", "assets/sfx/e-sil/a.wav", "assets/music/e-sil/b.wav", "library/vector/prop/kalem.svg"]) await server.store().put(key, bytes, "application/octet-stream");
    // Bitmiş Stüdyo işi listeden de düşer.
    server.startJob("e-sil", "job.render", []);
    lastChild().emit("exit", 0, null);
    const { res, body } = await del("e-sil");
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(existsSync(dir)).toBe(false);
    expect(server.getJob("e-sil")).toBeUndefined();
    expect(await ids()).not.toContain("e-sil");
    expect(await ids()).toContain("e-sil-2");
    expect((await server.store().list("assets/")).filter((k) => k.includes("e-sil"))).toEqual([]);
    expect(await server.store().get("library/vector/prop/kalem.svg")).not.toBeNull();
    // Render klasörü hiç oluşmamış (senaryoda kalmış) bölüm de silinir.
    expect((await del("e-sil-2")).res.status).toBe(200);
    expect(await ids()).not.toContain("e-sil-2");
  });

  it("silinen episode'a bağlı video work'ü kaldırır; yalnız boş, otomatik projeyi siler", async () => {
    const projects = new ProjectRepo(server.store());
    const episodeId = "e-video-work-delete";
    await saveEpisode(episodeId);
    const automatic = await projects.create("Auto video project");
    const automaticWork = await projects.createWork(automatic.id, "video", { episodeId, preset: "youtube", characterIds: [], projectCreatedForEpisode: true });
    const shared = await projects.create("Shared project");
    const sharedWork = await projects.createWork(shared.id, "video", { episodeId, preset: "tiktok", characterIds: [], projectCreatedForEpisode: true });
    const otherWork = await projects.createWork(shared.id, "photo", { prompt: "keep me" });
    const manualProject = await projects.create("Manually grouped video");
    const manualWork = await projects.createWork(manualProject.id, "video", { episodeId, preset: "youtube", characterIds: [] });
    const { res } = await del(episodeId);
    expect(res.status).toBe(200);
    expect(await projects.getWork(automatic.id, automaticWork.id)).toBeNull();
    expect(await projects.get(automatic.id)).toBeNull();
    expect(await projects.getWork(shared.id, sharedWork.id)).toBeNull();
    expect(await projects.getWork(shared.id, otherWork.id)).not.toBeNull();
    expect(await projects.get(shared.id)).not.toBeNull();
    expect(await projects.getWork(manualProject.id, manualWork.id)).toBeNull();
    expect(await projects.get(manualProject.id)).not.toBeNull();
  });

  it("iş sürerken silinmez (Stüdyo işi ya da CLI kilidi)", async () => {
    await saveEpisode("e-is");
    server.startJob("e-is", "job.script", []);
    const { res, body } = await del("e-is");
    expect(res.status).toBe(409);
    expect(body.error).toBe("Önce çalışan iş bitmeli");
    expect(lastChild().kill).not.toHaveBeenCalled();
    await saveEpisode("e-cli");
    await lockOf("e-cli", process.pid);
    expect((await del("e-cli")).res.status).toBe(409);
    expect([...(await ids())].filter((id) => id === "e-cli" || id === "e-is").sort()).toEqual(["e-cli", "e-is"]);
  });

  it("silme hatası 500 ile bildirilir, bölüm listede kalır", async () => {
    await saveEpisode("e-kilitli");
    vi.spyOn(server.store(), "delete").mockRejectedValueOnce(new Error("disk meşgul"));
    const { res, body } = await del("e-kilitli");
    expect(res.status).toBe(500);
    expect(body.error).toBe("disk meşgul");
    expect(await ids()).toContain("e-kilitli");
  });
});

describe("GET saved episode renders", () => {
  const id = "old-render";
  const dir = join(root, ".data", "episodes", id, "renders");
  const output = join(dir, "export", "movie.mp4");
  const outside = join(root, "outside.mp4");
  const entries = [
    { exportId: "main", kind: "main", path: output, at: "one" },
    { exportId: "short", kind: "short", path: output, at: "two" },
    { exportId: "outside", kind: "main", path: outside, at: "three" },
    { exportId: "missing", kind: "main", path: join(dir, "missing.mp4"), at: "four" },
    { exportId: "link", kind: "main", path: join(dir, "escape.mp4"), at: "five" },
    { exportId: "dir", kind: "main", path: join(dir, "export"), at: "six" },
  ];
  const get = (renderId: string, headers: Record<string, string> = {}, episodeId = id, query = "") =>
    oldRender.GET(new Request(`http://localhost/render${query}`, { headers }), params({ id: episodeId, renderId }));
  beforeEach(async () => {
    await saveEpisode(id);
    mkdirSync(join(dir, "export"), { recursive: true });
    writeFileSync(output, "0123456789");
    writeFileSync(outside, "secret");
    symlinkSync(outside, join(dir, "escape.mp4"));
    await putJson(server.store(), `episodes/${id}/versions/index.json`, { schema: 1, next: 1, versions: [], renders: entries });
  });
  afterEach(() => { rmSync(join(root, ".data", "episodes", id), { recursive: true, force: true }); rmSync(outside, { force: true }); });

  it("streams only a listed render, supports range and download, and hides paths in the list", async () => {
    const list = await (await versionsRoute.GET(new Request("http://localhost"), params({ id }))).json();
    expect(list.renders.find((r: { id: string }) => r.id === "main")).toMatchObject({ id: "main", kind: "main" });
    expect(list.renders[0]).not.toHaveProperty("path");
    const all = await get("main");
    expect(all.status).toBe(200); expect(await all.text()).toBe("0123456789");
    const download = await get("main", {}, id, "?download");
    expect(download.headers.get("content-disposition")).toBe('attachment; filename="old-render.mp4"');
    await download.body!.cancel();
    const part = await get("short", { range: "bytes=2-5" }, id, "?download");
    expect(part.status).toBe(206); expect(part.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(part.headers.get("content-disposition")).toBe('attachment; filename="old-render.short.mp4"');
    expect(await part.text()).toBe("2345");
    expect(await (await get("main", { range: "bytes=-3" })).text()).toBe("789");
    expect(await (await get("main", { range: "bytes=7-" })).text()).toBe("789");
    expect(await (await get("main", { range: "items=1-2" })).text()).toBe("0123456789");
    expect((await get("main", { range: "bytes=20-" })).status).toBe(416);
    expect((await get("main", { range: "bytes=7-2" })).status).toBe(416);
    expect((await get("main", { range: "bytes=-" })).status).toBe(416);
  });

  it("refuses unlisted paths, other episodes, missing files, directories and symlink escapes", async () => {
    for (const value of [outside, "unknown", "outside", "missing", "link", "dir"]) expect((await get(value)).status).toBe(404);
    expect((await get("main", {}, "../escape")).status).toBe(400);
    await saveEpisode("other-render");
    expect((await get("main", {}, "other-render")).status).toBe(404);
    expect((await get("main", {}, "not-found")).status).toBe(404);
    vi.spyOn(server.repo(), "load").mockRejectedValueOnce(new Error("disk"));
    expect((await get("main")).status).toBe(500);
    failStat.once = true;
    expect((await get("main")).status).toBe(404);
  });

  it("refuses ambiguous IDs and a render directory replaced by a symlink", async () => {
    await putJson(server.store(), `episodes/${id}/versions/index.json`, { schema: 1, next: 1, versions: [], renders: [entries[0], entries[0]] });
    expect((await get("main")).status).toBe(404);
    await putJson(server.store(), `episodes/${id}/versions/index.json`, { schema: 1, next: 1, versions: [], renders: [entries[0]] });
    rmSync(dir, { recursive: true });
    mkdirSync(join(root, "elsewhere", "export"), { recursive: true });
    writeFileSync(join(root, "elsewhere", "export", "movie.mp4"), "secret");
    symlinkSync(join(root, "elsewhere"), dir);
    expect((await get("main")).status).toBe(404);
    rmSync(join(root, "elsewhere"), { recursive: true, force: true });
  });

  it("serves pre-versioning MP4 and Short without a renders folder, but refuses cache and escaping links", async () => {
    const episodeDir = join(root, ".data", "episodes", id);
    const main = join(episodeDir, `${id}.mp4`), short = join(episodeDir, `${id}.short.mp4`);
    rmSync(dir, { recursive: true });
    writeFileSync(main, "legacy-main");
    writeFileSync(short, "legacy-short");
    mkdirSync(join(episodeDir, ".render-cache"));
    writeFileSync(join(episodeDir, ".render-cache", "cache.mp4"), "cache");
    symlinkSync(outside, join(episodeDir, "outside.mp4"));
    const state = await saveEpisode(id, {
      done: { timeline: "t", render: "t" }, timeline: {} as never,
      render: { path: main, at: "old" }, short: { path: short, at: "old", title: "Short", scenes: [], sec: 1 },
    });
    await server.repo().save({ ...state, done: {} });
    const key = `episodes/${id}/versions/index.json`;
    const index = (await getJson<{ schema: number; next: number; versions: unknown[]; renders: { kind: string; path: string; at: string; exportId?: string }[] }>(server.store(), key))!;
    index.renders.push({ kind: "main", path: join(episodeDir, ".render-cache", "cache.mp4"), at: "t", exportId: "cache" });
    index.renders.push({ kind: "main", path: join(episodeDir, "outside.mp4"), at: "t", exportId: "legacy-link" });
    await putJson(server.store(), key, index);
    const list = await (await versionsRoute.GET(new Request("http://localhost"), params({ id }))).json();
    const mainId = list.renders.find((entry: { kind: string; exportId?: string }) => entry.kind === "main" && !entry.exportId).id;
    const shortId = list.renders.find((entry: { kind: string }) => entry.kind === "short").id;
    expect(await (await get(mainId)).text()).toBe("legacy-main");
    const part = await get(shortId, { range: "bytes=0-5" }, id, "?download");
    expect(part.status).toBe(206); expect(await part.text()).toBe("legacy");
    expect(part.headers.get("content-disposition")).toBe(`attachment; filename="${id}.short.mp4"`);
    expect((await get("cache")).status).toBe(404);
    expect((await get("legacy-link")).status).toBe(404);
  });

  it("refuses links between the render folder and the episode root", async () => {
    const episodeDir = join(root, ".data", "episodes", id);
    const legacy = join(episodeDir, "root.mp4");
    writeFileSync(legacy, "legacy");
    symlinkSync(legacy, join(dir, "to-root.mp4"));
    symlinkSync(output, join(episodeDir, "to-render.mp4"));
    await putJson(server.store(), `episodes/${id}/versions/index.json`, { schema: 1, next: 1, versions: [], renders: [
      { exportId: "to-root", kind: "main", path: join(dir, "to-root.mp4"), at: "t" },
      { exportId: "to-render", kind: "main", path: join(episodeDir, "to-render.mp4"), at: "t" },
    ] });
    expect((await get("to-root")).status).toBe(404);
    expect((await get("to-render")).status).toBe(404);
  });

  it("only accepts root files whose recorded and real names are MP4s", async () => {
    const episodeDir = join(root, ".data", "episodes", id);
    const text = join(episodeDir, "private.txt"), alias = join(episodeDir, "alias.mp4");
    writeFileSync(text, "private");
    symlinkSync(text, alias);
    await putJson(server.store(), `episodes/${id}/versions/index.json`, { schema: 1, next: 1, versions: [], renders: [
      { exportId: "text", kind: "main", path: text, at: "t" },
      { exportId: "alias", kind: "main", path: alias, at: "t" },
    ] });
    expect((await get("text")).status).toBe(404);
    expect((await get("alias")).status).toBe(404);
  });
});

describe("GET /api/episodes/[id]/video", () => {
  it("binds Short reads independently and rejects changed measured files", async () => {
    const path = join(root, "d-bound.mp4"); writeFileSync(path, new Uint8Array([1, 2, 3]));
    const file = await (await import("node:fs/promises")).stat(path);
    const state = await saveEpisode("d-bound", { render: { path, at: "t", exportId: "main" }, short: { path, at: "t", exportId: "short", title: "Short", sec: 1, scenes: [], audit: { status: "complete", at: "t", findings: [], findingsCount: 0, checks: [], source: { bytes: file.size, modifiedAt: file.mtime.toISOString() } } } });
    const request = () => video.GET(new Request("http://local/video?short&export=short"), params({ id: state.id }));
    const current = await request(); expect(current.status).toBe(200); expect(current.headers.get("x-ys-export-id")).toBe("short"); await current.arrayBuffer();
    state.short!.audit!.source!.modifiedAt = "other"; await server.repo().save(state); expect((await request()).status).toBe(409);
    state.short!.audit!.source!.bytes = 999; await server.repo().save(state); expect((await request()).status).toBe(409);
    expect((await video.GET(new Request("http://local/video?short&export=main"), params({ id: state.id }))).status).toBe(409);
  });
  it("rejects a superseded export request instead of streaming another version", async () => {
    const path = join(root, "bound-video.mp4"); writeFileSync(path, new Uint8Array([1, 2, 3]));
    await saveEpisode("bound-video", { render: { path, at: "new", exportId: "new-export" } });
    const old = await video.GET(new Request("http://localhost/video?export=old-export"), params({ id: "bound-video" }));
    expect(old.status).toBe(409);
    const current = await video.GET(new Request("http://localhost/video?export=new-export"), params({ id: "bound-video" }));
    expect(current.status).toBe(200); expect(current.headers.get("x-ys-export-id")).toBe("new-export");
    expect(new Uint8Array(await current.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });
  const SIZE = 1000;
  const bytes = Uint8Array.from({ length: SIZE }, (_, i) => i % 256);
  const get = (id: string, headers: Record<string, string> = TR, query = "") =>
    video.GET(new Request(`http://localhost/api/episodes/${id}/video${query}`, { headers }), params({ id }));

  beforeEach(async () => {
    const path = join(root, "video.mp4");
    writeFileSync(path, bytes);
    await saveEpisode("v-var", { render: { path } as EpisodeState["render"] });
    await saveEpisode("v-yok");
    await saveEpisode("v-dosyasiz", { render: { path: join(root, "silinmis.mp4") } as EpisodeState["render"] });
  });

  it("geçersiz kimlik 400; render yoksa ya da dosya silinmişse 404", async () => {
    expect((await get("Büyük")).status).toBe(400);
    // Olmayan bölüm 404; okunamayan durum dosyası 500.
    const missing = await get("v-hic-yok");
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe("Bölüm bulunamadı: v-hic-yok");
    vi.spyOn(server.repo(), "load").mockRejectedValueOnce(new Error("disk okunamadı"));
    const unreadable = await get("v-var");
    expect(unreadable.status).toBe(500);
    expect(await unreadable.text()).toBe("disk okunamadı");
    expect(await (await get("v-yok")).text()).toBe("Video yok");
    const gone = await get("v-dosyasiz");
    expect(gone.status).toBe(404);
    expect(await gone.text()).toBe("Video dosyası yok");
  });

  it("aralıksız istek tüm dosyayı verir; ?download ek olarak indirtir", async () => {
    const res = await get("v-var", { range: "items=0-1" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-length")).toBe(String(SIZE));
    expect(res.headers.get("accept-ranges")).toBe("bytes");
    expect(res.headers.get("content-disposition")).toBeNull();
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    const dl = await get("v-var", {}, "?download");
    expect(dl.headers.get("content-disposition")).toBe('attachment; filename="v-var.mp4"');
    await dl.arrayBuffer();
  });

  it("?srt videonun yanındaki altyazı dosyasını indirtir; yoksa 404", async () => {
    expect((await get("v-var", TR, "?srt")).status).toBe(404);
    expect(await (await get("v-var", TR, "?srt")).text()).toBe("Altyazı dosyası yok (bölümü yeniden render et)");
    writeFileSync(join(root, "video.srt"), "1\n00:00:00,000 --> 00:00:01,000\nMerhaba\n");
    const res = await get("v-var", TR, "?srt");
    expect(res.headers.get("content-type")).toBe("application/x-subrip; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="v-var.srt"');
    expect(await res.text()).toContain("Merhaba");
  });

  it("?package paylaşım metnini indirtir; dosya yoksa kayıttaki paketten yazar, paket de yoksa 404", async () => {
    const none = await get("v-var", TR, "?package");
    expect(none.status).toBe(404);
    expect(await none.text()).toBe("Paylaşım metni yok");
    const pkg = { title: "Başlık", thumbnailText: "x", description: "Açıklama", tags: ["a", "b"], at: "t" };
    await saveEpisode("v-paket", { render: { path: join(root, "video.mp4"), at: "t" }, package: pkg });
    const res = await get("v-paket", TR, "?package");
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="v-paket.youtube.txt"');
    expect(await res.text()).toBe("Başlık\n\nAçıklama\n\na, b");
    writeFileSync(join(root, "v-paket.youtube.txt"), "dosyadaki metin");
    expect(await (await get("v-paket", TR, "?package")).text()).toBe("dosyadaki metin");
  });

  it("?thumb küçük resmi gösterir, &download ile indirtir; küçük resim yoksa ya da dosya silinmişse 404", async () => {
    expect(await (await get("v-var", TR, "?thumb")).text()).toBe("Küçük resim yok (bölümü yeniden render et)");
    const jpg = join(root, "video.jpg");
    await saveEpisode("v-kucuk", { render: { path: join(root, "video.mp4"), at: "t", thumbnail: jpg } });
    expect((await get("v-kucuk", TR, "?thumb")).status).toBe(404);
    writeFileSync(jpg, "jpeg");
    const res = await get("v-kucuk", TR, "?thumb");
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("content-disposition")).toBeNull();
    expect(await res.text()).toBe("jpeg");
    const dl = await get("v-kucuk", TR, "?thumb&download");
    expect(dl.headers.get("content-disposition")).toBe('attachment; filename="v-kucuk.jpg"');
  });

  it("?short dikey Short'u oynatır, &download ile indirtir; Short yoksa 404", async () => {
    expect(await (await get("v-var", TR, "?short")).text()).toBe("Short yok (yatay bölümde short aşamasıyla üretilir)");
    const mp4 = join(root, "video.short.mp4");
    writeFileSync(mp4, bytes.slice(0, 10));
    await saveEpisode("v-short", { render: { path: join(root, "video.mp4"), at: "t" }, short: { path: mp4, title: "Kısa", scenes: ["s1"], sec: 30, at: "t" } });
    const res = await get("v-short", TR, "?short");
    expect(res.headers.get("content-length")).toBe("10");
    expect(res.headers.get("content-disposition")).toBeNull();
    await res.arrayBuffer();
    const dl = await get("v-short", TR, "?short&download");
    expect(dl.headers.get("content-disposition")).toBe('attachment; filename="v-short.short.mp4"');
    await dl.arrayBuffer();
  });

  it("Range: baştan, açık uçlu, sondan ve boyutu aşan son", async () => {
    const cases: [string, number, number][] = [
      ["bytes=0-99", 0, 99],
      ["bytes=900-", 900, 999],
      ["bytes=-100", 900, 999],
      ["bytes=-5000", 0, 999],
      ["bytes=990-5000", 990, 999],
      ["bytes=-", 0, 999],
    ];
    for (const [range, start, end] of cases) {
      const res = await get("v-var", { range });
      expect(res.status, range).toBe(206);
      expect(res.headers.get("content-range")).toBe(`bytes ${start}-${end}/${SIZE}`);
      expect(res.headers.get("content-length")).toBe(String(end - start + 1));
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes.slice(start, end + 1));
    }
  });

  it("istemci akışı yarıda keserse (ileri sarma) dosya kapanır, sonra yazılmaya çalışılmaz", async () => {
    const big = join(root, "buyuk.mp4");
    writeFileSync(big, new Uint8Array(1 << 20));
    await saveEpisode("v-buyuk", { render: { path: big } as EpisodeState["render"] });
    const reader = (await get("v-buyuk")).body!.getReader();
    expect((await reader.read()).done).toBe(false);
    await reader.cancel();
    // Kapanan dosya silinebilir (Windows açık dosyayı silmez) ve süreçte yakalanmamış hata kalmaz.
    await new Promise((r) => setTimeout(r, 50));
    rmSync(big);
  });

  it("boyut dışı ya da ters aralık 416", async () => {
    for (const range of ["bytes=1000-", "bytes=500-100"]) {
      const res = await get("v-var", { range });
      expect(res.status, range).toBe(416);
      expect(res.headers.get("content-range")).toBe(`bytes */${SIZE}`);
    }
  });
});

describe("POST /api/episodes/[id]/action", () => {
  const ok = async (id: string, body: unknown) => {
    const res = await act(id, body);
    expect(await res.json(), JSON.stringify(body)).toEqual({ ok: true });
    expect(res.status).toBe(200);
  };
  const fail = async (id: string, body: unknown, error: string | RegExp) => {
    const res = await act(id, body);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(error);
  };
  const script = { scenes: [{ id: "s1", narration: "eski" }, { id: "s2", narration: "iki" }] } as unknown as EpisodeState["script"];

  it("geçersiz bölüm kimliği ve bilinmeyen eylem", async () => {
    await fail("../x", { type: "resume" }, "Geçersiz bölüm");
    await saveEpisode("a1");
    await fail("a1", { type: "uç" }, "Bilinmeyen eylem: uç");
    await fail("yok", { type: "resume" }, "Bölüm bulunamadı");
  });

  it("hata isteğin dilinde: çerez tarayıcı dilinden önce gelir, geçersiz çerezde tarayıcı dili", async () => {
    const en = async (id: string, body: unknown, headers: Record<string, string>) =>
      ((await (await action.POST(post(body, headers), params({ id }))).json()) as { error: string }).error;
    expect(await en("../x", { type: "resume" }, { cookie: "a=1; ys-lang=en", "accept-language": "tr" })).toBe("Invalid episode");
    expect(await en("../x", { type: "resume" }, { cookie: "ys-lang=xx", "accept-language": "tr" })).toBe("Geçersiz bölüm");
    expect(await en("../x", { type: "resume" }, {})).toBe("Invalid episode");
    await saveEpisode("a-en");
    expect(await en("a-en", { type: "uç" }, { cookie: "ys-lang=en" })).toBe("Unknown action: uç");
    expect(await en("a-en", { type: "set-motion", motionMode: "x" }, { cookie: "ys-lang=en" })).toBe("Invalid motion mode");
    const created = await episodes.POST(post({}, { cookie: "ys-lang=en" }));
    expect(await created.json()).toEqual({ error: "A topic is required" });
    const asset = await assets.GET(new Request("http://x", { headers: { cookie: "ys-lang=en" } }), params({ key: ["x"] }));
    expect(await asset.text()).toBe("Forbidden");
  });

  it("yeni sesle kopya: senaryo ve kadro taşınır, eski video durur, yeni bölüm üretime girer", async () => {
    await saveEpisode("a-ses", { done: { style: "t", story: "t", script: "t", cast: "t", concept: "t", voice: "t", render: "t" }, script, render: { path: "v.mp4", at: "t" } as EpisodeState["render"], voice: {} });
    const source = { id: "k1", title: "Kaynak", url: "https://example.org/a", publisher: "", date: "", excerpt: "", locator: "", recordedAt: "2026-01-01T00:00:00.000Z", origin: "editor" };
    await putJson(server.store(), researchKey("a-ses"), { version: 1, revision: 1, updatedAt: "2026-01-01T00:00:00.000Z", sources: [source], claims: [] });
    const res = await act("a-ses", { type: "copy-voice", voiceId: "Kore" });
    expect(res.status).toBe(200);
    const [id] = ((await res.json()) as { ids: string[] }).ids;
    const copy = await server.repo().load(id!);
    expect(copy.input.voiceId).toBe("Kore");
    expect(copy.script).toEqual(script);
    // Araştırma defteri de kopyalanır: kaynaklar ve iddia kararları kaybolmaz.
    expect((await loadResearch(server.store(), id!)).sources).toHaveLength(1);
    expect(copy.render).toBeUndefined();
    expect(copy.voice).toBeUndefined();
    expect(Object.keys(copy.done)).toEqual(["style", "story", "script", "cast", "concept"]);
    expect(Object.keys(copy.approvals!)).toEqual(["script", "concept"]);
    expect(lastChild().args.slice(2)).toEqual(["episode", "run", id]);
    expect((await server.repo().load("a-ses")).render).toBeDefined();
    await fail("a-ses", { type: "copy-voice" }, "Yeni sesle kopya");
  });

  it("iş sürerken iptal dışında hiçbir eylem yapılmaz; iptal süreci öldürür", async () => {
    await saveEpisode("a2");
    await ok("a2", { type: "resume" });
    expect(lastChild().args.slice(2)).toEqual(["episode", "run", "a2"]);
    await fail("a2", { type: "set-realism", enabled: false }, "Önce çalışan iş bitmeli");
    expect((await load("a2")).input.realism).toBeUndefined();
    await ok("a2", { type: "cancel" });
    expect(lastChild().kill).toHaveBeenCalled();
    expect(server.getJob("a2")?.log).toContain("İptal edildi.");
    // CLI'dan başlayan iş (canlı kilit) de engeller.
    await saveEpisode("a3");
    await lockOf("a3", process.ppid);
    await fail("a3", { type: "resume" }, "Önce çalışan iş bitmeli");
  });

  it("iş başlatan eylemler doğru CLI komutunu çalıştırır", async () => {
    const jobs: [object, string, string[], Partial<EpisodeState>?][] = [
      [{ type: "generate-script" }, "job.script", ["--until", "script"]],
      [{ type: "regenerate-concept" }, "job.regenerate", ["--only", "concept"]],
      [{ type: "approve-script" }, "job.concept", ["--until", "concept"], { script, done: { style: "t", story: "t", script: "t" } }],
      [{ type: "approve-concept" }, "job.produce", [], { script, concept: { candidates: {}, selected: {} } }],
      [{ type: "redraw", shotIds: ["sh1", "yok"] }, "job.redraw", [], { shots: [{ id: "sh1" }] as unknown as EpisodeState["shots"], keyframes: { sh1: { key: "k", mimeType: "image/png" } }, done: { keyframes: "t", render: "t" } }],
      [{ type: "replan", shotIds: ["sh1"], note: "Harita 1453 olsun" }, "job.replan", [], { input: { motionMode: "vector" } as EpisodeState["input"], shots: [{ id: "sh1", sceneId: "s1" }] as unknown as EpisodeState["shots"], done: { keyframes: "t", render: "t" } }],
      // Footage bölümünde konsept yok: onay işi önizleme kapısına kadar sürdürür.
      [{ type: "approve-script" }, "job.produce", [], { script, done: { style: "t", story: "t", script: "t" }, input: { ...INPUT, footage: { sources: [], narration: true, transcribe: true, texts: [] } } }],
    ];
    for (const [i, [body, label, extra, over]] of jobs.entries()) {
      const id = `job-${i}`;
      await saveEpisode(id, over);
      await ok(id, body);
      expect(server.getJob(id)?.label).toBe(label);
      expect(lastChild().args.slice(2)).toEqual(["episode", "run", id, ...extra]);
    }
    expect((await load("job-2")).approvals?.script).toBeDefined();
    expect((await load("job-3")).approvals?.concept).toBeDefined();
    expect((await load("job-6")).approvals?.script).toBeDefined();
    // Bozuk gövde: çekim listesi ve not metin değilse boş sayılır.
    await saveEpisode("job-bad", { shots: [{ id: "sh1", sceneId: "s1" }] as unknown as EpisodeState["shots"] }, { motionMode: "vector" });
    await fail("job-bad", { type: "replan", shotIds: "sh1", note: 5 }, "çekim yok");
    await saveEpisode("job-prev-ok", { waitingFor: "preview" });
    await ok("job-prev-ok", { type: "approve-preview" });
    expect(server.getJob("job-prev-ok")?.label).toBe("job.render");
    expect(lastChild().args.slice(2)).toEqual(["episode", "run", "job-prev-ok"]);
    expect((await load("job-prev-ok")).approvals?.preview).toBeDefined();
    const replanned = await load("job-5");
    expect(replanned.replans).toEqual({ s1: { note: "Harita 1453 olsun", shots: ["sh1"], findings: [], at: expect.any(String) } });
    expect(replanned.done.render).toBeUndefined();
    const redrawn = await load("job-4");
    expect(redrawn.redraws).toEqual({ sh1: 1 });
    expect(redrawn.keyframes).toEqual({});
    expect(redrawn.done.render).toBeUndefined();

    await saveEpisode("job-prev");
    await ok("job-prev", { type: "preview" });
    expect(lastChild().args.slice(2)).toEqual(["episode", "preview", "job-prev"]);
    expect(server.getJob("job-prev")?.label).toBe("job.preview");
  });

  it("footage kurgusu elle düzenlenir; onaydan sonra düzenlenmez", async () => {
    const sources = [{ id: "f1", key: "k/f1.mp4", name: "a.mp4", ext: "mp4", kind: "video", durationMs: 20000, width: 1920, height: 1080, audio: true }];
    const plan = { title: "T", beats: [{ id: "b1", narration: "", mood: "day", segments: [{ source: "f1", fromMs: 0, toMs: 3000, focusX: 0.5, fit: "cover", audio: "mute", why: "" }] }], overlays: [] };
    const footage = { sources, narration: true, transcribe: true, texts: [] } as unknown as NonNullable<EpisodeInput["footage"]>;
    await saveEpisode("foot-edit", { footagePlan: plan, script: { scenes: [] } } as unknown as Partial<EpisodeState>, { footage });
    await ok("foot-edit", { type: "edit-footage", plan: { ...plan, beats: [{ ...plan.beats[0], mood: "night" }] } });
    expect((await load("foot-edit")).footagePlan!.beats[0]!.mood).toBe("night");
    await fail("foot-edit", { type: "edit-footage", plan: { beats: [] } }, "Geçersiz kurgu");
    await saveEpisode("foot-ok", { footagePlan: plan, approvals: { script: "t" } } as unknown as Partial<EpisodeState>, { footage });
    await fail("foot-ok", { type: "edit-footage", plan }, "Senaryo onaylandı");
  });

  it("senaryo düzenleme, onay geri alma, aday seçimi", async () => {
    await saveEpisode("a4", {
      script,
      approvals: { script: "t" },
      done: { script: "t", cast: "t" },
      cast: { characters: [{ id: "c1", name: "A" }], locations: [] } as unknown as EpisodeState["cast"],
      concept: { candidates: { c1: [{ key: "k0", mimeType: "image/png" }, { key: "k1", mimeType: "image/png" }] }, selected: {} },
    });
    await fail("a4", { type: "edit-narration", sceneId: "s1", narration: "yeni" }, "Senaryo onaylandı");
    await ok("a4", { type: "revoke-script" });
    const revoked = await load("a4");
    expect(revoked.approvals?.script).toBeUndefined();
    expect(revoked.done.cast).toBeUndefined();
    await ok("a4", { type: "edit-narration", sceneId: "s1", narration: "  yeni metin " });
    expect((await load("a4")).script!.scenes[0]!.narration).toBe("yeni metin");
    await ok("a4", { type: "select", entityId: "c1", index: 1 });
    expect((await load("a4")).concept!.selected.c1?.key).toBe("k1");
    await fail("a4", { type: "select", entityId: "c1", index: 9 }, "Aday yok");
  });

  it("hareket modu, ses, seri ve gerçeklik ayarları", async () => {
    await saveEpisode("a5", { voice: { s1: {} } as unknown as EpisodeState["voice"], voiceProviderId: "p" });
    await fail("a5", { type: "set-motion", motionMode: "uçan" }, "Geçersiz hareket modu");
    await ok("a5", { type: "set-motion", motionMode: "mixed", aiClipRatio: 0.5 });
    expect((await load("a5")).input).toMatchObject({ motionMode: "mixed", aiClipRatio: 0.5 });
    await ok("a5", { type: "change-voice", voiceId: "v2" });
    const voiced = await load("a5");
    expect(voiced.input.voiceId).toBe("v2");
    expect(voiced.voice).toBeUndefined();
    await ok("a5", { type: "set-series", series: "  Yeni  Seri " });
    expect((await load("a5")).input.series).toBe("Yeni Seri");
    await ok("a5", { type: "set-series", series: 42 });
    expect((await load("a5")).input.series).toBeUndefined();
    await ok("a5", { type: "set-realism", enabled: false });
    expect((await load("a5")).input.realism).toBe(false);
    // Yazı tipi: yüz istemeyen değişiklik (kalın altyazı) ağ sormaz; aynısı yeniden gelirse kayıt değişmez.
    await fail("a5", { type: "set-fonts", fontChoice: { heading: "yok-boyle-yuz" } }, "Katalogda böyle bir yazı tipi yok");
    await ok("a5", { type: "set-fonts", fontChoice: { captionLook: "bold" } });
    expect((await load("a5"))).toMatchObject({ input: { fontChoice: { captionLook: "bold" } }, fonts: { captionLook: "bold" } });
    const stamped = (await load("a5")).fonts;
    await ok("a5", { type: "set-fonts", fontChoice: { captionLook: "bold" } });
    expect((await load("a5")).fonts).toEqual(stamped);
    await ok("a5", { type: "set-captions", enabled: false });
    expect((await load("a5")).input.captions).toBe(false);
    await ok("a5", { type: "set-captions", enabled: "evet" });
    expect((await load("a5")).input.captions).toBe(false);
    await ok("a5", { type: "set-captions", enabled: true });
    expect((await load("a5")).input.captions).toBe(true);
    await ok("a5", { type: "set-sfx", enabled: false });
    expect((await load("a5")).input.sfx).toBe(false);
    await ok("a5", { type: "set-sfx", enabled: true });
    expect((await load("a5")).input.sfx).toBe(true);
    await ok("a5", { type: "set-music", enabled: false });
    expect((await load("a5")).input.music).toBe(false);
    await ok("a5", { type: "set-music", enabled: "evet" });
    expect((await load("a5")).input.music).toBe(false);
    await ok("a5", { type: "set-short", enabled: false });
    expect((await load("a5")).input.short).toBe(false);
    // 3D sahne yalnız vektör bölümde açılır.
    await ok("a5", { type: "set-world", enabled: true });
    expect((await load("a5")).input.world).toBeUndefined();
    await ok("a5", { type: "set-motion", motionMode: "vector" });
    await ok("a5", { type: "set-world", enabled: true });
    expect((await load("a5")).input.world).toBe(true);
    await ok("a5", { type: "set-world", enabled: "evet" });
    expect((await load("a5")).input.world).toBeUndefined();
  });

  it("kalite kapısında insan kararı: kabul ve ret durum dosyasına ve varlık kaydına yazılır", async () => {
    const check = { kind: "prop", name: "kılıç", recognizable: 3, passed: false, defects: ["kötü"], attempts: 3, sources: [], refs: [] };
    await putJson(server.store(), "library/vector/prop/a.svg.json", { check });
    await saveEpisode("a6", { assetChecks: { "library/vector/prop/a.svg": check, "library/vector/prop/b.svg": { ...check, passed: true } } as unknown as EpisodeState["assetChecks"] });
    await ok("a6", { type: "accept-asset", key: "library/vector/prop/a.svg" });
    expect((await load("a6")).assetChecks!["library/vector/prop/a.svg"]).toMatchObject({ passed: true, override: { decision: "accepted" } });
    expect(await getJson(server.store(), "library/vector/prop/a.svg.json")).toMatchObject({ check: { override: { decision: "accepted" } } });
    await ok("a6", { type: "reject-asset", key: "library/vector/prop/b.svg", note: " değil " });
    expect((await load("a6")).assetChecks!["library/vector/prop/b.svg"]).toMatchObject({ passed: false, override: { decision: "rejected", note: "değil" } });
    await fail("a6", { type: "accept-asset", key: "yok.svg" }, "Kapı kaydı yok");
  });

  it("kütüphaneden karakter kullanma", async () => {
    const key = `library/vector/character/${"2".padStart(32, "0")}.svg`;
    await putJson(server.store(), `${key}.json`, {
      check: { kind: "character", name: "Fatih", recognizable: 8, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: { name: "Fatih", description: "d", artStyle: "noir", lineStyle: "ink", episodes: [] },
    });
    await saveEpisode("a7", {
      cast: { characters: [{ id: "c1", name: "Fatih" }], locations: [] } as unknown as EpisodeState["cast"],
      concept: { candidates: {}, selected: {} },
    });
    await ok("a7", { type: "reuse-character", castId: "c1", key });
    const s = await load("a7");
    expect(s.concept!.selected.c1?.key).toBe(key);
    expect(s.cast!.characters[0]!.reuse).toBe("2".padStart(32, "0"));
    await fail("a7", { type: "reuse-character", castId: "yok", key }, "Kadroda yok");
  });

  it("Error olmayan hata metne çevrilir", async () => {
    await saveEpisode("a8");
    vi.spyOn(server.repo(), "update").mockRejectedValueOnce("dize hata");
    await fail("a8", { type: "set-realism", enabled: true }, "dize hata");
  });
});

describe("bozuk istek gövdesi", () => {
  const raw = (body: string, headers: Record<string, string> = TR) =>
    new Request("http://localhost:3100/api", { method: "POST", body, headers: { "content-type": "application/json", ...headers } });
  const BAD = ["{bozuk", "null", "[1]", "\"metin\"", "5", ""];
  const routes: Record<string, (req: Request) => Promise<Response>> = {
    "episodes": (req) => episodes.POST(req),
    "action": (req) => action.POST(req, params({ id: "g1" })),
    "estimate": (req) => estimate.POST(req),
    "characters": (req) => characters.POST(req),
    "mascot": (req) => mascot.POST(req),
    "models": (req) => models.PUT(req),
  };

  it("JSON nesnesi olmayan gövde her yazma uç noktasında 400'dür; iş başlamaz, kayıt değişmez", async () => {
    await saveEpisode("g1");
    await models.PUT(await modelsPut(JSON.stringify({ screenwriter: "claude-haiku-5-5" })));
    const before = (await server.repo().list()).length;
    for (const [name, call] of Object.entries(routes)) {
      for (const body of BAD) {
        const res = await call(raw(body));
        expect(res.status, `${name} ${body}`).toBe(400);
        expect(await res.json(), `${name} ${body}`).toEqual({ error: "Geçersiz istek gövdesi (JSON nesnesi gerekli)" });
      }
    }
    expect(spawn).not.toHaveBeenCalled();
    expect(await server.repo().list()).toHaveLength(before);
    // `null` gövde kayıtlı model seçimlerini boş nesneyle ezmez.
    expect(await (await models.GET()).json()).toEqual({ screenwriter: "claude-haiku-5-5" });
  });

  it("hata isteğin dilinde döner", async () => {
    const res = await estimate.POST(raw("null", { cookie: "ys-lang=en" }));
    expect(await res.json()).toEqual({ error: "Invalid request body (a JSON object is required)" });
  });
});

describe("harcama onayı: Stüdyo uçları", () => {
  const request = { usd: 0.4, at: "x", spentUsd: 0, providerId: "fake:image", ceilingUsd: 0.5, unknownProviders: [] };

  it("bölüm: görülen tutarla onaylanır, iş kaldığı komutla sürer; bayat tutar reddedilir", async () => {
    await saveEpisode("e-cost", { waitingFor: "cost", costRequest: { ...request, retry: ["episode", "run", "e-cost", "--only", "voice"] } }, { budgetUsd: undefined });
    expect((await act("e-cost", { type: "approve-cost", usd: 0.3 })).status).toBeGreaterThanOrEqual(400);
    expect((await load("e-cost")).costApproval).toBeUndefined();
    expect(spawn).not.toHaveBeenCalled();

    expect((await act("e-cost", { type: "approve-cost", usd: 0.4 })).status).toBe(200);
    expect((await load("e-cost")).costApproval).toMatchObject({ usd: 0.4 });
    expect(lastChild().args.slice(2)).toEqual(["episode", "run", "e-cost", "--only", "voice"]);
  });

  it("bölüm: bekleyen soru yokken onay iş başlatmaz", async () => {
    await saveEpisode("e-idle", {});
    expect((await act("e-idle", { type: "approve-cost" })).status).toBeGreaterThanOrEqual(400);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("medya işi: onay yazılır ve iş sürer; çalışırken, başlatılamazsa ve yanlış türde hata", async () => {
    const repo = new ProjectRepo(server.store());
    const project = await repo.create("Cost approval");
    const make = async () => {
      const w = await repo.createWork(project.id, "photo", { mode: "single", prompt: "A chair" });
      w.waitingFor = "cost";
      w.costRequest = { ...request };
      await repo.saveWork(w);
      return w;
    };
    const approve = (workId: string, body: object) => work.POST(post({ action: "approve-cost", ...body }), params({ id: project.id, workId }));

    const first = await make();
    expect((await approve(first.id, { usd: 0.3 })).status).toBeGreaterThanOrEqual(400);
    expect(spawn).not.toHaveBeenCalled();
    expect((await approve(first.id, { usd: 0.4 })).status).toBe(200);
    expect((await repo.getWork(project.id, first.id))?.input.costApproval).toMatchObject({ usd: 0.4 });
    expect(lastChild().args.slice(2)).toEqual(["photo", "run", project.id, first.id]);
    // İş sürerken ikinci onay reddedilir.
    expect((await approve(first.id, {})).status).toBe(409);
    lastChild().emit("exit", 0);

    // Süreç açılamazsa onay kayıtlı kalır, "Devam et" yeniden sormadan sürdürür.
    const second = await make();
    spawn.mockImplementationOnce(() => {
      throw new Error("spawn EPERM");
    });
    expect((await approve(second.id, {})).status).toBe(409);
    expect((await repo.getWork(project.id, second.id))?.input.costApproval).toMatchObject({ usd: 0.4 });

    // Video kaydı medya işi değildir: onayı bölümünden verilir.
    await saveEpisode("e-linked", {});
    const video = await repo.createWork(project.id, "video", { episodeId: "e-linked", videoPreset: "youtube", characterIds: [] });
    expect((await approve(video.id, {})).status).toBe(400);
  });

  it("karakter, oyun varlığı ve 3D tahminleri: görsel sayısıyla; fiyat bildirmeyen serviste sayı yok", async () => {
    registry.providers = [
      fakeProvider({ id: "fake:t2i", capabilities: ["t2i"], price: { unit: "per_output", usd: 0.02 } }),
      fakeProvider({ id: "omni:i2i", capabilities: ["i2i_multiref"], price: { unit: "unknown" }, limits: { maxRefs: 4 } }),
    ];
    resetStudio();
    const get = async (body: object) => (await (await estimate.POST(post(body))).json()) as Record<string, unknown>;
    expect(await get({ kind: "character", characterId: "mina" })).toMatchObject({ capability: "i2i_multiref", count: 11, providerId: "omni:i2i", totalUsd: null, priceKnown: false, unknownProviders: ["omni:i2i"] });
    expect(await get({ kind: "game-asset", count: 500 })).toMatchObject({ capability: "t2i", count: 64, totalUsd: 1.28, priceKnown: true });
    expect(await get({ kind: "game-asset", count: "x", characterIds: ["mina"] })).toMatchObject({ capability: "i2i_multiref", count: 1, totalUsd: null });
    expect(await get({ kind: "model3d" })).toMatchObject({ capability: null, count: 0, totalUsd: 0, priceKnown: true });
    // Ekrandaki sıra ile ağ geçidinin sırası aynı yerden gelir: yazılan yedekler tahmine de girer.
    const listed = (await get({ providerId: "fake:t2i", fallbackProviderIds: ["omni:i2i", "omni:i2i", 3, ""] })) as { vector: unknown };
    expect(listed.vector).toBeTruthy();
  });

  it("video şablonunda 'Olmazsa denenecek' servisleri doğrulanır ve saklanır", async () => {
    registry.providers = [
      fakeProvider({ id: "fake:v1", capabilities: ["i2v"], price: { unit: "per_output", usd: 0.1 } }),
      fakeProvider({ id: "fake:v2", capabilities: ["i2v"], price: { unit: "per_output", usd: 0.1 } }),
    ];
    resetStudio();
    const create = (body: object) => episodes.POST(post({ topic: "x", videoPreset: "youtube-shorts", ...body }));
    expect((await create({ providerId: "fake:v1", fallbackProviderIds: ["yok:x"] })).status).toBe(400);
    // Ana servis seçilmeden yalnız yedek listesi de aynı kurala uyar.
    expect((await create({ fallbackProviderIds: ["yok:x"] })).status).toBe(400);
    const made = await create({ providerId: "fake:v1", fallbackProviderIds: ["fake:v2", "fake:v2"] });
    expect(made.status).toBe(200);
    const { id } = (await made.json()) as { id: string };
    expect((await load(id)).input).toMatchObject({ providerId: "fake:v1", fallbackProviderIds: ["fake:v2"] });
  });
});

describe("bölüm eylemi: başka modelle dene", () => {
  it("kurulu olmayan klip servisiyle sürdürmeyi reddeder", async () => {
    await saveEpisode("ep-model");
    const response = await act("ep-model", { type: "resume", providerId: "yok:i2v" });
    expect(response.ok).toBe(false);
    expect((await response.json() as { error: string }).error).toContain("yok:i2v");
  });
});

describe("kadro durağı yanıtı (F18)", () => {
  it("görsel modda kimlik kartlarını verir, çizgide vermez", async () => {
    const repository = new CharacterRepository(server.store());
    const source = await new ProjectRepo(server.store()).create("Kadro");
    const workRecord = await new ProjectRepo(server.store()).createWork(source.id, "character", {});
    const now = new Date().toISOString();
    const make = async (name: string, slots: string[]) => {
      const character = await repository.create({ name, description: "", stylePack: "flat-explainer" });
      const items: string[] = [];
      for (const [i] of slots.entries()) {
        const item = await addGalleryItem(server.store(), new Uint8Array([slots.length * 7 + i, name.length]), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: source.id, workId: workRecord.id, stage: "generate" }, characterIds: [character.id], tags: [] });
        items.push(item.id);
      }
      const blank = CharacterIdentityCard.parse({ id: `${character.id}-card`, characterId: character.id, views: {}, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
      await repository.saveIdentityCard(character.id, withCardSlots(blank, slots.map((slot, i) => ({ slotId: slot, group: "direction" as const, label: slot, itemId: items[i]! })), now));
      return character;
    };
    const ready = await make("Kartlı", ["front"]);
    const noFront = await make("Yandan", ["right"]);
    const get = async (motionMode: "mixed" | "vector") => {
      const id = `kadro-${motionMode}`;
      await saveEpisode(id, { cardCast: { c1: ready.id, c2: noFront.id } }, { motionMode });
      return (await episode.GET(new Request("http://localhost/api", { headers: { "x-ys-panel": "concept" } }), params({ id }))).json();
    };
    const raster = await get("mixed");
    expect(raster.castCards.cards).toEqual({ c1: { characterId: ready.id, name: "Kartlı", shaky: true } });
    expect(raster.castCards.options.map((o: { name: string }) => o.name)).toContain("Kartlı");
    expect(raster.castCards.options.map((o: { name: string }) => o.name)).not.toContain("Yandan");
    expect(raster.castCards.options.find((o: { id: string }) => o.id === ready.id).image).toEqual(expect.any(String));
    expect((await get("vector")).castCards).toBeUndefined();
  });

  it("stil paketinin örnek dekoru varsa anahtarını verir; yoksa vermez", async () => {
    await saveEpisode("kadro-ornek", {}, { stylePack: "noir" });
    const get = async () => (await episode.GET(new Request("http://localhost/api", { headers: { "x-ys-panel": "concept" } }), params({ id: "kadro-ornek" }))).json();
    expect((await get()).styleSample).toBeUndefined();
    await putJson(server.store(), "library/style-samples.json", { noir: { background: "library/vector/background/oda.svg", source: "drawn", at: "t" } });
    expect((await get()).styleSample).toBe("library/vector/background/oda.svg");
  });
});

describe("3D model kart resmi", () => {
  beforeEach(() => resetStudio());

  it("GLB'nin PNG resmini kalıcı önbellekle verir; bilinmeyen ya da bozuk anahtara 404", async () => {
    const get = (key?: string) => thumb.GET(new Request(`http://localhost:3100/api/gallery/thumb${key ? `?key=${encodeURIComponent(key)}` : ""}`));
    const { exportModel3dGlb } = await import("@ys/pipeline/model3d-glb");
    const key = `gallery/blobs/${"c".repeat(64)}.glb`;
    await server.store().put(key, await exportModel3dGlb({ title: "Küp", summary: "Küp", parts: [{ name: "kup", kind: "box", color: "#ffffff", roughness: 0.5, metalness: 0, position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 1, y: 1, z: 1 } }] }), "model/gltf-binary");
    const response = await get(key);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toContain("immutable");
    const broken = `gallery/blobs/${"d".repeat(64)}.glb`;
    await server.store().put(broken, new Uint8Array([1, 2, 3]), "model/gltf-binary");
    for (const missing of [undefined, "../x", broken]) expect((await get(missing)).status).toBe(404);
  });
});
