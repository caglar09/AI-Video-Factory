import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { cardSlots, joinSheet, loadCardCharacter, planShotRefs, rankCardImages, REF_MAX_SIDE, shrinkRef, type CardCharacter, type CardImage } from "../src/card-refs.ts";
import { MemStore } from "./pipeline-harness.ts";
import { png, putReadyCard, putSlotCard, type SlotSpec } from "./card-fixtures.ts";
import { CharacterRepository } from "../src/characters.ts";

const img = (slot: string, label: string, kind: CardImage["kind"], bytes = new Uint8Array([1])): CardImage => ({ slot, label, kind, key: `k/${slot}`, mimeType: "image/png", bytes });
const IMAGES = [
  img("front", "front", "view"), img("side", "side", "view"), img("back", "back", "view"),
  img("expression-1", "happy", "expression"), img("expression-2", "sad", "expression"), img("expression-3", "angry", "expression"), img("expression-4", "surprised", "expression"),
  img("pose-1", "standing", "pose"), img("pose-2", "walking", "pose"), img("pose-3", "sitting", "pose"), img("pose-4", "gesturing", "pose"),
];
const order = (hint: string) => rankCardImages(IMAGES, hint).map((i) => i.slot);

describe("rankCardImages: çekime göre kart görseli", () => {
  it("belirsiz çekimde ön görünüş ilk, sonra yan; ifade ve pozlar sona kalır", () => {
    expect(order("she waits at the station").slice(0, 3)).toEqual(["front", "side", "back"]);
  });
  it("yakın plan ön görünüşü, profil yan görünüşü, arkadan çekim arka görünüşü öne alır", () => {
    expect(order("tight close-up portrait")[0]).toBe("front");
    expect(order("she stands in profile, looking out")[0]).toBe("side");
    expect(order("seen from behind, walking away down the road")[0]).toBe("back");
  });
  it("ön çekimde duyguya uyan ifade görseli öne geçer; yan çekimde ifade görseli öne geçmez", () => {
    expect(order("she smiles brightly at the camera")[0]).toBe("expression-1");
    expect(order("a shocked gasp, wide eyes")[0]).toBe("expression-4");
    expect(order("tears and grief")[0]).toBe("expression-2");
    expect(order("he shouts in anger")[0]).toBe("expression-3");
    expect(order("smiling, in profile")[0]).toBe("side");
  });
  it("eylemle uyuşan poz görünüşlerden sonra, ifadelerden önce gelir", () => {
    const rank = order("she walks across the square");
    expect(rank.indexOf("pose-2")).toBeLessThan(rank.indexOf("pose-1"));
    expect(order("seated at a table").indexOf("pose-3")).toBeLessThan(order("seated at a table").indexOf("pose-4"));
    expect(order("")).toHaveLength(11);
  });
  it("kartta bilinmeyen etiketli ifade ya da poz görseli eşleşmez, sona kalır", () => {
    const odd = [img("front", "front", "view"), img("expression-9", "mystery", "expression"), img("pose-9", "dancing", "pose")];
    expect(rankCardImages(odd, "she smiles and dances").map((i) => i.slot)).toEqual(["front", "expression-9", "pose-9"]);
  });
  it("hint verilmezse (undefined) çökmez", () => {
    expect(rankCardImages(IMAGES, undefined as unknown as string)).toHaveLength(11);
  });
});

