import { CAST_ADD_KINDS, CAST_DESCRIPTION_MAX, CAST_NAME_MAX, isCastProp, LocalizedError, msg, presentAdded, scenesNaming, VectorAssetMeta, type CastAddKind } from "@ys/core";
import { briefedScript } from "./narration-intent.ts";
import { getJson, type AssetStore } from "@ys/storage";
import { invalidateFrom, rejectAsset, reuseCharacter } from "./actions.ts";
import { libraryIdOf } from "./library.ts";
import { readShotNote } from "./shot-motion.ts";
import { motionModeOf, type AddedCast, type EpisodeState } from "./state.ts";

/*
 * Kadro durağının insan kararları (ekran 09): tek kadro üyesini yeniden çizdirme, eksik kişi, yer ya da eşya ekleme.
 * Çizim burada yapılmaz: durum hazırlanır, konsept aşaması yalnız istenen üyeyi çizer (`castDraw`). Ağır bağımlılık yoktur.
 */

/** Kimlik kartlı karakterin kare aşamasında kullanılan bilgisi (servis katmanı okur). */
export interface CastCard {
  id: string;
  name: string;
  description: string;
  distinctive: string[];
  front: { key: string; mimeType: string };
}

export type NewCast =
  | { kind: CastAddKind; name?: unknown; description?: unknown }
  | { kind: "character"; key?: unknown; card?: CastCard };

const vectorMode = (state: EpisodeState) => motionModeOf(state.input) === "vector";

/** Kadro yalnız konudan yazılan videoda, konsept hazırken ve onaydan önce değişir. */
function assertCastOpen(state: EpisodeState): void {
  if (state.input.footage) throw new LocalizedError(msg("err.action.footage"));
  if (state.input.motion) throw new LocalizedError(msg("err.action.film"));
  if (state.input.youtube) throw new LocalizedError(msg("err.action.plainOnly"));
  if (!state.script || !state.cast || !state.concept) throw new LocalizedError(msg("err.action.castNotReady"));
  if (state.approvals?.concept) throw new LocalizedError(msg("err.action.castApproved"));
}

/** Konsepti yeniden açar; eski deneme kareleri ve hata artık geçerli değildir. */
function reopenConcept(state: EpisodeState): void {
  delete state.concept!.previews;
  delete state.concept!.trial;
  delete state.lastError;
  delete state.costRequest;
  delete state.waitingFor;
  invalidateFrom(state, "concept");
}

/** Kapıdan geçemeyen (insan henüz karar vermemiş) son denemenin anahtarı. */
export function rejectedKeyOf(state: EpisodeState, castId: string): string | undefined {
  return Object.entries(state.assetChecks ?? {}).filter(([, c]) => c.entityId === castId && !c.passed && !c.override).at(-1)?.[0];
}

/** Tek kadro üyesini (kişi, yer, eşya) not ile yeniden çizdirir; öbür seçimler durur. */
export async function redrawCast(store: AssetStore, state: EpisodeState, castId: string, rawNote?: unknown): Promise<void> {
  assertCastOpen(state);
  const note = readShotNote(rawNote);
  const character = state.cast!.characters.find((c) => c.id === castId);
  const location = state.cast!.locations.find((l) => l.id === castId);
  const prop = isCastProp(state, castId) ? state.vectorProps![castId] : undefined;
  if (!character && !location && !prop) throw new LocalizedError(msg("err.action.notInCast", { id: castId }));
  if (!vectorMode(state) && state.cardCast?.[castId]) throw new LocalizedError(msg("err.action.cardCast"));
  // İlk konsept yarım kaldıysa öbür eksikler de çizilmeli.
  const only = Boolean(state.done.concept);
  if (vectorMode(state)) {
    const current = prop ? prop.key : state.concept!.selected[castId]?.key;
    const key = current ?? rejectedKeyOf(state, castId);
    // Kütüphaneden gelen paylaşılan çizim: kayıt değişmez, bu video için yeni anahtara çizilir.
    const shared = Boolean(key && character?.reuse && character.reuse === libraryIdOf(key));
    const checked = Boolean(key && state.assetChecks?.[key]);
    if (checked) await rejectAsset(store, state, key!, note);
    else {
      delete state.concept!.selected[castId];
      if (character) delete character.reuse;
    }
    if (shared || !checked) state.castRounds = { ...state.castRounds, [castId]: (state.castRounds?.[castId] ?? 0) + 1 };
    if (prop) {
      delete prop.key;
      delete prop.rejected;
    }
  } else {
    delete state.concept!.selected[castId];
    state.castRounds = { ...state.castRounds, [castId]: (state.castRounds?.[castId] ?? 0) + 1 };
  }
  state.castDraw = { id: castId, ...(note ? { note } : {}), only };
  reopenConcept(state);
}

