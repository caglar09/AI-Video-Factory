"use client";

import type { Fix } from "@ys/pipeline/light";
import { useState, type ReactNode } from "react";
import type { MessageKey, Translate } from "../../../lib/i18n";
import { UyariSimgesi } from "../../../ui/kit/icons";
import { useI18n } from "../../locale-provider";

/** İlk görünen büyük bulgu sayısı; fazlası "Hepsi" ile açılır. */
export const FIX_LIMIT = 3;

/** Bulgunun tek düz cümlesi; sözlükte olmayan yeni bir kod "diğer" cümlesine düşer. */
export function reasonText(t: Translate, code: string, name = ""): string {
  const key = `checks.${code}`;
  const text = t(key as MessageKey, { name });
  return text === key ? t("checks.other") : text;
}

/**
 * Tek "Düzeltilecekler" listesi (§6.5, ekran 10): önce büyük bulgular (üçü açık), küçük notlar tek satırın arkasında.
 * Satıra basınca açılır; açık satırın "Neden?" bölümünü ve düğmelerini ekran verir.
 */
export function FixList({ fixes, openId, onToggle, name, children }: {
  fixes: Fix[]; openId?: string; onToggle: (fix: Fix) => void; name: (fix: Fix) => string; children: (fix: Fix) => ReactNode;
}) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const [minorOpen, setMinorOpen] = useState(false);
  const major = fixes.filter((f) => f.severity === "major");
  const minor = fixes.filter((f) => f.severity === "minor");
  // Açık satır (ör. Bitti'den gelen bulgu) kısaltmanın arkasında kalmaz.
  const shownMajor = all || major.findIndex((f) => f.id === openId) >= FIX_LIMIT ? major : major.slice(0, FIX_LIMIT);
  const shownMinor = minorOpen || minor.some((f) => f.id === openId) ? minor : [];
  const link = "kit-focus min-h-9 cursor-pointer self-start text-kit-small text-kit-soft underline hover:text-kit-text";

  return (
    <div className="flex flex-col gap-2">
      {[...shownMajor, ...shownMinor].map((fix) => {
        const open = fix.id === openId;
        return (
          <div key={fix.id} className={`rounded-xl border bg-kit-field ${open ? "border-kit-accent" : "border-kit-line"}`}>
            <button type="button" aria-expanded={open} onClick={() => onToggle(fix)} className="kit-focus flex min-h-12 w-full cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2 text-left">
              <span className={`mt-0.5 ${fix.severity === "major" ? "text-kit-red" : "text-kit-soft"}`}><UyariSimgesi /></span>
              <span className="min-w-0">
                <span className="block font-medium">{name(fix)}</span>
                <span className="block text-kit-small break-words text-kit-soft">{reasonText(t, fix.reasons[0]!.code, fix.reasons[0]!.detail)}</span>
              </span>
            </button>
            {open && <div className="flex flex-col gap-2.5 border-t border-kit-line px-3 py-3">{children(fix)}</div>}
          </div>
        );
      })}
      {major.length > FIX_LIMIT && (
        <button type="button" onClick={() => setAll(!all)} className={link}>{all ? t("preview.list.fewer") : t("preview.list.all", { n: major.length })}</button>
      )}
      {minor.length > 0 && (
        <button type="button" onClick={() => setMinorOpen(!minorOpen)} className={link}>
          {minorOpen ? t("preview.list.minorHide") : t(minor.length === 1 ? "preview.list.minorOne" : "preview.list.minor", { n: minor.length })}
        </button>
      )}
    </div>
  );
}
