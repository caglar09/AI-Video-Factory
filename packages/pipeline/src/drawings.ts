import { AssetCheck, DrawingRequest, LineStyle, LocalizedError, msg, VectorAssetMeta } from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { EpisodeRepo } from "./actions.ts";
import { CharacterRepository } from "./characters.ts";

/**
 * Kalite kapısından geçemeyen karakter çizimleri (bankaya çizim). En iyi deneme kütüphanede `<kimlik>.rejected.svg`
 * olarak durur; yanındaki JSON puanları (check) ve çizim isteğini (draw) taşır. İnsan onu olduğu gibi bankaya alabilir
 * ya da notla yeniden çizdirebilir. Bu dosya Studio'dan da okunur: Remotion ya da ajan yüklemez.
 */
const DIR = "library/vector/character/";
export const DRAWING_ID = /^[a-f0-9]{32}$/;
export const drawingKey = (id: string): string => `${DIR}${id}.svg`;
const rejectedKey = (id: string) => `${DIR}${id}.rejected.svg`;

export interface RejectedDrawing {
  id: string;
  name: string;
  description: string;
  reference?: string;
  role?: string;
  pack?: string;
  lineStyle?: LineStyle;
  /** Reddedilen çizimin depo anahtarı. */
  svgKey: string;
  /** Puanlar ve kusurlar; bu kayıt gelmeden önceki çizimlerde yok. */
  check?: AssetCheck;
  request?: DrawingRequest;
  /** Reddedildiği an (eski kayıtta dosyanın zamanı; depo vermiyorsa yok). */
  at?: string;
  /** Çizim bankada: insan kabul etti ya da sonraki çizim geçti. */
  accepted: boolean;
}

interface Stored {
  meta: VectorAssetMeta;
  check?: AssetCheck;
  request?: DrawingRequest;
}

async function stored(store: AssetStore, id: string): Promise<Stored | null> {
  const raw = await getJson<Record<string, unknown>>(store, `${rejectedKey(id)}.json`).catch(() => null);
  if (!raw) return null;
  const meta = VectorAssetMeta.safeParse(raw);
  if (!meta.success) return null;
  const request = DrawingRequest.safeParse(raw.draw);
  return { meta: meta.data, check: meta.data.check, ...(request.success ? { request: request.data } : {}) };
}

/** Kapıdan geçemeyen banka çiziminin yanına puanları ve çizim isteğini yazar. */
export async function recordRejectedDrawing(store: AssetStore, check: AssetCheck & { rejectedKey: string }, request: DrawingRequest): Promise<void> {
  const key = `${check.rejectedKey}.json`;
  const meta = (await getJson<Record<string, unknown>>(store, key)) ?? {};
  await putJson(store, key, { ...meta, check, draw: DrawingRequest.parse(request) });
}

/** Tek reddedilmiş çizim; kayıt yoksa ya da insan bu çizimi sonradan reddettiyse null. */
export async function readDrawing(store: AssetStore, id: string): Promise<RejectedDrawing | null> {
  if (!DRAWING_ID.test(id)) return null;
  const record = await stored(store, id);
  const identity = record?.meta.identity;
  if (!record || !identity || !(await store.get(rejectedKey(id)))) return null;
  const final = VectorAssetMeta.safeParse(await getJson(store, `${drawingKey(id)}.json`).catch(() => null)).data?.check;
  if (final?.override?.decision === "rejected") return null;
  const at = record.request?.at ?? (await store.modifiedAt?.(rejectedKey(id))) ?? undefined;
  return {
    id,
    name: identity.name,
    description: identity.description,
    reference: identity.reference,
    role: record.request?.role,
    pack: identity.pack,
    lineStyle: LineStyle.safeParse(identity.lineStyle).data,
    svgKey: rejectedKey(id),
    check: record.check,
    request: record.request,
    ...(at ? { at } : {}),
    accepted: Boolean(final?.passed),
  };
}

/** Eski kayıtların hangisi bir videonun çizimi; karar değişmediği için depo başına bir kez bakılır. */
const episodeOwned = new WeakMap<AssetStore, Map<string, boolean>>();

