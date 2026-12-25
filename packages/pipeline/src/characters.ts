import { CharacterIdentityCard, CharacterUpdate, drawingKeyOf, isCardShaky, isCardUsable, isDrawnCharacter, PhotoLook, stylePackOf, isLocalizedError, LocalizedError, msg, NewCharacter, SharedCharacter, type Msg, type CharacterIdentityCard as IdentityCard, type CharacterUpdate as CharacterPatch, type NewCharacter as NewCharacterInput, type SharedCharacter as SharedCharacterRecord } from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { customStylePrompt, loadCustomStyle } from "./custom-styles.ts";
import { acquireLockForKey } from "./lock.ts";
import { libraryIdOf, listLibraryCharacters, seriesMascots, type LibraryCharacter } from "./library.ts";
import { motionModeOf, type EpisodeInput } from "./state.ts";

const CHARACTER_PREFIX = "library/characters/";
const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const characterKey = (id: string) => `${CHARACTER_PREFIX}${id}/character.json`;
export const identityCardKey = (id: string) => `${CHARACTER_PREFIX}${id}/identity-card.json`;

function validateId(id: string): void {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new LocalizedError(msg("err.character.invalidId", { id: String(id) }));
}

const CARD_LOCK_WAIT_MS = 10_000;
const CARD_LOCK_POLL_MS = 25;

/**
 * Kart yazımı ile karakter silme sırayla çalışır: kart ayrı anahtarda durduğu için CAS silinen karakteri görmez.
 * En içteki kilittir (tutulurken başka kilit alınmaz), bu yüzden iş kilitleriyle kilitlenme yapmaz.
 */
