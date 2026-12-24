import { describe, expect, it } from "vitest";
import { acceptDrawing, deleteDrawing, listRejectedDrawings, readDrawing, recordRejectedDrawing } from "../src/light.ts";
import { MemStore } from "./pipeline-harness.ts";

/** Kalite kapısından geçemeyen banka çizimleri: listeleme, eski kayıtlar, "Yine de kullan" ve silme. */

const DIR = "library/vector/character/";
const hex = (c: string) => c.repeat(32);
const identity = (name: string) => ({ name, description: `${name} tarifi`, pack: "flat-explainer", artStyle: "a", lineStyle: "outline", episodes: [] });
const check = (rejectedKey: string) => ({ kind: "character" as const, name: "x", guess: "a man", recognizable: 8, limbs: 5, passed: false, defects: ["arms"], attempts: 3, sources: [], refs: [], rejectedKey });

function put(store: MemStore, id: string, name: string, extra: object = {}) {
  store.putText(`${DIR}${id}.rejected.svg`, `<svg id="${name}"/>`);
  store.putJsonSync(`${DIR}${id}.rejected.svg.json`, { realHeight: 1.7, identity: identity(name), ...extra });
}
const scored = (store: MemStore, id: string, name: string, at: string, draw: object = {}) =>
  put(store, id, name, { check: check(`${DIR}${id}.rejected.svg`), draw: { at, notes: [], ...draw } });

