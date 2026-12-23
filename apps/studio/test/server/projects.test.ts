import { hostname } from "node:os";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { JsonlLedger } from "@ys/media-gateway";
import { acquireLock, addGalleryItem, CharacterRepository, getInboxProject, ProjectRepo, type EpisodeInput, type EpisodeState } from "@ys/pipeline/light";
import { paperPosterRecipe } from "@ys/core";
import { saveCustomStyle } from "@ys/pipeline/light";
import { VideoWorkInput } from "@ys/core/video-presets";
import { putJson } from "@ys/storage";
import { fakeProvider, registry, resetStudio } from "./fakes.ts";

vi.mock("server-only", () => ({}));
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
const projectsLib = await import("../../src/lib/projects.ts");
const projectsRoute = await import("../../src/app/api/projects/route.ts");
const projectRoute = await import("../../src/app/api/projects/[id]/route.ts");
const worksRoute = await import("../../src/app/api/projects/[id]/works/route.ts");
const episodesRoute = await import("../../src/app/api/episodes/route.ts");
const estimateRoute = await import("../../src/app/api/estimate/route.ts");
const migrateRoute = await import("../../src/app/api/projects/migrate/route.ts");
const linksRoute = await import("../../src/app/api/links/route.ts");

const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
const TR = { "accept-language": "tr-TR,tr;q=0.9" };
const req = (method: string, body?: unknown, headers: Record<string, string> = TR, url = "http://localhost:3100/api/projects") =>
  new Request(url, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });

const BASE_INPUT: EpisodeInput = { topic: "Konu", lang: "tr", targetSec: 60, tier: "economy", aiClipRatio: 0.2, budgetUsd: 5, width: 1920, height: 1080, fps: 30 };

