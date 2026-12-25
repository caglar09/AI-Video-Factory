import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { approveCard, CharacterIdentityCard, formatText } from "@ys/core";
import { getJson, putJson } from "@ys/storage";
import { CharacterRepository, identityCardKey, libraryCharacterOf, shakyCardWarning, keepFirstStyle } from "../src/characters.ts";
import { listLibraryCharacters } from "../src/library.ts";
import { FsAssetStore } from "@ys/storage";

const store = () => new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-characters-")));
const id = "00000000000000000000000000000001";
const legacyKey = `library/vector/character/${id}.svg`;
const legacyMeta = {
  identity: { name: "Ada", description: "Kısa saçlı", reference: "Ada Lovelace", pack: "noir", artStyle: "noir", lineStyle: "ink", episodes: [] },
  check: { kind: "character", name: "Ada", recognizable: 8, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
};

describe("ortak karakter kaydı", () => {
  it("adapts only approved library characters without changing legacy metadata", async () => {
    const s = store();
    await s.put(legacyKey, new TextEncoder().encode("<svg/>"));
    await putJson(s, `${legacyKey}.json`, legacyMeta);
    expect(libraryCharacterOf((await listLibraryCharacters(s))[0]!)).toMatchObject({
      id,
      name: "Ada",
      description: "Kısa saçlı",
      stylePack: "noir",
      source: { type: "bank", key: legacyKey },
    });
    const before = await getJson(s, `${legacyKey}.json`);
    const repo = new CharacterRepository(s);
    expect((await repo.list()).map((character) => character.id)).toEqual([id]);
    expect(await repo.get(id)).toMatchObject({ name: "Ada", source: { type: "bank", key: legacyKey } });
    await repo.update(id, { description: "Studio notu" });
    expect(await repo.list()).toMatchObject([{ id, description: "Studio notu" }]);
    expect(await getJson(s, `${legacyKey}.json`)).toEqual(before);
  });

  it("provides CRUD for Studio records and leaves bank records read-only", async () => {
    const s = store();
    const repo = new CharacterRepository(s);
    const created = await repo.create({ name: "Mina", description: "Mavi ceket", distinctive: ["mavi ceket"], referenceItemIds: ["image-1"] });
    const earlier = await repo.create({ name: "Ari", description: "Yeşil şapka" });
    expect(await repo.get(created.id)).toEqual(created);
    expect((await repo.list()).map((character) => character.id)).toEqual([earlier.id, created.id]);
    const updated = await repo.update(created.id, { name: "Mina 2" });
    expect(updated).toMatchObject({ name: "Mina 2", distinctive: ["mavi ceket"], referenceItemIds: ["image-1"], source: { type: "studio" } });
    expect(await repo.update(created.id, { identityCardId: "card-1" })).toMatchObject({ identityCardId: "card-1" });
    expect(await repo.delete(created.id)).toBe(true);
    expect(await repo.get(created.id)).toBeNull();
    expect(await repo.delete(created.id)).toBe(false);
    await expect(repo.update("missing", { name: "Yok" })).rejects.toThrow("Karakter bulunamadı");
    await expect(repo.get("../unsafe")).rejects.toThrow("Geçersiz");
    await expect(repo.get(null as never)).rejects.toThrow("Geçersiz");
  });

  it("does not allow deleting an adapted bank character", async () => {
    const s = store();
    await s.put(legacyKey, new TextEncoder().encode("<svg/>"));
    await putJson(s, `${legacyKey}.json`, legacyMeta);
    await expect(new CharacterRepository(s).delete(id)).rejects.toThrow("Eski karakter kaydı silinemez");
    expect(await getJson(s, `${legacyKey}.json`)).toEqual(legacyMeta);
  });

  it("deletes a bank shadow record without changing its legacy source", async () => {
    const s = store();
    await s.put(legacyKey, new TextEncoder().encode("<svg/>"));
    await putJson(s, `${legacyKey}.json`, legacyMeta);
    const repo = new CharacterRepository(s);
    await repo.update(id, { description: "Studio notu" });
    expect(await s.get(`library/characters/${id}/character.json`)).not.toBeNull();
    expect(await repo.delete(id)).toBe(true);
    expect(await s.get(`library/characters/${id}/character.json`)).toBeNull();
    expect(await repo.get(id)).toMatchObject({ description: "Kısa saçlı", source: { type: "bank" } });
    expect(await getJson(s, `${legacyKey}.json`)).toEqual(legacyMeta);
  });

  it("keeps the legacy bank files read-only while saving and deleting an identity-card shadow", async () => {
    const s = store();
    const legacyBytes = new TextEncoder().encode("<svg>legacy</svg>");
    await s.put(legacyKey, legacyBytes);
    await putJson(s, `${legacyKey}.json`, legacyMeta);
    const writes = vi.spyOn(s, "put");
    const deletes = vi.spyOn(s, "delete");
    const repo = new CharacterRepository(s);
    const now = new Date().toISOString();
    const card = { id: "bank-card", characterId: id, views: {}, expressions: [], poses: [], status: "draft" as const, createdAt: now, updatedAt: now };

    await repo.saveIdentityCard(id, card);
    expect(writes.mock.calls.map(([key]) => key)).not.toContain(legacyKey);
    expect(writes.mock.calls.map(([key]) => key)).not.toContain(`${legacyKey}.json`);
    expect(await s.get(legacyKey)).toEqual(legacyBytes);
    expect(await getJson(s, `${legacyKey}.json`)).toEqual(legacyMeta);

    expect(await repo.delete(id)).toBe(true);
    expect(deletes.mock.calls.map(([key]) => key)).not.toContain(legacyKey);
    expect(deletes.mock.calls.map(([key]) => key)).not.toContain(`${legacyKey}.json`);
    expect(await s.get(legacyKey)).toEqual(legacyBytes);
    expect(await getJson(s, `${legacyKey}.json`)).toEqual(legacyMeta);
  });

  it("skips malformed shared records and invalid IDs", async () => {
    const s = store();
    await s.put("library/characters/broken/character.json", new TextEncoder().encode("{"));
    await putJson(s, "library/characters/invalid/character.json", { name: "Missing ID" });
    await putJson(s, "library/characters/mismatch/character.json", { id, name: "Wrong location", description: "x", source: { type: "studio" } });
    const repo = new CharacterRepository(s);
    expect(await repo.list()).toEqual([]);
    expect(await repo.get("broken")).toBeNull();
    expect(await repo.delete("broken")).toBe(false);
    expect(await repo.get("mismatch")).toBeNull();
  });

  it("persists identity cards under the shared character key and links them to the character", async () => {
    const s = store();
    const repo = new CharacterRepository(s);
    const character = await repo.create({ name: "Mina", description: "Mavi ceket" });
    const now = new Date().toISOString();
    const card = {
      id: "card-mina", characterId: character.id, views: { front: "front-item", side: "side-item", back: "back-item" },
      expressions: Array.from({ length: 4 }, (_, i) => ({ id: `e${i}`, label: `expression ${i}`, itemId: `e-item-${i}` })),
      poses: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, label: `pose ${i}`, itemId: `p-item-${i}` })),
      status: "ready" as const, createdAt: now, updatedAt: now,
    };
    await repo.saveIdentityCard(character.id, card);
    expect(identityCardKey(character.id)).toBe(`library/characters/${character.id}/identity-card.json`);
    expect(await repo.getIdentityCard(character.id)).toEqual(card);
    expect(await repo.get(character.id)).toMatchObject({ identityCardId: "card-mina" });
    await expect(repo.saveIdentityCard("wrong-id", card)).rejects.toThrow();
    const missingOwner = { ...card, characterId: "missing-character" };
    await expect(repo.saveIdentityCard("missing-character", missingOwner)).rejects.toThrow("Karakter bulunamadı");
    vi.spyOn(s, "get").mockRejectedValueOnce(new Error("unreadable card"));
    expect(await repo.getIdentityCard(character.id)).toBeNull();
  });

  it("links the video drawing to its Studio record and hides the duplicate bank row", async () => {
    const s = store();
    const repo = new CharacterRepository(s);
    const character = await repo.create({ name: "Mina", description: "Mavi ceket" });
    await repo.linkVector(character.id, legacyKey);
    await s.put(legacyKey, new TextEncoder().encode("<svg/>"));
    await putJson(s, `${legacyKey}.json`, legacyMeta);
    expect(await repo.get(character.id)).toMatchObject({ vector: { bankKey: legacyKey } });
    expect((await repo.list()).map((item) => item.id)).toEqual([character.id]);
    await expect(repo.linkVector(character.id, "../../bad.svg")).rejects.toThrow("Karakter çizimi bağlantısı geçersiz");
    await expect(repo.linkVector("missing", legacyKey)).rejects.toThrow("Karakter bulunamadı");
  });
});

