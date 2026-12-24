import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isLocalizedError, Model3dWorkInput, paperPosterRecipe, STYLE_PACKS, type Model3dRecipe } from "@ys/core";
import type { Model3dPlanInput } from "@ys/agents";
import { FsAssetStore } from "@ys/storage";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import sharp from "sharp";
import { buildModel3dScene, disposeModel3dScene, exportModel3dGlb, isValidGlb } from "../src/model3d-glb.ts";
import { Model3dWorkModule } from "../src/model3d.ts";
import { customStylePrompt, saveCustomStyle } from "../src/custom-styles.ts";
import { addGalleryItem, listGallery, ProjectRepo, runWork, type WorkState } from "../src/works.ts";

const designAgent = vi.hoisted(() => vi.fn(async (input: { prompt: string }, _deps?: unknown, hooks?: { onResult?: (result: unknown) => Promise<void> | void }) => {
  const recipe = {
    title: input.prompt,
    summary: "Oak chest with brass bands and handle.",
    parts: [
    { name: "chest_base", kind: "box" as const, group: "body", position: { x: 0, y: 0.25, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 0.9, y: 0.5, z: 0.6 }, color: "#8b5a2b", roughness: 0.78, metalness: 0.05 },
    { name: "chest_lid", kind: "cylinder" as const, group: "lid", position: { x: 0, y: 0.5, z: 0 }, rotation: { x: 0, y: 0, z: Math.PI / 2 }, scale: { x: 0.6, y: 0.9, z: 0.6 }, color: "#704214", roughness: 0.72, metalness: 0.08 },
    { name: "lock_orb", kind: "sphere" as const, group: "body", position: { x: 0, y: 0.35, z: 0.31 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 0.08, y: 0.08, z: 0.05 }, color: "#c9a227", roughness: 0.3, metalness: 0.85 },
    { name: "corner_stud", kind: "cone" as const, position: { x: 0.44, y: 0.48, z: 0.29 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 0.05, y: 0.06, z: 0.05 }, color: "#c9a227", roughness: 0.3, metalness: 0.85 },
    { name: "front_ring", kind: "torus" as const, position: { x: 0, y: 0.28, z: 0.32 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 0.12, y: 0.12, z: 0.12 }, color: "#b59410", roughness: 0.25, metalness: 0.9 },
    ],
  } satisfies Model3dRecipe;
  await hooks?.onResult?.({ data: recipe, name: "model3d-designer", model: "claude-sonnet-5-5", costUsd: 0, durationMs: 1 });
  return recipe;
}));
vi.mock("@ys/agents", () => ({ designModel3d: designAgent }));

const store = () => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-model3d-")));

async function makeWork(s: FsAssetStore, input: Record<string, unknown>): Promise<WorkState> {
  const repo = new ProjectRepo(s);
  const project = await repo.create("3D Test");
  return repo.createWork(project.id, "model3d", input);
}

afterEach(() => {
  vi.restoreAllMocks();
  designAgent.mockClear();
  delete (globalThis as { FileReader?: typeof FileReader }).FileReader;
});

