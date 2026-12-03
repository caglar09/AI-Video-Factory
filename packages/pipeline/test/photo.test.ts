import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { PhotoWorkInput, STYLE_PACKS } from "@ys/core";
import type { AgentDeps } from "@ys/agents";
import type { MediaGateway } from "@ys/media-gateway";
import { FsAssetStore } from "@ys/storage";
import { PhotoWorkModule } from "../src/photo.ts";
import { listGallery, ProjectRepo, runWork, type WorkState } from "../src/works.ts";

const improveAgent = vi.hoisted(() => vi.fn(async (prompt: string, _deps?: unknown, hooks?: { signal?: AbortSignal; onResult?: (result: unknown) => void | Promise<void> }) => {
  await hooks?.onResult?.({ data: { prompt: `AI: ${prompt}` }, name: "art-director", model: "fake:cheap", costUsd: 0.02, durationMs: 5 });
  return `AI: ${prompt}`;
}));
vi.mock("@ys/agents", () => ({ improvePhotoPrompt: improveAgent }));

const store = () => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-photo-")));

async function workFor(s: FsAssetStore, input: unknown): Promise<WorkState> {
  const repo = new ProjectRepo(s);
  const project = await repo.create("Photo test");
  const work = await repo.createWork(project.id, "photo", input as Record<string, unknown>);
  return work;
}

function fakeGateway(s: FsAssetStore) {
  let output = 0;
  const generate = vi.fn(async () => {
    const key = `assets/fake/${output++}.png`;
    await s.put(key, new Uint8Array([output]));
    return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
  });
  return { generate } as unknown as Pick<MediaGateway, "generate"> & { generate: ReturnType<typeof vi.fn> };
}