describe("shrinkRef ve joinSheet", () => {
  it("büyük PNG'yi uzun kenarı 1024'e indirip JPEG yapar; küçüğü büyütmez", async () => {
    const big = await shrinkRef(await png("#c33", 3000, 2000));
    expect(big.mimeType).toBe("image/jpeg");
    const meta = await sharp(big.bytes).metadata();
    expect(meta.format).toBe("jpeg");
    expect(Math.max(meta.width!, meta.height!)).toBe(REF_MAX_SIDE);
    const small = await sharp((await shrinkRef(await png("#33c", 200, 100))).bytes).metadata();
    expect([small.width, small.height]).toEqual([200, 100]);
  });
  it("aynı girdi aynı bayt: önbellek anahtarı kararlı", async () => {
    const a = await shrinkRef(await png("#c33"));
    const b = await shrinkRef(await png("#c33"));
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
  });
  it("görselleri yan yana tek sayfaya yapıştırır (yükseklik 768)", async () => {
    const sheet = await joinSheet([await png("#c33", 600, 800), await png("#33c", 600, 800)]);
    const meta = await sharp(sheet.bytes).metadata();
    expect(meta.height).toBe(768);
    expect(meta.width).toBe(1152);
  });
  it("2048 genişliği aşan sayfa küçültülür", async () => {
    const sheet = await joinSheet([await png("#c33", 1600, 800), await png("#33c", 1600, 800), await png("#3c3", 1600, 800)]);
    expect((await sharp(sheet.bytes).metadata()).width).toBe(2048);
  });
});

async function card(id: string, name: string, color = "#c33"): Promise<CardCharacter> {
  const bytes = await png(color);
  return { id, name, description: `${name} look`, distinctive: [], images: IMAGES.map((i) => ({ ...i, bytes })) };
}

describe("planShotRefs: sınıra göre referans bütçesi", () => {
  it("sınır 3, tek karakter + mekân: en uygun görünüş + ikinci görünüş + mekân", async () => {
    const plan = await planShotRefs({ characters: [{ alias: "Elif", card: await card("e", "Elif") }], location: { name: "Cafe", bytes: await png("#888"), mimeType: "image/png" }, hint: "in profile", limit: 3 });
    expect(plan.summary).toMatchObject({ mode: "single", sent: 3, limit: 3, locationDropped: false });
    expect(plan.summary.items).toEqual(["e:side", "e:front", "location:Cafe"]);
    expect(plan.refs.map((r) => r.role)).toEqual(["character", "character", "location"]);
    expect(plan.refs.every((r) => r.mimeType === "image/jpeg")).toBe(true);
    expect(plan.text).toContain("[1] Elif");
    expect(plan.text).toContain("[3] Cafe (location");
    expect(plan.text).toContain("AI generated");
  });
  it("sınır 3, iki karakter + mekân: her karakter bir görsel + mekân", async () => {
    const plan = await planShotRefs({ characters: [{ alias: "Elif", card: await card("e", "Elif") }, { alias: "Kaan", card: await card("k", "Kaan") }], location: { name: "Cafe", bytes: await png("#888"), mimeType: "image/png" }, hint: "two people talk", limit: 3 });
    expect(plan.summary.items).toEqual(["e:front", "k:front", "location:Cafe"]);
    expect(plan.summary.mode).toBe("single");
  });
  it("sınır 2, iki karakter + mekân: mekân sığmaz, metinle kalır", async () => {
    const plan = await planShotRefs({ characters: [{ alias: "Elif", card: await card("e", "Elif") }, { alias: "Kaan", card: await card("k", "Kaan") }], location: { name: "Cafe", bytes: await png("#888"), mimeType: "image/png" }, hint: "", limit: 2 });
    expect(plan.refs).toHaveLength(2);
    expect(plan.summary.locationDropped).toBe(true);
  });
  it("sınır 4, tek karakter: kalan yuvalar üçüncü görünüşe kadar dolar (en çok 3 görsel)", async () => {
    const plan = await planShotRefs({ characters: [{ alias: "Elif", card: await card("e", "Elif") }], hint: "", limit: 4 });
    expect(plan.summary.items).toEqual(["e:front", "e:side", "e:back"]);
  });
  it("karakterin tek görseli varsa fazladan yuva boş kalır", async () => {
    const one = { alias: "Elif", card: { ...(await card("e", "Elif")), images: [{ ...IMAGES[0]!, bytes: await png("#c33") }] } };
    const plan = await planShotRefs({ characters: [one], hint: "", limit: 3 });
    expect(plan.refs).toHaveLength(1);
  });
  it("sınır 1, tek karakter: karakter sayfası tek referans; mekân yalnız metinle", async () => {
    const plan = await planShotRefs({ characters: [{ alias: "Elif", card: await card("e", "Elif") }], location: { name: "Cafe", bytes: await png("#888"), mimeType: "image/png" }, hint: "", limit: 1 });
    expect(plan.summary).toMatchObject({ mode: "sheet", sent: 1, locationDropped: true });
    expect(plan.summary.items).toEqual(["e:front", "e:side", "e:back"]);
    expect(plan.text).toContain("reference sheet");
    const meta = await sharp(plan.refs[0]!.bytes).metadata();
    expect(meta.height).toBe(768);
  });
  it("sınır 1, çok karakter: hepsi tek ortak sayfada, sırayla anlatılır", async () => {
    const plan = await planShotRefs({ characters: [{ alias: "Elif", card: await card("e", "Elif") }, { alias: "Kaan", card: await card("k", "Kaan", "#33c") }], hint: "", limit: 1 });
    expect(plan.summary.mode).toBe("shared-sheet");
    expect(plan.refs).toHaveLength(1);
    expect(plan.text).toContain("panel group 1 = Elif, panel group 2 = Kaan");
    expect(plan.summary.items).toEqual(["e:front", "e:side", "k:front", "k:side"]);
  });
  it("sınır 2, üç karakter: ortak sayfaya düşer", async () => {
    const chars = await Promise.all(["a", "b", "c"].map(async (id) => ({ alias: id, card: await card(id, id) })));
    const plan = await planShotRefs({ characters: chars, hint: "", limit: 2 });
    expect(plan.summary.mode).toBe("shared-sheet");
  });
  it("kart karakteri yok: yalnız mekân (sığarsa), yoksa boş", async () => {
    const withLoc = await planShotRefs({ characters: [], location: { name: "Cafe", bytes: await png("#888"), mimeType: "image/png" }, hint: "", limit: 3 });
    expect(withLoc.refs.map((r) => r.role)).toEqual(["location"]);
    expect((await planShotRefs({ characters: [], hint: "", limit: 3 })).text).toBe("");
  });
  it("sınır 0 ya da kesirli gelirse 1'e çekilir", async () => {
    const plan = await planShotRefs({ characters: [{ alias: "Elif", card: await card("e", "Elif") }], hint: "", limit: 0.4 });
    expect(plan.summary.limit).toBe(1);
  });
  it("görseli olmayan karakter atlanır", async () => {
    const empty = { alias: "X", card: { ...(await card("x", "X")), images: [] } };
    const plan = await planShotRefs({ characters: [empty], hint: "", limit: 3 });
    expect(plan.refs).toHaveLength(0);
  });
});