describe("model3d GLB kurulumu", () => {
  it("beş ilkel tür ve adlandırılmış gruplardan geçerli GLB üretir ve GLTFLoader ile geri okur", async () => {
    const recipe = await designAgent({ prompt: "Wooden Chest" });
    const bytes = await exportModel3dGlb(recipe);
    expect(isValidGlb(bytes)).toBe(true);
    expect(globalThis.FileReader).toBeUndefined();

    const gltf = await new GLTFLoader().parseAsync(bytes.slice().buffer as ArrayBuffer, "");
    const names: string[] = [];
    gltf.scene.traverse((obj) => {
      if (obj.name) names.push(obj.name);
    });
    expect(names).toEqual(expect.arrayContaining(["model3d", "body", "lid", "chest_base", "chest_lid", "lock_orb", "corner_stud", "front_ring"]));

    // Eşzamanlı dışa aktarımlar global FileReader yarışına girmez; hepsi bittikten sonra global temizlenir.
    const concurrent = await Promise.all([exportModel3dGlb(recipe), exportModel3dGlb(recipe), exportModel3dGlb(recipe)]);
    for (const entry of concurrent) expect(isValidGlb(entry)).toBe(true);
    expect(globalThis.FileReader).toBeUndefined();

    // @ys/pipeline/light three/model3d-glb sembollerini yeniden dışa aktarmaz.
    const light = await import("../src/light.ts") as Record<string, unknown>;
    expect(light.exportModel3dGlb).toBeUndefined();
    expect(light.buildModel3dScene).toBeUndefined();
    expect(light.isValidGlb).toBeUndefined();
    expect(light.Model3dWorkModule).toBeTypeOf("function");

    // Mevcut FileReader varsa şim yazılmaz ve korunur; geçersiz GLB/çıktı reddedilir.
    const existing = class {
      result: ArrayBuffer | null = null;
      onloadend: (() => void) | null = null;
      readAsArrayBuffer(blob: Blob): void {
        void blob.arrayBuffer().then((buf) => { this.result = buf; this.onloadend?.(); });
      }
    } as unknown as typeof FileReader;
    globalThis.FileReader = existing;
    expect(isValidGlb(await exportModel3dGlb(recipe))).toBe(true);
    expect(globalThis.FileReader).toBe(existing);

    const root = buildModel3dScene(recipe);
    disposeModel3dScene(root);
    expect(isValidGlb(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(isValidGlb(new Uint8Array(12))).toBe(false);

    vi.spyOn(GLTFExporter.prototype, "parseAsync").mockResolvedValueOnce({ json: true });
    await expect(exportModel3dGlb(recipe)).rejects.toSatisfy(isLocalizedError);
  });
});

describe("Model3dWorkModule", () => {
  it("plan → build aşamalarını çalıştırır, önizleme kapısında durur ve onayla incelemeyi tamamlar", async () => {
    const s = store();
    const pack = STYLE_PACKS[0]!;
    const logs: string[] = [];
    const work = await makeWork(s, Model3dWorkInput.parse({ prompt: "Wooden Chair", stylePackId: pack.id, agentModels: { "model3d-designer": "claude-haiku-5-5" } }));
    const mod = Model3dWorkModule({ store: s, log: (line) => logs.push(line) });

    const waiting = await runWork(s, work, mod, {});
    expect(waiting.done.plan).toBeDefined();
    expect(waiting.done.build).toBeDefined();
    expect(waiting.done.review).toBeUndefined();
    expect(waiting.waitingFor).toBe("preview");
    expect(designAgent).toHaveBeenCalledWith(expect.objectContaining({
      prompt: "Wooden Chair",
      styleName: pack.name.en,
      artStyle: pack.artStyle,
      palette: pack.palette,
    }), expect.objectContaining({ models: { "model3d-designer": "claude-haiku-5-5" } }), expect.any(Object));

    const gallery = await listGallery(s, { kind: "model3d", projectId: work.projectId });
    expect(gallery).toHaveLength(1);
    expect(gallery[0]).toMatchObject({
      media: "model3d",
      providerId: "claude:claude-sonnet-5-5",
      mimeType: "model/gltf-binary",
      stylePack: pack.id,
      tags: expect.arrayContaining(["model3d", "parts:5", "group:body", "group:lid"]),
    });

    // İkinci runWork çağrısı plan/build tekrar etmez ve yine onay bekler; from: "plan" mevcut tarifi korur.
    await runWork(s, waiting, mod, {});
    await runWork(s, waiting, mod, { from: "plan", until: "plan" });
    expect(designAgent).toHaveBeenCalledTimes(1);

    waiting.approved.preview = new Date().toISOString();
    await new ProjectRepo(s).saveWork(waiting);
    const completed = await runWork(s, waiting, mod, {});
    expect(completed.done.review).toBeDefined();
    expect(completed.waitingFor).toBeUndefined();
    expect(logs.length).toBe(3);

    // Stil paketi olmadan sıfırdan plan + build.
    const plain = await makeWork(s, Model3dWorkInput.parse({ prompt: "Simple Table" }));
    await runWork(s, plain, mod, { until: "build" });
    expect(plain.input.model3dOutput).toBeDefined();
  });

  it("özel palet ve sahte planModel ile idempotent çalışır ve mevcut galeri öğesini yeniden kullanır", async () => {
    const s = store();
    const work = await makeWork(s, Model3dWorkInput.parse({ prompt: "Lamp", paletteColors: ["#ffaa00"] }));
    const recipe = await designAgent({ prompt: "Lamp" });
    const planModel = vi.fn(async (_input: Model3dPlanInput) => recipe);
    const pre = await addGalleryItem(s, await exportModel3dGlb(recipe), {
      media: "model3d",
      mimeType: "model/gltf-binary",
      source: { kind: "model3d", projectId: work.projectId, workId: work.id, stage: "build" },
      characterIds: [],
      tags: ["model3d"],
    });
    const mod = Model3dWorkModule({ store: s, planModel });
    await runWork(s, work, mod, { until: "build" });
    expect(planModel).toHaveBeenCalledWith({ prompt: "Lamp", palette: ["#ffaa00"] }, expect.any(Object));
    expect((work.input.model3dOutput as { galleryItemId: string }).galleryItemId).toBe(pre.id);

    // Çıktı ve blob varken build tekrar çalıştırılırsa yeniden üretilmez.
    await runWork(s, work, mod, { from: "build", until: "build" });
    expect((await listGallery(s, { kind: "model3d", projectId: work.projectId }))).toHaveLength(1);
  });

  it("measures a selected photo palette locally and keeps its source on the 3D output", async () => {
    const s = store();
    const repo = new ProjectRepo(s);
    const project = await repo.create("3D palette source");
    const photoWork = await repo.createWork(project.id, "photo", {});
    const png = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 210, g: 42, b: 18 } } }).png().toBuffer());
    const photo = await addGalleryItem(s, png, { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: photoWork.id, stage: "generate" }, stylePack: STYLE_PACKS[0]!.id, characterIds: ["mina"], tags: [] });
    const recipe = await designAgent({ prompt: "Red lamp" });
    const planModel = vi.fn(async (_input: Model3dPlanInput) => recipe);
    const work = await repo.createWork(project.id, "model3d", Model3dWorkInput.parse({ prompt: "Red lamp", referenceItemId: photo.id }));

    await runWork(s, work, Model3dWorkModule({ store: s, planModel }), { until: "build" });

    expect(planModel.mock.calls[0]![0]).toMatchObject({ prompt: "Red lamp", palette: ["#d22a12"] });
    expect(planModel.mock.calls[0]![0].styleName).toBe(STYLE_PACKS[0]!.name.en);
    expect((await listGallery(s, { kind: "model3d", projectId: project.id }))[0]).toMatchObject({ characterIds: ["mina"], tags: expect.arrayContaining([`palette-reference:${photo.id}`]) });

    const characterWork = await new ProjectRepo(s).createWork(project.id, "model3d", Model3dWorkInput.parse({ prompt: "Mina lamp", characterId: "mina" }));
    characterWork.input.model3dRecipe = recipe;
    await new ProjectRepo(s).saveWork(characterWork);
    await runWork(s, characterWork, Model3dWorkModule({ store: s, planModel }), { only: "build" });
    expect((await listGallery(s, { kind: "model3d", projectId: project.id })).find((item) => item.source.workId === characterWork.id)?.characterIds).toEqual(["mina"]);
  });

  it("sends the user's own style to the designer, over the character's style", async () => {
    const s = store();
    const repo = new ProjectRepo(s);
    const project = await repo.create("Own style");
    const saved = await saveCustomStyle(s, paperPosterRecipe());
    const { CharacterRepository } = await import("../src/characters.ts");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue coat", stylePack: STYLE_PACKS[0]!.id, artStyle: "soft clay" });
    const recipe = await designAgent({ prompt: "Stool" });
    const planModel = vi.fn(async (_input: Model3dPlanInput) => recipe);
    const work = await repo.createWork(project.id, "model3d", Model3dWorkInput.parse({ prompt: "Stool", customStyleId: saved.id, characterId: character.id }));

    await runWork(s, work, Model3dWorkModule({ store: s, planModel }), { until: "build" });

    expect(planModel.mock.calls[0]![0]).toEqual({ prompt: "Stool", styleName: saved.recipe.name, artStyle: customStylePrompt(saved.recipe), palette: saved.recipe.palette });
    const [item] = await listGallery(s, { kind: "model3d", projectId: project.id });
    expect(item!.stylePack).toBeUndefined();
  });

  it("keeps the picked colours over the own style's palette, in the style text too", async () => {
    const s = store();
    const saved = await saveCustomStyle(s, paperPosterRecipe());
    const recipe = await designAgent({ prompt: "Stool" });
    const planModel = vi.fn(async (_input: Model3dPlanInput) => recipe);
    const work = await makeWork(s, { prompt: "Stool", customStyleId: saved.id, paletteColors: ["#ffaa00"] });

    await runWork(s, work, Model3dWorkModule({ store: s, planModel }), { only: "plan" });

    expect(planModel.mock.calls[0]![0]).toMatchObject({ palette: ["#ffaa00"], artStyle: customStylePrompt({ ...saved.recipe, palette: ["#ffaa00"] }) });
  });

  it("does not take the reference picture's style pack when an own style is picked", async () => {
    const s = store();
    const repo = new ProjectRepo(s);
    const project = await repo.create("Own style and photo");
    const saved = await saveCustomStyle(s, paperPosterRecipe());
    const png = new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 210, g: 42, b: 18 } } }).png().toBuffer());
    const photoWork = await repo.createWork(project.id, "photo", {});
    const photo = await addGalleryItem(s, png, { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: photoWork.id, stage: "generate" }, stylePack: STYLE_PACKS[0]!.id, characterIds: [], tags: [] });
    const recipe = await designAgent({ prompt: "Stool" });
    const planModel = vi.fn(async (_input: Model3dPlanInput) => recipe);
    const work = await repo.createWork(project.id, "model3d", Model3dWorkInput.parse({ prompt: "Stool", customStyleId: saved.id, referenceItemId: photo.id }));

    await runWork(s, work, Model3dWorkModule({ store: s, planModel }), { until: "build" });

    expect(planModel.mock.calls[0]![0]).toMatchObject({ styleName: saved.recipe.name, palette: ["#d22a12"] });
    expect((await listGallery(s, { kind: "model3d", projectId: project.id }))[0]!.stylePack).toBeUndefined();
  });

  it("stops before the designer when the own style is gone, but still builds a planned recipe", async () => {
    const s = store();
    const recipe = await designAgent({ prompt: "Stool" });
    const planModel = vi.fn(async (_input: Model3dPlanInput) => recipe);
    const mod = Model3dWorkModule({ store: s, planModel });
    const work = await makeWork(s, { prompt: "Stool", customStyleId: "f".repeat(32) });

    await expect(runWork(s, work, mod, { until: "build" })).rejects.toMatchObject({ text: { key: "err.model3d.stylePack" } });
    expect(planModel).not.toHaveBeenCalled();

    const planned = await makeWork(s, { prompt: "Stool", customStyleId: "f".repeat(32), model3dRecipe: recipe });
    await runWork(s, planned, mod, { until: "build" });
    expect(planned.input.model3dOutput).toBeDefined();
  });

  it("uses character style metadata and rejects missing or non-image palette references", async () => {
    const s = store();
    const repo = new ProjectRepo(s);
    const project = await repo.create("Character style");
    const { CharacterRepository } = await import("../src/characters.ts");
    const character = await new CharacterRepository(s).create({ name: "Mina", description: "Blue coat", artStyle: "soft clay" });
    const recipe = await designAgent({ prompt: "Mina figure" });
    const planModel = vi.fn(async (_input: Model3dPlanInput) => recipe);
    const work = await repo.createWork(project.id, "model3d", Model3dWorkInput.parse({ prompt: "Mina figure", characterId: character.id }));
    await runWork(s, work, Model3dWorkModule({ store: s, planModel }), { only: "plan" });
    expect(planModel.mock.calls[0]![0]).toMatchObject({ styleName: "Mina", artStyle: "soft clay" });

    const plainBuild = await repo.createWork(project.id, "model3d", Model3dWorkInput.parse({ prompt: "Plain lamp" }));
    plainBuild.input.model3dRecipe = recipe;
    await repo.saveWork(plainBuild);
    await runWork(s, plainBuild, Model3dWorkModule({ store: s, planModel }), { only: "build" });
    expect((await listGallery(s, { kind: "model3d", projectId: project.id })).find((item) => item.source.workId === plainBuild.id)?.characterIds).toEqual([]);

    const missingCharacter = await repo.createWork(project.id, "model3d", Model3dWorkInput.parse({ prompt: "Missing", characterId: "missing" }));
    await expect(runWork(s, missingCharacter, Model3dWorkModule({ store: s, planModel }), { only: "plan" })).rejects.toSatisfy(isLocalizedError);

    const audioWork = await repo.createWork(project.id, "photo", {});
    const audio = await addGalleryItem(s, new Uint8Array([1]), { media: "audio", mimeType: "audio/wav", source: { kind: "photo", projectId: project.id, workId: audioWork.id, stage: "generate" }, characterIds: [], tags: [] });
    const wrongKind = await repo.createWork(project.id, "model3d", Model3dWorkInput.parse({ prompt: "Audio palette", referenceItemId: audio.id }));
    await expect(runWork(s, wrongKind, Model3dWorkModule({ store: s, planModel }), { only: "plan" })).rejects.toSatisfy(isLocalizedError);

    const photoWork = await repo.createWork(project.id, "photo", {});
    const photo = await addGalleryItem(s, new Uint8Array([1]), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: photoWork.id, stage: "generate" }, characterIds: [], tags: [] });
    await s.delete(photo.key);
    const missingBytes = await repo.createWork(project.id, "model3d", Model3dWorkInput.parse({ prompt: "Missing image", referenceItemId: photo.id }));
    await expect(runWork(s, missingBytes, Model3dWorkModule({ store: s, planModel }), { only: "plan" })).rejects.toSatisfy(isLocalizedError);
  });

  it("eksik tarif, geçersiz stil paketi, bozuk tarif ve eksik/bozuk GLB hatalarını yakalar", async () => {
    const s = store();
    const mod = Model3dWorkModule({ store: s, planModel: async () => ({ invalid: true }) as unknown as Model3dRecipe });

    const badStyle = await makeWork(s, { prompt: "Chair", stylePackId: "non-existent" });
    await expect(runWork(s, badStyle, mod, { only: "plan" })).rejects.toSatisfy(isLocalizedError);

    const badRecipe = await makeWork(s, { prompt: "Chair" });
    await expect(runWork(s, badRecipe, mod, { only: "plan" })).rejects.toSatisfy(isLocalizedError);

    const noRecipe = await makeWork(s, { prompt: "Chair" });
    await expect(runWork(s, noRecipe, mod, { only: "build" })).rejects.toSatisfy(isLocalizedError);

    const noOutput = await makeWork(s, { prompt: "Chair" });
    noOutput.approved.preview = "now";
    await new ProjectRepo(s).saveWork(noOutput);
    await expect(runWork(s, noOutput, mod, { only: "review" })).rejects.toSatisfy(isLocalizedError);

    const missingBlob = await makeWork(s, {
      prompt: "Chair",
      model3dOutput: { fileKey: "gallery/blobs/missing.glb", mimeType: "model/gltf-binary", bytes: 100, partsCount: 1, groups: [] },
    });
    missingBlob.approved.preview = "now";
    await new ProjectRepo(s).saveWork(missingBlob);
    await expect(runWork(s, missingBlob, mod, { only: "review" })).rejects.toSatisfy(isLocalizedError);

    await s.put("gallery/blobs/corrupt.glb", new Uint8Array([0, 1, 2, 3, 4]));
    const corruptBlob = await makeWork(s, {
      prompt: "Chair",
      model3dOutput: { fileKey: "gallery/blobs/corrupt.glb", mimeType: "model/gltf-binary", bytes: 5, partsCount: 1, groups: [] },
    });
    corruptBlob.approved.preview = "now";
    await new ProjectRepo(s).saveWork(corruptBlob);
    await expect(runWork(s, corruptBlob, mod, { only: "review" })).rejects.toSatisfy(isLocalizedError);
  });
});
