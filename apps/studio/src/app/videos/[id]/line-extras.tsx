"use client";

import { DIALOGUE_LIMITS } from "@ys/core/dialogue";
import { useState } from "react";
import { Dugme } from "../../../ui/kit/button";
import { useI18n } from "../../locale-provider";

/* Repliğin yanındakiler: konuşanı ve yapımcı notu. Not videoda görünmez ve okunmaz. */

export function ReplikKonusani({ n, value, name, speakers, disabled, onChange }: {
  n: number;
  value: string;
  /** Kaydı silinmiş konuşanda yazılacak ad (kimlik). */
  name: string;
  speakers: readonly { id: string; name: string }[];
  disabled: boolean;
  onChange: (speaker: string) => void;
}) {
  const { t } = useI18n();
  return (
    <select
      aria-label={t("video-stops.line.speaker", { n })}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className="kit-focus min-h-9 max-w-full self-start rounded-lg border border-kit-line bg-kit-field px-2 text-kit-small font-semibold"
    >
      {!speakers.some((s) => s.id === value) && <option value={value}>{name}</option>}
      {speakers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  );
}

export function ReplikNotu({ n, value, saved, disabled, onChange, onSave }: {
  n: number;
  value: string;
  saved: string;
  disabled: boolean;
  onChange: (note: string) => void;
  /** Düğme ya da Enter ile; kutudan çıkmak kaydetmez ki onayın kendi kaydıyla çakışmasın. */
  onSave: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const label = t("video-stops.line.note", { n });
  if (!value && !open) {
    return (
      <button type="button" disabled={disabled} aria-label={label} onClick={() => setOpen(true)} className="kit-focus min-h-9 cursor-pointer self-start rounded text-kit-small text-kit-accent hover:underline disabled:opacity-40">
        {t("video-stops.line.addNote")}
      </button>
    );
  }
  const dirty = value.trim() !== saved;
  const save = () => {
    setError("");
    void onSave().catch((cause: Error) => setError(cause.message));
  };
  return (
    <div className="flex flex-col gap-1">
      <input
        aria-label={label}
        placeholder={t("video-stops.line.notePlaceholder")}
        value={value}
        maxLength={DIALOGUE_LIMITS.noteMax}
        readOnly={disabled}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => { if (dirty && !disabled && event.key === "Enter") { event.preventDefault(); save(); } }}
        className="kit-focus min-h-9 w-full rounded-lg border-l-2 border-kit-line bg-transparent px-2 text-kit-small text-kit-soft placeholder:text-kit-dim"
      />
      {dirty && <Dugme size={36} label={t("video-stops.line.saveNote", { n })} disabled={disabled} onClick={save}>{t("common.save")}</Dugme>}
      {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
    </div>
  );
}
