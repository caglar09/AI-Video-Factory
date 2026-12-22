"use client";

import { useId } from "react";

/** Açık/kapalı anahtar. Satırın tamamına basılır; ipucu ada karışmaz, açıklama olarak okunur. */
export function Anahtar({ checked, label, hint, onChange, disabled, part }: { checked: boolean; label: string; hint?: string; onChange: (checked: boolean) => void; disabled?: boolean; part?: string }) {
  const id = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={`${id}-label`}
      aria-describedby={hint ? `${id}-hint` : undefined}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      data-part={part}
      className="kit-focus flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg py-1 text-left text-kit text-kit-text disabled:cursor-not-allowed disabled:opacity-40"
    >
      <span>
        <span id={`${id}-label`} className="block">{label}</span>
        {hint && <span id={`${id}-hint`} className="block text-[12px]/[17px] text-kit-soft">{hint}</span>}
      </span>
      <span aria-hidden="true" className={`flex h-6 w-10 flex-none rounded-full p-[3px] transition-colors motion-reduce:transition-none ${checked ? "justify-end bg-kit-accent" : "bg-kit-line-strong"}`}>
        <span className={`size-[18px] rounded-full ${checked ? "bg-kit-on-accent" : "bg-kit-text"}`} />
      </span>
    </button>
  );
}
