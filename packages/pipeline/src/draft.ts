import { LocalizedError, msg } from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { acquireLock } from "./lock.ts";
import { saveEpisodeSnapshot, stateFileKey } from "./summaries.ts";
import type { EpisodeState } from "./state.ts";
import { commitVersion, playable, pruneVersions, trackVersion, versionKey, type TrackedVersion } from "./versions.ts";

/**
 * Son çalışan taslak (25 Ara: ses değişikliği düşünce önizleme kayboldu). Bir değişiklik taslağı (ya da videoyu)
 * geçersiz kıldığında önceki durum sürümüne yazılır (versions.ts) ve `state.keptDraft` yenisi hazır olana dek onu
 * gösterir. Yalnız izlemek ve ona dönmek içindir: aşamalar, onay ve render bölümün kendi durumunu okur.
 * `kept-draft.json` yalnız sürümlerden önceki kayıtlarda (ve sürüm dizini okunamıyorsa) kullanılır.
 */
export const keptDraftKey = (id: string) => `episodes/${id}/kept-draft.json`;

/**
 * Kayıttan hemen önce: durum ilk kez eksildiyse önceki hâlini işaretler, yenisi yetiştiyse işareti kaldırır. Bütün
 * yazanlar (eylemler, aşamalar, CLI, MCP) `EpisodeRepo.save`'den geçtiği için tek yerde yapılır. Döner: kayıttan sonra
 * eski biçimdeki saklanan dosya silinsin mi.
 */
async function trackDraft(store: AssetStore, state: EpisodeState, { previous, file }: TrackedVersion): Promise<boolean> {
  const mark = state.keptDraft;
  if (mark) {
    // Videosu olan taslağın yerine geçmek için yenisinin de videosu çıkmalı.
    if (!playable(state) || (mark.rendered && !state.done.render)) return false;
    delete state.keptDraft;
    return !mark.file;
  }
  if (playable(state) && state.done.render) return false;
  // Öncekinde de işaret varsa saklanan taslak zaten daha eski, çalışan taslaktır.
  if (!previous?.done || previous.keptDraft || !playable(previous)) return false;
  if (playable(state) && !previous.done.render) return false;
  if (!file) await putJson(store, keptDraftKey(state.id), previous);
  state.keptDraft = { at: new Date().toISOString(), ...(previous.done.render ? { rendered: true as const } : {}), ...(file ? { file } : {}) };
  return false;
}

export async function saveEpisodeState(store: AssetStore, state: EpisodeState): Promise<void> {
  const tracked = await trackVersion(store, state);
  const drop = await trackDraft(store, state, tracked);
  if (tracked.added) await pruneVersions(store, state);
  await saveEpisodeSnapshot(store, state);
  await commitVersion(store, state.id, tracked);
  if (drop) await store.delete(keptDraftKey(state.id));
}

/** Saklanan taslak; yalnız bölümde işaret varsa. */
export async function loadKeptDraft(store: AssetStore, state: Pick<EpisodeState, "id" | "keptDraft">): Promise<EpisodeState | null> {
  if (!state.keptDraft) return null;
  const { file } = state.keptDraft;
  return getJson<EpisodeState>(store, file ? versionKey(state.id, file) : keptDraftKey(state.id));
}

/**
 * "Vazgeç": saklanan taslaktan sonraki değişiklikler atılır. Üretim başlamaz. Harcama onayı, bütçe sınırı ve günlük
 * bugünkü kayıttan kalır; değişiklikle düşen onay geri gelmez (render için yeniden onaylanır).
 */
export function restoreDraft(current: EpisodeState, kept: EpisodeState): EpisodeState {
  const next: EpisodeState = structuredClone(kept);
  for (const key of ["costApproval", "activity", "stats", "heartbeatAt"] as const) {
    if (current[key] === undefined) delete next[key];
    else Object.assign(next, { [key]: current[key] });
  }
  if (current.input.budgetUsd === undefined) delete next.input.budgetUsd;
  else next.input.budgetUsd = current.input.budgetUsd;
  next.approvals = Object.fromEntries(Object.entries(next.approvals ?? {}).filter(([gate]) => current.approvals?.[gate as keyof typeof current.approvals]));
  for (const key of ["keptDraft", "lastError", "costRequest", "waitingFor", "stoppedAt", "renderPct"] as const) delete next[key];
  if (!next.done.render && !next.approvals.preview) next.waitingFor = "preview";
  return next;
}

/** Değişiklikten vazgeçip son çalışan taslağa döner (Stüdyo, CLI, MCP). Çalışan iş varken kilit reddeder. */
export async function discardChange(store: AssetStore, id: string): Promise<EpisodeState> {
  const release = await acquireLock(store, id);
  try {
    const state = await getJson<EpisodeState>(store, stateFileKey(id));
    if (!state) throw new LocalizedError(msg("err.episode.notFound", { id }));
    const kept = await loadKeptDraft(store, state);
    if (!kept) throw new LocalizedError(msg("err.action.noKeptDraft"));
    const next = restoreDraft(state, kept);
    // Vazgeçilen taslak da sürüm olarak kalır; dönülen içerik güncel sürümden farklıysa yeni sürüm olur.
    const tracked = await trackVersion(store, next);
    if (tracked.added) await pruneVersions(store, next);
    await saveEpisodeSnapshot(store, next);
    await commitVersion(store, id, tracked);
    if (!state.keptDraft!.file) await store.delete(keptDraftKey(id));
    return next;
  } finally {
    await release();
  }
}