describe("loadCardCharacter ve cardSlots", () => {
  it("hazır kartın tüm görsellerini sırayla yükler: ön, yan, arka, ifadeler, pozlar", async () => {
    const store = new MemStore();
    const { id } = await putReadyCard(store, "Elif");
    const loaded = await loadCardCharacter(store, id);
    expect(loaded).toMatchObject({ id, name: "Elif", description: "Elif look", distinctive: ["mole on left cheek"] });
    expect(loaded.images.map((i) => i.slot)).toEqual(["front", "side", "back", "expression-1", "expression-2", "expression-3", "expression-4", "pose-1", "pose-2", "pose-3", "pose-4"]);
    expect(loaded.images[3]).toMatchObject({ label: "happy", kind: "expression", mimeType: "image/png" });
  });
  it("karakter ya da kart yoksa yerelleştirilmiş hata verir; ön görünüşlü taslak kart kullanılabilir", async () => {
    const store = new MemStore();
    await expect(loadCardCharacter(store, "yok")).rejects.toMatchObject({ text: expect.anything() });
    const bare = await new CharacterRepository(store).create({ name: "Boş", description: "kart yok" });
    await expect(loadCardCharacter(store, bare.id)).rejects.toThrow(/gerçekçi görünümünde kullanılabilir bir ön görünüş yok/);
    const draft = await putReadyCard(store, "Taslak", { status: "draft" });
    expect((await loadCardCharacter(store, draft.id)).images.length).toBeGreaterThan(0);
  });
  it("galeri görseli silinmişse hata verir", async () => {
    const store = new MemStore();
    const { id } = await putReadyCard(store, "Elif");
    for (const key of [...store.map.keys()].filter((k) => k.startsWith("gallery/blobs/"))) store.map.delete(key);
    await expect(loadCardCharacter(store, id)).rejects.toThrow(/Elif karakterinin gerçekçi görünümünde kullanılabilir bir ön görünüş yok/);
  });
  it("yalnız yan görünüşün dosyası silinmişse o görsel atlanır, karakter kullanılır; ön görünüş silinirse karakterin adıyla hata verir", async () => {
    const store = new MemStore();
    const { id } = await putReadyCard(store, "Elif");
    const full = await loadCardCharacter(store, id);
    store.map.delete(full.images.find((i) => i.slot === "side")!.key);
    const loaded = await loadCardCharacter(store, id);
    expect(loaded.images.map((i) => i.slot)).not.toContain("side");
    expect(loaded.images.length).toBe(full.images.length - 1);
    store.map.delete(full.images.find((i) => i.slot === "front")!.key);
    await expect(loadCardCharacter(store, id)).rejects.toThrow(/Elif/);
  });
  it("kartta yan görünüş yoksa atlanır", () => {
    const now = new Date().toISOString();
    const slots = cardSlots({ id: "c", characterId: "c", views: { front: "a", back: "b" }, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
    expect(slots.map((s) => s.slot)).toEqual(["front", "back"]);
  });
});

const dir = (slot: string, label = slot) => img(slot, label, "view");
const FOUR = [dir("front"), dir("right"), dir("left"), dir("back")];
const custom = (slot: string, label: string, description?: string): CardImage => ({ ...img(slot, label, "custom"), ...(description ? { description } : {}) });
const first = (images: CardImage[], hint: string) => rankCardImages(images, hint)[0]!.slot;

describe("rankCardImages: sağ ve sol ayrı görünüşler", () => {
  it("tarif yön söylemezse ön, sağ, arka, sol sırası", () => {
    expect(rankCardImages(FOUR, "two people talk").map((i) => i.slot)).toEqual(["front", "right", "back", "left"]);
  });
  it("tarifteki yön o görünüşü öne alır; genel profil çekiminde sağ önce gelir", () => {
    for (const hint of ["seen from the left", "filmed from his left", "she is facing left", "left profile", "left-side view", "soldan görünüyor", "sola bakıyor"]) expect(first(FOUR, hint)).toBe("left");
    for (const hint of ["seen from the right", "facing right", "right profile", "sağdan görünüyor", "sağa bakıyor", "she stands in profile", "yandan", "seen from the left, then seen from the right"]) expect(first(FOUR, hint)).toBe("right");
  });
  it("TR ve EN yön ifadeleri o yönün görünüşünü öne alır", () => {
    for (const hint of ["sol profil", "sol profilden yakalanır", "Sol yandan", "sola dönük, yandan", "turned to the left", "she is turned to her left", "her left side in profile", "facing screen-left", "soldan çekim", "soldan bakınca", "soldan görünüyor"]) expect([hint, first(FOUR, hint)]).toEqual([hint, "left"]);
    for (const hint of ["sağ profil", "sağ yandan", "sağa dönük", "turned to the right", "her right side in profile", "facing screen-right", "sağdan çekim"]) expect([hint, first(FOUR, hint)]).toEqual([hint, "right"]);
  });
  it("ışığın yönü, yer, kelime parçası ve emin olunamayan ifade yön seçmez", () => {
    for (const hint of ["from his left a voice calls", "warm light from their left", "soldan içeri giriyor", "soldan vuran ışık, kameraya bakıyor", "soldan ikinci sandalyede", "güneş parasoldan süzülüyor", "soldan", "facing right into the camera", "facing right at the viewer", "sağdan gelen ses", "şemsiyesağa bakan", "masanın sol tarafında", "he turned to the left hand page"]) expect([hint, first(FOUR, hint)]).toEqual([hint, "front"]);
  });
  it("yandan çekimde ışığın yönü sol ya da sağ seçtirmez", () => {
    expect(first([dir("front"), dir("right"), dir("left")], "sol yandan vuran ışık")).toBe("right");
    expect(first([dir("front"), dir("right"), dir("left")], "sol yandan aydınlatılmış yüz")).toBe("right");
  });
  it("yer ya da hareket anlatan 'left/right/soldan sağa' görünüş yönü sayılmaz", () => {
    for (const hint of ["she stands on the left of the desk", "he walks from left to right", "soldan sağa yürüyor", "sağdan sola geçiyor", "the light comes from the left"]) expect(first(FOUR, hint)).toBe("front");
  });
  it("istenen yön yoksa öteki yan görünüş kullanılır", () => {
    expect(first([dir("front"), dir("left")], "in profile")).toBe("left");
    expect(first([dir("front"), dir("right")], "seen from the left")).toBe("right");
  });
  it("eski 'side' görünüşü sol tarifinde değişmez; sonradan Soldan eklenince sol öne geçer", () => {
    expect(first(IMAGES, "seen from the left")).toBe("front");
    const mixed = [dir("front"), dir("side"), dir("left")];
    expect(first(mixed, "seen from the left")).toBe("left");
    expect(first(mixed, "yandan")).toBe("side");
  });
  it("özel görünüm adı ya da tarifinden iki sözcükle eşleşince öne geçer, eşleşmezse sona kalır", () => {
    const images = [dir("front"), custom("custom-1", "red hat", "wearing a knitted winter scarf"), custom("custom-2", "Şapka")];
    expect(first(images, "she adjusts her red hat")).toBe("custom-1");
    expect(first(images, "a knitted scarf in the wind")).toBe("custom-1");
    expect(first(images, "şapka elinde")).toBe("custom-2");
    expect(rankCardImages(images, "a red car, a scarf").map((i) => i.slot)).toEqual(["front", "custom-1", "custom-2"]);
    expect(rankCardImages([dir("front"), custom("custom-1", "!!!")], "!!!").map((i) => i.slot)).toEqual(["front", "custom-1"]);
  });
});

describe("yeni kartın yüklenmesi ve referans bütçesi", () => {
  const SPECS: SlotSpec[] = [
    { id: "front", color: "#c33" }, { id: "right", color: "#3c3", flawed: true }, { id: "left", color: "#33c" }, { id: "back", color: "#cc3", flawed: true, accepted: true },
    { id: "custom-1", color: "#3cc", group: "custom", label: "red hat", description: "wearing a red hat" },
  ];
  it("kusurlu ve kabul edilmemiş görünüm yüklenmez; özel görünüm tarifiyle gelir", async () => {
    const store = new MemStore();
    const loaded = await loadCardCharacter(store, (await putSlotCard(store, "Elif", SPECS)).id);
    expect(loaded.images.map((i) => `${i.slot}:${i.kind}`)).toEqual(["front:view", "left:view", "back:view", "custom-1:custom"]);
    expect(loaded.images[3]!.description).toBe("wearing a red hat");
  });
  it("sınır 1, 3 ve 4'te kusurlu görünüm hiçbir referansa girmez", async () => {
    const store = new MemStore();
    const card = await loadCardCharacter(store, (await putSlotCard(store, "Elif", SPECS)).id);
    for (const hint of ["", "she stands in profile", "seen from the right", "her red hat"]) {
      for (const limit of [1, 3, 4]) {
        const plan = await planShotRefs({ characters: [{ alias: "Elif", card }], hint, limit });
        expect(plan.summary.items.join(" ")).not.toContain(":right");
        expect(plan.refs.length).toBeGreaterThan(0);
      }
    }
    const hat = await planShotRefs({ characters: [{ alias: "Elif", card }], hint: "her red hat", limit: 3 });
    expect(hat.summary.items[0]).toBe(`${card.id}:custom-1`);
    expect(hat.text).toContain("red hat look");
  });
  it("önden görünümü kusurlu kart kullanılamaz", async () => {
    const store = new MemStore();
    const { id } = await putSlotCard(store, "Elif", [{ id: "front", color: "#c33", flawed: true }, { id: "right", color: "#3c3" }]);
    await expect(loadCardCharacter(store, id)).rejects.toThrow(/Elif karakterinin gerçekçi görünümünde kullanılabilir bir ön görünüş yok/);
  });
});
