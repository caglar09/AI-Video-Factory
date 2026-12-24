import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { msg, paperPosterRecipe, stylePackOf, withCardSlots, type CharacterIdentityCard } from "@ys/core";
import { NoProviderError, type MediaGateway } from "@ys/media-gateway";
import { FsAssetStore, putJson } from "@ys/storage";
import { loadCardCharacter } from "../src/card-refs.ts";
import { CharacterWorkModule } from "../src/character-work.ts";
import { CharacterRepository, leftOutMascots } from "../src/characters.ts";
import { customStylePrompt, saveCustomStyle } from "../src/custom-styles.ts";
import { acceptDrawing } from "../src/drawings.ts";
import { addGalleryItem, ProjectRepo, runWork } from "../src/works.ts";
import { png } from "./card-fixtures.ts";

vi.mock("@ys/agents", () => ({
  AgentError: class extends Error {},
  assetGuess: vi.fn(async () => ({ data: { guess: "Mina", confidence: 9 }, name: "asset-guess", model: "fake", costUsd: 0, durationMs: 1 })),
  assetGate: vi.fn(async () => ({ data: { recognizable: 9, fidelity: 9, limbs: null, defects: [] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1 })),
  describeFromPhotos: vi.fn(),
}));

/**
 * Karakterin stili her yeni görünüm işine taşınır; onaylı fotoğraf görünümünde çizimi de referans gider.
 * Var olan işler eskisi gibi sürer.
 */

const store = () => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-style-")));
const pack = (id: string) => stylePackOf(id)!.promptPrefix;
const hex = "d7".padEnd(32, "0");
const drawingKey = `library/vector/character/${hex}.svg`;
const SVG = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 520'><rect width='400' height='520' fill='#a33'/></svg>";

async function acceptedDrawing(s: FsAssetStore, meta: { pack: string; artStyle: string } = { pack: "ottoman-miniature", artStyle: "" }): Promise<string> {
  const rejected = `library/vector/character/${hex}.rejected.svg`;
  await s.put(rejected, new TextEncoder().encode(SVG));
  await putJson(s, `${rejected}.json`, {
    realHeight: 1.7,
    identity: { name: "Evliya", description: "Turban, red kaftan", lineStyle: "outline", episodes: [], ...meta },
    check: { kind: "character", name: "Evliya", guess: "a man", recognizable: 5, limbs: 5, passed: false, defects: ["arms"], attempts: 3, sources: [], refs: [], rejectedKey: rejected },
    draw: { at: "2026-12-24T10:00:00.000Z", notes: [] },
  });
  await acceptDrawing(s, hex);
  return hex;
}

type Request = { capability: string; prompt: string; refs?: { bytes: Uint8Array; mimeType: string }[] };

function fakeGateway(s: FsAssetStore, fail?: (request: Request) => Error | undefined) {
  let n = 0;
  const generate = vi.fn(async (request: Request, _run?: unknown) => {
    const error = fail?.(request);
    if (error) throw error;
    const key = `assets/style/${n++}.png`;
    await s.put(key, new Uint8Array([n]));
    return { providerId: "fake", costMicros: 0, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
  });
  return { generate, gateway: { generate } as unknown as Pick<MediaGateway, "generate"> };
}

async function setup() {
  const s = store();
  const repo = new ProjectRepo(s);
  const characters = new CharacterRepository(s);
  const project = await repo.create("Stil");
  const open = (characterId: string, input: Record<string, unknown> = {}) => repo.createWork(project.id, "character", { characterId, slots: [], budgetUsd: 1, ...input });
  const draw = async (work: Awaited<ReturnType<typeof open>>, fail?: (request: Request) => Error | undefined) => {
    const { gateway, generate } = fakeGateway(s, fail);
    await runWork(s, work, CharacterWorkModule({ store: s, gateway }));
    return generate;
  };
  return { s, repo, characters, project, open, draw };
}

describe("karakterin stili yeni işe taşınır", () => {
  it("iş stil adlandırmazsa karakterin paketini alır; iş açıldıktan sonra karakter değişse de aynı kalır", async () => {
    const t = await setup();
    const mina = await t.characters.create({ name: "Mina", description: "Blue coat", stylePack: "ottoman-miniature" });
    const work = await t.open(mina.id);
    expect(work.input).toMatchObject({ stylePackId: "ottoman-miniature", artStyle: pack("ottoman-miniature") });
    await t.characters.update(mina.id, { stylePack: "flat-explainer" });
    const generate = await t.draw(work);
    expect(generate.mock.calls[0]![0].prompt).toContain(`Art style: ${pack("ottoman-miniature")}.`);
  });

  it("kendi stili olan karakterin işi o stili taşır", async () => {
    const t = await setup();
    const saved = await saveCustomStyle(t.s, paperPosterRecipe());
    const mina = await t.characters.create({ name: "Mina", description: "Blue coat", customStyleId: saved.id });
    const work = await t.open(mina.id);
    expect(work.input).toMatchObject({ customStyleId: saved.id, artStyle: customStylePrompt(saved.recipe) });
    const generate = await t.draw(work);
    expect(generate.mock.calls[0]![0].prompt).toContain(saved.recipe.promptPrefix);
  });

  it("işte açıkça seçilen stil kazanır; adı verilen paket karakterinkiyse serbest stil cümlesi kalır", async () => {
    const t = await setup();
    const mina = await t.characters.create({ name: "Mina", description: "Blue coat", stylePack: "ottoman-miniature", artStyle: "gouache on paper" });
    expect((await t.open(mina.id, { stylePackId: "flat-explainer" })).input.artStyle).toBe(pack("flat-explainer"));
    expect((await t.open(mina.id, { stylePackId: "ottoman-miniature" })).input.artStyle).toBe("gouache on paper");
    const saved = await saveCustomStyle(t.s, paperPosterRecipe());
    expect((await t.open(mina.id, { customStyleId: saved.id })).input.artStyle).toBe(customStylePrompt(saved.recipe));
  });

  it("adı verilen kendi stil yoksa işe stil yazılmaz; karakterin silinmiş kendi stili yerine paketi geçer", async () => {
    const t = await setup();
    const mina = await t.characters.create({ name: "Mina", description: "Blue coat", stylePack: "ottoman-miniature", customStyleId: "0".repeat(32) });
    expect((await t.open(mina.id, { customStyleId: "1".repeat(32) })).input).not.toHaveProperty("artStyle");
    expect((await t.open(mina.id)).input).toMatchObject({ stylePackId: "ottoman-miniature", artStyle: pack("ottoman-miniature") });
  });

  it("stilsiz karakterde istem stil cümlesi taşımaz ve istemcinin yazdığı iş alanları atılır", async () => {
    const t = await setup();
    const mina = await t.characters.create({ name: "Mina", description: "Blue coat" });
    const work = await t.open(mina.id, { artStyle: "client text", drawingRef: true });
    expect(work.input).toMatchObject({ artStyle: "" });
    expect(work.input).not.toHaveProperty("drawingRef");
    const generate = await t.draw(work);
    expect(generate.mock.calls[0]![0].prompt).not.toContain("Art style:");
  });
});

describe("ilk işte seçilen stil karaktere yazılır", () => {
  it("kendi stili kaydedilir ve sonraki iş onu alır; sonraki seçim kaydı değiştirmez", async () => {
    const t = await setup();
    const saved = await saveCustomStyle(t.s, paperPosterRecipe());
    const mina = await t.characters.create({ name: "Mina", description: "Blue coat" });
    await t.open(mina.id, { customStyleId: saved.id });
    expect((await t.characters.get(mina.id))!.customStyleId).toBe(saved.id);
    expect((await t.open(mina.id)).input.customStyleId).toBe(saved.id);
    await t.open(mina.id, { stylePackId: "flat-explainer" });
    expect((await t.characters.get(mina.id))!.stylePack).toBeUndefined();
  });

  it("hazır paket kaydedilir; olmayan stil ve kartlı karakter kayda yazılmaz", async () => {
    const t = await setup();
    const packed = await t.characters.create({ name: "Ada", description: "Red coat" });
    await t.open(packed.id, { stylePackId: "flat-explainer" });
    expect((await t.characters.get(packed.id))!.stylePack).toBe("flat-explainer");
    const unknown = await t.characters.create({ name: "Eda", description: "Red coat" });
    await t.open(unknown.id, { customStyleId: "2".repeat(32) });
    await t.open(unknown.id, { stylePackId: "removed-pack" });
    const after = (await t.characters.get(unknown.id))!;
    expect(after.stylePack ?? after.customStyleId).toBeUndefined();
    const carded = await t.characters.create({ name: "Can", description: "Red coat" });
    await t.characters.update(carded.id, { identityCardId: "card-1" });
    await t.open(carded.id, { stylePackId: "flat-explainer" });
    expect((await t.characters.get(carded.id))!.stylePack).toBeUndefined();
  });
});

describe("onaylı fotoğraf görünümünde çizim referansı", () => {
  it.each(["drawing", "realistic"] as const)("%s seçiminde ana resim adaylarına çizim gider, görünümlere gitmez", async (look) => {
    const t = await setup();
    const id = await acceptedDrawing(t.s);
    const work = await t.open(id, { photoLook: look });
    expect(work.input.drawingRef).toBe(true);
    const generate = await t.draw(work);
    expect(generate).toHaveBeenCalledTimes(2);
    for (const [request] of generate.mock.calls) {
      expect(request.capability).toBe("i2i_multiref");
      expect(request.refs).toHaveLength(1);
      expect(request.refs![0]!.mimeType).toMatch(/^image\//);
      expect(request.prompt).toContain("drawing of this character");
    }
  });

  it("yüklenen fotoğraflarla birlikte çizim ilk sırada gider; xmlns'siz eski çizim de rasterlenir", async () => {
    const t = await setup();
    const id = await acceptedDrawing(t.s);
    await t.s.put(drawingKey, new TextEncoder().encode("<svg viewBox='0 0 400 520'><rect width='400' height='520'/></svg>"));
    const photo = await addGalleryItem(t.s, await png("#123"), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: "proj-1", workId: "work-1", stage: "upload" }, characterIds: [], tags: [] });
    await t.characters.update(id, { referenceItemIds: [photo.id] });
    const generate = await t.draw(await t.open(id, { photoLook: "drawing" }));
    const refs = generate.mock.calls[0]![0].refs!;
    expect(refs).toHaveLength(2);
    expect(Buffer.from(refs[1]!.bytes).equals(Buffer.from(await t.s.get(photo.key) as Uint8Array))).toBe(true);
  });

  it("referans alan servis yoksa çizimsiz üretir ve bunu yazar", async () => {
    const t = await setup();
    const id = await acceptedDrawing(t.s);
    const work = await t.open(id, { photoLook: "drawing" });
    const generate = await t.draw(work, (request) => request.refs?.length ? new NoProviderError(msg("gw.noProvider", { capability: "i2i_multiref", detail: "-" })) : undefined);
    const sent = generate.mock.calls.filter(([request]) => !request.refs?.length);
    expect(sent).toHaveLength(2);
    expect(sent[0]![0].prompt).not.toContain("drawing of this character");
    expect(JSON.stringify(work.activity)).toContain("log.character.drawingSkipped");
  });

  it("başka hata yutulmaz; çizim dosyası yoksa resim istenmez", async () => {
    const t = await setup();
    const id = await acceptedDrawing(t.s);
    await expect(t.draw(await t.open(id, { photoLook: "drawing" }), () => new Error("boom"))).rejects.toThrow("boom");
    const work = await t.open(id, { photoLook: "drawing" });
    await t.s.delete(drawingKey);
    const { gateway, generate } = fakeGateway(t.s);
    await expect(runWork(t.s, work, CharacterWorkModule({ store: t.s, gateway }))).rejects.toMatchObject({ text: { key: "err.character.referenceMissing" } });
    expect(generate).not.toHaveBeenCalled();
  });
});

describe("var olan iş eskisi gibi sürer", () => {
  it("stil cümlesi ve çizim referansı taşımayan eski iş aynı istemi ve referanssız isteği üretir", async () => {
    const t = await setup();
    const id = await acceptedDrawing(t.s, { pack: "ottoman-miniature", artStyle: "Ottoman miniature" });
    const work = await t.open(id, { photoLook: "drawing" });
    work.input = { characterId: id, slots: [], budgetUsd: 1, photoLook: "drawing", stylePackId: "ottoman-miniature", tier: "economy" };
    await t.repo.saveWork(work);
    const generate = await t.draw(work);
    const request = generate.mock.calls[0]![0];
    expect(request.capability).toBe("t2i");
    expect(request.refs).toEqual([]);
    expect(request.prompt).toMatch(/clothing\. Art style: Ottoman miniature\.$/);
  });

  it("stil cümlesi olmayan eski işte seçilen kendi stil, karakterin cümlesi yoksa istemde kalır", async () => {
    const t = await setup();
    const saved = await saveCustomStyle(t.s, paperPosterRecipe());
    const mina = await t.characters.create({ name: "Mina", description: "Blue coat" });
    const work = await t.open(mina.id, { customStyleId: saved.id });
    delete work.input.artStyle;
    await t.repo.saveWork(work);
    const generate = await t.draw(work);
    expect(generate.mock.calls[0]![0].prompt).toContain(saved.recipe.promptPrefix);
  });

  it("stil seçmemiş eski iş, karakterde paket olsa da istemine stil eklemez", async () => {
    const t = await setup();
    const mina = await t.characters.create({ name: "Mina", description: "Blue coat", stylePack: "flat-explainer", artStyle: "gouache" });
    const work = await t.open(mina.id);
    work.input = { characterId: mina.id, slots: [], budgetUsd: 1, tier: "economy" };
    await t.repo.saveWork(work);
    const generate = await t.draw(work);
    expect(generate.mock.calls[0]![0].prompt).not.toContain("Art style:");
  });

  it("serbest stil cümlesi olmayan eski çizim işinde paketin cümlesi, paket de yoksa çizim cümlesi gider", async () => {
    for (const [stylePackId, expected] of [["ottoman-miniature", pack("ottoman-miniature")], [undefined, "hand-drawn illustration, not a photograph"]] as const) {
      const t = await setup();
      const id = await acceptedDrawing(t.s);
      const work = await t.open(id, { photoLook: "drawing" });
      work.input = { characterId: id, slots: [], budgetUsd: 1, photoLook: "drawing", ...(stylePackId ? { stylePackId } : {}), tier: "economy" };
      await t.repo.saveWork(work);
      const generate = await t.draw(work);
      expect(generate.mock.calls[0]![0].prompt).toContain(`Art style: ${expected}.`);
    }
  });
});

describe("videoda kart resimlerinin stili", () => {
  async function carded(s: FsAssetStore, source: { kind: "character" | "photo"; stage: string; projectId: string; workId: string }, artStyle: string | null = "gouache") {
    const characters = new CharacterRepository(s);
    const character = await characters.create({ name: "Mina", description: "Blue coat", ...(artStyle ? { artStyle } : {}) });
    const item = await addGalleryItem(s, await png("#456", 60, 80), { media: "image", mimeType: "image/png", source, characterIds: [character.id], tags: ["identity-card"] });
    const now = "2026-12-24T00:00:00.000Z";
    const card: CharacterIdentityCard = withCardSlots({ id: `${character.id}-card`, characterId: character.id, views: {}, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now }, [{ slotId: "front", group: "direction", label: "front", itemId: item.id }], now);
    await characters.saveIdentityCard(character.id, card);
    return (await loadCardCharacter(s, character.id)).artStyle;
  }

  /** Ön görünüşü, verilen girdili bir işin çizdiği kart. */
  const fromWork = async (input: Record<string, unknown>, kind: "character" | "photo" = "character") => {
    const s = store();
    const repo = new ProjectRepo(s);
    const project = await repo.create("P");
    const work = await repo.createWork(project.id, "photo", { mode: "single", prompt: "x", budgetUsd: 1 });
    await repo.saveWork({ ...work, kind, input: { characterId: "mina", ...input } });
    return carded(s, { kind: "character", stage: "generate", projectId: project.id, workId: work.id });
  };

  it("resmi çizen iş gerçekçiyse ya da fotoğraf yüklemesiyse çizim stili yazılmaz", async () => {
    expect(await fromWork({ photoLook: "realistic" })).toBeUndefined();
    expect(await carded(store(), { kind: "photo", stage: "upload", projectId: "proj-1", workId: "work-1" })).toBeUndefined();
  });

  it("resmi çizen işin stili kazanır; stilsiz iş stil yazmaz; stili olan eski iş kayıtlı stili alır", async () => {
    expect(await fromWork({ artStyle: "ink wash" })).toBe("ink wash");
    expect(await fromWork({ artStyle: "" })).toBeUndefined();
    expect(await fromWork({})).toBeUndefined();
    expect(await fromWork({ stylePackId: "flat-explainer" })).toBe("gouache");
    expect(await fromWork({ photoLook: "drawing" })).toBe("gouache");
    expect(await fromWork({ customStyleId: "3".repeat(32) })).toBe("gouache");
  });

  it("işi bulunamayan ya da başka türden gelen resimde kayıtlı stil geçer; kayıtlı stil yoksa bölümünki kalır", async () => {
    const lost = { kind: "character" as const, stage: "generate", projectId: "projesiz", workId: "yok" };
    expect(await carded(store(), lost)).toBe("gouache");
    expect(await fromWork({}, "photo")).toBe("gouache");
    expect(await carded(store(), lost, null)).toBeUndefined();
    const broken = store();
    await broken.put("projects/projesiz/works/bozuk/state.json", new TextEncoder().encode("{"));
    expect(await carded(broken, { ...lost, workId: "bozuk" })).toBe("gouache");
  });
});

describe("çizgi olmayan videoda serinin çizim maskotu", () => {
  let s: FsAssetStore;
  beforeEach(async () => {
    s = store();
    await acceptedDrawing(s);
    const key = `${drawingKey}.json`;
    const meta = JSON.parse(new TextDecoder().decode((await s.get(key))!)) as { identity: Record<string, unknown> };
    await putJson(s, key, { ...meta, identity: { ...meta.identity, mascotOf: ["Bilim Kısa"] } });
  });
  const input = (over: Record<string, unknown>) => ({ topic: "x", motionMode: "still", series: "bilim kısa", ...over }) as never;

  it("çizgi videoda ya da maskotsuz seride uyarı yoktur", async () => {
    expect(await leftOutMascots(s, input({ motionMode: "vector" }))).toBeUndefined();
    expect(await leftOutMascots(s, input({ series: "başka" }))).toBeUndefined();
    expect(await leftOutMascots(s, input({ series: undefined }))).toBeUndefined();
  });

  it("kadroda olmayan maskotun adı söylenir; kartıyla seçilen (kayıt ya da çizim kimliğiyle) sayılmaz", async () => {
    const plain = await new CharacterRepository(s).create({ name: "Düz", description: "d" });
    expect(await leftOutMascots(s, input({ cardCharacters: ["yok", "../x", plain.id] }))).toEqual(msg("log.bank.seriesNotDrawing", { names: "Evliya" }));
    expect(await leftOutMascots(s, input({ cardCharacters: [hex] }))).toBeUndefined();
    const characters = new CharacterRepository(s);
    const studio = await characters.create({ name: "Kayıt", description: "d" });
    await characters.linkVector(studio.id, drawingKey);
    expect(await leftOutMascots(s, input({ cardCharacters: [studio.id] }))).toBeUndefined();
  });
});