describe("kimlik kartını tek adımda değiştirme", () => {
  const now = "2026-12-22T00:00:00.000Z";
  const setup = async () => {
    const s = store();
    const repo = new CharacterRepository(s);
    const character = await repo.create({ name: "Mina", description: "Mavi ceket" });
    const card = CharacterIdentityCard.parse({ id: "mina-card", characterId: character.id, views: { front: "a" }, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
    await repo.saveIdentityCard(character.id, card);
    return { s, repo, id: character.id, card, key: identityCardKey(character.id) };
  };

  it("okuduğu kartın üstüne yazar", async () => {
    const { repo, id } = await setup();
    expect(await repo.updateIdentityCard(id, (card) => approveCard(card, now))).toMatchObject({ approvedAt: now });
    expect((await repo.getIdentityCard(id))!.approvedAt).toBe(now);
  });

  it("karakter kaydı olmayan kartın üstüne yazmaz", async () => {
    const { s, repo, id, key } = await setup();
    await s.delete(`library/characters/${id}/character.json`);
    const before = await s.get(key);
    await expect(repo.updateIdentityCard(id, (card) => approveCard(card, now))).rejects.toMatchObject({ text: { key: "err.character.notFound" } });
    expect(await s.get(key)).toEqual(before);
  });

  it("okuma ile yazma arasında kart değişmişse yazmaz ve null döner", async () => {
    const { repo, id, card } = await setup();
    const saved = await repo.updateIdentityCard(id, async (read) => {
      await repo.saveIdentityCard(id, { ...card, views: { front: "b" } });
      return approveCard(read, now);
    });
    expect(saved).toBeNull();
    const stored = (await repo.getIdentityCard(id))!;
    expect(stored.views.front).toBe("b");
    expect(stored.approvedAt).toBeUndefined();
  });

  it("olmayan kartı ve okunamayan kartı yazmaz", async () => {
    const { s, repo, id, key } = await setup();
    expect(await repo.readIdentityCard(id)).toMatchObject({ id: "mina-card" });
    for (const broken of ["{", "null", JSON.stringify({ id: "x" })]) {
      await s.put(key, new TextEncoder().encode(broken));
      await expect(repo.readIdentityCard(id)).rejects.toThrow("okunamadı");
      await expect(repo.updateIdentityCard(id, (card) => card)).rejects.toThrow("okunamadı");
      expect(new TextDecoder().decode((await s.get(key))!)).toBe(broken);
    }
    await s.delete(key);
    expect(await repo.readIdentityCard(id)).toBeNull();
    await expect(repo.updateIdentityCard(id, (card) => card)).rejects.toThrow("Karakter bulunamadı");
  });

  it("başka karakterin kartı okunamaz sayılır; kimlik değiştirilemez; CAS'sız depo yazmaz", async () => {
    const { s, repo, id, card, key } = await setup();
    await expect(repo.updateIdentityCard(id, (read) => ({ ...read, characterId: "other" }))).rejects.toThrow();
    await putJson(s, key, { ...card, characterId: "other" });
    await expect(repo.readIdentityCard(id)).rejects.toThrow("okunamadı");
    await putJson(s, key, card);
    const plain = new Proxy(s, { get: (target, name) => (name === "compareAndSwap" ? undefined : Reflect.get(target, name).bind(target)) });
    await expect(new CharacterRepository(plain).updateIdentityCard(id, (read) => read)).rejects.toThrow();
  });
});

describe("onaysız ya da eksik kart uyarısı (CLI ve MCP)", () => {
  it("onaysız ya da sağ/arka görünüşü olmayan kartın karakterini adıyla söyler; tam onaylı, kullanılamayan ve kartsız olanı söylemez", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-shaky-")));
    const characters = new CharacterRepository(store);
    const now = "2026-12-22T00:00:00.000Z";
    const make = async (name: string, views: Record<string, string>, approved: boolean) => {
      const { id } = await characters.create({ name, description: "x" });
      await characters.saveIdentityCard(id, CharacterIdentityCard.parse({ id: `${id}-c`, characterId: id, views, expressions: [], poses: [], status: "draft", ...(approved ? { approvedAt: now } : {}), createdAt: now, updatedAt: now }));
      return id;
    };
    const full = await make("Tam", { front: "a", side: "b", back: "c" }, true);
    const partial = await make("Eksik", { front: "a" }, true);
    const draft = await make("Onaysız", { front: "a", side: "b", back: "c" }, false);
    const noFront = await make("Önsüz", { back: "c" }, false);
    const bare = (await characters.create({ name: "Kartsız", description: "x" })).id;

    expect(await shakyCardWarning(store, { characterIds: [full, noFront, bare, "../bozuk"] })).toBeUndefined();
    expect(await shakyCardWarning(store, {})).toBeUndefined();
    const warning = await shakyCardWarning(store, { characterIds: [partial, full], characterId: draft });
    expect(formatText("tr", warning!)).toBe("Eksik, Onaysız: karakter kartı onaysız ya da eksik; yandan ve arkadan çekimlerde karakter kayabilir.");
    expect(formatText("en", warning!)).toContain("Eksik, Onaysız: the identity card is unapproved or incomplete");
    // Sahipsiz kalmış kart sayılmaz.
    await store.delete(`library/characters/${partial}/character.json`);
    expect(await shakyCardWarning(store, { characterId: partial })).toBeUndefined();
  });
});

describe("karakter kaydı okunan sürümün üstüne yazılır", () => {
  /** Karakter dosyasının sıradaki yazımından hemen önce `during` çalışır. */
  const beforeNextWrite = (s: FsAssetStore, during: () => Promise<unknown>) => {
    const put = s.put.bind(s);
    const swap = s.compareAndSwap.bind(s);
    let done = false;
    const run = async (key: string) => {
      if (done || !key.endsWith("/character.json")) return;
      done = true;
      await during();
    };
    vi.spyOn(s, "put").mockImplementation(async (key, bytes) => { await run(key); return put(key, bytes); });
    vi.spyOn(s, "compareAndSwap").mockImplementation(async (key, expected, bytes) => { await run(key); return swap(key, expected, bytes); });
  };

  it("kart yazılırken yapılan ad değişikliği kaybolmaz", async () => {
    const s = store();
    const repo = new CharacterRepository(s);
    const { id: characterId } = await repo.create({ name: "Ada", description: "d" });
    const now = new Date().toISOString();
    const card = CharacterIdentityCard.parse({ id: "c", characterId, views: {}, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
    beforeNextWrite(s, () => new CharacterRepository(s).update(characterId, { name: "Mina" }));
    await repo.saveIdentityCard(characterId, card);
    expect(await repo.get(characterId)).toMatchObject({ name: "Mina", identityCardId: "c" });
  });

  it("değişiklik işlevi en yeni kayda uygulanır; hiçbir şey istemezse yazmaz", async () => {
    const s = store();
    const repo = new CharacterRepository(s);
    const { id: characterId } = await repo.create({ name: "Ada", description: "d", referenceItemIds: ["a"] });
    beforeNextWrite(s, () => new CharacterRepository(s).update(characterId, { referenceItemIds: ["a", "b"] }));
    await repo.update(characterId, (current) => ({ referenceItemIds: [...current.referenceItemIds, "c"] }));
    expect((await repo.get(characterId))!.referenceItemIds).toEqual(["a", "b", "c"]);
    const before = (await repo.get(characterId))!;
    expect(await repo.update(characterId, () => undefined)).toEqual(before);
  });

  it("ilk stil, yazım sırasında seçilmiş stilin üstüne yazılmaz", async () => {
    const s = store();
    const repo = new CharacterRepository(s);
    const character = await repo.create({ name: "Ada", description: "d" });
    beforeNextWrite(s, () => new CharacterRepository(s).update(character.id, { artStyle: "kara kalem" }));
    await keepFirstStyle(s, character, { stylePackId: "flat-explainer" });
    expect(await repo.get(character.id)).toMatchObject({ artStyle: "kara kalem" });
    expect((await repo.get(character.id))!.stylePack).toBeUndefined();
  });

  it("silinen kayıt geri gelmez; hep çakışan yazım sonsuz denemez; CAS'sız depo reddedilir", async () => {
    const s = store();
    const repo = new CharacterRepository(s);
    const { id: characterId } = await repo.create({ name: "Ada", description: "d" });
    beforeNextWrite(s, () => new CharacterRepository(s).delete(characterId));
    await expect(repo.update(characterId, { name: "Mina" })).rejects.toMatchObject({ text: { key: "err.character.notFound" } });
    expect(await repo.get(characterId)).toBeNull();
    vi.restoreAllMocks();
    const other = await repo.create({ name: "Eda", description: "d" });
    vi.spyOn(s, "compareAndSwap").mockResolvedValue(false);
    await expect(repo.update(other.id, { name: "Mina" })).rejects.toMatchObject({ text: { key: "err.character.cardChanged" } });
    vi.restoreAllMocks();
    Object.assign(s, { compareAndSwap: undefined });
    await expect(repo.update(other.id, { name: "Mina" })).rejects.toMatchObject({ text: { key: "err.lock.unsupported" } });
  });

  it("kart kilidi bırakılamazsa yazım yine sonuçlanır", async () => {
    const s = store();
    const repo = new CharacterRepository(s);
    const { id: characterId } = await repo.create({ name: "Ada", description: "d" });
    const swap = s.compareAndSwap.bind(s);
    let locks = 0;
    vi.spyOn(s, "compareAndSwap").mockImplementation(async (...args) => {
      if (args[0].endsWith("/card.lock") && ++locks === 2) throw new Error("disk full");
      return swap(...args);
    });
    expect(await repo.delete(characterId)).toBe(true);
    vi.restoreAllMocks();
  });

  it("silme ile kart onayı birbirini dışlar; sahipsiz kart sunulmaz ve onaylanamaz (E4)", async () => {
    const s = store();
    const repo = new CharacterRepository(s);
    const { id: characterId } = await repo.create({ name: "Ada", description: "d" });
    const now = new Date().toISOString();
    const card = CharacterIdentityCard.parse({ id: "c", characterId, views: {}, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
    await repo.saveIdentityCard(characterId, card);
    const swap = s.compareAndSwap.bind(s);
    let deleting: Promise<boolean> | undefined;
    let done = false;
    vi.spyOn(s, "compareAndSwap").mockImplementation(async (...args) => {
      if (args[0] === identityCardKey(characterId) && !deleting) {
        deleting = new CharacterRepository(s).delete(characterId).then((value) => { done = true; return value; });
        await new Promise((resolve) => setTimeout(resolve, 100));
        // Kart yazılırken silme bekler.
        expect(done).toBe(false);
      }
      return swap(...args);
    });
    expect(await repo.updateIdentityCard(characterId, (current) => approveCard(current, now))).toMatchObject({ approvedAt: now });
    expect(await deleting).toBe(true);
    vi.restoreAllMocks();
    expect(await s.get(identityCardKey(characterId))).toBeNull();
    // Okuma ile yazma arasında silinen karaktere kart yazılmaz.
    const other = await repo.create({ name: "Eda", description: "d" });
    await repo.saveIdentityCard(other.id, { ...card, characterId: other.id });
    await expect(repo.updateIdentityCard(other.id, async (current) => {
      await new CharacterRepository(s).delete(other.id);
      return current;
    })).rejects.toMatchObject({ text: { key: "err.character.notFound" } });
    expect(await s.get(identityCardKey(other.id))).toBeNull();
    await expect(repo.updateIdentityCard(characterId, (current) => current)).rejects.toMatchObject({ text: { key: "err.character.notFound" } });
    await expect(repo.saveIdentityCard(characterId, card)).rejects.toMatchObject({ text: { key: "err.character.notFound" } });
    // Daha önce sahipsiz kalmış kart.
    await putJson(s, identityCardKey(characterId), card);
    expect(await repo.getIdentityCard(characterId)).toBeNull();
    expect(await repo.readIdentityCard(characterId)).toBeNull();
  });
});
