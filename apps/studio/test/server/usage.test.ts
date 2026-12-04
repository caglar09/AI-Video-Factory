import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { FsAssetStore } from "@ys/storage";
import { ProjectRepo } from "@ys/pipeline/light";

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
    expect(full.uses.map(({ title }) => title).join("|")).toContain("game-asset");
    expect(full.truncated).toBe(false);
    expect((await scanWorkUsage(store, matches, 1)).truncated).toBe(true);
  });
});
