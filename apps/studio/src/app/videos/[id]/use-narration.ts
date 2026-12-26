"use client";

import { useCallback, useState } from "react";
import type { Act } from "../../episodes/[id]/parts";
import { useI18n } from "../../locale-provider";

/** Elle düzeltme ucu: etkinin önizlemesi ve parmak izi. */
async function postEdit<T>(id: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/episodes/${id}/edits`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "edit");
  return data;
}

/**
 * Anlatım cümlelerinin taslağı, kaydı ve geri alınması (Senaryo, Kurgu, film). Taslak yazmaya başlanan metne bağlıdır:
 * sahne başka yerden (CLI, MCP, öteki sekme) değiştiyse düşer, yenisinin üstüne yazılmaz.
 */
export function useNarration(id: string, act: Act) {
  const { t } = useI18n();
  const [drafts, setDrafts] = useState<Record<string, { text: string; base: string }>>({});
  const draftOf = (sceneId: string, saved: string) => { const draft = drafts[sceneId]; return draft?.base === saved ? draft.text : saved; };
  const setDraft = useCallback((sceneId: string, base: string, text: string) => setDrafts((previous) => ({ ...previous, [sceneId]: { text, base } })), []);
  // `seen`: ekrandaki senaryo özeti. Dönen değer kayıttan sonra onaya verilecek özettir; ekran zaten eskiyse değişmez.
  const save = useCallback(async (sceneId: string, base: string, text: string, seen?: string) => {
    let next = seen;
    const preview = await postEdit<{ changed: boolean; before: string; after: string; fingerprint: string }>(id, { type: "preview", sceneId, narration: text });
    // Ekrandaki metin bayat olabilir (yoklama arası): sunucudaki metin başkaysa üstüne yazılmaz.
    if (preview.before !== base) throw new Error(t("video-stops.script.changed"));
    if (preview.changed && !(await act({ type: "edit-narration", sceneId, narration: preview.after, fingerprint: preview.fingerprint, ...(seen ? { seen } : {}) }, (body) => { if (typeof body.seen === "string") next = body.seen; }))) throw new Error(t("video-stops.script.saveFailed"));
    setDrafts((previous) => { const kept = { ...previous }; delete kept[sceneId]; return kept; });
    return next;
  }, [act, id, t]);
  const undo = async (editId: string) => {
    const preview = await postEdit<{ fingerprint: string }>(id, { type: "undo-preview", editId });
    await act({ type: "undo-narration-edit", editId, fingerprint: preview.fingerprint });
  };
  const clear = () => setDrafts({});
  return { draftOf, setDraft, save, undo, clear };
}

/** Replik taslakları ve kaydı (diyaloglu video). Taslak, yazmaya başlanan metne bağlıdır. */
export function useLineEdits(act: Act) {
  const { t } = useI18n();
  const [drafts, setDrafts] = useState<Record<string, { text: string; base: string }>>({});
  const draftOf = (lineId: string, saved: string) => { const draft = drafts[lineId]; return draft?.base === saved ? draft.text : saved; };
  const setDraft = useCallback((lineId: string, base: string, text: string) => setDrafts((previous) => ({ ...previous, [lineId]: { text, base } })), []);
  // Sunucu `before` eşleşmezse reddeder. Dönen değer, `narration` kaydındaki gibi onaya verilecek özettir.
  const save = useCallback(async (sceneId: string, lineId: string, base: string, text: string, seen?: string) => {
    let next = seen;
    if (text !== base && !(await act({ type: "edit-line", sceneId, lineId, text, before: base, ...(seen ? { seen } : {}) }, (body) => { if (typeof body.seen === "string") next = body.seen; }))) throw new Error(t("video-stops.script.saveFailed"));
    setDrafts((previous) => { const kept = { ...previous }; delete kept[lineId]; return kept; });
    return next;
  }, [act, t]);
  const [notes, setNotes] = useState<Record<string, { text: string; base: string }>>({});
  const noteOf = (lineId: string, saved: string) => { const draft = notes[lineId]; return draft?.base === saved ? draft.text : saved; };
  const setNote = useCallback((lineId: string, base: string, text: string) => setNotes((previous) => ({ ...previous, [lineId]: { text, base } })), []);
  const saveNote = useCallback(async (sceneId: string, lineId: string, base: string, text: string, seen?: string) => {
    let next = seen;
    if (text.trim() !== base && !(await act({ type: "edit-line", sceneId, lineId, note: text, ...(seen ? { seen } : {}) }, (body) => { if (typeof body.seen === "string") next = body.seen; }))) throw new Error(t("video-stops.script.saveFailed"));
    setNotes((previous) => { const kept = { ...previous }; delete kept[lineId]; return kept; });
    return next;
  }, [act, t]);
  return { draftOf, setDraft, save, noteOf, setNote, saveNote };
}
