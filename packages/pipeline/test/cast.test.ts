import { describe, expect, it, vi } from "vitest";
import { VectorAssetMeta } from "@ys/core";
import { putJson } from "@ys/storage";
import { addCast, placeAdded, reapplyAdded, redrawCast, rejectedKeyOf, requiredIn, useCard, type CastCard } from "../src/cast.ts";
import { fixesView } from "../src/fixes.ts";
import { dispatchEpisodeAction, EpisodeRepo } from "../src/service.ts";
import type { EpisodeState } from "../src/state.ts";
import { putReadyCard } from "./card-fixtures.ts";
import { CAST, makeState, MemStore, STYLE } from "./pipeline-harness.ts";

/* Kadro durağı kararları (F18): durum hazırlığı; çizim konsept aşamasının testlerinde. */
const SCRIPT = { title: "t", scenes: [{ id: "s1", narration: "Kervan yola çıktı." }, { id: "s2", narration: "Nadia hancıya seslendi." }] };
const IMAGE = { key: "assets/a.png", mimeType: "image/png" };
const CARD: CastCard = { id: "ch1", name: "Elif", description: "tall clerk", distinctive: ["mole"], front: { key: "gallery/elif.png", mimeType: "image/png" } };

function state(extra: Partial<EpisodeState> = {}, input: Record<string, unknown> = {}): EpisodeState {
  return structuredClone(makeState({ motionMode: "vector", ...input }, {
    script: SCRIPT as never,
    style: STYLE,
    cast: CAST,
    concept: { candidates: { c1: [IMAGE] }, selected: { c1: IMAGE }, previews: [{ ...IMAGE, caption: "c" }] },
    done: { style: "x", story: "x", script: "x", cast: "x", concept: "x" },
    approvals: { script: "x" },
    ...extra,
  }));
}
const raster = (extra: Partial<EpisodeState> = {}) => state(extra, { motionMode: "still" });
const c1 = CAST.characters[0]!.id;
const l1 = CAST.locations[0]!.id;

describe("redraw-cast", () => {
  const store = new MemStore();

  it("uygun olmayan bölümde reddeder", async () => {
    await expect(redrawCast(store, state({}, { footage: { sources: [] } }), c1)).rejects.toThrow();
    await expect(redrawCast(store, state({}, { motion: {} }), c1)).rejects.toThrow();
    await expect(redrawCast(store, state({}, { youtube: {} }), c1)).rejects.toThrow();
    await expect(redrawCast(store, state({ concept: undefined }), c1)).rejects.toThrow("hazır değil");
    await expect(redrawCast(store, state({ approvals: { script: "x", concept: "x" } }), c1)).rejects.toThrow("onaylandı");
    await expect(redrawCast(store, state(), "yok")).rejects.toThrow("yok");
    await expect(redrawCast(store, raster({ cardCast: { [c1]: "ch1" } }), c1)).rejects.toThrow("kimlik kartından");
    await expect(redrawCast(store, state(), c1, "x".repeat(301))).rejects.toThrow();
  });

  it("gerçekçi: seçim düşer, yeni tur sayılır, konsept yeniden açılır", async () => {
    const s = raster({ lastError: { stage: "concept", message: "x" } as never, castRounds: { [l1]: 1 } });
    await redrawCast(store, s, l1, "  daha aydınlık  ");
    expect(s.castRounds![l1]).toBe(2);
    expect(s.castDraw).toEqual({ id: l1, note: "daha aydınlık", only: true });
    expect(s.done.concept).toBeUndefined();
    expect(s.concept!.previews).toBeUndefined();
    expect(s.lastError).toBeUndefined();
    const first = raster({ done: { style: "x" } });
    await redrawCast(store, first, c1);
    expect(first.castDraw).toEqual({ id: c1, only: false });
  });

  it("çizgi: denetimsiz seçim bırakılır, eşya anahtarı ve reddi silinir", async () => {
    const s = state();
    s.cast!.characters[0]!.reuse = "abc";
    await redrawCast(store, s, c1);
    expect(s.concept!.selected[c1]).toBeUndefined();
    expect(s.cast!.characters[0]!.reuse).toBeUndefined();
    expect(s.castRounds).toEqual({ [c1]: 1 });
    const p = state({ vectorProps: { c9: { description: "kalem", kind: "prop", rejected: true } } });
    await redrawCast(store, p, "c9");
    expect(p.vectorProps!.c9!.rejected).toBeUndefined();
    await redrawCast(store, p, l1);
    expect(p.concept!.selected[l1]).toBeUndefined();
  });

  it("çizgi modunda eski kart bağı yeniden çizimi engellemez", async () => {
    const s = state({ cardCast: { [c1]: "ch1" } });
    await redrawCast(store, s, c1, "yeni not");
    expect(s.castDraw).toMatchObject({ id: c1, note: "yeni not" });
  });

  it("kapıdan geçemeyen son deneme bulunur", () => {
    const check = (passed: boolean, extra = {}) => ({ entityId: c1, passed, ...extra });
    expect(rejectedKeyOf(state(), c1)).toBeUndefined();
    const s = state({ assetChecks: { a: check(false), b: check(false), c: check(true), d: check(false, { override: {} }) } as never });
    expect(rejectedKeyOf(s, c1)).toBe("b");
  });
});

