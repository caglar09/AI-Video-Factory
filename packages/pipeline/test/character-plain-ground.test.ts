import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { styleFromPack, stylePackOf } from "@ys/core";
import type { GenerationRequest, MediaGateway } from "@ys/media-gateway";
import { FsAssetStore } from "@ys/storage";
import { loadCardCharacter } from "../src/card-refs.ts";
import { applyCharacterWorkAction, CharacterWorkModule } from "../src/character-work.ts";
import { CharacterRepository } from "../src/characters.ts";
import { GameAssetWorkModule } from "../src/game-asset-work.ts";
import { ProjectRepo, runWork, type WorkState } from "../src/works.ts";

vi.mock("@ys/agents", () => ({
  AgentError: class extends Error {},
  assetGuess: vi.fn(async () => ({ data: { guess: "Mina", confidence: 9 }, name: "asset-guess", model: "fake", costUsd: 0, durationMs: 1 })),
  assetGate: vi.fn(async () => ({ data: { recognizable: 9, fidelity: 9, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 })),
  describeFromPhotos: vi.fn(),
}));

/** Yeni karakter işi tek karakteri düz zeminde ister; var olan iş ve video karesi eskisi gibi kalır. */

const synthwave = stylePackOf("synthwave")!;
const SCENE = /dark purple background|retro grid|sunset/;

async function setup() {
  const s = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-ground-")));
  const repo = new ProjectRepo(s);
  const characters = new CharacterRepository(s);
  const project = await repo.create("Zemin");
  const open = (characterId: string, input: Record<string, unknown> = {}) => repo.createWork(project.id, "character", { characterId, slots: [], budgetUsd: 1, ...input });
  const prompts = async (work: WorkState) => {
    let n = 0;
    const generate = vi.fn(async (_request: GenerationRequest) => {
      const key = `assets/ground/${work.id}-${n++}.png`;
      await s.put(key, new Uint8Array([n]));
      return { providerId: "fake", costMicros: 0, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
    });
    await runWork(s, work, CharacterWorkModule({ store: s, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> }));
    return generate.mock.calls.map(([request]) => request.prompt!);
  };
  /** Kullanıcının ana resmi seçmesi: iş istenen görünümleri çizmek üzere yeniden açılır. */
  const selectMain = async (work: WorkState) => {
    const waiting = (await repo.getWork(project.id, work.id))!;
    const { work: next } = await applyCharacterWorkAction(s, waiting, { action: "select-main", itemId: (waiting.input.mainCandidates as string[])[0] });
    await repo.saveWork(next);
    return prompts(next);
  };
  return { s, repo, characters, project, open, prompts, selectMain };
}

const HEAD = "Mina: Blue coat. Distinctive features: Blue coat. front view facing the camera, neutral expression. Keep the same character identity, face, hair, colors and clothing.";

describe("karakter isteminde sahne yok", () => {
  it("yeni iş paketin sahnesiz tarifini ve düz zemini yazar; kayıtlı stil ve video karesinin stili değişmez", async () => {
    const t = await setup();
    // Karakterin kayıtlı başka bir stil cümlesi var; iş synthwave adını veriyor: video karesi işin kayıtlı cümlesini okur.
    const mina = await t.characters.create({ name: "Mina", description: "Blue coat", stylePack: "flat-explainer", artStyle: "gouache on paper" });
    const work = await t.open(mina.id, { stylePackId: "synthwave", plainGround: false });
    expect(work.input).toMatchObject({ plainGround: true, artStyle: synthwave.promptPrefix });
    const [prompt] = await t.prompts(work);
    expect(prompt).toBe(`${HEAD} Art style: ${synthwave.character.look}. Show one single character only, alone on a plain dark purple ground: no scene, no scenery, no text.`);
    expect(prompt).not.toMatch(SCENE);

    // Kartlı karakterin video karesine geçen stili kayıtlı cümledir; bölümün stil kitabı da aynıdır.
    await t.selectMain(work);
    expect((await loadCardCharacter(t.s, mina.id)).artStyle).toBe(synthwave.promptPrefix);
    expect(styleFromPack(synthwave).promptPrefix).toMatch(SCENE);
  });

  it("alanı taşımayan eski iş eski istemiyle sürer", async () => {
    const t = await setup();
    const mina = await t.characters.create({ name: "Mina", description: "Blue coat", stylePack: "synthwave" });
    const work = await t.open(mina.id);
    delete work.input.plainGround;
    await t.repo.saveWork(work);
    const [prompt] = await t.prompts(work);
    expect(prompt).toBe(`${HEAD} Art style: ${synthwave.promptPrefix}.`);
  });

  it("paketin kısa stil adı da değişir; kullanıcının yazdığı stil cümlesi kalır; tarifsiz pakete yalnız zemin kuralı eklenir", async () => {
    const t = await setup();
    const bank = await t.characters.create({ name: "Mina", description: "Blue coat", stylePack: "synthwave", artStyle: synthwave.artStyle });
    expect((await t.prompts(await t.open(bank.id)))[0]).toContain(`Art style: ${synthwave.character.look}. Show`);
    const written = await t.characters.create({ name: "Mina", description: "Blue coat", stylePack: "synthwave", artStyle: "gouache on paper" });
    expect((await t.prompts(await t.open(written.id)))[0]).toContain("Art style: gouache on paper. Show one single character only, alone on a plain ground:");
    const flat = await t.characters.create({ name: "Mina", description: "Blue coat", stylePack: "flat-explainer" });
    expect((await t.prompts(await t.open(flat.id)))[0]).toBe(`${HEAD} Art style: ${stylePackOf("flat-explainer")!.promptPrefix}. Show one single character only, alone on a plain ground: no scene, no scenery, no text.`);
    const none = await t.characters.create({ name: "Mina", description: "Blue coat" });
    expect((await t.prompts(await t.open(none.id)))[0]).toBe(`${HEAD} Show one single character only, alone on a plain ground: no scene, no scenery, no text.`);
  });

  it("kullanıcının notu ve özel görünümün istediği, kuralın istisnasıdır", async () => {
    const t = await setup();
    const mina = await t.characters.create({ name: "Mina", description: "Blue coat" });
    const rule = "no scene, no scenery, no text beyond what the view or the user's note above asks for.";
    expect((await t.prompts(await t.open(mina.id, { mainNote: "holding a sign" })))[0]).toContain(`Note from the user: holding a sign. Show one single character only, alone on a plain ground: ${rule}`);

    const work = await t.open(mina.id, { slots: ["custom-1", "right"], customSlots: [{ slotId: "custom-1", label: "At the desk" }] });
    const [main] = await t.prompts(work);
    expect(main).not.toContain("beyond what");
    const views = await t.selectMain(work);
    expect(views.find((p) => p.includes("RIGHT edge"))).not.toContain("beyond what");
    expect(views.find((p) => p.includes("At the desk"))).toContain(rule);
  });
});

describe("oyun görselinde stil kilidi", () => {
  const prompt = async (styleLockId: string, old = false) => {
    const t = await setup();
    const state = await t.repo.createWork(t.project.id, "game-asset", { projectId: t.project.id, assetType: "item", names: ["potion"], styleLockId, maxCostMicroUsd: 100 });
    if (old) delete state.input.plainGround;
    const module = GameAssetWorkModule({ store: t.s, gateway: { generate: vi.fn() } });
    await module.stages.prompt!(state, {});
    return (state.input.resolvedPrompts as string[])[0]!;
  };

  it("yeni iş sahnesiz tarifi kendi zeminiyle kullanır; eski iş ve tarifsiz paket değişmez", async () => {
    expect(await prompt("synthwave")).toMatch(new RegExp(`^${synthwave.character.look}\nitem: potion\\. .*Isolated on a solid #ff00ff background\\.$`));
    expect((await prompt("synthwave", true)).startsWith(`${synthwave.promptPrefix}\n`)).toBe(true);
    expect((await prompt("flat-explainer")).startsWith(`${stylePackOf("flat-explainer")!.promptPrefix}\n`)).toBe(true);
  });
});
