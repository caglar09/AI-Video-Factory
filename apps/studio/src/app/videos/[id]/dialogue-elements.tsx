"use client";

import { DIALOGUE_LIMITS } from "@ys/core/dialogue";
import { useState } from "react";
import { elementDraftOf, elementRequest, EMPTY_ELEMENT, type ElementDraft } from "../../../lib/dialogue-draft";
import type { EpisodeResponse } from "../../../lib/types";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import type { Act } from "../../episodes/[id]/parts";
import { useI18n } from "../../locale-provider";
import { OgeAlanlari } from "../../studio/element-fields";

/*
 * Diyaloğun ekran öğeleri, Senaryo durağında. Onaydan önce eklenir, düzeltilir, silinir (`set-elements`, liste bütün
 * olarak); onaydan sonra yalnız okunur. Taslağı durak tutar ki onaydan önce kaydetsin.
 */

export function useElementDrafts(state: EpisodeResponse["state"], act: Act) {
  const [draft, setDraft] = useState<ElementDraft[]>();
  const saved = state.input.dialogue?.elements ?? [];
  const stored = saved.map(elementDraftOf);
  const rows = draft ?? stored;
  const dirty = draft !== undefined && JSON.stringify(draft) !== JSON.stringify(stored);
  return {
    rows,
    dirty,
    change: setDraft,
    reset: () => setDraft(undefined),
    /** Kayıt reddedilirse taslak durur; nedeni `act` gösterir. */
    save: async (): Promise<boolean> => {
      const done = await act({ type: "set-elements", elements: rows.map(elementRequest), before: saved });
      if (done) setDraft(undefined);
      return done;
    },
  };
}

export function EkranOgeleri({ data, busy, locked, drafts }: { data: EpisodeResponse; busy: boolean; locked: boolean; drafts: ReturnType<typeof useElementDrafts> }) {
  const { t } = useI18n();
  const dialogue = data.state.input.dialogue!;
  const speakers = dialogue.speakers.map((s) => ({ key: s.id, name: s.name }));
  const lines = (data.state.script?.scenes ?? []).flatMap((scene) => scene.lines!).map((line) => ({ key: line.id, text: line.text }));
  const [saving, setSaving] = useState(false);
  const { rows, dirty } = drafts;
  if (locked && !rows.length) return null;
  const save = async () => {
    setSaving(true);
    try {
      await drafts.save();
    } finally {
      setSaving(false);
    }
  };
  return (
    <Kart part="ekran-ogeleri">
      <h2 className="text-[16px]/[23px] font-semibold">{t("dialogue-new.elements")}</h2>
      <p className="text-kit-small text-kit-soft">{t(locked ? "video-stops.elements.locked" : "dialogue-new.elementsHint")}</p>
      {locked ? (
        <ul className="flex flex-col gap-1">
          {rows.map((row, i) => (
            <li key={i} className="break-words">
              {row.text} <span className="text-kit-small text-kit-soft">{t(`dialogue-new.kind.${row.kind || "auto"}`)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          {rows.map((row, i) => (
            <OgeAlanlari
              key={i}
              n={i + 1}
              element={row}
              speakers={speakers}
              lines={lines}
              disabled={busy || saving}
              onChange={(patch) => drafts.change(rows.map((one, j) => (j === i ? { ...one, ...patch } : one)))}
              onRemove={() => drafts.change(rows.filter((_, j) => j !== i))}
            />
          ))}
          {rows.length < DIALOGUE_LIMITS.elements && <Dugme full disabled={busy || saving} onClick={() => drafts.change([...rows, { ...EMPTY_ELEMENT }])}>{t("dialogue-new.addElement")}</Dugme>}
          {dirty && (
            <div className="flex flex-wrap items-center gap-2">
              <Dugme look="primary" size={40} busy={saving} disabled={busy || rows.some((row) => !row.text.trim())} onClick={() => void save()}>{t("video-stops.elements.save")}</Dugme>
              <Dugme look="ghost" size={40} disabled={saving} onClick={drafts.reset}>{t("common.cancel")}</Dugme>
              {rows.some((row) => !row.text.trim()) && <p role="status" className="text-kit-small text-kit-soft">{t("dialogue-new.need.element")}</p>}
            </div>
          )}
        </>
      )}
    </Kart>
  );
}
