import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { FsAssetStore } from "@ys/storage";
import { getInboxProject, ProjectRepo } from "@ys/pipeline/light";

vi.mock("server-only", () => ({}));

describe("bounded usage scan", () => {
  it("finds matching works in small batches and marks a capped scan", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-usage-")));
    const projects = new ProjectRepo(store);
    const project = await projects.create("Usage");
    const first = await projects.createWork(project.id, "photo", { referenceItemId: "asset-1", name: "Portrait" });
    const second = await projects.createWork(project.id, "game-asset", { referenceItemIds: ["asset-1"], topic: "Items" });
    await projects.createWork(project.id, "photo", { referenceItemId: "unrelated" });
    await store.put("projects/orphan/works/work/state.json", new TextEncoder().encode(JSON.stringify({ id: "work", projectId: "orphan", kind: "photo", input: { referenceItemId: "asset-1" } })));
    const corruptKey = `projects/${project.id}/works/bad/state.json`;
    await store.put(corruptKey, new TextEncoder().encode("{"));
    const { scanWorkUsage } = await import("../../src/lib/usage.ts");
    const matches = (work: { input: Record<string, unknown> }) => work.input.referenceItemId === "asset-1" || (Array.isArray(work.input.referenceItemIds) && work.input.referenceItemIds.includes("asset-1"));
    const full = await scanWorkUsage(store, matches);
    expect(full.uses.map(({ key }) => key).sort()).toEqual([`${project.id}-${first.id}`, `${project.id}-${second.id}`, "orphan-work"].sort());
    expect(full.uses.map(({ title }) => title).join("|")).toContain("Portrait");
    expect(full.uses.map(({ kind }) => kind).join("|")).toContain("game-asset");
    expect(full.truncated).toBe(false);
    expect((await scanWorkUsage(store, matches, 1)).truncated).toBe(true);
    // Projesiz işin başlığına sistem projesinin adı eklenmez.
    const inbox = await getInboxProject(store);
    const loose = await projects.createWork(inbox.id, "photo", { referenceItemId: "asset-1", prompt: "Serbest" });
    const hidden = (await scanWorkUsage(store, matches)).uses.find((use) => use.workId === loose.id)!;
    expect(hidden.title).toContain("Serbest");
    expect(hidden.title).not.toContain("Projesiz");
  });

  it("describes a work by its subject: prompt, names, 3D recipe title, long text shortened", async () => {
    const { workSubject } = await import("../../src/lib/usage.ts");
    expect(workSubject({ prompt: "  Bardak  " })).toBe("Bardak");
    expect(workSubject({ names: ["Tabure", " ", "Masa"] })).toBe("Tabure, Masa");
    expect(workSubject({ model3dRecipe: { title: "Ahşap tabure" } })).toBe("Ahşap tabure");
    expect(workSubject({ description: "x".repeat(100) })).toBe(`${"x".repeat(79)}…`);
    expect(workSubject({ names: [], topic: 3 })).toBeUndefined();
  });

  it("counts a work as running when its lock cannot be read but a stage is open", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-usage-lock-")));
    const projects = new ProjectRepo(store);
    const project = await projects.create("Lock");
    const open = await projects.createWork(project.id, "photo", { prompt: "a" });
    open.activeStage = "generate";
    open.heartbeatAt = "2020-01-01T00:00:00.000Z";
    await projects.saveWork(open);
    const idle = await projects.createWork(project.id, "photo", { prompt: "b" });
    for (const id of [open.id, idle.id]) await store.put(`projects/${project.id}/works/${id}/lock`, new TextEncoder().encode("{bozuk"));
    const { scanWorkUsage } = await import("../../src/lib/usage.ts");
    const { uses } = await scanWorkUsage(store, () => true);
    expect(uses.find(({ key }) => key.endsWith(open.id))?.status).toBe("running");
    expect(uses.find(({ key }) => key.endsWith(idle.id))?.status).toBe("draft");
  });

  it("adds a status for generic works and skips it for videos or records without progress", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-usage-status-")));
    const projects = new ProjectRepo(store);
    const project = await projects.create("Status");
    const work = await projects.createWork(project.id, "photo", { prompt: "Bardak" });
    const video = await projects.createWork(project.id, "video", { episodeId: "e" });
    const { scanWorkUsage } = await import("../../src/lib/usage.ts");
    const { uses } = await scanWorkUsage(store, () => true);
    expect(uses.find(({ key }) => key.endsWith(work.id))?.status).toBe("draft");
    expect(uses.find(({ key }) => key.endsWith(video.id))?.status).toBeUndefined();
  });
});