describe("eklenenlerin izi", () => {
  const card = (id: string): CastCard => ({ ...CARD, id });

  it("aynı kimlik kartı ikinci bir üye olarak eklenemez", async () => {
    const s = raster({ cardCast: { [c1]: "ch1" } });
    await expect(addCast(new MemStore(), s, { kind: "character", card: card("ch1") })).rejects.toThrow("zaten var");
    expect(s.added).toBeUndefined();
  });

  it("casting aynı adı kendisi yazdıysa eklenen kimlik zorunlu sayılmaz; kalan eklemenin sahnesi yeni metinden bulunur", () => {
    const s = state({ added: [
      { id: "u1", kind: "person", name: CAST.characters[0]!.name, description: "d", sceneId: "s1" },
      { id: "u2", kind: "person", name: "Nadia", description: "d", sceneId: "eski" },
    ] });
    reapplyAdded(s);
    expect(requiredIn(s, "s1")).toEqual([]);
    expect(requiredIn(s, "s2")).toEqual([{ id: "u2", name: "Nadia" }]);
  });
});

describe("add-cast", () => {
  const store = new MemStore();

  it("tür, ad ve tarif zorunlu; aynı ad ikinci kez eklenmez", async () => {
    await expect(addCast(store, state(), { kind: "animal" as never, name: "a", description: "b" })).rejects.toThrow("Tür");
    await expect(addCast(store, state(), { kind: "person", name: " ", description: "b" })).rejects.toThrow("Tür");
    await expect(addCast(store, state(), { kind: "person", name: 5, description: "b" })).rejects.toThrow("Tür");
    await expect(addCast(store, state(), { kind: "person", name: "a", description: "x".repeat(501) })).rejects.toThrow("Tür");
    await expect(addCast(store, state(), { kind: "person", name: CAST.characters[0]!.name.toLocaleUpperCase("tr"), description: "b" })).rejects.toThrow("zaten var");
    const s = state({ vectorProps: { c9: { description: "kalem", kind: "prop", name: "Kalem" }, c8: { description: "adsız", kind: "prop" } } });
    await expect(addCast(store, s, { kind: "thing", name: "kalem", description: "b" })).rejects.toThrow("zaten var");
  });

  it("kişi adının geçtiği sahneyi, geçmiyorsa ilk sahneyi zorunlu tutar", async () => {
    const s = state();
    expect(await addCast(store, s, { kind: "person", name: "Nadia", description: "hancının kızı" })).toBe(true);
    expect(await addCast(store, s, { kind: "person", name: "Yusuf", description: "genç" })).toBe(true);
    expect(s.added!.map((a) => [a.id, a.sceneId])).toEqual([["u1", "s2"], ["u2", "s1"]]);
    expect(requiredIn(s, "s2")).toEqual([{ id: "u1", name: "Nadia" }]);
    expect(requiredIn(state(), "s1")).toEqual([]);
    // İlk ekleme konsepti yeniden açtığı için ikincisi bütün eksikleri çizdirir.
    expect(s.castDraw).toEqual({ id: "u2", only: false });
  });

  it("yer adının geçtiği sahnelere, eşya çizgide nesneye, gerçekçide kadroya yazılır", async () => {
    const s = state();
    await addCast(store, s, { kind: "place", name: "Kervan", description: "avlu" });
    await addCast(store, s, { kind: "place", name: "Kule", description: "taş" });
    expect(s.cast!.locations.slice(-2).map((l) => l.scenes)).toEqual([["s1"], ["s1"]]);
    await addCast(store, s, { kind: "thing", name: "Defter", description: "deri" });
    expect(s.vectorProps!.u3).toEqual({ description: "deri", kind: "prop", name: "Defter" });
    const r = raster({ done: { style: "x" } });
    await addCast(store, r, { kind: "thing", name: "Defter", description: "deri" });
    expect(r.cast!.characters.at(-1)).toMatchObject({ id: "u1", kind: "object", scenes: ["s1", "s2"] });
    expect(r.castDraw).toEqual({ id: "u1", only: false });
  });

  it("kayıtlı karakter: çizgide kütüphane anahtarı, gerçekçide kimlik kartı ister", async () => {
    await expect(addCast(store, state(), { kind: "character" })).rejects.toThrow("Tür");
    await expect(addCast(store, state(), { kind: "character", key: "library/vector/character/yok.svg" })).rejects.toThrow();
    const meta = VectorAssetMeta.parse({ realHeight: 1.7, identity: { name: "Postacı", description: "d", artStyle: "a", lineStyle: "flat", episodes: [] }, check: { kind: "character", name: "Postacı", recognizable: 9, passed: true } });
    await putJson(store, "library/vector/character/p.svg.json", meta);
    const s = state();
    expect(await addCast(store, s, { kind: "character", key: "library/vector/character/p.svg" })).toBe(false);
    expect(s.concept!.selected.u1).toMatchObject({ key: "library/vector/character/p.svg" });
    await expect(addCast(store, s, { kind: "character", key: "library/vector/character/p.svg" })).rejects.toThrow("zaten var");

    await expect(addCast(store, raster(), { kind: "character" })).rejects.toThrow("Tür");
    const r = raster();
    expect(await addCast(store, r, { kind: "character", card: CARD })).toBe(false);
    expect(r.added![0]).toMatchObject({ characterId: "ch1", description: "tall clerk. mole" });
    expect(r.concept!.selected.u1).toEqual(CARD.front);
    expect(r.cardCast).toEqual({ u1: "ch1" });
    expect(r.cardKeys).toEqual({ u1: CARD.front.key });
    await expect(addCast(store, r, { kind: "character", card: CARD })).rejects.toThrow("zaten var");
  });

  it("kimlik kartlı karakter yalnız gerçekçide bir kadro üyesine bir kez atanır", () => {
    expect(() => useCard(state(), c1, CARD)).toThrow();
    expect(() => useCard(raster(), "yok", CARD)).toThrow("yok");
    expect(() => useCard(raster({ cardCast: { baska: "ch1" } }), c1, CARD)).toThrow("zaten var");
    const s = raster({ cardCast: { [c1]: "ch1" }, concept: { candidates: { [c1]: [CARD.front] }, selected: {} } });
    useCard(s, c1, CARD);
    expect(s.concept!.candidates[c1]).toEqual([CARD.front]);
    const unbound = raster();
    useCard(unbound, c1, CARD);
    expect(unbound.cardCast).toEqual({ [c1]: "ch1" });
  });

  it("casting yeniden çalışınca eklenenler geri gelir; aynı adı casting yazdıysa atlanır", () => {
    const s = raster({ added: [
      { id: "u1", kind: "person", name: "Elif", description: "d", sceneId: "s1", characterId: "ch1" },
      { id: "u2", kind: "person", name: CAST.characters[0]!.name, description: "d", sceneId: "s1" },
      { id: "u3", kind: "person", name: "Yusuf", description: "d", sceneId: "s1" },
    ] });
    reapplyAdded(s);
    expect(s.cast!.characters.map((c) => c.id)).toEqual([...CAST.characters.map((c) => c.id), "u1", "u3"]);
    expect(s.cardCast).toEqual({ u1: "ch1" });
    const none = raster();
    reapplyAdded(none);
    expect(none.cast).toEqual(raster().cast);
    const vector = state();
    placeAdded(vector, { id: "u9", kind: "person", name: "Ayşe", description: "d", sceneId: "s1", key: "library/vector/character/ab.svg" });
    expect(vector.cast!.characters.at(-1)!.reuse).toBeDefined();
  });

  it("hiçbir çekimde görünmeyen ekleme düzeltme listesine girer", async () => {
    const added = ["u1", "u2", "u3", "u4"].map((id) => ({ id, kind: "person" as const, name: `ad-${id}`, description: "d", sceneId: "s1" }));
    const shots = [
      { id: "s1-sh1", sceneId: "s1", startMs: 0, endMs: 1, vector: { background: "u1~rev", layers: [{ asset: "u2" }] } },
      { id: "s1-sh2", sceneId: "s1", startMs: 1, endMs: 2, characterIds: ["u3"] },
      { id: "s1-sh3", sceneId: "s1", startMs: 2, endMs: 3, locationId: "l9", vector: { layers: [] } },
    ];
    const cast = { characters: added.map((a) => ({ ...CAST.characters[0]!, id: a.id, name: a.name })), locations: [] };
    const view = await fixesView(state({ added, cast, shots: shots as never }), new MemStore());
    expect(view.fixes.filter((f) => f.id.startsWith("added:"))).toEqual([
      { id: "added:u4", atMs: 0, action: "none", severity: "minor", reasons: [{ code: "never_seen", source: "bar", detail: "ad-u4" }] },
    ]);
    expect((await fixesView(state({ added, cast }), new MemStore())).fixes).toEqual([]);
  });
});

