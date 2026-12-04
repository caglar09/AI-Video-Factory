import { CharacterIdentityCard, CharacterUpdate, LocalizedError, msg, NewCharacter, SharedCharacter, type CharacterIdentityCard as IdentityCard, type CharacterUpdate as CharacterPatch, type NewCharacter as NewCharacterInput, type SharedCharacter as SharedCharacterRecord } from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { libraryIdOf, listLibraryCharacters, type LibraryCharacter } from "./library.ts";

const CHARACTER_PREFIX = "library/characters/";
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const characterKey = (id: string) => `${CHARACTER_PREFIX}${id}/character.json`;
export const identityCardKey = (id: string) => `${CHARACTER_PREFIX}${id}/identity-card.json`;

function validateId(id: string): void {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new LocalizedError(msg("err.character.invalidId", { id: String(id) }));
}

export function libraryCharacterOf(character: LibraryCharacter): SharedCharacterRecord {
  return SharedCharacter.parse({
    id: libraryIdOf(character.key),
    name: character.name,
    description: character.description,
    distinctive: [],
    reference: character.reference,
    stylePack: character.pack,
    artStyle: character.artStyle,
    lineStyle: character.lineStyle,
    source: { type: "bank", key: character.key },
    referenceItemIds: [],
  });
}

export class CharacterRepository {
  constructor(private readonly store: AssetStore) {}

  async create(input: NewCharacterInput): Promise<SharedCharacterRecord> {
    const value = NewCharacter.parse(input);
    const now = new Date().toISOString();
    const character = SharedCharacter.parse({
      ...value,
      id: globalThis.crypto.randomUUID(),
      source: { type: "studio" },
      createdAt: now,
      updatedAt: now,
    });
    await putJson(this.store, characterKey(character.id), character);
    return character;
  }

  async get(id: string): Promise<SharedCharacterRecord | null> {
    validateId(id);
    const stored = await getJson<unknown>(this.store, characterKey(id)).catch(() => null);
    const parsed = SharedCharacter.safeParse(stored);
    if (parsed.success && parsed.data.id === id) return parsed.data;
    const legacy = (await listLibraryCharacters(this.store)).find((character) => libraryIdOf(character.key) === id);
    return legacy ? libraryCharacterOf(legacy) : null;
  }

  async getIdentityCard(id: string): Promise<IdentityCard | null> {
    validateId(id);
    const stored = await getJson<unknown>(this.store, identityCardKey(id)).catch(() => null);
    const parsed = CharacterIdentityCard.safeParse(stored);
    return parsed.success && parsed.data.characterId === id ? parsed.data : null;
  }

  async saveIdentityCard(id: string, raw: IdentityCard): Promise<IdentityCard> {
    validateId(id);
    const card = CharacterIdentityCard.parse(raw);
    if (card.characterId !== id) throw new LocalizedError(msg("err.character.cardMismatch"));
    if (!(await this.get(id))) throw new LocalizedError(msg("err.character.notFound", { id }));
    // Bankadaki eski SVG/JSON salt okunur kalır; kart ve güncelleme silinebilen ortak gölge kayda gider.
    await putJson(this.store, identityCardKey(id), card);
    await this.update(id, { identityCardId: card.id });
    return card;
  }

  async linkVector(id: string, bankKey: string): Promise<SharedCharacterRecord> {
    if (!/^library\/vector\/character\/[0-9a-f]{32}\.svg$/.test(bankKey)) throw new LocalizedError(msg("err.character.invalidVector"));
    return this.update(id, { vector: { bankKey } });
  }

  async list(): Promise<SharedCharacterRecord[]> {
    const records = new Map<string, SharedCharacterRecord>();
    const keys = (await this.store.list(CHARACTER_PREFIX)).filter((key) => /^library\/characters\/[a-z0-9][a-z0-9-]*\/character\.json$/.test(key));
    for (const key of keys) {
      const stored = await getJson<unknown>(this.store, key).catch(() => null);
      const parsed = SharedCharacter.safeParse(stored);
      const keyId = key.slice(CHARACTER_PREFIX.length, -"/character.json".length);
      if (parsed.success && parsed.data.id === keyId) records.set(parsed.data.id, parsed.data);
    }
    const linkedVectors = new Set([...records.values()].map((character) => character.vector?.bankKey).filter((key): key is string => Boolean(key)));
    for (const legacy of await listLibraryCharacters(this.store)) {
      if (linkedVectors.has(legacy.key)) continue;
      const adapted = libraryCharacterOf(legacy);
      if (!records.has(adapted.id)) records.set(adapted.id, adapted);
    }
    return [...records.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async update(id: string, patch: CharacterPatch): Promise<SharedCharacterRecord> {
    validateId(id);
    const current = await this.get(id);
    if (!current) throw new LocalizedError(msg("err.character.notFound", { id }));
    const changes = CharacterUpdate.parse(patch);
    const character = SharedCharacter.parse({ ...current, ...changes, id, updatedAt: new Date().toISOString() });
    await putJson(this.store, characterKey(id), character);
    return character;
  }

  async delete(id: string): Promise<boolean> {
    validateId(id);
    const stored = await getJson<unknown>(this.store, characterKey(id)).catch(() => null);
    const parsed = SharedCharacter.safeParse(stored);
    if (parsed.success && parsed.data.id === id) {
      await this.store.delete(characterKey(id));
      return true;
    }
    const character = await this.get(id);
    if (!character) return false;
    throw new LocalizedError(msg("err.character.bankDelete", { name: character.name }));
  }
}
