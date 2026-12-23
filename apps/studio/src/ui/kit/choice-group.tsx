"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { nextIndex } from "./list-keys";

export interface Option<V extends string> { value: V; label: string; hint?: string; icon?: ReactNode; disabled?: boolean }

/** Tek seçimli düğme grubu: Tab gruba girer, ok tuşları seçer. İpucu verilince kutu başlık + açıklama düzenine geçer (simge solda); yalnız simge yazının solunda ortalanır; `stacked` simgeyi yazının üstüne alır. */
export function Secenek<V extends string>({ label, options, value, onChange, columns = options.length, stacked, part }: {
  label: string;
  options: readonly Option<V>[];
  value: V | undefined;
  onChange: (value: V) => void;
  columns?: number;
  stacked?: boolean;
  part?: string;
}) {
  const group = useRef<HTMLDivElement>(null);
  const open = options.filter((option) => !option.disabled);
  // Seçim yoksa Tab ilk açık seçeneğe gelir.
  const tabStop = open.some((option) => option.value === value) ? value : open[0]?.value;
  const onKeyDown = (event: KeyboardEvent, current: V) => {
    const to = nextIndex(event.key, open.findIndex((option) => option.value === current), open.length);
    if (to === undefined) return;
    event.preventDefault();
    const next = open[to]!;
    group.current!.querySelectorAll<HTMLButtonElement>('[role="radio"]')[options.indexOf(next)]!.focus();
    onChange(next.value);
  };
  return (
    <div ref={group} role="radiogroup" aria-label={label} data-part={part} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {options.map((option) => {
        const on = option.value === value;
        // Yalnız simgeli kısa seçenek (Yatay, Dikey, Kare) ortada, simge yazının solunda durur; ipuçlu olan başlık + açıklamadır.
        const rich = Boolean(option.hint);
        const layout = stacked ? "flex-col gap-2 p-2.5 pt-3 text-left" : rich ? "items-start gap-3 px-4 py-3.5 text-left" : "items-center justify-center gap-2 px-1 text-center";
        const tone = !on ? "border-kit-line bg-kit-field text-kit-soft enabled:hover:text-kit-text" : `border-kit-accent text-kit-accent ${stacked ? "bg-kit-selected-look ring-1 ring-kit-accent" : "bg-kit-selected"}`;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={option.disabled}
            tabIndex={option.value === tabStop ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKeyDown(event, option.value)}
            className={`kit-focus flex min-h-11 cursor-pointer rounded-xl border text-kit disabled:cursor-not-allowed disabled:opacity-40 ${layout} ${tone}`}
          >
            {option.icon}
            <span className="min-w-0">
              <span className={rich ? `block font-medium ${on ? "" : "text-kit-text"}` : undefined}>{option.label}</span>
              {option.hint && <span className={`block text-kit-soft ${stacked ? "text-kit-tiny" : "text-kit-small"}`}>{option.hint}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