function freeId(state: EpisodeState): string {
  const taken = new Set([...state.cast!.characters, ...state.cast!.locations].map((e) => e.id).concat(Object.keys(state.vectorProps ?? {}), (state.added ?? []).map((a) => a.id)));
  let n = 1;
  while (taken.has(`u${n}`)) n++;
  return `u${n}`;
}

const names = (state: EpisodeState) =>
  [...state.cast!.characters, ...state.cast!.locations].map((e) => e.name).concat(Object.entries(state.vectorProps ?? {}).filter(([id]) => isCastProp(state, id)).map(([, p]) => p.name ?? ""));

function assertNewName(state: EpisodeState, name: string): void {
  const same = name.toLocaleLowerCase("tr");
  if (names(state).some((n) => n.trim().toLocaleLowerCase("tr") === same)) throw new LocalizedError(msg("err.action.castDuplicate", { name }));
}

const text = (raw: unknown, max: number): string => {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value || value.length > max) throw new LocalizedError(msg("api.cast.invalid"));
  return value;
};

/** Adın geçtiği ilk sahne; hiç geçmiyorsa ilk sahne. Yönetmene o sahnede gösterilmesi zorunlu diye söylenir. */
const requiredScene = (state: EpisodeState, name: string) => scenesNaming(briefedScript(state).scenes, name)[0] ?? state.script!.scenes[0]!.id;

/**
 * Kadro listesine (ve yapımcının eklediklerine) yazar. Kişi ve eşya her sahnede kullanılabilir, yer yalnız adının geçtiği
 * (yoksa zorunlu) sahnelerde.
 */
export function placeAdded(state: EpisodeState, entry: AddedCast): void {
  const cast = state.cast!;
  const all = state.script!.scenes.map((s) => s.id);
  const reference = entry.key ? { reuse: libraryIdOf(entry.key) } : {};
  if (entry.kind === "place") {
    const named = scenesNaming(briefedScript(state).scenes, entry.name);
    cast.locations.push({ id: entry.id, name: entry.name, visualDescription: entry.description, scenes: named.length ? named : [entry.sceneId] });
  } else if (entry.kind === "thing" && vectorMode(state)) {
    (state.vectorProps ??= {})[entry.id] ??= { description: entry.description, kind: "prop", name: entry.name };
  } else {
    cast.characters.push({
      id: entry.id,
      name: entry.name,
      kind: entry.kind === "thing" ? "object" : "person",
      role: "added by the producer",
      visualDescription: entry.description,
      scenes: all,
      ...reference,
    });
  }
}

/** Eksik kişi, yer, eşya ya da kayıtlı karakter ekler. Çizilecekse true (konsept işi başlatılır). */
export async function addCast(store: AssetStore, state: EpisodeState, input: NewCast): Promise<boolean> {
  assertCastOpen(state);
  const only = Boolean(state.done.concept);
  if (input.kind === "character") return addSaved(store, state, input);
  if (!CAST_ADD_KINDS.includes(input.kind)) throw new LocalizedError(msg("api.cast.invalid"));
  const name = text(input.name, CAST_NAME_MAX), description = text(input.description, CAST_DESCRIPTION_MAX);
  assertNewName(state, name);
  const entry: AddedCast = { id: freeId(state), kind: input.kind, name, description, sceneId: requiredScene(state, name) };
  placeAdded(state, entry);
  state.added = [...(state.added ?? []), entry];
  state.castDraw = { id: entry.id, only };
  reopenConcept(state);
  return true;
}