describe("kadro eylemleri (servis)", () => {
  async function setup(s: EpisodeState) {
    const store = new MemStore();
    const repo = new EpisodeRepo(store);
    await repo.save(s);
    const startJob = vi.fn(async () => undefined);
    const deps = { store, repo, isBusy: async () => false, startJob, cancelJob: vi.fn() };
    return { store, repo, startJob, run: (action: Parameters<typeof dispatchEpisodeAction>[2]) => dispatchEpisodeAction(deps, s.id, action) };
  }
  const job = (id: string) => [id, "job.concept", ["episode", "run", id, "--until", "concept"]];

  it("yeniden çizim ve ekleme konsept işini başlatır", async () => {
    const s = raster();
    const { repo, startJob, run } = await setup(s);
    await run({ type: "redraw-cast", castId: c1, note: "genç" });
    expect(startJob).toHaveBeenLastCalledWith(...job(s.id));
    expect((await repo.load(s.id)).castDraw).toMatchObject({ id: c1, note: "genç" });
  });

  it("hareketi dene tek deneme klibi işini başlatır", async () => {
    const s = raster();
    const { startJob, run } = await setup(s);
    await run({ type: "motion-trial" });
    expect(startJob).toHaveBeenCalledWith(s.id, "job.preview", ["episode", "preview", s.id, "--trial"]);
  });

  it("ekleme: tarifle iş başlar; kayıtlı kimlik kartlı karakter çizilmez ve atanabilir", async () => {
    const s = raster();
    const { store, repo, startJob, run } = await setup(s);
    const card = await putReadyCard(store, "Elif");
    await run({ type: "add-cast", kind: "character", characterId: card.id });
    expect(startJob).not.toHaveBeenCalled();
    expect((await repo.load(s.id)).cardCast).toEqual({ u1: card.id });
    await expect(run({ type: "add-cast", kind: "character" })).rejects.toThrow("Tür");
    await run({ type: "add-cast", kind: "person", name: "Nadia", description: "d" });
    expect(startJob).toHaveBeenCalledTimes(1);
    const other = await putReadyCard(store, "Kaan");
    await run({ type: "reuse-character", castId: c1, characterId: other.id });
    const saved = await repo.load(s.id);
    expect(saved.cardCast![c1]).toBe(other.id);
    expect(saved.concept!.selected[c1]!.key).toBe(saved.cardKeys![c1]);
    // Başka aday seçilince kart bağı kalkar.
    await repo.update(s.id, (st) => { st.concept!.candidates[c1]!.unshift(IMAGE); });
    await run({ type: "select", entityId: c1, index: 0 });
    expect((await repo.load(s.id)).cardCast![c1]).toBeUndefined();
  });
});