describe("reddedilen çizimler", () => {
  it("bankanın yeni ve eski kayıtlarını verir; videonun, bankaya girmiş ve insanın sonradan reddettiği çizimi vermez", async () => {
    const store = new MemStore();
    scored(store, hex("a"), "Yeni", "2026-12-24T10:00:00.000Z");
    scored(store, hex("b"), "Daha yeni", "2026-12-24T11:00:00.000Z");
    put(store, hex("c"), "Eski");
    put(store, hex("d"), "Videonun eskisi");
    // Puanı olup isteği olmayan kayıt bir videonundur.
    put(store, hex("e"), "Videonun yenisi", { check: check(`${DIR}${hex("e")}.rejected.svg`) });
    scored(store, hex("f"), "Bankada", "2026-12-24T09:00:00.000Z");
    store.putJsonSync(`${DIR}${hex("f")}.svg.json`, { check: { ...check("x"), passed: true }, identity: identity("Bankada") });
    scored(store, hex("1"), "Sonradan reddedilen", "2026-12-24T09:00:00.000Z");
    store.putJsonSync(`${DIR}${hex("1")}.svg.json`, { check: { ...check("x"), override: { decision: "rejected", at: "x" } } });
    // Yan görünüş, kimliksiz ve bozuk kayıtlar listeye girmez.
    put(store, `${hex("2")}.side`, "Yan");
    store.putText(`${DIR}${hex("3")}.rejected.svg`, "<svg/>");
    store.putJsonSync(`${DIR}${hex("3")}.rejected.svg.json`, { realHeight: 1 });
    store.putText(`${DIR}${hex("4")}.rejected.svg.json`, "{bozuk");
    put(store, hex("5"), "Çizimi silinmiş");
    await store.delete(`${DIR}${hex("5")}.rejected.svg`);
    store.putText(`${DIR}${hex("6")}.rejected.svg.json`, JSON.stringify({ realHeight: "uzun" }));
    store.putJsonSync("episodes/e1/state.json", { id: "e1", createdAt: "2026-01-01", assetChecks: { k: check(`${DIR}${hex("d")}.rejected.svg`), m: { ...check("y"), rejectedKey: undefined } } });
    store.putJsonSync("episodes/e2/state.json", { id: "e2", createdAt: "2026-01-02" });

    const listed = await listRejectedDrawings(store);
    expect(listed.map((d) => d.name)).toEqual(["Daha yeni", "Yeni", "Eski"]);
    expect(listed[0]).toMatchObject({ id: hex("b"), at: "2026-12-24T11:00:00.000Z", accepted: false, check: { limbs: 5 }, lineStyle: "outline" });
    expect(listed[2]!.check).toBeUndefined();
    expect(listed[2]!.at).toBeUndefined();
    // İkinci okuma eski kayıtlar için bölümlere yeniden bakmaz.
    await store.delete("episodes/e1/state.json");
    expect((await listRejectedDrawings(store)).map((d) => d.name)).not.toContain("Videonun eskisi");
    await expect(readDrawing(store, "../x")).resolves.toBeNull();
    await expect(readDrawing(store, hex("9"))).resolves.toBeNull();
  });

  it("eski kayıtta zaman, deponun dosya zamanıdır", async () => {
    const store = Object.assign(new MemStore(), { modifiedAt: async () => "2026-12-22T00:00:00.000Z" });
    put(store, hex("c"), "Eski");
    expect((await listRejectedDrawings(store))[0]!.at).toBe("2026-12-22T00:00:00.000Z");
  });

  it("yine de kullan: insan kararıyla bankaya yazar, karakter kaydına bağlar; ikinci kez çağrılabilir", async () => {
    const store = new MemStore();
    scored(store, hex("a"), "Mina", "2026-12-24T10:00:00.000Z", { characterId: "mina-1", role: "sunucu" });
    store.putJsonSync("library/characters/mina-1/character.json", { id: "mina-1", name: "Mina", description: "d", distinctive: [], source: { type: "studio" }, referenceItemIds: [] });
    const { key } = await acceptDrawing(store, hex("a"));
    expect(key).toBe(`${DIR}${hex("a")}.svg`);
    expect(store.text(key)).toBe('<svg id="Mina"/>');
    expect(store.json<any>(`${key}.json`)).toMatchObject({ check: { passed: true, recognizable: 8, override: { decision: "accepted" } }, identity: { name: "Mina", role: "sunucu", bank: true } });
    expect(store.json<any>("library/characters/mina-1/character.json").vector).toEqual({ bankKey: key });
    expect((await readDrawing(store, hex("a")))!.accepted).toBe(true);
    await expect(acceptDrawing(store, hex("a"))).resolves.toEqual({ key });
  });

  it("eski kayıt ve silinmiş karakter kaydı kabulü durdurmaz; olmayan çizim hata verir", async () => {
    const store = new MemStore();
    put(store, hex("c"), "Eski");
    const { key } = await acceptDrawing(store, hex("c"));
    expect(store.json<any>(`${key}.json`).check).toMatchObject({ passed: true, attempts: 0, recognizable: 0 });
    scored(store, hex("a"), "Mina", "x", { characterId: "silinmis" });
    await expect(acceptDrawing(store, hex("a"))).resolves.toMatchObject({ key: `${DIR}${hex("a")}.svg` });
    await expect(acceptDrawing(store, hex("9"))).rejects.toThrow("Reddedilen çizim bulunamadı");
  });

  it("çizim dosyası okuma ile yazma arasında giderse kabul edilmez", async () => {
    const store = new MemStore();
    put(store, hex("c"), "Eski");
    const get = store.get.bind(store);
    let reads = 0;
    store.get = async (key) => (key.endsWith(".rejected.svg") && ++reads > 1 ? null : get(key));
    await expect(acceptDrawing(store, hex("c"))).rejects.toThrow();
  });

  it("siler ve isteği kayda ekler", async () => {
    const store = new MemStore();
    const key = `${DIR}${hex("a")}.rejected.svg`;
    await recordRejectedDrawing(store, check(key), { at: "x", notes: [] });
    expect(store.json<any>(`${key}.json`).draw).toEqual({ at: "x", notes: [] });
    store.putText(key, "<svg/>");
    await deleteDrawing(store, hex("a"));
    expect([...store.map.keys()]).toEqual([]);
    await expect(deleteDrawing(store, "../x")).rejects.toThrow("Reddedilen çizim bulunamadı");
  });

  it("bozuk banka kaydı çizimi gizlemez; zamanı bilinmeyen eski kayıtlar da listelenir", async () => {
    const store = new MemStore();
    put(store, hex("a"), "Bir");
    put(store, hex("b"), "İki");
    store.putText(`${DIR}${hex("a")}.json`, "{bozuk");
    store.putText(`${DIR}${hex("a")}.svg.json`, "{bozuk");
    expect(await readDrawing(store, hex("a"))).toMatchObject({ name: "Bir", accepted: false });
    const listed = await listRejectedDrawings(store);
    expect(listed.map((d) => d.name).sort()).toEqual(["Bir", "İki"]);
    expect(listed.every((d) => d.at === undefined)).toBe(true);
  });
});
