"use client";

import { useId, useState } from "react";
import { useI18n } from "../../app/locale-provider";
import { Dugme } from "./button";
import { Kart } from "./card";

/**
 * Not kutusu ve düğmesi. Gönderilince boşalır; onSubmit hata atarsa yazı durur ve hatanın cümlesi görünür. allowEmpty notsuz
 * göndermeye de izin verir. onSubmit false dönerse (ör. kullanıcı onay penceresinde vazgeçti) yazı durur, hata yazılmaz (F16).
 */
export function NotAlani({ label, placeholder, submitLabel, onSubmit, allowEmpty, disabled, part, max }: { label?: string; placeholder?: string; submitLabel: string; onSubmit: (note: string) => void | boolean | Promise<void | boolean>; allowEmpty?: boolean; disabled?: boolean; part?: string; /** Karakter sınırı: sayaç görünür, aşan not gönderilemez (kesilmez). */ max?: number }) {
  const { t } = useI18n();
  const id = useId();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const length = note.trim().length;
  const over = max !== undefined && length > max;
  const send = async () => {
    setBusy(true);
    setError("");
    try {
      if ((await onSubmit(note.trim())) !== false) setNote("");
    } catch (cause) {
      setError((cause as Error).message || t("common.failed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Kart part={part}>
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className="font-medium">{label ?? t("common.note")}</label>
        <textarea id={id} rows={3} value={note} placeholder={placeholder} disabled={disabled} onChange={(event) => setNote(event.target.value)} className="kit-focus resize-y rounded-xl border border-kit-line bg-kit-field p-3 leading-[21px] placeholder:text-kit-dim disabled:opacity-40" />
        {max !== undefined && <p className={`text-kit-tiny tabular-nums ${over ? "text-kit-red" : "text-kit-soft"}`}>{t("common.noteCount", { n: length, max })}</p>}
        {over && <p role="alert" className="text-kit-small text-kit-red">{t("common.noteTooLong", { over: length - max })}</p>}
        {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
      </div>
      <Dugme size={48} full busy={busy} disabled={disabled || over || !(allowEmpty || note.trim())} onClick={() => void send()}>{submitLabel}</Dugme>
    </Kart>
  );
}
