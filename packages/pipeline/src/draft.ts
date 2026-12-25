import { LocalizedError, msg } from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { acquireLock } from "./lock.ts";
import { saveEpisodeSnapshot, stateFileKey } from "./summaries.ts";
import type { EpisodeState } from "./state.ts";

/**
 * Son çalışan taslak (25 Ara: ses değişikliği düşünce önizleme kayboldu). Bir değişiklik taslağı (ya da videoyu)
 * geçersiz kıldığında önceki durum olduğu gibi `kept-draft.json`'a alınır ve yenisi hazır olana dek orada kalır. Yalnız
 * izlemek ve ona dönmek içindir: aşamalar, onay ve render bölümün kendi durumunu okur, bu dosyayı değil.
 */
export const keptDraftKey = (id: string) => `episodes/${id}/kept-draft.json`;

/** Oynatılabilir taslak: timeline var ve onu üreten aşama geçerli. */
const playable = (state: EpisodeState): boolean => Boolean(state.timeline && state.done.timeline);

/**
 * Kayıttan hemen önce: durum ilk kez eksildiyse diskteki önceki hâli saklar, yenisi yetiştiyse işareti kaldırır.
 * Bütün yazanlar (eylemler, aşamalar, CLI, MCP) `EpisodeRepo.save`'den geçtiği için tek yerde yapılır. Döner: kayıttan
 * sonra saklanan dosya silinsin mi.
 */
async function trackDraft(store: AssetStore, state: EpisodeState): Promise<boolean> {
  const mark = state.keptDraft;
  if (mark) {
    // Videosu olan taslağın yerine geçmek için yenisinin de videosu çıkmalı.
    if (!playable(state) || (mark.rendered && !state.done.render)) return false;
    delete state.keptDraft;
    return true;
  }
  if (playable(state) && state.done.render) return false;
  const previous = await getJson<EpisodeState>(store, stateFileKey(state.id)).catch(() => null);
  // Öncekinde de işaret varsa saklanan dosya zaten daha eski, çalışan taslaktır.
  if (!previous?.done || previous.keptDraft || !playable(previous)) return false;
  if (playable(state) && !previous.done.render) return false;
  await putJson(store, keptDraftKey(state.id), previous);
  state.keptDraft = { at: new Date().toISOString(), ...(previous.done.render ? { rendered: true as const } : {}) };
  return false;
}

export async function saveEpisodeState(store: AssetStore, state: EpisodeState): Promise<void> {
  const drop = await trackDraft(store, state);
  await saveEpisodeSnapshot(store, state);
  if (drop) await store.delete(keptDraftKey(state.id));
}

/** Saklanan taslak; yalnız bölümde işaret varsa. */
export async function loadKeptDraft(store: AssetStore, state: Pick<EpisodeState, "id" | "keptDraft">): Promise<EpisodeState | null> {
  if (!state.keptDraft) return null;
  return getJson<EpisodeState>(store, keptDraftKey(state.id));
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
    await saveEpisodeSnapshot(store, next);
    await store.delete(keptDraftKey(id));
    return next;
  } finally {
    await release();
  }
}