async function ownedByEpisode(store: AssetStore, keys: string[]): Promise<Set<string>> {
  let known = episodeOwned.get(store);
  if (!known) episodeOwned.set(store, (known = new Map()));
  const unknown = keys.filter((key) => !known.has(key));
  if (unknown.length) {
    const repo = new EpisodeRepo(store);
    const used = new Set<string>();
    for (const state of await repo.list({ includeTimeline: false })) {
      for (const check of Object.values(state.assetChecks ?? {})) if (check.rejectedKey) used.add(check.rejectedKey);
    }
    for (const key of unknown) known.set(key, used.has(key));
  }
  return new Set(keys.filter((key) => known.get(key)));
}

/**
 * Bankaya çizilip reddedilmiş ve henüz bankaya girmemiş çizimler, yenisi önce. Videoların reddedilen çizimleri listede
 * yoktur (onlar videonun Kadro durağındadır): yeni kayıtta `draw` alanı olmaz, eski kayıtta bölüm durumu onu gösterir.
 */
export async function listRejectedDrawings(store: AssetStore): Promise<RejectedDrawing[]> {
  const ids = (await store.list(DIR)).flatMap((key) => key.match(/\/([a-f0-9]{32})\.rejected\.svg\.json$/)?.[1] ?? []);
  const found = (await Promise.all(ids.map((id) => readDrawing(store, id))))
    .filter((drawing): drawing is RejectedDrawing => Boolean(drawing) && !drawing!.accepted);
  // Puanı olup isteği olmayan kayıt bir videonundur.
  const own = found.filter((drawing) => drawing.request || !drawing.check);
  const legacy = own.filter((drawing) => !drawing.request);
  const episodes = legacy.length ? await ownedByEpisode(store, legacy.map((drawing) => drawing.svgKey)) : new Set<string>();
  return own.filter((drawing) => !episodes.has(drawing.svgKey)).sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
}

/** Bir karakter kaydı için başlayan çizim, o kayda bağlanır (geçen çizim gibi); kayıt silindiyse bağlanmaz. */
async function linkCharacter(store: AssetStore, characterId: string | undefined, key: string): Promise<void> {
  if (!characterId) return;
  const repo = new CharacterRepository(store);
  if (await repo.get(characterId)) await repo.linkVector(characterId, key);
}

/**
 * "Yine de kullan": reddedilen deneme insan kararıyla kütüphaneye onaylı yazılır (acceptAsset gibi) ve banka
 * karakteri olur.
 */
export async function acceptDrawing(store: AssetStore, id: string): Promise<{ key: string }> {
  const drawing = await readDrawing(store, id);
  if (!drawing) throw new LocalizedError(msg("err.bank.drawingNotFound", { id }));
  const key = drawingKey(id);
  if (drawing.accepted) {
    await linkCharacter(store, drawing.request?.characterId, key);
    return { key };
  }
  const svg = await store.get(drawing.svgKey);
  const record = await stored(store, id);
  if (!svg || !record) throw new LocalizedError(msg("err.action.rejectedMissing"));
  // Eski kayıtta puan yok: 0 deneme, "denetim kaydı yoktu" demektir ve hiçbir ekranda puan olarak gösterilmez.
  const check: AssetCheck = AssetCheck.parse({
    ...(drawing.check ?? { kind: "character", name: drawing.name, recognizable: 0, attempts: 0 }),
    passed: true,
    override: { decision: "accepted", at: new Date().toISOString() },
  });
  const identity = { ...record.meta.identity!, role: drawing.role, bank: true };
  await store.put(key, svg, "image/svg+xml");
  await putJson(store, `${key}.json`, { ...record.meta, check, identity });
  await linkCharacter(store, drawing.request?.characterId, key);
  return { key };
}

/** Reddedilen çizimi siler (çizim planı ve başarılı çizim kalır). */
export async function deleteDrawing(store: AssetStore, id: string): Promise<void> {
  if (!DRAWING_ID.test(id)) throw new LocalizedError(msg("err.bank.drawingNotFound", { id }));
  await store.delete(`${rejectedKey(id)}.json`);
  await store.delete(rejectedKey(id));
}