describe("Projects API and detail loader", () => {
  beforeEach(() => resetStudio());

  it("validates and preserves a registered per-work photo provider", async () => {
    registry.providers = [fakeProvider({ id: "fake:image", capabilities: ["t2i", "i2i_multiref"], price: { unit: "per_output", usd: 0.02 } }), fakeProvider({ id: "fake:i2i", capabilities: ["t2i", "i2i_multiref"], price: { unit: "per_output", usd: 0.02 } })];
    const project = await new ProjectRepo(server.store()).create("Pinned photo");
    const path = `http://localhost:3100/api/projects/${project.id}/works`;
    const unavailable = await worksRoute.POST(req("POST", { input: { prompt: "A red bicycle", budgetUsd: 1, providerId: "missing:image" } }, TR, path), params({ id: project.id }));
    expect(unavailable.status).toBe(400);
    const response = await worksRoute.POST(req("POST", { input: { prompt: "A red bicycle", budgetUsd: 1, providerId: "fake:image" } }, TR, path), params({ id: project.id }));
    expect(response.status).toBe(201);
    expect((await response.json()).work.input.providerId).toBe("fake:image");
    const i2iPhoto = await worksRoute.POST(req("POST", { input: { prompt: "Mina at a cafe", budgetUsd: 1, characterIds: ["mina"], providerId: "fake:i2i" } }, TR, path), params({ id: project.id }));
    expect(i2iPhoto.status).toBe(201);
    const character = await worksRoute.POST(req("POST", { kind: "character", input: { characterId: "mina", budgetUsd: 1, providerId: "fake:image" } }, TR, path), params({ id: project.id }));
    expect(character.status).toBe(201);
    const characterI2i = await worksRoute.POST(req("POST", { kind: "character", input: { characterId: "mina-i2i", budgetUsd: 1, providerId: "fake:i2i" } }, TR, path), params({ id: project.id }));
    expect(characterI2i.status).toBe(201);
    const missingCharacterProvider = await worksRoute.POST(req("POST", { kind: "character", input: { characterId: "mina", budgetUsd: 1, providerId: "missing:image" } }, TR, path), params({ id: project.id }));
    expect(missingCharacterProvider.status).toBe(400);
    expect((await missingCharacterProvider.json()).error).toContain("Seçilen medya modeli bu üretim için kullanılamıyor");
    const gameAsset = await worksRoute.POST(req("POST", { kind: "game-asset", input: { projectId: project.id, assetType: "icon", names: ["Potion"], styleDescription: "pixel", maxCostMicroUsd: 100, providerId: "fake:image" } }, TR, path), params({ id: project.id }));
    expect(gameAsset.status).toBe(201);
    const gameAssetI2i = await worksRoute.POST(req("POST", { kind: "game-asset", input: { projectId: project.id, assetType: "icon", names: ["Potion"], characterIds: ["mina"], styleDescription: "pixel", maxCostMicroUsd: 100, providerId: "fake:i2i" } }, TR, path), params({ id: project.id }));
    expect(gameAssetI2i.status).toBe(201);
    const missingGameProvider = await worksRoute.POST(req("POST", { kind: "game-asset", input: { projectId: project.id, assetType: "icon", names: ["Potion"], styleDescription: "pixel", maxCostMicroUsd: 100, providerId: "missing:image" } }, TR, path), params({ id: project.id }));
    expect(missingGameProvider.status).toBe(400);
    const invalidModels = await worksRoute.POST(req("POST", { input: { prompt: "A bicycle", budgetUsd: 1, agentModels: { "art-director": "not-a-model" } } }, TR, path), params({ id: project.id }));
    expect((await invalidModels.json()).error).toContain("Seçilen ajan modeli katalogda yok");
    const malformedInput = await worksRoute.POST(req("POST", { input: "malformed" }, TR, path), params({ id: project.id }));
    expect(malformedInput.status).toBe(400);
    const malformedAgentModels = await worksRoute.POST(req("POST", { input: { prompt: "A bicycle", budgetUsd: 1, agentModels: "malformed" } }, TR, path), params({ id: project.id }));
    expect((await malformedAgentModels.json()).error).toContain("Seçilen ajan modeli katalogda yok");
    await new ProjectRepo(server.store()).delete(project.id, "with-works");
  });

  it("validates and saves the pinned i2v provider on a video preset work", async () => {
    registry.providers = [fakeProvider({ id: "fake:video", capabilities: ["i2v"] })];
    const body = { topic: "Pinned clip", lang: "en", minutes: 1, tier: "economy", motionMode: "animated", budgetUsd: 2, videoPreset: "youtube", providerId: "fake:video", agentModels: { director: "claude-haiku-5-5" } };
    const response = await episodesRoute.POST(req("POST", body, TR, "http://localhost:3100/api/episodes"));
    expect(response.status).toBe(200);
    const saved = await response.json() as { projectId: string; workId: string };
    expect((await new ProjectRepo(server.store()).getWork(saved.projectId, saved.workId))?.input).toMatchObject({ providerId: "fake:video", agentModels: { director: "claude-haiku-5-5" } });
    const estimate = await estimateRoute.POST(req("POST", { lang: "en", minutes: 1, tier: "economy", motionMode: "animated", budgetUsd: 2, providerId: "fake:video", agentModels: { director: "claude-haiku-5-5" } }));
    const estimates = await estimate.json() as Record<string, { rows: { stage: string; providerId?: string }[] }>;
    expect(estimates.animated?.rows.find((row) => row.stage === "clips")?.providerId).toBe("fake:video");
    expect((await estimateRoute.POST(req("POST", { agentModels: { director: "not-in-catalog" } }))).status).toBe(400);
    expect((await estimateRoute.POST(req("POST", { agentModels: "malformed" }))).status).toBe(400);
    const invalid = await episodesRoute.POST(req("POST", { ...body, videoPreset: undefined }, TR, "http://localhost:3100/api/episodes"));
    expect(invalid.status).toBe(400);
    const invalidAgentModel = await episodesRoute.POST(req("POST", { ...body, agentModels: { unknown: "claude-haiku-5-5" } }, TR, "http://localhost:3100/api/episodes"));
    expect(invalidAgentModel.status).toBe(400);
    expect((await invalidAgentModel.json()).error).toContain("Seçilen ajan modeli katalogda yok");
    const malformedAgentModel = await episodesRoute.POST(req("POST", { ...body, agentModels: "malformed" }, TR, "http://localhost:3100/api/episodes"));
    expect((await malformedAgentModel.json()).error).toContain("Seçilen ajan modeli katalogda yok");
    const invalidVideoProvider = await episodesRoute.POST(req("POST", { ...body, providerId: "missing:video" }, TR, "http://localhost:3100/api/episodes"));
    expect((await invalidVideoProvider.json()).error).toContain("Seçilen medya modeli bu üretim için kullanılamıyor");
    expect(saved.projectId).toBe("projesiz");
  });

  it("hides auto-video projects in default GET /api/projects and exposes them with ?includeAuto=1 and ?summary=1", async () => {
    const repo = new ProjectRepo(server.store());
    const manual = await repo.create("Manuel Proje");
    const standard = await repo.create("Standart", { kind: "standard" });
    const markedAuto = await repo.create("Oto İşaretli", { kind: "auto-video" });
    const legacyAuto = await repo.create("Eski Oto Video");
    await repo.createWork(legacyAuto.id, "video", { episodeId: "ep-legacy-auto", preset: "youtube", characterIds: [], projectCreatedForEpisode: true });

    const pickerList = (await (await projectsRoute.GET(new Request("http://localhost/api/projects"))).json()) as { projects: { id: string }[] };
    expect(pickerList.projects.map((p) => p.id).sort()).toEqual([manual.id, standard.id].sort());

    const allList = (await (await projectsRoute.GET(new Request("http://localhost/api/projects?includeAuto=1"))).json()) as { projects: { id: string }[] };
    expect(allList.projects).toHaveLength(4);

    const summaryList = (await (await projectsRoute.GET(new Request("http://localhost/api/projects?summary=1"))).json()) as {
      projects: { project: { id: string }; autoVideo: boolean }[];
      inbox: { totalWorks: number } | null;
    };
    const byId = new Map(summaryList.projects.map((item) => [item.project.id, item]));
    expect(byId.has(markedAuto.id)).toBe(false);
    expect(byId.has(legacyAuto.id)).toBe(false);
    expect(byId.get(manual.id)?.autoVideo).toBe(false);
    expect(byId.get(standard.id)?.autoVideo).toBe(false);
    expect(summaryList.inbox?.totalWorks).toBeGreaterThanOrEqual(1);
  });

  it("puts a video preset without a project into the no-project system record", async () => {
    const res = await episodesRoute.POST(req("POST", { topic: "Gökyüzü neden mavi", videoPreset: "youtube" }));
    expect(res.status).toBe(200);
    const { projectId } = (await res.json()) as { projectId: string };
    const stored = await new ProjectRepo(server.store()).get(projectId);
    expect(projectId).toBe("projesiz");
    expect(stored?.kind).toBe("inbox");
    const listed = (await (await projectsRoute.GET(new Request("http://localhost/api/projects"))).json()) as { projects: { id: string }[]; inbox: { id: string } };
    expect(listed.inbox.id).toBe("projesiz");
    expect(listed.projects.map((project) => project.id)).not.toContain("projesiz");
  });

  it("opens photo, character, game asset, 3D and video works without a project", async () => {
    registry.providers = [fakeProvider({ id: "fake:image", capabilities: ["t2i", "i2i_multiref"], price: { unit: "per_output", usd: 0.02 } })];
    const path = "http://localhost:3100/api/projects/projesiz/works";
    const post = (body: unknown) => worksRoute.POST(req("POST", body, TR, path), params({ id: "projesiz" }));
    const bodies = [
      { input: { prompt: "A red bicycle", budgetUsd: 1 } },
      { kind: "character", input: { characterId: "mina", budgetUsd: 1, providerId: "fake:image" } },
      { kind: "game-asset", input: { projectId: "projesiz", assetType: "icon", names: ["Potion"], styleDescription: "pixel", maxCostMicroUsd: 100 } },
      { kind: "model3d", input: { prompt: "A wooden chair" } },
    ];
    for (const body of bodies) expect((await post(body)).status).toBe(201);
    const video = await episodesRoute.POST(req("POST", { topic: "Ay neden parlar", videoPreset: "youtube" }));
    expect(video.status).toBe(200);
    const works = await new ProjectRepo(server.store()).listWorks("projesiz");
    expect(new Set(works.map((work) => work.kind))).toEqual(new Set(["photo", "character", "game-asset", "model3d", "video"]));
  });

  it("removes a failed auto-project creation without leaving its project metadata", async () => {
    const repo = new ProjectRepo(server.store());
    const before = (await repo.list()).length;
    const storage = server.store();
    const original = storage.put.bind(storage);
    const put = vi.spyOn(storage, "put").mockImplementation(async (key, bytes, contentType) => {
      if (key.includes("/works/")) throw new Error("work write failed");
      return original(key, bytes, contentType);
    });
    try {
      const response = await episodesRoute.POST(req("POST", { topic: "Failed auto project", videoPreset: "youtube" }));
      expect(response.status).toBe(500);
      expect(await repo.list()).toHaveLength(before);
    } finally {
      put.mockRestore();
    }
  });

  it("links a project-scoped video to the selected project and keeps projectless videos in the inbox", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Selected project");
    const res = await episodesRoute.POST(req("POST", { topic: "Project video", videoPreset: "youtube", projectId: project.id }));
    expect(res.status).toBe(200);
    const response = await res.json() as { id: string; projectId: string };
    expect(response.projectId).toBe(project.id);
    expect(await projects.listWorks(project.id)).toMatchObject([{ kind: "video", input: { episodeId: response.id, projectCreatedForEpisode: false } }]);
    expect((await projects.get(project.id))?.kind).toBeUndefined();

    const plain = await episodesRoute.POST(req("POST", { topic: "Plain project video", projectId: project.id }));
    const plainResponse = await plain.json() as { id: string; projectId: string };
    expect(plainResponse.projectId).toBe(project.id);
    const projectWorks = await projects.listWorks(project.id);
    expect(projectWorks.find((work) => work.input.episodeId === response.id)?.input).toMatchObject({ episodeId: response.id, preset: "youtube" });
    expect(projectWorks.find((work) => work.input.episodeId === plainResponse.id)?.input).toMatchObject({ episodeId: plainResponse.id, projectCreatedForEpisode: false });
    expect(VideoWorkInput.safeParse(projectWorks.find((work) => work.input.episodeId === plainResponse.id)?.input).success).toBe(true);
    const defaultVideo = await episodesRoute.POST(req("POST", { topic: "Default project video" }));
    const defaultResponse = await defaultVideo.json() as { id: string; projectId: string };
    expect(defaultResponse.projectId).toBe("projesiz");
    expect((await projects.listWorks(defaultResponse.projectId)).some((work) => work.input.episodeId === defaultResponse.id)).toBe(true);
    const concurrent = await Promise.all(["Concurrent A", "Concurrent B"].map(async (topic) => {
      const response = await episodesRoute.POST(req("POST", { topic }));
      return { status: response.status, body: await response.json() as { id?: string; projectId?: string } };
    }));
    expect(concurrent.map((entry) => entry.status)).toEqual([200, 200]);
    expect(new Set(concurrent.map((entry) => entry.body.projectId))).toEqual(new Set(["projesiz"]));
    expect((await projects.list()).filter((entry) => entry.name === "Genel")).toHaveLength(0);
    expect((await episodesRoute.POST(req("POST", { topic: "Invalid project", projectId: false }))).status).toBe(400);
    expect((await episodesRoute.POST(req("POST", { topic: "Missing plain project", projectId: "missing-project" }))).status).toBe(404);
    expect((await episodesRoute.POST(req("POST", { topic: "Missing project", videoPreset: "youtube", projectId: "missing-project" }))).status).toBe(404);

    const save = vi.spyOn(server.repo(), "save").mockRejectedValue(new Error("episode write failed"));
    try {
      expect((await episodesRoute.POST(req("POST", { topic: "Failed plain project", projectId: project.id }))).status).toBe(500);
      expect((await projects.listWorks(project.id))).toHaveLength(2);
    } finally {
      save.mockRestore();
    }

    const savePreset = vi.spyOn(server.repo(), "save").mockRejectedValue(new Error("episode write failed"));
    try {
      expect((await episodesRoute.POST(req("POST", { topic: "Failed project preset", videoPreset: "youtube", projectId: project.id }))).status).toBe(500);
      expect(await projects.listWorks(project.id)).toHaveLength(2);
    } finally {
      savePreset.mockRestore();
    }
  });

  it("cleans up an episode when the default-project work write fails", async () => {
    const saveWork = vi.spyOn(ProjectRepo.prototype, "createWork").mockRejectedValue(new Error("work write failed"));
    try {
      expect((await episodesRoute.POST(req("POST", { topic: "Failed default project" }))).status).toBe(500);
    } finally {
      saveWork.mockRestore();
    }
  });

  it("previews, applies, and rolls back project migration through the explicit API", async () => {
    const episodeId = "phase7-unlinked";
    await server.repo().save({ id: episodeId, createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: {}, agentCostUsd: 0 } as EpisodeState);
    const url = "http://localhost:3100/api/projects/migrate";
    const before = await new ProjectRepo(server.store()).list();
    const preview = await migrateRoute.POST(req("POST", { action: "preview" }, TR, url));
    const previewResult = await preview.json() as { linkedEpisodes: number; createdDefault: boolean };
    expect(previewResult.linkedEpisodes).toBeGreaterThanOrEqual(1);
    expect(await new ProjectRepo(server.store()).list()).toEqual(before);
    const applied = await migrateRoute.POST(req("POST", { action: "apply" }, TR, url));
    const applyResult = await applied.json() as { linkedEpisodes: number; createdDefault: boolean };
    expect(applyResult.linkedEpisodes).toBe(previewResult.linkedEpisodes);
    expect(applyResult.createdDefault).toBe(previewResult.createdDefault);
    const migrated = (await new ProjectRepo(server.store()).listWorks("projesiz")).find((work) => work.input.episodeId === episodeId);
    expect(VideoWorkInput.safeParse(migrated?.input).data?.migration).toBe("phase7");
    const rollback = await migrateRoute.POST(req("POST", { action: "rollback" }, TR, url));
    expect(await rollback.json()).toMatchObject({ removedWorks: applyResult.linkedEpisodes });
    expect((await new ProjectRepo(server.store()).list()).map(({ name }) => name).sort()).toEqual(before.map(({ name }) => name).sort());
    expect((await server.repo().load(episodeId)).input.topic).toBe("Konu");
    expect((await migrateRoute.POST(req("POST", { action: "invalid" }, TR, url))).status).toBe(400);
    expect((await migrateRoute.POST(req("POST", "{", TR, url))).status).toBe(500);
  });

  it("refuses migration apply and rollback while any job or episode run is active", async () => {
    const url = "http://localhost:3100/api/projects/migrate";
    server.startJob("unrelated-running-job", "job.photo", []);
    expect((await migrateRoute.POST(req("POST", { action: "apply" }, TR, url))).status).toBe(409);
    server.forgetJob("unrelated-running-job");

    const episodeId = "phase7-running-lock";
    await server.repo().save({ id: episodeId, createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: {}, agentCostUsd: 0 } as EpisodeState);
    const release = await acquireLock(server.store(), episodeId);
    try {
      expect((await migrateRoute.POST(req("POST", { action: "rollback" }, TR, url))).status).toBe(409);
    } finally {
      await release();
    }
  });

  it("skips broken episode locks and reports them instead of failing the migration", async () => {
    const episodeId = "phase7-invalid-run-lock";
    await server.repo().save({ id: episodeId, createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: {}, agentCostUsd: 0 } as EpisodeState);
    await server.store().put(`episodes/${episodeId}/run.lock.json`, new TextEncoder().encode("{"), "application/json");
    const response = await migrateRoute.POST(req("POST", { action: "apply" }, TR, "http://localhost:3100/api/projects/migrate"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ skippedEpisodes: expect.any(Number), skippedEpisodeIds: expect.arrayContaining([episodeId]) });
  });

  it("returns a server error when migration cannot read a lock for a reason other than invalid JSON", async () => {
    const episodeId = "phase7-lock-read-error";
    await server.repo().save({ id: episodeId, createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: {}, agentCostUsd: 0 } as EpisodeState);
    const storage = server.store();
    const original = storage.get.bind(storage);
    const get = vi.spyOn(storage, "get").mockImplementation(async (key) => {
      if (key === `episodes/${episodeId}/run.lock.json`) throw new Error("disk read failed");
      return original(key);
    });
    try {
      expect((await migrateRoute.POST(req("POST", { action: "apply" }, TR, "http://localhost:3100/api/projects/migrate"))).status).toBe(500);
    } finally {
      get.mockRestore();
    }
  });

  it("handles GET/PATCH/DELETE on /api/projects/[id] with validation, promote, impact, and busy lock", async () => {
    const repo = new ProjectRepo(server.store());
    const charRepo = new CharacterRepository(server.store());
    const character = await charRepo.create({ name: "Mira", description: "kısa saç", distinctive: [] });
    const auto = await repo.create("Video oto", { kind: "auto-video" });
    const epId = "ep-project-detail";
    await server.repo().save({ id: epId, createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: { render: "t" }, render: { path: "v.mp4", at: "2026-12-02T00:00:00.000Z" }, agentCostUsd: 0 } as EpisodeState);
    const epWaiting = "ep-project-wait";
    await server.repo().save({ id: epWaiting, createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: { style: "t", story: "t", script: "t" }, waitingFor: "script", agentCostUsd: 0 } as EpisodeState);

    await repo.createWork(auto.id, "video", { episodeId: epId, preset: "youtube", characterIds: [], projectCreatedForEpisode: true });
    await repo.createWork(auto.id, "video", { episodeId: epWaiting, preset: "tiktok", characterIds: [] });
    await repo.createWork(auto.id, "video", { episodeId: "ep-deleted", preset: "youtube", characterIds: [] });
    await putJson(server.store(), `projects/${auto.id}/works/bad-video/state.json`, {
      id: "bad-video", projectId: auto.id, kind: "video", createdAt: "2026-12-01T00:00:00.000Z", input: {}, done: {}, approved: {}, stats: {},
    });
    const photoErr = await repo.createWork(auto.id, "photo", { batchPrompts: ["  ", "Sokak"], budgetUsd: 1 });
    photoErr.lastError = { stage: "generate", message: "provider error", at: "2026-12-02T00:00:00.000Z" };
    await repo.saveWork(photoErr);
    const photoEmpty = await repo.createWork(auto.id, "photo", {});
    const model = await repo.createWork(auto.id, "model3d", { prompt: "Tahta masa", model3dRecipe: { title: "Masa" } });
    const modelNoRecipe = await repo.createWork(auto.id, "model3d", { prompt: "Sandalye" });
    const modelEmpty = await repo.createWork(auto.id, "model3d", {});
    const game = await repo.createWork(auto.id, "game-asset", { names: ["İksir", "Kalkan"] });
    const gameDesc = await repo.createWork(auto.id, "game-asset", { description: "Piksel set" });
    const gameEmpty = await repo.createWork(auto.id, "game-asset", {});
    const charWork = await repo.createWork(auto.id, "character", { characterId: character.id, budgetUsd: 1 });
    const charMissing = await repo.createWork(auto.id, "character", {});

    const filteredWorks = await (await worksRoute.GET(req("GET", undefined, TR, `http://localhost/api/projects/${auto.id}/works?kind=photo`), params({ id: auto.id }))).json() as { works: { id: string; kind: string }[] };
    expect(filteredWorks.works.map((work) => work.kind)).toEqual(["photo", "photo"]);
    expect(filteredWorks.works.map((work) => work.id)).toContain(photoErr.id);
    expect((await worksRoute.GET(req("GET", undefined, TR, `http://localhost/api/projects/${auto.id}/works?kind=unknown`), params({ id: auto.id }))).status).toBe(400);

    const g1 = await addGalleryItem(server.store(), new Uint8Array([1, 2, 3]), {
      media: "image", mimeType: "image/png",
      source: { kind: "photo", projectId: auto.id, workId: photoEmpty.id, stage: "generate" },
      characterIds: [], tags: [],
    });
    const g2 = await addGalleryItem(server.store(), new Uint8Array([4, 5, 6]), {
      media: "image", mimeType: "image/png",
      source: { kind: "photo", projectId: auto.id, workId: photoEmpty.id, stage: "generate" },
      characterIds: [], tags: [],
    });
    await new JsonlLedger(`${root}/.data/ledger.jsonl`).record({
      at: "2026-12-02T00:00:00.000Z", episodeId: photoErr.id, providerId: "fake:img", capability: "t2i", estimateMicros: 25_000, cacheHit: false, requestHash: "h1",
    });
    await new JsonlLedger(`${root}/.data/ledger.jsonl`).record({
      at: "2026-12-02T00:00:00.000Z", episodeId: model.id, providerId: "claude", capability: "llm", estimateMicros: 10_000, cacheHit: false, requestHash: "h2",
    });
    await new JsonlLedger(`${root}/.data/ledger.jsonl`).record({
      at: "2026-12-02T00:00:00.000Z", episodeId: model.id, providerId: "claude", capability: "llm", estimateMicros: 50_000, cacheHit: true, requestHash: "h3",
    });

    await new JsonlLedger(`${root}/.data/ledger.jsonl`).record({
      at: new Date().toISOString(), episodeId: photoErr.id, providerId: "omni:img", capability: "t2i", estimateMicros: 0, cacheHit: false, requestHash: "h4", priceKnown: false,
    });
    const priced = await projectsLib.loadProjectDetail(auto.id);
    expect(priced?.works.find((item) => item.work.id === photoErr.id)?.unpriced).toBe(1);
    expect(priced?.summary.cost.unpriced).toBe(1);

    // Geçersiz ve eksik GET istekleri
    expect((await projectRoute.GET(req("GET"), params({ id: "missing" }))).status).toBe(404);
    expect((await projectRoute.GET(req("GET"), params({ id: "../bad" }))).status).toBe(404);
    expect((await projectRoute.GET(req("GET", undefined, TR, `http://localhost/api/projects/missing?impact=1`), params({ id: "missing" }))).status).toBe(404);

    // Impact + Full Detail (bir işi çalışırken de kontrol et)
    server.startJob(photoEmpty.id, "job.photo", []);
    const runningDetail = await projectsLib.loadProjectDetail(auto.id);
    expect(runningDetail?.summary.running).toBe(1);
    server.forgetJob(photoEmpty.id);

    const impactRes = await projectRoute.GET(req("GET", undefined, TR, `http://localhost/api/projects/${auto.id}?impact=1`), params({ id: auto.id }));
    expect(impactRes.status).toBe(200);
    expect(await impactRes.json()).toMatchObject({ impact: { worksCount: 14, galleryItemsCount: 2, videoWorksCount: 4, hasRunningWork: false }, keep: { moved: 14 }, withWorks: { deleted: 14, shared: 0 }, hasRunningWork: false });

    const detailRes = await projectRoute.GET(req("GET"), params({ id: auto.id }));
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as {
      summary: { totalOutputs: number; error: number; waiting: number; cost: { mediaMicros: number; agentMicros: number } };
      works: { work: { id: string }; title: string; href?: string; episodeDeleted: boolean; costMicros: number; outputs: unknown[] }[];
    };
    expect(detailBody.summary.totalOutputs).toBe(3); // 2 galeri + 1 render edilmiş video
    expect(detailBody.summary.error).toBe(1);
    expect(detailBody.summary.waiting).toBe(1);
    expect(detailBody.summary.cost).toEqual({ mediaMicros: 25_000, agentMicros: 10_000, totalMicros: 35_000, unpriced: 1 });
    const byWork = new Map(detailBody.works.map((w) => [w.work.id, w]));
    expect(byWork.get(photoErr.id)).toMatchObject({ title: "Sokak", costMicros: 25_000 });
    expect(byWork.get(photoErr.id)?.href).toBeUndefined();
    expect(byWork.get(photoEmpty.id)).toMatchObject({ title: photoEmpty.id, href: `/library?projectId=${auto.id}` });
    expect(byWork.get(photoEmpty.id)?.outputs).toHaveLength(2);
    expect(byWork.get(model.id)).toMatchObject({ title: "Masa", href: `/projects/${auto.id}/works/${model.id}?detail=1`, costMicros: 10_000 });
    expect(byWork.get(modelNoRecipe.id)?.title).toBe("Sandalye");
    expect(byWork.get(modelEmpty.id)?.title).toBe(modelEmpty.id);
    expect(byWork.get(game.id)).toMatchObject({ title: "İksir, Kalkan", href: `/projects/${auto.id}/works/${game.id}?detail=1` });
    expect(byWork.get(gameDesc.id)?.title).toBe("Piksel set");
    expect(byWork.get(gameEmpty.id)?.title).toBe(gameEmpty.id);
    expect(byWork.get(charWork.id)).toMatchObject({ title: "Mira", href: `/projects/${charWork.projectId}/works/${charWork.id}?detail=1` });
    expect(byWork.get(charMissing.id)?.title).toBe(charMissing.id);
    expect(detailBody.works.some((w) => w.episodeDeleted)).toBe(true);

    // Karakter deposu hatasında bile loadProjectDetail çalışır
    const charSpy = vi.spyOn(CharacterRepository.prototype, "list").mockRejectedValueOnce(new Error("char fail"));
    expect(await projectsLib.loadProjectDetail(auto.id)).not.toBeNull();
    charSpy.mockRestore();

    // PATCH doğrulama ve yeniden adlandırma + promote
    expect((await projectRoute.PATCH(req("PATCH", {}), params({ id: auto.id }))).status).toBe(400);
    expect((await projectRoute.PATCH(req("PATCH", { name: "   " }), params({ id: auto.id }))).status).toBe(400);
    expect((await projectRoute.PATCH(req("PATCH", { name: 5 }), params({ id: auto.id }))).status).toBe(400);
    expect((await projectRoute.PATCH(req("PATCH", "{", { cookie: "ys-lang=en" }), params({ id: auto.id }))).status).toBe(400);
    expect((await projectRoute.PATCH(req("PATCH", { name: "Yok" }), params({ id: "missing" }))).status).toBe(404);
    expect((await projectRoute.PATCH(req("PATCH", { name: "Yeni" }), params({ id: "../bad" }))).status).toBe(404);
    expect((await projectRoute.PATCH(req("PATCH", { defaultCharacterIds: ["../bad"] }), params({ id: auto.id }))).status).toBe(400);
    expect((await projectRoute.PATCH(req("PATCH", { defaultStylePackId: "unknown-style" }), params({ id: auto.id }))).status).toBe(400);

    const own = await saveCustomStyle(server.store(), paperPosterRecipe());
    expect((await projectRoute.PATCH(req("PATCH", { defaultStylePackId: `custom:${"0".repeat(32)}` }), params({ id: auto.id }))).status).toBe(400);
    const ownDefault = await projectRoute.PATCH(req("PATCH", { defaultStylePackId: `custom:${own.id}` }), params({ id: auto.id }));
    expect(await ownDefault.json()).toMatchObject({ project: { defaultStylePackId: `custom:${own.id}` } });
    const defaults = await projectRoute.PATCH(req("PATCH", { defaultStylePackId: "flat-explainer", defaultCharacterIds: [character.id] }), params({ id: auto.id }));
    expect(await defaults.json()).toMatchObject({ project: { defaultStylePackId: "flat-explainer", defaultCharacterIds: [character.id] } });
    const videoDefaults = { lang: "en", voiceId: "JBFqnCBsd6RMkjVDRZzb", aspect: "1:1", look: "realistic" };
    const updatedDefaults = await projectRoute.PATCH(req("PATCH", { defaults: videoDefaults }), params({ id: auto.id }));
    expect(await updatedDefaults.json()).toMatchObject({ project: { defaults: videoDefaults } });
    for (const invalid of [{ lang: "zz" }, { voiceId: "unknown" }, { aspect: "4:3" }, { look: "other" }, null]) {
      const response = await projectRoute.PATCH(req("PATCH", { defaults: invalid }), params({ id: auto.id }));
      expect(response.status).toBe(400);
      expect((await repo.get(auto.id))?.defaults).toEqual(videoDefaults);
    }
    const partial = await projectRoute.PATCH(req("PATCH", { defaults: { voiceId: null, lang: "tr" } }), params({ id: auto.id }));
    expect(await partial.json()).toMatchObject({ project: { defaults: { lang: "tr", aspect: "1:1", look: "realistic" } } });
    expect((await repo.get(auto.id))?.defaults).not.toHaveProperty("voiceId");
    const clearedDefaults = await projectRoute.PATCH(req("PATCH", { defaultStylePackId: null, defaultCharacterIds: [] }), params({ id: auto.id }));
    expect(await clearedDefaults.json()).toMatchObject({ project: { defaultCharacterIds: [] } });

    const patched = await projectRoute.PATCH(req("PATCH", { name: "  Büyük Proje  ", promote: true }), params({ id: auto.id }));
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({ project: { id: auto.id, name: "Büyük Proje", kind: "standard" } });
    const promoteOnly = await projectRoute.PATCH(req("PATCH", { promote: true }), params({ id: auto.id }));
    expect(promoteOnly.status).toBe(200);

    // DELETE: kip verilmezse ya da tanınmazsa hiçbir şey silinmez
    const del = (mode: string, id = auto.id) => projectRoute.DELETE(req("DELETE", {}, TR, `http://localhost/api/projects/${id}${mode}`), params({ id }));
    const before = (await server.store().list(`projects/${auto.id}/`)).sort();
    for (const mode of ["", "?mode=", "?mode=all"]) {
      const refused = await del(mode);
      expect(refused.status).toBe(400);
      expect((await refused.json()).error).toBe("Üretimlere ne olacağını seç");
    }
    expect((await server.store().list(`projects/${auto.id}/`)).sort()).toEqual(before);

    // Çalışan iş veya kilit varken iki kipte de 409
    server.startJob(photoErr.id, "job.photo", []);
    expect((await del("?mode=keep")).status).toBe(409);
    expect((await del("?mode=with-works")).status).toBe(409);
    server.forgetJob(photoErr.id);

    await putJson(server.store(), `projects/${auto.id}/works/${model.id}/lock`, { pid: process.pid, host: hostname(), startedAt: "t" });
    expect((await del("?mode=keep")).status).toBe(409);
    await server.store().delete(`projects/${auto.id}/works/${model.id}/lock`);

    server.startJob(epId, "job.render", []);
    expect((await del("?mode=keep")).status).toBe(409);
    server.forgetJob(epId);

    await putJson(server.store(), `episodes/${epId}/run.lock.json`, { pid: process.pid, host: hostname(), startedAt: "t" });
    expect((await del("?mode=keep")).status).toBe(409);
    await server.store().delete(`episodes/${epId}/run.lock.json`);

    // DELETE eksik / geçersiz / sunucu hatası / başarılı silme
    expect((await del("?mode=keep", "missing")).status).toBe(404);
    expect((await del("?mode=keep", "../bad")).status).toBe(404);

    const getSpy = vi.spyOn(ProjectRepo.prototype, "get").mockRejectedValueOnce(new Error("disk error"));
    expect((await projectRoute.GET(req("GET"), params({ id: auto.id }))).status).toBe(500);
    getSpy.mockRestore();

    const patchSpy = vi.spyOn(ProjectRepo.prototype, "update").mockRejectedValueOnce(new Error("disk error"));
    expect((await projectRoute.PATCH(req("PATCH", { name: "X" }), params({ id: auto.id }))).status).toBe(500);
    patchSpy.mockRestore();

    const putSpy = vi.spyOn(server.store(), "put").mockRejectedValueOnce(new Error("disk error"));
    expect((await del("?mode=keep")).status).toBe(500);
    putSpy.mockRestore();

    const deleted = await del("?mode=with-works");
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toMatchObject({ ok: true, mode: "with-works", deleted: 14, kept: 0 });
    expect(await repo.get(auto.id)).toBeNull();
    // Medya dosyaları korunur; başka projede olmayan video bölümü silinir
    expect(await server.store().get(g1.key)).not.toBeNull();
    expect(await server.store().get(g2.key)).not.toBeNull();
    await expect(server.repo().load(epId)).rejects.toThrow();

    // "keep" kaydı işaretler, dosyaları bırakır; işaretli proje artık 404'tür
    const kept = await repo.create("Kalacak");
    const keptWork = await repo.createWork(kept.id, "photo", { prompt: "Sokak", budgetUsd: 1 });
    expect(await (await del("?mode=keep", kept.id)).json()).toMatchObject({ ok: true, mode: "keep", moved: 1, deleted: 0 });
    expect(await repo.getWork(kept.id, keptWork.id)).not.toBeNull();
    expect((await projectRoute.GET(req("GET"), params({ id: kept.id }))).status).toBe(404);
    expect((await projectRoute.PATCH(req("PATCH", { name: "Geri" }), params({ id: kept.id }))).status).toBe(404);
    expect((await del("?mode=keep", kept.id)).status).toBe(404);
    expect((await projectRoute.GET(req("GET", undefined, TR, `http://localhost/api/projects/${kept.id}?impact=1`), params({ id: kept.id }))).status).toBe(404);
    // Sistem projesi silinemez (kayıt yoksa oluşturulur).
    await getInboxProject(server.store());
    expect((await del("?mode=keep", "projesiz")).status).toBe(400);
  });

  it("kapak: projedeki resim seçilir, null kolaja döner; başka projenin, resim olmayanın ve projesizin kapağı reddedilir; özet son resimleri taşır", async () => {
    const store = server.store();
    const repo = new ProjectRepo(store);
    const project = await repo.create("Kapaklı");
    const other = await repo.create("Öteki");
    const work = await repo.createWork(project.id, "photo", { prompt: "p" });
    const otherWork = await repo.createWork(other.id, "photo", { prompt: "o" });
    const image = (n: number, projectId: string, workId: string, media: "image" | "svg" | "video" = "image") =>
      addGalleryItem(store, new Uint8Array([n]), { media, mimeType: media === "video" ? "video/mp4" : media === "svg" ? "image/svg+xml" : "image/png", source: { kind: "photo", projectId, workId, stage: "generate" }, characterIds: [], tags: [], title: `r${n}` });
    const first = await image(1, project.id, work.id);
    const clip = await image(2, project.id, work.id, "video");
    const drawing = await image(3, project.id, work.id, "svg");
    const foreign = await image(4, other.id, otherWork.id);
    for (const n of [5, 6, 7]) await image(n, project.id, work.id);
    const patch = (id: string, body: unknown) => projectRoute.PATCH(req("PATCH", body), params({ id }));

    const summaries = async () => ((await (await projectsRoute.GET(req("GET", undefined, TR, "http://localhost/api/projects?summary=1"))).json()) as { projects: { project: { id: string }; images: { id?: string }[]; cover?: { id: string } }[] }).projects;
    let mine = (await summaries()).find((row) => row.project.id === project.id)!;
    expect(mine.images).toHaveLength(4);
    expect(mine.images.map((row) => row.id)).not.toContain(clip.id);
    expect(mine.cover).toBeUndefined();

    const ok = await patch(project.id, { cover: first.id });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { project: { cover: string } }).project.cover).toBe(first.id);
    mine = (await summaries()).find((row) => row.project.id === project.id)!;
    expect(mine.cover).toMatchObject({ id: first.id, key: first.key, title: "r1" });
    expect((await patch(project.id, { cover: drawing.id })).status).toBe(200);

    for (const cover of [foreign.id, clip.id, "olmayan", 7]) {
      const res = await patch(project.id, { cover });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe("Kapak bu projedeki resimlerden biri olmalı.");
    }
    expect((await patch(project.id, { cover: "11111111-1111-1111-1111-111111111111" })).status).toBe(400);
    expect((await patch("yok-proje", { cover: first.id })).status).toBe(404);
    expect((await patch("../bozuk", { cover: first.id })).status).toBe(404);
    const inbox = await getInboxProject(store);
    expect((await patch(inbox.id, { cover: first.id })).status).toBe(400);

    const cleared = await patch(project.id, { cover: null });
    expect(((await cleared.json()) as { project: { cover?: string } }).project.cover).toBeUndefined();
    expect((await repo.get(project.id))!.cover).toBeUndefined();
    // Silinen kapak resmi kartı bozmaz: kolaja döner.
    await patch(project.id, { cover: first.id });
    await (await import("@ys/pipeline/light")).deleteGalleryItem(store, first.id);
    expect((await summaries()).find((row) => row.project.id === project.id)!.cover).toBeUndefined();
    await repo.update(project.id, { cover: null });
    await repo.update(project.id, { name: "Kapaklı 2" });
    expect((await repo.get(project.id))!.cover).toBeUndefined();
    // Silinmiş proje 404.
    await projectRoute.DELETE(req("DELETE", {}, TR, `http://localhost/api/projects/${other.id}?mode=keep`), params({ id: other.id }));
    expect((await patch(other.id, { cover: foreign.id })).status).toBe(404);
  });

  it("POST /api/links üyelik ekler ve çıkarır; hata durumlarını ayırır", async () => {
    const repo = new ProjectRepo(server.store());
    const a = await repo.create("Bir");
    const b = await repo.create("İki");
    const work = await repo.createWork(a.id, "photo", { prompt: "Sokak", budgetUsd: 1 });
    const post = (body: unknown) => linksRoute.POST(req("POST", body, TR, "http://localhost/api/links"));
    const added = await post({ targets: [{ type: "work", id: work.id }], add: [b.id] });
    expect(added.status).toBe(200);
    const body = (await added.json()) as { ok: boolean; projects: { id: string; projects: string[] }[] };
    expect(body).toMatchObject({ ok: true, projects: [{ type: "work", id: work.id }] });
    expect([...body.projects[0]!.projects].sort()).toEqual([a.id, b.id].sort());
    const removed = await post({ targets: [{ type: "work", id: work.id }], remove: [a.id, b.id] });
    expect((await removed.json()).projects[0].projects).toEqual([]);
    // Dosyalar yerinde kalır.
    expect(await repo.getWork(a.id, work.id)).not.toBeNull();
    expect((await post("{bozuk")).status).toBe(400);
    expect((await post({ targets: [] })).status).toBe(400);
    expect((await post({ targets: [{ type: "work", id: "yok" }], add: [b.id] })).status).toBe(404);
    expect((await post({ targets: [{ type: "work", id: work.id }], add: ["yok"] })).status).toBe(404);
    expect((await post({ targets: [{ type: "work", id: work.id }], add: ["projesiz"] })).status).toBe(400);
    const list = vi.spyOn(server.store(), "list").mockRejectedValueOnce(new Error("disk error"));
    expect((await post({ targets: [{ type: "work", id: work.id }], add: [b.id] })).status).toBe(500);
    list.mockRestore();
  });

  it("video işi, bağlı bölümün çalışan işi ya da kilidiyle çalışıyor sayılır", async () => {
    const video = (id: string, episodeId: string) => ({ id, projectId: "p-video", kind: "video", input: { episodeId } }) as never;
    server.startJob("ep-job", "job.render", []);
    const release = await acquireLock(server.store(), "ep-lock");
    try {
      const { runningWorkIds, lockedWorkIds } = await projectsLib.collectRunningAndLocked([video("w-job", "ep-job"), video("w-lock", "ep-lock")]);
      expect([...runningWorkIds]).toEqual(["w-job"]);
      expect([...lockedWorkIds]).toEqual(["w-lock"]);
    } finally {
      await release();
      server.forgetJob("ep-job");
    }
  });
});