async function withCardLock<T>(store: AssetStore, id: string, run: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + CARD_LOCK_WAIT_MS;
  let release: (() => Promise<void>) | undefined;
  while (!release) {
    try {
      release = await acquireLockForKey(store, `character-${id}`, `${CHARACTER_PREFIX}${id}/card.lock`);
    } catch (error) {
      const key = isLocalizedError(error) ? error.text.key : undefined;
      if ((key !== "err.lock.busy" && key !== "err.lock.contended") || Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, CARD_LOCK_POLL_MS));
    }
  }
  try {
    return await run();
  } finally {
    await release().catch(() => undefined);
  }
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
    // Sahibi silinmiş kart sunulmaz.
    return parsed.success && parsed.data.characterId === id && (await this.get(id)) ? parsed.data : null;
  }

  /** Diskteki kart ve baytları; dosya yoksa ikisi de null. Okunamayan kartta hata: yazacak olan üstüne boş kart koymasın. */
  private async storedCard(id: string): Promise<{ card: IdentityCard | null; bytes: Uint8Array | null }> {
    validateId(id);
    const bytes = await this.store.get(identityCardKey(id));
    if (!bytes) return { card: null, bytes: null };
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      raw = undefined;
    }
    const parsed = CharacterIdentityCard.safeParse(raw);
    if (!parsed.success || parsed.data.characterId !== id) throw new LocalizedError(msg("err.character.cardUnreadable", { id }));
    return { card: (await this.get(id)) ? parsed.data : null, bytes };
  }

  /** `getIdentityCard`'ın yazanlar için hâli: okunamayan kart "yok" sayılmaz. */
  async readIdentityCard(id: string): Promise<IdentityCard | null> {
    return (await this.storedCard(id)).card;
  }

  /** Kartı okuduğu baytların üstüne yazar (CAS). Arada başka bir yazan kartı değiştirdiyse yazmaz ve null döner. */
  async updateIdentityCard(id: string, change: (card: IdentityCard) => IdentityCard | Promise<IdentityCard>): Promise<IdentityCard | null> {
    const { card, bytes } = await this.storedCard(id);
    if (!card) throw new LocalizedError(msg("err.character.notFound", { id }));
    const next = CharacterIdentityCard.parse(await change(card));
    if (next.characterId !== id) throw new LocalizedError(msg("err.character.cardMismatch"));
    if (!this.store.compareAndSwap) throw new LocalizedError(msg("err.lock.unsupported"));
    // `change` kilit dışında çalışır (araya giren yazımı CAS yakalar); silme ile yazım kilidin içinde sıraya girer.
    return withCardLock(this.store, id, async () => {
      if (!(await this.get(id))) throw new LocalizedError(msg("err.character.notFound", { id }));
      if (!(await this.store.compareAndSwap!(identityCardKey(id), bytes, new TextEncoder().encode(JSON.stringify(next)), "application/json"))) return null;
      await this.update(id, { identityCardId: next.id });
      return next;
    });
  }

  async saveIdentityCard(id: string, raw: IdentityCard): Promise<IdentityCard> {
    validateId(id);
    const card = CharacterIdentityCard.parse(raw);
    if (card.characterId !== id) throw new LocalizedError(msg("err.character.cardMismatch"));
    return withCardLock(this.store, id, async () => {
      if (!(await this.get(id))) throw new LocalizedError(msg("err.character.notFound", { id }));
      // Bankadaki eski SVG/JSON salt okunur kalır; kart ve güncelleme silinebilen ortak gölge kayda gider.
      await putJson(this.store, identityCardKey(id), card);
      await this.update(id, { identityCardId: card.id });
      return card;
    });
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

  /**
   * Kaydı okunan baytların üstüne yazar (CAS): arada yazan olduysa en yeni kayda yalnız istenen alanlar yeniden
   * uygulanır. Değişiklik okunan değere bağlıysa işlev verilir; undefined dönerse hiçbir şey yazılmaz.
   */
  async update(id: string, patch: CharacterPatch | ((current: SharedCharacterRecord) => CharacterPatch | undefined)): Promise<SharedCharacterRecord> {
    validateId(id);
    if (!this.store.compareAndSwap) throw new LocalizedError(msg("err.lock.unsupported"));
    for (let attempt = 0; attempt < 5; attempt++) {
      const bytes = await this.store.get(characterKey(id));
      const current = await this.get(id);
      if (!current) throw new LocalizedError(msg("err.character.notFound", { id }));
      const wanted = typeof patch === "function" ? patch(current) : patch;
      if (!wanted) return current;
      const character = SharedCharacter.parse({ ...current, ...CharacterUpdate.parse(wanted), id, updatedAt: new Date().toISOString() });
      if (await this.store.compareAndSwap(characterKey(id), bytes, new TextEncoder().encode(JSON.stringify(character)), "application/json")) return character;
    }
    throw new LocalizedError(msg("err.character.cardChanged"));
  }

  async delete(id: string): Promise<boolean> {
    validateId(id);
    return withCardLock(this.store, id, async () => {
      const stored = await getJson<unknown>(this.store, characterKey(id)).catch(() => null);
      const parsed = SharedCharacter.safeParse(stored);
      if (parsed.success && parsed.data.id === id) {
        await this.store.delete(characterKey(id));
        // Bankadaki karakterin gölge kaydı silindiyse karakter durur, kartı da durur.
        if (!(await this.get(id))) await this.store.delete(identityCardKey(id));
        return true;
      }
      const character = await this.get(id);
      if (!character) return false;
      throw new LocalizedError(msg("err.character.bankDelete", { name: character.name }));
    });
  }
}

/**
 * CLI ve MCP için Stüdyo formlarındaki uyarının karşılığı: onaysız ya da sağ/arka görünüşü olmayan kartların
 * karakterleri. Kullanılamayan kart için uyarı yok, iş zaten hata verir; okunamayan kayıt işi burada durdurmaz.
 */
export async function shakyCardWarning(store: AssetStore, used: { characterId?: string; characterIds?: readonly string[] }): Promise<Msg | undefined> {
  const repository = new CharacterRepository(store);
  const names: string[] = [];
  for (const id of new Set([...(used.characterIds ?? []), ...(used.characterId ? [used.characterId] : [])])) {
    const card = await repository.getIdentityCard(id).catch(() => null);
    if (!isCardUsable(card) || !isCardShaky(card!)) continue;
    names.push((await repository.get(id))!.name);
  }
  return names.length ? msg("log.card.shaky", { names: names.join(", ") }) : undefined;
}

/**
 * Çizgi olmayan videoda serinin çizim maskotları kadroya giremez: yerine resim çizdirilmez, fotoğraf işi de açılmaz.
 * Fotoğraf kartıyla seçilmiş olanlar kadrodadır; kalanların adları kullanıcıya söylenir.
 */
