"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../app/locale-provider";
import { Dugme } from "./button";

/**
 * Yerinde düzenlenen metin. Yazı değişince altında "Kaydet" ve "Vazgeç" çıkar; Esc vazgeçer. impact, kaydın neyi yenileyeceğini
 * tek cümleyle söyler ve düğmeyi "Kaydet ve yenile" yapar. onUndo verildiği sürece son kayıt için "Geri al" görünür.
 * onDirtyChange kaydedilmemiş değişiklik oluşunca true, kaydedilince, vazgeçilince ya da metin ekrandan kalkınca false söyler.
 * F16 ekleri: id (karşılaştırma ve etiket için kutunun kimliği), hint (düğmelerin yanında, ör. "Bu sahne 6 sn · yaklaşık 9
 * kelime"), onTextChange (çatı kaydedilmemiş metni onaydan önce kendisi kaydedebilsin diye her değişiklikte metin).
 * F17 ekleri: onSelection (kutuda seçilen metin; seçim kalkınca boş), readOnly (değişmez ama seçilebilir).
 */
export function YerindeMetin({ label, value, onSave, impact, onUndo, onDirtyChange, onTextChange, hint, id, disabled, readOnly, onSelection, part }: { label: string; value: string; onSave: (text: string) => void | Promise<void>; impact?: string; onUndo?: () => void; onDirtyChange?: (dirty: boolean) => void; onTextChange?: (text: string) => void; hint?: string; id?: string; disabled?: boolean; readOnly?: boolean; onSelection?: (text: string) => void; part?: string }) {
  const { t } = useI18n();
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  // Dışarıdan yeni metin gelince (kayıt, geri alma, yenileme) kutu ona döner.
  useEffect(() => { setText(value); setError(""); }, [value]);
  const dirty = text.trim() !== value.trim();
  const report = useRef(onDirtyChange);
  useEffect(() => { report.current = onDirtyChange; });
  useEffect(() => {
    if (!dirty) return;
    report.current?.(true);
    return () => report.current?.(false);
  }, [dirty]);
  // Düğmeler kaybolunca odak boşa düşmesin, metne dönsün.
  const cancel = () => { setText(value); onTextChange?.(value); setError(""); box.current!.focus(); };
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await onSave(text.trim());
      box.current?.focus();
    } catch (cause) {
      setError((cause as Error).message || t("common.failed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-part={part} className="flex min-w-0 flex-col gap-2 text-kit text-kit-text">
      <textarea
        ref={box}
        id={id}
        aria-label={label}
        rows={1}
        value={text}
        disabled={disabled}
        readOnly={busy || readOnly}
        onSelect={(event) => onSelection?.(event.currentTarget.value.slice(event.currentTarget.selectionStart, event.currentTarget.selectionEnd).trim())}
        onChange={(event) => { setText(event.target.value); onTextChange?.(event.target.value); }}
        onKeyDown={(event) => { if (dirty && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel(); } }}
        className="kit-focus field-sizing-content w-full resize-none rounded-lg bg-transparent py-1.5 text-[17px]/[26px]"
      />
      {dirty && impact && <p className="text-kit-small text-kit-soft">{impact}</p>}
      {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
      {dirty ? (
        <div className="flex flex-wrap items-center gap-2">
          <Dugme look="primary" size={40} busy={busy} disabled={!text.trim()} onClick={() => void save()}>{t(busy ? "common.saving" : impact ? "common.saveAndRedo" : "common.save")}</Dugme>
          <Dugme look="ghost" size={40} disabled={busy} onClick={cancel}>{t("common.cancel")}</Dugme>
          {hint && <span className="ml-auto text-kit-small text-kit-soft">{hint}</span>}
        </div>
      ) : onUndo && <div><Dugme look="ghost" size={40} onClick={onUndo}>{t("common.undo")}</Dugme></div>}
    </div>
  );
}
