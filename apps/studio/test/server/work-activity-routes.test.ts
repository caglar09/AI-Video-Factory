import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { msg } from "@ys/core";
import { ProjectRepo, STALL_AFTER_MS } from "@ys/pipeline/light";
import { FsAssetStore } from "@ys/storage";

const fake = vi.hoisted(() => ({
  store: undefined as unknown as FsAssetStore,
  job: undefined as { status: "running" | "done" | "error"; label: string; log: string[]; startedAt: string } | undefined,
}));

vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/server", () => ({
  store: () => fake.store,
  getJob: () => fake.job,
  startJob: vi.fn(),
  repo: () => ({ summaries: async () => ({ episodes: [], notices: [] }) }),
  ledgerEntries: async () => [],
}));

const { GET } = await import("../../src/app/api/projects/[id]/works/[workId]/route.ts");
const { loadDashboardData } = await import("../../src/lib/dashboard.ts");

const dirs: string[] = [];
afterEach(() => {
  fake.job = undefined;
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
    fake.job = { status: "running", label: "job.photo", log: [], startedAt: new Date().toISOString() };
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
    fake.job = undefined;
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
});