async function addSaved(store: AssetStore, state: EpisodeState, input: Extract<NewCast, { kind: "character" }>): Promise<boolean> {
  const id = freeId(state);
  if (vectorMode(state)) {
    if (typeof input.key !== "string") throw new LocalizedError(msg("api.cast.invalid"));
    const identity = VectorAssetMeta.safeParse((await getJson(store, `${input.key}.json`)) ?? {}).data?.identity;
    if (!identity) throw new LocalizedError(msg("err.action.notApproved"));
    assertNewName(state, identity.name);
    const entry: AddedCast = { id, kind: "person", name: identity.name, description: identity.description, sceneId: requiredScene(state, identity.name), key: input.key };
    placeAdded(state, entry);
    // Onaylı çizim olduğu gibi seçilir; çizilecek bir şey yoktur.
    await reuseCharacter(store, state, id, input.key);
    state.added = [...(state.added ?? []), entry];
    delete state.concept!.previews;
    return false;
  }
  const card = input.card;
  if (!card) throw new LocalizedError(msg("api.cast.invalid"));
  assertNewName(state, card.name);
  assertFreeCard(state, card);
  const entry: AddedCast = { id, kind: "person", name: card.name, description: [card.description, ...card.distinctive].filter(Boolean).join(". "), sceneId: requiredScene(state, card.name), characterId: card.id };
  placeAdded(state, entry);
  state.added = [...(state.added ?? []), entry];
  assignCard(state, id, card);
  return false;
}

/** Kadro üyesine kimlik kartlı karakteri bağlar: seçim kartın ön görünüşü olur, çizim yapılmaz. */
export function useCard(state: EpisodeState, castId: string, card: CastCard): void {
  assertCastOpen(state);
  if (vectorMode(state) || !state.cast!.characters.some((c) => c.id === castId)) throw new LocalizedError(msg("err.action.notInCast", { id: castId }));
  assertFreeCard(state, card, castId);
  assignCard(state, castId, card);
}

/** Bir kimlik kartı kadroda tek üyeye bağlanır. */
function assertFreeCard(state: EpisodeState, card: CastCard, castId?: string): void {
  if (Object.entries(state.cardCast ?? {}).some(([id, character]) => character === card.id && id !== castId)) {
    throw new LocalizedError(msg("err.action.castDuplicate", { name: card.name }));
  }
}

function assignCard(state: EpisodeState, castId: string, card: CastCard): void {
  const concept = state.concept!;
  const list = (concept.candidates[castId] ??= []);
  if (!list.some((r) => r.key === card.front.key)) list.push(card.front);
  concept.selected[castId] = card.front;
  state.cardCast = { ...state.cardCast, [castId]: card.id };
  state.cardKeys = { ...state.cardKeys, [castId]: card.front.key };
  delete concept.previews;
}

/** Casting yeniden çalışınca yapımcının eklediklerini geri koyar; casting aynı adı kendisi eklediyse atlanır. */
export function reapplyAdded(state: EpisodeState): void {
  for (const entry of state.added ?? []) {
    const taken = [...state.cast!.characters, ...state.cast!.locations].some((e) => e.name.toLocaleLowerCase("tr") === entry.name.toLocaleLowerCase("tr"));
    if (taken) continue;
    // Senaryo değişmiş olabilir: zorunlu sahne yeni metinden bulunur.
    entry.sceneId = requiredScene(state, entry.name);
    placeAdded(state, entry);
    if (entry.characterId) state.cardCast = { ...state.cardCast, [entry.id]: entry.characterId };
  }
}

/** Bu sahnede mutlaka görünmesi istenen, yapımcının eklediği üyeler. */
export function requiredIn(state: EpisodeState, sceneId: string): { id: string; name: string }[] {
  return presentAdded(state).filter((a) => a.sceneId === sceneId).map(({ id, name }) => ({ id, name }));
}
