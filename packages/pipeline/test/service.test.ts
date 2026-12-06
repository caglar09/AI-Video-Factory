import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EpisodeRepo, type EpisodeState } from "@ys/pipeline/light";
import {
  approveEpisodeGate,
  createNormalEpisode,
  deleteEpisodeById,
  estimateProduction,
  getEpisodeOutputs,
} from "@ys/pipeline/service";
import { FsAssetStore } from "@ys/storage";

function makeState(id: string, over: Partial<EpisodeState> = {}, inputOver: Partial<EpisodeState["input"]> = {}): EpisodeState {
  return {
    id,
    createdAt: "2026-11-10T10:00:00.000Z",
    input: {
      topic: "Test",
      lang: "en",
      targetSec: 120,
      tier: "standard",
      motionMode: "vector",
      aiClipRatio: 0.2,
      budgetUsd: 10,
      width: 1920,
      height: 1080,
      fps: 30,
      ...inputOver,
    },
    done: {},
    agentCostUsd: 0,
    ...over,
  };
}

describe("@ys/pipeline/service edge cases", () => {
  let rootDir: string;
  let store: FsAssetStore;
  let repo: EpisodeRepo;

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), "ys-service-test-"));
    store = new FsAssetStore(join(rootDir, ".data", "assets"));
    repo = new EpisodeRepo(store);
  });

  afterEach(() => {
    rmSync(rootDir, { recursive: true, force: true });
  });

  it("handles non-Error failures during create rollback and delete load", async () => {
    await expect(
      createNormalEpisode(
        {
          store,
          repo,
          providers: [],
          startJob: async () => {
            throw "non-error start failure";
          },
        },
        { topic: "Rollback string" },
      ),
    ).rejects.toThrow("non-error start failure");

    vi.spyOn(repo, "load").mockRejectedValueOnce("non-error load failure");
    await expect(
      deleteEpisodeById(
        {
          store,
          repo,
          workDirOf: (id) => join(rootDir, id),
          forgetJob: () => undefined,
          isBusy: async () => false,
        },
        "ep-nonerr",
      ),
    ).rejects.toBe("non-error load failure");
  });

  it("validates providerId against static providers array and supports hero quality in photo estimate", async () => {
    await expect(
      createNormalEpisode(
        { store, repo, providers: [], startJob: async () => undefined },
        { topic: "P", videoPreset: "youtube", providerId: "missing:i2v" },
      ),
    ).rejects.toThrow(/missing:i2v/);

    const est = estimateProduction(
      { kind: "photo", quality: "hero", mode: "single" },
      { providers: [], latency: {}, models: {} },
    );
    expect(est).toMatchObject({ capability: "t2i", count: 1, providerId: null });
  });

  it("approveEpisodeGate supports candidate-only selection, footage script approval, and concept startRun", async () => {
    await repo.save(
      makeState(
        "ep-footage",
        {
          script: { title: "F", logline: "L", scenes: [{ id: "s1", narration: "a" }] } as unknown as EpisodeState["script"],
        },
        { footage: { sources: [], narration: true, transcribe: true, texts: [] } },
      ),
    );
    const startJob = vi.fn(async (_id: string, label: string, args: string[]) => ({ label, args }));
    const footRes = await approveEpisodeGate(
      { repo, isBusy: async () => false, startJob },
      { episodeId: "ep-footage", gate: "script", startRun: true },
    );
    expect(footRes.job).toEqual({ label: "job.produce", args: ["episode", "run", "ep-footage"] });

    await repo.save(
      makeState("ep-sel", {
        cast: { characters: [{ id: "c1", name: "Ada" }], locations: [] } as unknown as EpisodeState["cast"],
        concept: {
          candidates: { c1: [{ key: "k0", mimeType: "image/svg+xml" }] },
          selected: {},
        },
      }),
    );
    const selOnly = await approveEpisodeGate(
      { repo, isBusy: async () => false, startJob },
      { episodeId: "ep-sel", entityId: "c1", index: 0 },
    );
    expect(selOnly.approvals).toEqual({});
    expect(selOnly.selected).toEqual({ c1: { key: "k0", mimeType: "image/svg+xml" } });

    const conceptRun = await approveEpisodeGate(
      { repo, isBusy: async () => false, startJob },
      { episodeId: "ep-sel", gate: "concept", startRun: true },
    );
    expect(conceptRun.job).toEqual({ label: "job.produce", args: ["episode", "run", "ep-sel"] });

    await repo.save(makeState("ep-noconcept", { script: { title: "S", logline: "L", scenes: [] } as unknown as EpisodeState["script"] }));
    const noConcept = await approveEpisodeGate(
      { repo, isBusy: async () => false, startJob },
      { episodeId: "ep-noconcept", gate: "script" },
    );
    expect(noConcept.selected).toBeUndefined();
  });

  it("getEpisodeOutputs handles missing disk files and synthesizes packageText from state.package without short", async () => {
    await repo.save(
      makeState("ep-pkg-only", {
        render: { path: ".data/episodes/ep-pkg-only/missing.mp4", at: "t" },
        package: {
          title: "Fallback Title",
          thumbnailText: "Thumb",
          description: "Fallback Desc",
          tags: ["t1", "t2"],
          at: "t",
        },
      }),
    );
    const out = await getEpisodeOutputs(
      { repo, rootDir, workDirOf: (id) => join(rootDir, ".data", "episodes", id) },
      "ep-pkg-only",
    );
    expect(out.mp4).toBeNull();
    expect(out.srt).toBeNull();
    expect(out.packageFile).toBeNull();
    expect(out.packageText).toBe("Fallback Title\n\nFallback Desc\n\nt1, t2");
    expect(out.package?.short).toBeUndefined();
  });
});
