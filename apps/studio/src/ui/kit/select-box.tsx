"use client";

import { useId, type ReactNode } from "react";
import { OkSimgesi } from "./icons";

/** Etiketi içinde duran açılır liste (48 px). Liste tarayıcının kendi select'idir: klavye ve ekran okuyucu hazır gelir. children: option ve optgroup. */
export function SecimKutusu({ label, value, onChange, disabled, children, part }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean; children: ReactNode; part?: string }) {
  const id = useId();
  return (
    <div data-part={part} className={`relative min-h-12 rounded-xl border border-kit-line bg-kit-field text-kit text-kit-text ${disabled ? "opacity-40" : ""}`}>
      <label htmlFor={id} className="pointer-events-none absolute top-1.5 left-3 text-kit-tiny text-kit-soft">{label}</label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="kit-focus w-full cursor-pointer appearance-none truncate rounded-xl bg-transparent pt-[22px] pr-9 pb-1.5 pl-3 disabled:cursor-not-allowed [&_optgroup]:bg-kit-field [&_option]:bg-kit-field"
      >
        {children}
      </select>
      <span className="pointer-events-none absolute top-4 right-3 text-kit-soft"><OkSimgesi /></span>
    </div>
  );
}
