import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CharacterIdentityCard, PhotoWorkInput, STYLE_PACKS } from "@ys/core";
import type { AgentDeps } from "@ys/agents";
import type { MediaGateway } from "@ys/media-gateway";
import { FsAssetStore } from "@ys/storage";
import { PhotoWorkModule } from "../src/photo.ts";
import { addGalleryItem, listGallery, ProjectRepo, runWork, type WorkState } from "../src/works.ts";
import { CharacterRepository } from "../src/characters.ts";
import { putSlotCard } from "./card-fixtures.ts";
import { watchForeignRecord } from "./gallery-reads.ts";
import { paperPosterRecipe } from "@ys/core";
import { saveCustomStyle } from "../src/custom-styles.ts";

const improveAgent = vi.hoisted(() => vi.fn(async (prompt: string, _deps?: unknown, hooks?: { signal?: AbortSignal; onResult?: (result: unknown) => void | Promise<void> }) => {
  await hooks?.onResult?.({ data: { prompt: `AI: ${prompt}` }, name: "art-director", model: "fake:cheap", costUsd: 0.02, durationMs: 5 });
  return `AI: ${prompt}`;
}));
const guessImage = vi.hoisted(() => vi.fn(async () => ({ data: { guess: "Mina", confidence: 9 }, name: "asset-guess", model: "fake", costUsd: 0.01, durationMs: 1 })));
const gateImage = vi.hoisted(() => vi.fn(async () => ({ data: { recognizable: 8, fidelity: 8, limbs: null as number | null, defects: [] as string[] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 })));
vi.mock("@ys/agents", () => ({ improvePhotoPrompt: improveAgent, assetGuess: guessImage, assetGate: gateImage, AgentError: class extends Error {} }));

const store = () => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-photo-")));

async function workFor(s: FsAssetStore, input: unknown): Promise<WorkState> {
  const repo = new ProjectRepo(s);
  const project = await repo.create("Photo test");
  const work = await repo.createWork(project.id, "photo", input as Record<string, unknown>);
  return work;
}

async function readyCharacter(s: FsAssetStore, projectId: string) {
  const characters = new CharacterRepository(s);
  const character = await characters.create({ name: "Mina", description: "Short dark hair, blue jacket", distinctive: ["silver earrings"] });
  const source = await new ProjectRepo(s).createWork(projectId, "character", {});
  const ids: string[] = [];
  for (let i = 0; i < 3; i++) {
    const item = await addGalleryItem(s, new Uint8Array([10 + i]), {
      media: "image", mimeType: "image/png", source: { kind: "character", projectId, workId: source.id, stage: "generate" },
      characterIds: [character.id], tags: [`view:${i}`],
    });
    ids.push(item.id);
  }
  const now = new Date().toISOString();
  const card = CharacterIdentityCard.parse({
    id: "mina-card", characterId: character.id, views: { front: ids[0], side: ids[1], back: ids[2] },
    expressions: Array.from({ length: 4 }, (_, i) => ({ id: `e${i}`, label: `expression ${i}`, itemId: ids[0]! })),
    poses: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, label: `pose ${i}`, itemId: ids[0]! })),
    status: "ready", createdAt: now, updatedAt: now,
  });
  await characters.saveIdentityCard(character.id, card);
  await characters.update(character.id, { referenceItemIds: ids });
  return character;
}

