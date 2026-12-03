import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getJson, putJson } from "@ys/storage";
import { CharacterRepository, libraryCharacterOf } from "../src/characters.ts";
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
});