describe("photo work module", () => {
  it("sends a single t2i request through the gateway and writes a gallery item", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const work = await workFor(s, PhotoWorkInput.parse({ mode: "single", prompt: "A red bicycle" }));
    await runWork(s, work, PhotoWorkModule({ store: s, gateway }), {});
    expect(gateway.generate).toHaveBeenCalledTimes(1);
    expect(gateway.generate.mock.calls[0]![0]).toMatchObject({ capability: "t2i", prompt: "A red bicycle", aspectRatio: "1:1" });
    expect(gateway.generate.mock.calls[0]![0]).not.toHaveProperty("sizePreset");
    expect(await listGallery(s, { kind: "photo", projectId: work.projectId })).toHaveLength(1);
  });

  it("creates prompt variations with distinct seeds and gallery parent links", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const work = await workFor(s, PhotoWorkInput.parse({ mode: "variations", prompt: "A kite", count: 3 }));
    await runWork(s, work, PhotoWorkModule({ store: s, gateway }), {});
    const requests = gateway.generate.mock.calls.map(([request]) => request);
    expect(requests).toHaveLength(3);
    expect(new Set(requests.map((request) => request.seed)).size).toBe(3);
    const items = await listGallery(s, { kind: "photo", projectId: work.projectId });
    const root = items.find((item) => item.tags.includes("photo-index:0"));
    expect(items.filter((item) => item.parentId === root?.id)).toHaveLength(2);
  });

  it("persists each successful batch image before a later image fails and resumes the same work", async () => {
    const s = store();
    let calls = 0;
    let failSecond = true;
    const gateway = { generate: vi.fn(async () => {
      calls++;
      if (calls === 2 && failSecond) { failSecond = false; throw new Error("temporary provider error"); }
      const key = `assets/partial/${calls}.png`;
      await s.put(key, new Uint8Array([calls]));
      return { providerId: "fake:image", costMicros: 10, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    }) } as unknown as Pick<MediaGateway, "generate"> & { generate: ReturnType<typeof vi.fn> };
    const work = await workFor(s, PhotoWorkInput.parse({ mode: "batch", prompt: "", batchPrompts: ["A kite", "A boat"] }));
    const module = PhotoWorkModule({ store: s, gateway });
    await expect(runWork(s, work, module)).rejects.toThrow("temporary provider error");
    const partial = await listGallery(s, { kind: "photo", projectId: work.projectId });
    expect(partial).toHaveLength(1);
    expect(partial[0]!.tags).toContain("photo-index:0");

    await runWork(s, work, module);
    const complete = await listGallery(s, { kind: "photo", projectId: work.projectId });
    expect(complete).toHaveLength(2);
    expect(gateway.generate).toHaveBeenCalledTimes(3);
    expect(complete.map((item) => item.tags.find((tag) => tag.startsWith("photo-index:"))).sort()).toEqual(["photo-index:0", "photo-index:1"]);
  });

  it("improves batch prompts, locks a selected style, and resumes without regenerating", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const improvePrompt = vi.fn(async (prompt: string) => `Editorial: ${prompt}`);
    const style = STYLE_PACKS[0]!;
    const work = await workFor(s, PhotoWorkInput.parse({
      mode: "batch", prompt: "", batchPrompts: ["A kite", "A boat"], stylePackId: style.id, styleLock: true, improvePrompt: true, aspectRatio: "9:16", sizePreset: "large",
    }));
    const module = PhotoWorkModule({ store: s, gateway, improvePrompt });
    await runWork(s, work, module, {});
    expect(improvePrompt).toHaveBeenCalledTimes(2);
    expect(gateway.generate.mock.calls.map(([request]) => request.prompt)).toEqual([
      expect.stringContaining(`${style.promptPrefix}\nEditorial: A kite`),
      expect.stringContaining(`${style.promptPrefix}\nEditorial: A boat`),
    ]);
    expect(gateway.generate.mock.calls[0]![0]).toMatchObject({ aspectRatio: "9:16" });
    await runWork(s, work, module, { from: "generate" });
    expect(gateway.generate).toHaveBeenCalledTimes(2);
    expect((await listGallery(s, { kind: "photo", projectId: work.projectId })).length).toBe(2);
  });

  it("uses the default fake prompt agent and rejects malformed persisted work state", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const work = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair", improvePrompt: true }));
    const agentDeps: AgentDeps = { models: { "art-director": "claude-haiku-5-5" }, acp: [], log: vi.fn() };
    const onAgentResult = vi.fn();
    const signal = new AbortController().signal;
    await runWork(s, work, PhotoWorkModule({ store: s, gateway, agentDeps, onAgentResult }), { signal });
    expect(improveAgent).toHaveBeenCalled();
    expect(improveAgent.mock.calls.at(-1)).toEqual(["A chair", agentDeps, expect.objectContaining({ signal })]);
    expect(onAgentResult).toHaveBeenCalledWith(expect.objectContaining({ model: "fake:cheap", costUsd: 0.02 }));
    expect(gateway.generate.mock.calls[0]![0].prompt).toBe("AI: A chair");

    const invalid = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair" }));
    invalid.input.resolvedPrompts = [42];
    await new ProjectRepo(s).saveWork(invalid);
    await expect(runWork(s, invalid, PhotoWorkModule({ store: s, gateway }), { from: "generate" })).rejects.toThrow("hazırlanmış istem bulunamadı");
  });

  it("reuses a persisted improved prompt after the prompt stage was interrupted", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const work = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair", improvePrompt: true }));
    work.input.resolvedPrompts = ["Editorial chair photo"];
    await new ProjectRepo(s).saveWork(work);
    improveAgent.mockClear();
    await runWork(s, work, PhotoWorkModule({ store: s, gateway }), { only: "prompt" });
    expect(improveAgent).not.toHaveBeenCalled();
    expect(work.input.resolvedPrompts).toEqual(["Editorial chair photo"]);
  });

  it("rejects invalid output records, missing gateway files and missing stored bytes", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const validBase = { index: 0, prompt: "A chair", fileKey: "assets/x.png", mimeType: "image/png", providerId: "fake", costMicros: 0, cacheHit: false };
    const recordsToReject = [
      "bad", [null], [{}], [{ ...validBase, prompt: 0 }], [{ ...validBase, fileKey: 0 }],
      [{ ...validBase, mimeType: 0 }], [{ ...validBase, providerId: 0 }], [{ ...validBase, costMicros: "0" }], [{ ...validBase, cacheHit: 0 }],
    ];
    for (const records of recordsToReject) {
      const work = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair" }));
      work.input.resolvedPrompts = ["A chair"];
      work.input.photoOutputs = records;
      await new ProjectRepo(s).saveWork(work);
      await expect(runWork(s, work, PhotoWorkModule({ store: s, gateway }), { from: "generate" })).rejects.toThrow("çıktı kaydı geçersiz");
    }

    const noFile = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair" }));
    const emptyGateway = { generate: vi.fn(async () => ({ providerId: "fake", costMicros: 0, cacheHit: false, files: [] })) } as unknown as Pick<MediaGateway, "generate">;
    await expect(runWork(s, noFile, PhotoWorkModule({ store: s, gateway: emptyGateway }), {})).rejects.toThrow("çıktı döndürmedi");

    const missing = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair" }));
    const missingGateway = { generate: vi.fn(async () => ({ providerId: "fake", costMicros: 0, cacheHit: false, files: [{ key: "assets/missing.png", uri: "assets/missing.png", mimeType: "image/png" }] })) } as unknown as Pick<MediaGateway, "generate">;
    await expect(runWork(s, missing, PhotoWorkModule({ store: s, gateway: missingGateway }), {})).rejects.toThrow("depoda bulunamadı");
  });

  it("rejects unavailable locked styles and missing prepared prompts", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const invalidStyle = await workFor(s, { mode: "single", prompt: "A chair", styleLock: true, stylePackId: "not-a-pack" });
    await expect(runWork(s, invalidStyle, PhotoWorkModule({ store: s, gateway }), {})).rejects.toThrow("stil paketi bulunamadı");
    const module = PhotoWorkModule({ store: s, gateway });
    const invalidInput = await workFor(s, { mode: "single", prompt: "A chair", styleLock: true, stylePackId: "not-a-pack" });
    await expect(module.stages.brief!(invalidInput, { signal: undefined })).rejects.toThrow("stil paketi bulunamadı");
    await expect(module.stages.prompt!(invalidInput, { signal: undefined })).rejects.toThrow("stil paketi bulunamadı");
    for (const resolvedPrompts of [null, [], [42]]) {
      const missingPrompt = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair" }));
      missingPrompt.input.resolvedPrompts = resolvedPrompts;
      await new ProjectRepo(s).saveWork(missingPrompt);
      await expect(runWork(s, missingPrompt, module, { from: "generate" })).rejects.toThrow("hazırlanmış istem bulunamadı");
    }
  });
});
