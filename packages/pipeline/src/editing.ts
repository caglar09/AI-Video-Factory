import { createHash, randomUUID } from "node:crypto";
import { LocalizedError, msg } from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { approvalDigest, editNarration, type EpisodeRepo } from "./actions.ts";
import { acquireLock } from "./lock.ts";
import { STAGES, type EpisodeState } from "./state.ts";

// Saklanan taslak işareti kayıt anında eklenir (draft.ts); parmak izine girerse geri alma kaydı tutmaz.
export const episodeFingerprint = (state: EpisodeState): string => createHash("sha256").update(JSON.stringify({ ...state, keptDraft: undefined })).digest("hex");
const editKey = (id: string, editId: string) => `episodes/${id}/edits/${editId}.json`;
type Repo = Pick<EpisodeRepo, "load" | "save">;

/** Bu senaryoda yapılmış elle düzeltme sayısı (geri alma önceki durumu, dolayısıyla önceki sayıyı geri getirir). */
export const narrationEditCount = (state: Pick<EpisodeState, "narrationEdit">): number => state.narrationEdit ? state.narrationEdit.count ?? 1 : 0;
interface Revision { version: 1; episodeId: string; id: string; sceneId: string; at: string; before: EpisodeState; beforeFingerprint: string; afterFingerprint: string }

/** Kullanıcının çekimlere elle koyduğu görseller: yeni çekim planında düşerler. Videoyla verilen resimler yeniden yerleşir. */
function pickedImages(state: EpisodeState): string[] {
  const given = new Set(state.input.sceneImages?.map((image) => image.itemId));
  const placed = Object.entries(state.shotImages ?? {}).flatMap(([id, image]) => (given.has(image.itemId) ? [] : [id]));
  return [...new Set([...Object.keys(state.archives ?? {}), ...placed])];
}

/** Etki, uygulamanın kullandığı düzenleme işlevini kopya üzerinde çalıştırarak hesaplanır. */
export function previewNarrationEdit(state: EpisodeState, sceneId: string, narration: string) {
  const next = structuredClone(state);
  editNarration(next, sceneId, narration);
  const index = state.script!.scenes.findIndex((s) => s.id === sceneId);
  const before = state.script!.scenes[index]!.narration, after = next.script!.scenes[index]!.narration;
  const changed = before !== after;
  return {
    fingerprint: episodeFingerprint(state), sceneId, before, after, changed,
    stages: changed ? STAGES.slice(STAGES.indexOf("voice")) : [],
    clearedStages: STAGES.filter((s) => state.done[s] && !next.done[s]),
    regenerateVoice: changed ? [sceneId] : [],
    retainedVoice: Object.keys(next.voice ?? {}).filter((id) => state.script!.scenes.some((s) => s.id === id)),
    timingScenes: changed ? state.script!.scenes.slice(index).map((s) => s.id) : [],
    relatedShots: changed ? (state.shots ?? []).filter((s) => s.sceneId === sceneId).map((s) => s.id) : [],
    archiveChoices: changed ? pickedImages(state) : [],
    retainedCharacters: Object.keys(state.concept?.selected ?? {}),
    retainedExport: state.render?.exportId ?? state.render?.at,
  };
}
export type NarrationEditPreview = ReturnType<typeof previewNarrationEdit>;

/**
 * Eski API istemcileri için parmak izi isteğe bağlıdır; yeni Studio akışı her zaman gönderir. `seen` ekrandaki senaryo
 * özetidir: kayıttan önce de güncelse, kayıttan sonraki özet döner ("kaydet ve onayla" kendi değişikliği yüzünden
 * reddedilmez). Ekran zaten eskiyse dönmez; onay reddedilir.
 */
export async function saveNarrationEdit(opts: { id: string; store: AssetStore; repo: Repo; sceneId: string; narration: string; fingerprint?: string; seen?: unknown }): Promise<string | undefined> {
  const release = await acquireLock(opts.store, opts.id);
  try {
    const state = await opts.repo.load(opts.id);
    const preview = previewNarrationEdit(state, opts.sceneId, opts.narration);
    if (opts.fingerprint !== undefined && preview.fingerprint !== opts.fingerprint) throw new LocalizedError(msg("err.edit.changed"));
    const continued = opts.seen === approvalDigest(state, "script");
    if (!preview.changed) return continued ? approvalDigest(state, "script") : undefined;
    const next = structuredClone(state), id = randomUUID(), at = new Date().toISOString();
    editNarration(next, opts.sceneId, opts.narration);
    next.narrationEdit = { id, at, sceneId: opts.sceneId, count: narrationEditCount(state) + 1 };
    const record: Revision = { version: 1, episodeId: opts.id, id, sceneId: opts.sceneId, at, before: state, beforeFingerprint: preview.fingerprint, afterFingerprint: episodeFingerprint(next) };
    // Önce geri alma kaydı yazılır; durum kaydı düşerse eski bölüm olduğu gibi kalır.
    await putJson(opts.store, editKey(opts.id, id), record);
    await opts.repo.save(next);
    return continued ? approvalDigest(await opts.repo.load(opts.id), "script") : undefined;
  } finally { await release(); }
}

export async function previewNarrationUndo(store: AssetStore, state: EpisodeState, editId: string) {
  if (!/^[a-f0-9-]{36}$/.test(editId) || state.narrationEdit?.id !== editId) throw new LocalizedError(msg("err.edit.undo"));
  const record = await getJson<Revision>(store, editKey(state.id, editId));
  if (!record || record.version !== 1 || record.id !== editId || record.episodeId !== state.id || record.before?.id !== state.id || episodeFingerprint(record.before) !== record.beforeFingerprint || episodeFingerprint(state) !== record.afterFingerprint) throw new LocalizedError(msg("err.edit.undo"));
  const scene = record.before.script?.scenes.find((s) => s.id === record.sceneId);
  if (!scene) throw new LocalizedError(msg("err.edit.undo"));
  return { fingerprint: record.afterFingerprint, editId, sceneId: record.sceneId, narration: scene.narration, before: record.before };
}

export async function undoNarrationEdit(opts: { id: string; store: AssetStore; repo: Repo; editId: string; fingerprint: string }) {
  const release = await acquireLock(opts.store, opts.id);
  try {
    const state = await opts.repo.load(opts.id);
    if (episodeFingerprint(state) !== opts.fingerprint) throw new LocalizedError(msg("err.edit.changed"));
    const undo = await previewNarrationUndo(opts.store, state, opts.editId);
    await opts.repo.save(undo.before);
  } finally { await release(); }
}
