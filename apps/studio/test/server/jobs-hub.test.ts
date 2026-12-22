import { beforeEach, describe, expect, it, vi } from "vitest";
import { CharacterRepository, ProjectRepo, type EpisodeInput, type EpisodeState } from "@ys/pipeline/light";
import { resetStudio } from "./fakes.ts";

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
const hubRoute = await import("../../src/app/api/jobs/hub/route.ts");

const req = (method: string, body?: unknown, headers: Record<string, string> = TR, url = "http://localhost:3100/api/projects") =>
  new Request(url, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
    ...(body !== undefined ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });

const TR = { "accept-language": "tr-TR,tr;q=0.9" };
const BASE_INPUT: EpisodeInput = { topic: "Konu", lang: "tr", targetSec: 60, tier: "economy", aiClipRatio: 0.2, budgetUsd: 5, width: 1920, height: 1080, fps: 30 };
const NOW = Date.parse("2026-12-22T10:00:00.000Z");

describe("jobs hub", () => {
  beforeEach(() => resetStudio());

  it("lists every work with plain status, ranks problems first and counts groups", async () => {
    const projects = new ProjectRepo(server.store());
    const project = await projects.create("Hub");
    const character = await new CharacterRepository(server.store()).create({ name: "Evliya", description: "A" });
    const stalled = await projects.createWork(project.id, "character", { characterId: character.id, budgetUsd: 1 });
    stalled.activeStage = "generate";
    stalled.heartbeatAt = "2026-12-22T08:00:00.000Z";
    stalled.activity = Array.from({ length: 20 }, (_, i) => ({ at: `2026-12-22T09:${String(i).padStart(2, "0")}:00.000Z`, stage: "generate", level: "info" as const, msg: `line ${i}` }));
    await projects.saveWork(stalled);
    const failed = await projects.createWork(project.id, "photo", { prompt: "Bardak", budgetUsd: 1 });
    failed.lastError = { stage: "generate", message: "boom", at: "2026-12-22T09:00:00.000Z" };
    await projects.saveWork(failed);
    await projects.createWork(project.id, "photo", { prompt: "Tabure", budgetUsd: 1 });
    await server.repo().save({ id: "ep-free", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: { style: "t", story: "t", script: "t" }, waitingFor: "script", agentCostUsd: 0 } as EpisodeState);
    await server.repo().save({ id: "ep-idle", createdAt: "2026-12-01T00:00:00.000Z", input: { ...BASE_INPUT, topic: "render demo" }, done: {}, agentCostUsd: 0 } as EpisodeState);
    await server.repo().save({ id: "ep-new", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: {}, agentCostUsd: 0 } as EpisodeState);
    const linked = await projects.createWork(project.id, "video", { episodeId: "ep-linked", preset: "youtube", characterIds: [] });
    await server.repo().save({ id: "ep-linked", createdAt: "2026-12-01T00:00:00.000Z", input: BASE_INPUT, done: {}, agentCostUsd: 0 } as EpisodeState);

    const hub = await hubLib.loadJobsHub("tr", NOW);
    expect(hub.items.find((item) => item.id === stalled.id)).toMatchObject({ title: "Evliya", status: "stalled", projectName: "Hub", href: `/projects/${project.id}/works/${stalled.id}`, logHref: `/projects/${project.id}/works/${stalled.id}` });
    expect(hub.items.find((item) => item.id === stalled.id)!.activity).toHaveLength(12);
    expect(hub.items.find((item) => item.id === failed.id)).toMatchObject({ status: "error", error: expect.any(String) });
    expect(hub.items.find((item) => item.id === "ep-free")).toMatchObject({ kind: "video", status: "waiting", gate: "script", href: "/episodes/ep-free", activity: [] });
    expect(hub.items.find((item) => item.id === "ep-new")?.status).toBe("draft");
    expect(hub.items.some((item) => item.id === "ep-idle")).toBe(false);
    expect(hub.items.find((item) => item.id === linked.id)?.href).toBe("/episodes/ep-linked");
    expect(hub.items.some((item) => item.id === "ep-linked")).toBe(false);
    const order = hub.items.map((item) => item.status);
    expect(order).toEqual([...order].sort((a, b) => (["running", "error", "stalled", "waiting", "draft", "done"].indexOf(a) - ["running", "error", "stalled", "waiting", "draft", "done"].indexOf(b))));
    expect(hub.counts).toMatchObject({ running: 0, waiting: 1, error: 2, total: hub.items.length });
  });

  it("serves the hub and a counts-only summary, and maps failures to 500", async () => {
    const res = await hubRoute.GET(new Request("http://localhost:3100/api/jobs/hub", { headers: TR }));
    expect(Object.keys(await res.json())).toEqual(["items", "counts"]);
    const summary = await (await hubRoute.GET(new Request("http://localhost:3100/api/jobs/hub?summary=1", { headers: TR }))).json();
    expect(Object.keys(summary)).toEqual(["counts"]);
    vi.spyOn(ProjectRepo.prototype, "list").mockRejectedValueOnce(new Error("store down"));
    expect((await hubRoute.GET(new Request("http://localhost:3100/api/jobs/hub", { headers: TR }))).status).toBe(500);
  });
});
