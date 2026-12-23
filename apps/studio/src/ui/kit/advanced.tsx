"use client";

import { useId, useState, type ReactNode } from "react";
import { useI18n } from "../../app/locale-provider";
import { OkSimgesi } from "./icons";

/**
 * Panelin "Gelişmiş" bölümü (§8.2, Q1: yalnız uzman ayarı). Kapalıyken tek satır ve sağda özet ("Model otomatik"),
 * açıkken alanlar altta. Açık mı kapalı mı çağıran tutabilir (`open`, `onToggle`); tutmazsa bileşen kendisi tutar.
 * `label` başlığı değiştirir ("Ayrıntı", "Bu bilgisayar"; F26).
 */
export function GelismisBolum({ label, summary, children, defaultOpen = false, open, onToggle, part }: {
  label?: string;
  summary?: string;
  children: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  part?: string;
}) {
  const { t } = useI18n();
  const id = useId();
  const [own, setOwn] = useState(defaultOpen);
  const shown = open ?? own;
  const toggle = () => {
    setOwn(!shown);
    onToggle?.(!shown);
  };
  return (
    <div data-part={part} className={`flex flex-col border-t border-kit-line ${shown ? "gap-3.5 pt-3.5" : "pt-1.5"}`}>
      <button
        type="button"
        aria-label={label ?? t("tools.advanced")}
        aria-expanded={shown}
        aria-controls={id}
        onClick={toggle}
        className={`kit-focus flex cursor-pointer items-center justify-between gap-3 text-left ${shown ? "min-h-8 font-medium text-kit-text" : "min-h-11 text-kit-soft hover:text-kit-text"}`}
      >
        {label ?? t("tools.advanced")}
        <span className="flex items-center gap-2 text-kit-small">
          {!shown && summary}
          <span className={`flex ${shown ? "rotate-180" : "-rotate-90"}`}><OkSimgesi /></span>
        </span>
      </button>
      <div id={id} hidden={!shown} className="flex flex-col gap-3.5">{children}</div>
    </div>
  );
}
