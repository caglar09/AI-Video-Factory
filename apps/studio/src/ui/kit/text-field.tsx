"use client";

import { useId } from "react";

/** Etiketli tek satır metin alanı (44 px). İpucu ve hata alanın açıklaması olarak okunur. `password`: yazılan gizlenir, tarayıcı kaydetmez. */
export function MetinKutusu({ label, value, onChange, type = "text", placeholder, hint, disabled, autofocus, part }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "password" | "number";
  placeholder?: string;
  hint?: string;
  disabled?: boolean;
  /** Pencere açılınca odak buraya gelir (`Pencere`'nin data-autofocus kuralı). */
  autofocus?: boolean;
  part?: string;
}) {
  const id = useId();
  return (
    <div data-part={part} className="flex flex-col gap-1.5 text-kit text-kit-text">
      <label htmlFor={id} className="text-kit-small text-kit-soft">{label}</label>
      <input
        id={id}
        type={type === "password" ? "password" : "text"}
        inputMode={type === "number" ? "decimal" : undefined}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        aria-describedby={hint ? `${id}-hint` : undefined}
        data-autofocus={autofocus || undefined}
        onChange={(event) => onChange(event.target.value)}
        className="kit-focus min-h-11 w-full rounded-xl border border-kit-line bg-kit-field px-3 text-kit-text placeholder:text-kit-dim disabled:cursor-not-allowed disabled:opacity-40"
      />
      {hint && <p id={`${id}-hint`} className="text-kit-tiny text-kit-soft">{hint}</p>}
    </div>
  );
}