function fakeGateway(s: FsAssetStore) {
  let output = 0;
  const generate = vi.fn(async () => {
    const key = `assets/fake/${output++}.png`;
    await s.put(key, new Uint8Array([output]));
    return { providerId: "fake:image", costMicros: 0, priceKnown: false as const, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
  });
  return { generate } as unknown as Pick<MediaGateway, "generate"> & { generate: ReturnType<typeof vi.fn> };
}

describe("photo work module", () => {
  it("uses the saved custom style in the photo prompt and rejects a missing style", async () => {
    const s = store();
    const saved = await saveCustomStyle(s, paperPosterRecipe());
    const gateway = fakeGateway(s);
    const work = await workFor(s, { prompt: "A kite", customStyleId: saved.id });
    await runWork(s, work, PhotoWorkModule({ store: s, gateway }));
    expect(gateway.generate.mock.calls[0]![0].prompt).toContain(saved.recipe.promptPrefix);
    expect(gateway.generate.mock.calls[0]![0].prompt).toContain(`Palette: ${saved.recipe.palette.join(", ")}. Line style: ${saved.recipe.lineStyle}.`);
    // Sıkı bağlılıkta tarifin yasakları da gider.
    expect(gateway.generate.mock.calls[0]![0].negativePrompt).toBeUndefined();
    await runWork(s, await workFor(s, { prompt: "A boat", customStyleId: saved.id, styleLock: true }), PhotoWorkModule({ store: s, gateway }));
    expect(gateway.generate.mock.calls.at(-1)![0].negativePrompt).toBe(saved.recipe.negativeRules.join(", "));
    const missing = await workFor(s, { prompt: "A kite", customStyleId: "0".repeat(32) });
    await expect(runWork(s, missing, PhotoWorkModule({ store: s, gateway }))).rejects.toThrow();
  });
  it("sends a single t2i request through the gateway and writes a gallery item", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const work = await workFor(s, PhotoWorkInput.parse({ mode: "single", prompt: "A red bicycle", budgetUsd: 1 }));
    await runWork(s, work, PhotoWorkModule({ store: s, gateway }), {});
    expect(gateway.generate).toHaveBeenCalledTimes(1);
    expect(gateway.generate.mock.calls[0]![0]).toMatchObject({ capability: "t2i", prompt: "A red bicycle", aspectRatio: "1:1", sizePreset: "medium" });
    expect(await listGallery(s, { kind: "photo", projectId: work.projectId })).toHaveLength(1);
  });

  it("reads only this work's gallery records while drawing and reviewing (P4)", async () => {
    const s = store();
    const work = await workFor(s, PhotoWorkInput.parse({ mode: "variations", prompt: "A kite", count: 3, budgetUsd: 1 }));
    const opened = await watchForeignRecord(s, work.projectId, "photo");
    await runWork(s, work, PhotoWorkModule({ store: s, gateway: fakeGateway(s) }));
    expect(opened).toEqual([]);
  });

  it("creates prompt variations with distinct seeds and gallery parent links", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const work = await workFor(s, PhotoWorkInput.parse({ mode: "variations", prompt: "A kite", count: 3, budgetUsd: 1 }));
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
    const work = await workFor(s, PhotoWorkInput.parse({ mode: "batch", prompt: "", batchPrompts: ["A kite", "A boat"], budgetUsd: 1 }));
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
      mode: "batch", prompt: "", batchPrompts: ["A kite", "A boat"], stylePackId: style.id, styleLock: true, improvePrompt: true, aspectRatio: "9:16", sizePreset: "large", budgetUsd: 1,
    }));
    const module = PhotoWorkModule({ store: s, gateway, improvePrompt });
    await runWork(s, work, module, {});
    expect(improvePrompt).toHaveBeenCalledTimes(2);
    expect(gateway.generate.mock.calls.map(([request]) => request.prompt)).toEqual([
      expect.stringContaining(`${style.promptPrefix}\nEditorial: A kite`),
      expect.stringContaining(`${style.promptPrefix}\nEditorial: A boat`),
    ]);
    expect(gateway.generate.mock.calls[0]![0]).toMatchObject({ aspectRatio: "9:16", sizePreset: "large" });
    await runWork(s, work, module, { from: "generate" });
    expect(gateway.generate).toHaveBeenCalledTimes(2);
    expect((await listGallery(s, { kind: "photo", projectId: work.projectId })).length).toBe(2);
  });

  it("uses the default fake prompt agent and rejects malformed persisted work state", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const work = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair", improvePrompt: true, budgetUsd: 1 }));
    const agentDeps: AgentDeps = { models: { "art-director": "claude-haiku-5-5" }, acp: [], log: vi.fn() };
    const onAgentResult = vi.fn();
    const signal = new AbortController().signal;
    await runWork(s, work, PhotoWorkModule({ store: s, gateway, agentDeps, onAgentResult }), { signal });
    expect(improveAgent).toHaveBeenCalled();
    expect(improveAgent.mock.calls.at(-1)).toEqual(["A chair", expect.objectContaining({ ...agentDeps, onEvent: expect.any(Function) }), expect.objectContaining({ signal })]);
    expect(onAgentResult).toHaveBeenCalledWith(expect.objectContaining({ model: "fake:cheap", costUsd: 0.02 }));
    expect(gateway.generate.mock.calls[0]![0].prompt).toBe("AI: A chair");

    const invalid = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair", budgetUsd: 1 }));
    invalid.input.resolvedPrompts = [42];
    await new ProjectRepo(s).saveWork(invalid);
    await expect(runWork(s, invalid, PhotoWorkModule({ store: s, gateway }), { from: "generate" })).rejects.toThrow("hazırlanmış istem bulunamadı");
  });

  it("passes the model picked in the form to the prompt agent", async () => {
    const s = store();
    const work = await workFor(s, PhotoWorkInput.parse({ prompt: "A lamp", improvePrompt: true, budgetUsd: 1, agentModels: { "art-director": "claude-opus-5-6" } }));
    const agentDeps: AgentDeps = { models: { "art-director": "claude-haiku-5-5" }, acp: [], log: vi.fn() };
    await runWork(s, work, PhotoWorkModule({ store: s, gateway: fakeGateway(s), agentDeps }));
    expect(improveAgent.mock.calls.at(-1)![1]).toMatchObject({ models: { "art-director": "claude-opus-5-6" } });
  });

  it("uses a ready identity card for i2i and retries a failed photo gate within the media cap", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Character photo");
    const character = await readyCharacter(s, project.id);
    const scores = [{ recognizable: 4, limbs: 6 }, { recognizable: 8, limbs: 7 }];
    gateImage.mockImplementation(async () => ({ data: { ...(scores.shift() ?? { recognizable: 8, limbs: null }), fidelity: 8, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }) as never);
    const gateway = fakeGateway(s);
    const work = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina at a cafe", characterId: character.id, budgetUsd: 0.5, providerId: "fake:image", stylePackId: STYLE_PACKS[0]!.id, styleLock: true }));
    await runWork(s, work, PhotoWorkModule({ store: s, gateway }));
    expect(gateway.generate).toHaveBeenCalledTimes(2);
    expect(gateway.generate.mock.calls[0]![0]).toMatchObject({ capability: "i2i_multiref", refs: [expect.any(Object), expect.any(Object), expect.any(Object)] });
    expect(gateway.generate.mock.calls[0]![1].budgetCapMicros).toBe(500_000);
    expect((await listGallery(s, { kind: "photo", projectId: project.id })).map((item) => item.tags)).toContainEqual(expect.arrayContaining(["quality:passed"]));
    gateImage.mockReset();
    gateImage.mockImplementation(async () => ({ data: { recognizable: 8, fidelity: 8, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }));
  });

  it("scores an interrupted referenced photo without paying for another image and rejects missing bytes", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Interrupted photo");
    const character = await readyCharacter(s, project.id);
    const gateway = fakeGateway(s);
    const work = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina reading", characterId: character.id, budgetUsd: 1 }));
    await s.put("assets/interrupted.png", new Uint8Array([42]));
    work.input.resolvedPrompts = ["Mina reading"];
    work.input.photoOutputs = [{ index: 0, prompt: "Mina reading", fileKey: "assets/interrupted.png", mimeType: "image/png", providerId: "fake:image", costMicros: 10, cacheHit: true, attempts: 1 }];
    await new ProjectRepo(s).saveWork(work);
    await runWork(s, work, PhotoWorkModule({ store: s, gateway }), { only: "generate" });
    expect(gateway.generate).not.toHaveBeenCalled();
    expect((await listGallery(s, { kind: "photo", projectId: project.id }))[0]?.characterIds).toEqual([character.id]);

    const missing = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina outside", characterId: character.id, budgetUsd: 1 }));
    missing.input.resolvedPrompts = ["Mina outside"];
    missing.input.photoOutputs = [{ index: 0, prompt: "Mina outside", fileKey: "assets/missing.png", mimeType: "image/png", providerId: "fake:image", costMicros: 10, cacheHit: true, attempts: 1 }];
    await new ProjectRepo(s).saveWork(missing);
    await expect(runWork(s, missing, PhotoWorkModule({ store: s, gateway }), { only: "generate" })).rejects.toThrow("depoda bulunamadı");
  });

  it("does not exceed three paid draws when the best failed photo came from an earlier attempt", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Photo draw ceiling");
    const character = await readyCharacter(s, project.id);
    const scores = [6, 5, 4];
    gateImage.mockImplementation(async () => ({ data: { recognizable: scores.shift() ?? 4, fidelity: 8, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    const gateway = fakeGateway(s);
    const work = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina at sunset", characterId: character.id, budgetUsd: 1 }));
    work.input.resolvedPrompts = ["Mina at sunset"];
    await new ProjectRepo(s).saveWork(work);
    const module = PhotoWorkModule({ store: s, gateway });

    await expect(runWork(s, work, module, { only: "generate" })).rejects.toThrow("kalite kapısını geçemedi");
    expect(gateway.generate).toHaveBeenCalledTimes(3);
    await expect(runWork(s, work, module, { only: "generate" })).rejects.toThrow("kalite kapısını geçemedi");
    expect(gateway.generate).toHaveBeenCalledTimes(3);

    gateImage.mockReset();
    gateImage.mockImplementation(async () => ({ data: { recognizable: 8, fidelity: 8, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }));
  });

  it("passes no cap for legacy photo jobs without a budget, so the gateway asks before any paid call", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const work = await workFor(s, { prompt: "Legacy portrait" });
    expect(PhotoWorkInput.parse(work.input)).not.toHaveProperty("budgetUsd");
    work.input.resolvedPrompts = ["Legacy portrait"];
    await new ProjectRepo(s).saveWork(work);

    await runWork(s, work, PhotoWorkModule({ store: s, gateway }), { only: "generate" });
    const run = vi.mocked(gateway.generate).mock.calls[0]![1];
    expect(run.budgetCapMicros).toBeUndefined();
    expect(run.approvalCapMicros).toBeUndefined();
  });

  it("continues generation when scoring a persisted candidate does not pass", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Rescore failure");
    const character = await readyCharacter(s, project.id);
    const scores = [1, 8];
    gateImage.mockImplementation(async () => ({ data: { recognizable: scores.shift() ?? 8, fidelity: 8, limbs: null, defects: [] as string[] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    const gateway = fakeGateway(s);
    const work = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina at home", characterId: character.id, budgetUsd: 1 }));
    await s.put("assets/unscored.png", new Uint8Array([80]));
    work.input.resolvedPrompts = ["Mina at home"];
    work.input.photoOutputs = [{ index: 0, prompt: "Mina at home", fileKey: "assets/unscored.png", mimeType: "image/png", providerId: "fake", costMicros: 1, cacheHit: true, attempts: 1 }];
    await new ProjectRepo(s).saveWork(work);
    await runWork(s, work, PhotoWorkModule({ store: s, gateway }), { only: "generate" });
    expect(gateway.generate).toHaveBeenCalledTimes(1);
    expect((await listGallery(s, { kind: "photo", projectId: project.id }))[0]?.tags).toContain("quality:passed");
    gateImage.mockReset();
    gateImage.mockImplementation(async () => ({ data: { recognizable: 8, fidelity: 8, limbs: null, defects: [] as string[] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }));
  });

  it("keeps the best candidate apart from the one waiting for a score, so a resume picks what an unbroken run picks (E3)", async () => {
    const run = async (scores: (number | "crash")[], legacy = false) => {
      const s = store();
      const project = await new ProjectRepo(s).create("Interrupted scoring");
      const character = await readyCharacter(s, project.id);
      gateImage.mockImplementation(async () => {
        const next = scores.shift()!;
        if (next === "crash") throw new Error("scoring stopped");
        return { data: { recognizable: next, fidelity: 8, limbs: null, defects: [] as string[] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 };
      });
      const gateway = fakeGateway(s);
      const work = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina at home", characterId: character.id, budgetUsd: 1 }));
      work.input.resolvedPrompts = ["Mina at home"];
      await new ProjectRepo(s).saveWork(work);
      const module = PhotoWorkModule({ store: s, gateway });
      for (let i = 0; i < 4; i++) {
        const saved = (await new ProjectRepo(s).getWork(project.id, work.id))!;
        const error = await runWork(s, saved, module, { only: "generate" }).then(() => undefined, (e: Error) => e.message);
        if (error !== "scoring stopped") break;
        if (legacy) {
          // Eski kayıtta çekim sayacı yoktur.
          const old = (await new ProjectRepo(s).getWork(project.id, work.id))!;
          for (const kept of old.input.photoOutputs as Record<string, unknown>[]) { delete kept.draws; delete kept.attempts; }
          await new ProjectRepo(s).saveWork(old);
        }
      }
      const output = ((await new ProjectRepo(s).getWork(project.id, work.id))!.input.photoOutputs as Record<string, unknown>[])[0]!;
      delete output.galleryItemId;
      return { output, requests: gateway.generate.mock.calls.map(([request]) => request.prompt as string) };
    };
    const unbroken = await run([6, 5, 4]);
    const broken = await run([6, "crash", 5, 4]);
    expect(unbroken.output).toMatchObject({ fileKey: "assets/fake/0.png", scores: { recognizable: 6 }, draws: 3, passed: false });
    expect(broken.output).toEqual(unbroken.output);
    // Kesinti ne çekim sayısını ne de gönderilen tarifleri değiştirir.
    expect(broken.requests).toEqual(unbroken.requests);
    expect(broken.requests).toHaveLength(3);
    // Puan bekleyen geçerse en iyi olur; geçmeyen ama daha iyi olan da.
    expect((await run([4, "crash", 8])).output).toMatchObject({ fileKey: "assets/fake/1.png", passed: true, draws: 2 });
    expect((await run([4, "crash", 6, 5])).output).toMatchObject({ fileKey: "assets/fake/1.png", passed: false, draws: 3 });
    expect((await run(["crash", 8], true)).output).toMatchObject({ fileKey: "assets/fake/0.png", passed: true });
    gateImage.mockReset();
    gateImage.mockImplementation(async () => ({ data: { recognizable: 8, fidelity: 8, limbs: null, defects: [] as string[] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }));
  });

  it("requires a front view, resolves each referenced gallery item, skips passed persisted outputs and honors abort", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Card requirements");
    const character = await readyCharacter(s, project.id);
    const gateway = fakeGateway(s);
    const module = PhotoWorkModule({ store: s, gateway });
    const noCardCharacter = await new CharacterRepository(s).create({ name: "Ari", description: "Green hat" });
    const noCard = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Ari", characterId: noCardCharacter.id, budgetUsd: 1 }));
    await runWork(s, noCard, module, { until: "prompt" });
    await expect(runWork(s, noCard, module, { only: "generate" })).rejects.toThrow("Ari karakterinin gerçekçi görünümünde kullanılabilir bir ön görünüş yok");

    const ghost = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Ghost", characterId: "ghost", budgetUsd: 1 }));
    await runWork(s, ghost, module, { until: "prompt" });
    await expect(runWork(s, ghost, module, { only: "generate" })).rejects.toThrow("ghost");

    const characters = new CharacterRepository(s);
    const card = await characters.getIdentityCard(character.id);
    const brokenId = card!.views.front!;
    await s.delete(`gallery/items/${brokenId}.json`);
    const missingRef = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina", characterId: character.id, budgetUsd: 1 }));
    await runWork(s, missingRef, module, { until: "prompt" });
    await expect(runWork(s, missingRef, module, { only: "generate" })).rejects.toThrow("Karakter referansı galeride bulunamadı");

    const missingBytesCharacter = await readyCharacter(s, project.id);
    const missingBytesCard = await characters.getIdentityCard(missingBytesCharacter.id);
    const front = (await listGallery(s, { characterId: missingBytesCharacter.id })).find((item) => item.id === missingBytesCard?.views.front)!;
    await s.delete(front.key);
    const missingFront = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina portrait", characterId: missingBytesCharacter.id, budgetUsd: 1 }));
    await runWork(s, missingFront, module, { until: "prompt" });
    await expect(runWork(s, missingFront, module, { only: "generate" })).rejects.toThrow("Karakter referansı galeride bulunamadı");

    const ready = await readyCharacter(s, project.id);
    const persisted = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina", characterId: ready.id, budgetUsd: 1 }));
    await s.put("assets/passed.png", new Uint8Array([99]));
    persisted.input.resolvedPrompts = ["Mina"];
    persisted.input.photoOutputs = [{ index: 0, prompt: "Mina", fileKey: "assets/passed.png", mimeType: "image/png", providerId: "fake", costMicros: 0, cacheHit: true, attempts: 1, passed: true, scores: { recognizable: 8, fidelity: 8 } }];
    await new ProjectRepo(s).saveWork(persisted);
    await runWork(s, persisted, module, { only: "generate" });
    expect(gateway.generate).not.toHaveBeenCalled();

    const aborted = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina running", characterId: ready.id, budgetUsd: 1 }));
    await runWork(s, aborted, module, { until: "prompt" });
    await expect(module.stages.generate!(aborted, { signal: { aborted: true, reason: undefined } as AbortSignal })).rejects.toThrow("iptal");

    const noOutput = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina outdoors", characterId: ready.id, budgetUsd: 1 }));
    await runWork(s, noOutput, module, { until: "prompt" });
    const emptyGateway = { generate: vi.fn(async () => ({ providerId: "fake", costMicros: 0, cacheHit: false, files: [] })) } as unknown as Pick<MediaGateway, "generate">;
    await expect(runWork(s, noOutput, PhotoWorkModule({ store: s, gateway: emptyGateway }), { only: "generate" })).rejects.toThrow("çıktı döndürmedi");

    const missingBytes = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina indoors", characterId: ready.id, budgetUsd: 1 }));
    await runWork(s, missingBytes, module, { until: "prompt" });
    const missingGateway = { generate: vi.fn(async () => ({ providerId: "fake", costMicros: 0, cacheHit: false, files: [{ key: "assets/no-bytes.png", uri: "assets/no-bytes.png", mimeType: "image/png" }] })) } as unknown as Pick<MediaGateway, "generate">;
    await expect(runWork(s, missingBytes, PhotoWorkModule({ store: s, gateway: missingGateway }), { only: "generate" })).rejects.toThrow("depoda bulunamadı");
  });

  it("saves the best rejected photo after its bounded identity retries", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Rejected photo");
    const character = await readyCharacter(s, project.id);
    gateImage.mockImplementation(async () => ({ data: { recognizable: 1, fidelity: 1, limbs: null, defects: ["wrong identity"] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 }));
    const gateway = fakeGateway(s);
    const work = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina outside", characterId: character.id, budgetUsd: 1 }));
    await expect(runWork(s, work, PhotoWorkModule({ store: s, gateway }))).rejects.toThrow("kalite kapısını geçemedi");
    expect(gateway.generate).toHaveBeenCalledTimes(3);
    expect((await listGallery(s, { kind: "photo", projectId: project.id }))[0]?.tags).toContain("quality:rejected");
    await expect(runWork(s, work, PhotoWorkModule({ store: s, gateway }), { only: "review" })).rejects.toThrow("kalite kapısını geçemedi");
    gateImage.mockReset();
    gateImage.mockImplementation(async () => ({ data: { recognizable: 8, fidelity: 8, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }));
  });

  it("reuses a persisted improved prompt after the prompt stage was interrupted", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const work = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair", improvePrompt: true, budgetUsd: 1 }));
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
      const work = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair", budgetUsd: 1 }));
      work.input.resolvedPrompts = ["A chair"];
      work.input.photoOutputs = records;
      await new ProjectRepo(s).saveWork(work);
      await expect(runWork(s, work, PhotoWorkModule({ store: s, gateway }), { from: "generate" })).rejects.toThrow("çıktı kaydı geçersiz");
    }

    const noFile = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair", budgetUsd: 1 }));
    const emptyGateway = { generate: vi.fn(async () => ({ providerId: "fake", costMicros: 0, cacheHit: false, files: [] })) } as unknown as Pick<MediaGateway, "generate">;
    await expect(runWork(s, noFile, PhotoWorkModule({ store: s, gateway: emptyGateway }), {})).rejects.toThrow("çıktı döndürmedi");

    const missing = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair", budgetUsd: 1 }));
    const missingGateway = { generate: vi.fn(async () => ({ providerId: "fake", costMicros: 0, cacheHit: false, files: [{ key: "assets/missing.png", uri: "assets/missing.png", mimeType: "image/png" }] })) } as unknown as Pick<MediaGateway, "generate">;
    await expect(runWork(s, missing, PhotoWorkModule({ store: s, gateway: missingGateway }), {})).rejects.toThrow("depoda bulunamadı");
  });

  it("rejects unavailable locked styles and missing prepared prompts", async () => {
    const s = store();
    const gateway = fakeGateway(s);
    const invalidStyle = await workFor(s, { mode: "single", prompt: "A chair", styleLock: true, stylePackId: "not-a-pack", budgetUsd: 1 });
    await expect(runWork(s, invalidStyle, PhotoWorkModule({ store: s, gateway }), {})).rejects.toThrow("stil bulunamadı");
    const module = PhotoWorkModule({ store: s, gateway });
    const invalidInput = await workFor(s, { mode: "single", prompt: "A chair", styleLock: true, stylePackId: "not-a-pack", budgetUsd: 1 });
    await expect(module.stages.brief!(invalidInput, { signal: undefined })).rejects.toThrow("stil bulunamadı");
    await expect(module.stages.prompt!(invalidInput, { signal: undefined })).rejects.toThrow("stil bulunamadı");
    for (const resolvedPrompts of [null, [], [42]]) {
      const missingPrompt = await workFor(s, PhotoWorkInput.parse({ prompt: "A chair", budgetUsd: 1 }));
      missingPrompt.input.resolvedPrompts = resolvedPrompts;
      await new ProjectRepo(s).saveWork(missingPrompt);
      await expect(runWork(s, missingPrompt, module, { from: "generate" })).rejects.toThrow("hazırlanmış istem bulunamadı");
    }
  });

  it("routes photo and multiple character references through the gateway and records all selected characters", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Multiple references");
    const first = await readyCharacter(s, project.id);
    const second = await readyCharacter(s, project.id);
    const source = await new ProjectRepo(s).createWork(project.id, "photo", {});
    const photo = await addGalleryItem(s, new Uint8Array([22]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: source.id, stage: "generate" }, characterIds: [], tags: [] });
    const gateway = fakeGateway(s);
    const work = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina and Ari", characterIds: [first.id, second.id], referenceItemIds: [photo.id], budgetUsd: 1 }));

    await runWork(s, work, PhotoWorkModule({ store: s, gateway }));

    expect(gateway.generate.mock.calls[0]![0]).toMatchObject({ capability: "i2i_multiref", refs: [
      { role: "character" }, { role: "character" }, { role: "style" },
    ] });
    expect((await listGallery(s, { kind: "photo", projectId: project.id })).find((item) => item.source.workId === work.id)?.characterIds).toEqual([first.id, second.id]);
  });

  it("uses a gallery photo alone as an i2i style reference and rejects invalid references", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Photo reference only");
    const source = await new ProjectRepo(s).createWork(project.id, "photo", {});
    const photo = await addGalleryItem(s, new Uint8Array([22]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: source.id, stage: "generate" }, characterIds: [], tags: [] });
    const gateway = fakeGateway(s);
    const work = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "A red chair", referenceItemIds: [photo.id], budgetUsd: 1 }));
    await runWork(s, work, PhotoWorkModule({ store: s, gateway }));
    expect(gateway.generate.mock.calls[0]![0]).toMatchObject({ capability: "i2i_multiref", refs: [{ role: "style" }] });

    const invalid = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "A chair", referenceItemIds: ["missing-photo"], budgetUsd: 1 }));
    await expect(runWork(s, invalid, PhotoWorkModule({ store: s, gateway }))).rejects.toThrow("Seçili fotoğraf referansı bulunamadı");
    const nonImage = await addGalleryItem(s, new Uint8Array([3]), { media: "audio", mimeType: "audio/wav", source: { kind: "photo", projectId: project.id, workId: source.id, stage: "generate" }, characterIds: [], tags: [] });
    const wrongKind = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "A chair", referenceItemIds: [nonImage.id], budgetUsd: 1 }));
    await expect(runWork(s, wrongKind, PhotoWorkModule({ store: s, gateway }))).rejects.toThrow("Seçili fotoğraf referansı bulunamadı");

    const otherProject = await new ProjectRepo(s).create("Other project");
    const otherSource = await new ProjectRepo(s).createWork(otherProject.id, "photo", {});
    const otherPhoto = await addGalleryItem(s, new Uint8Array([9]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: otherProject.id, workId: otherSource.id, stage: "generate" }, characterIds: [], tags: [] });
    const crossProject = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "A chair", referenceItemIds: [otherPhoto.id], budgetUsd: 1 }));
    await expect(runWork(s, crossProject, PhotoWorkModule({ store: s, gateway }))).rejects.toThrow("Seçili fotoğraf referansı bulunamadı");

    const model3dPreview = await addGalleryItem(s, new Uint8Array([8]), { media: "image", mimeType: "image/png", source: { kind: "model3d", projectId: project.id, workId: source.id, stage: "build" }, characterIds: [], tags: [] });
    const wrongSourceKind = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "A chair", referenceItemIds: [model3dPreview.id], budgetUsd: 1 }));
    await expect(runWork(s, wrongSourceKind, PhotoWorkModule({ store: s, gateway }))).rejects.toThrow("Seçili fotoğraf referansı bulunamadı");
  });

  it("checks the quality gate for every selected character", async () => {
    const s = store();
    const project = await new ProjectRepo(s).create("Multi character gate");
    const first = await readyCharacter(s, project.id);
    const second = await readyCharacter(s, project.id);
    const gateway = fakeGateway(s);
    const work = await new ProjectRepo(s).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Mina and Ari", characterIds: [first.id, second.id], budgetUsd: 1 }));

    let gateCalls = 0;
    gateImage.mockImplementation(async () => {
      gateCalls++;
      return gateCalls % 2 === 1
        ? { data: { recognizable: 9, fidelity: 9, limbs: 9, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }
        : { data: { recognizable: 3, fidelity: 3, limbs: 3, defects: ["wrong second character"] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 };
    });

    await expect(runWork(s, work, PhotoWorkModule({ store: s, gateway }))).rejects.toThrow("kalite kapısını geçemedi");
    expect(gateCalls).toBeGreaterThanOrEqual(4);
    await expect(PhotoWorkModule({ store: s, gateway }).stages.review!(work, { signal: undefined })).rejects.toThrow("kalite kapısını geçemedi");
    gateImage.mockImplementation(async () => ({ data: { recognizable: 8, fidelity: 8, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0.01, durationMs: 1 }));
  });
});

describe("eksik ve kusurlu kartla fotoğraf", () => {
  const sent = async (specs: Parameters<typeof putSlotCard>[2]) => {
    const s = store();
    const { id, ids } = await putSlotCard(s, "Mina", specs);
    const work = await workFor(s, PhotoWorkInput.parse({ prompt: "Mina", characterIds: [id], budgetUsd: 1 }));
    const gateway = fakeGateway(s);
    await runWork(s, work, PhotoWorkModule({ store: s, gateway }), {});
    const bytes = async (key: string) => [...(await s.get(key))!];
    const gallery = new Map((await listGallery(s)).map((item) => [item.id, item]));
    const expected = async (...slots: string[]) => Promise.all(slots.map((slot) => bytes(gallery.get(ids[slot]!)!.key)));
    const refs = (gateway.generate.mock.calls as unknown as [{ refs: { bytes: Uint8Array }[] }][])[0]![0].refs.map((r) => [...r.bytes]);
    return { refs, expected };
  };
  it("yalnız önden görünümlü, onaysız kartla iş çalışır ve yalnız ön görünüş gider", async () => {
    const { refs, expected } = await sent([{ id: "front", color: "#c33" }]);
    expect(refs).toEqual(await expected("front"));
  });
  it("kusurlu görünüm referans olmaz; sağ yoksa sol gider", async () => {
    const { refs, expected } = await sent([{ id: "front", color: "#c33" }, { id: "right", color: "#3c3", flawed: true }, { id: "left", color: "#33c" }, { id: "back", color: "#cc3", flawed: true }]);
    expect(refs).toEqual(await expected("front", "left"));
  });
});