export async function leftOutMascots(store: AssetStore, input: EpisodeInput): Promise<Msg | undefined> {
  if (motionModeOf(input) === "vector") return undefined;
  const mascots = await seriesMascots(store, input.series?.trim());
  if (!mascots.length) return undefined;
  const repository = new CharacterRepository(store);
  const carded = new Set<string>();
  for (const id of input.cardCharacters ?? []) {
    const character = await repository.get(id).catch(() => null);
    if (!character) continue;
    carded.add(character.id);
    const drawing = drawingKeyOf(character);
    if (drawing) carded.add(libraryIdOf(drawing));
  }
  const names = mascots.filter((mascot) => !carded.has(mascot.id)).map((mascot) => mascot.name);
  return names.length ? msg("log.bank.seriesNotDrawing", { names: names.join(", ") }) : undefined;
}

/**
 * Karakter işi girdisinin çizim karakteri kuralı: onaysız (`photoLook` yok) ücretli fotoğraf işi açılmaz. "drawing"
 * seçiminde iş karakterin kayıtlı stilini taşır, "realistic" seçiminde stil taşımaz. Öbür karakterlerde alan atılır.
 */
export function withPhotoLook(character: SharedCharacterRecord | null, input: Record<string, unknown>): Record<string, unknown> {
  const { photoLook, drawingRef: _client, ...rest } = input;
  if (!character || !isDrawnCharacter(character)) return rest;
  const look = PhotoLook.safeParse(photoLook).data;
  if (!look) throw Object.assign(new LocalizedError(msg("err.character.photoLookUnconfirmed", { name: character.name })), { ysHttpStatus: 409 });
  if (look === "realistic") {
    const { stylePackId: _pack, customStyleId: _custom, ...plain } = rest;
    return { ...plain, photoLook: look, drawingRef: true };
  }
  const saved = !rest.stylePackId && !rest.customStyleId && character.stylePack && stylePackOf(character.stylePack) ? { stylePackId: character.stylePack } : {};
  return { ...rest, ...saved, photoLook: look, drawingRef: true };
}

/**
 * Yeni karakter işinin stili açılışta çözülüp girdiye yazılır. İşin adını verdiği stil kazanır; vermediyse karakterinki
 * alınır (kendi stili, paketi ya da serbest stil cümlesi). Adı verilen paket karakterin paketiyse karakterin kendi stil
 * cümlesi kalır. Çizim karakterinde "realistic" seçimine stil yazılmaz.
 */
export async function withCharacterStyle(store: AssetStore, character: SharedCharacterRecord | null, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { artStyle: _client, ...rest } = input;
  if (!character || (isDrawnCharacter(character) && rest.photoLook === "realistic")) return rest;
  const named = Boolean(rest.customStyleId || rest.stylePackId);
  const wanted = named ? rest.customStyleId : character.customStyleId;
  const custom = typeof wanted === "string" && wanted ? await loadCustomStyle(store, wanted) : undefined;
  // Adı verilen kendi stil yoksa iş aşaması bunu söyler; yerine başka stil konmaz.
  if (named && rest.customStyleId && !custom) return rest;
  const packId = named ? rest.stylePackId : character.stylePack;
  const pack = !custom && typeof packId === "string" ? stylePackOf(packId) : undefined;
  const own = !custom && packId === character.stylePack;
  const artStyle = (own && character.artStyle) || (custom ? customStylePrompt(custom.recipe) : pack?.promptPrefix)
    || (rest.photoLook === "drawing" ? "hand-drawn illustration, not a photograph" : "");
  const inherited = named ? {} : custom ? { customStyleId: wanted } : pack ? { stylePackId: pack.id } : {};
  return { ...rest, ...inherited, artStyle };
}

/**
 * Stili hiç olmayan karakterin ilk görünüm işi bir stil seçtiyse stil karaktere yazılır; sonraki işler onu alır.
 */
export async function keepFirstStyle(store: AssetStore, character: SharedCharacterRecord | null, input: Record<string, unknown>): Promise<void> {
  const styled = (record: SharedCharacterRecord) => Boolean(record.customStyleId || record.stylePack || record.artStyle || record.identityCardId);
  if (!character || styled(character)) return;
  const { customStyleId, stylePackId } = input;
  const patch = typeof customStyleId === "string" && customStyleId && await loadCustomStyle(store, customStyleId) ? { customStyleId }
    : typeof stylePackId === "string" && stylePackOf(stylePackId) ? { stylePack: stylePackId } : undefined;
  if (patch) await new CharacterRepository(store).update(character.id, (current) => (styled(current) ? undefined : patch));
}
