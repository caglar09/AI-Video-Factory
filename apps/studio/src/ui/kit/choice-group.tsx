"use client";

import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { nextIndex } from "./list-keys";

export interface Option<V extends string> { value: V; label: string; hint?: string; icon?: ReactNode; disabled?: boolean }

/** Tek seçimli düğme grubu: Tab gruba girer, ok tuşları seçer. İpucu ya da simge verilince kutu başlık + açıklama düzenine geçer. */
export function Secenek<V extends string>({ label, options, value, onChange, columns = options.length, part }: {
  label: string;
  options: readonly Option<V>[];
  value: V | undefined;
  onChange: (value: V) => void;
  columns?: number;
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
        const rich = Boolean(option.hint || option.icon);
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
            className={`kit-focus flex min-h-11 cursor-pointer rounded-xl border text-kit disabled:cursor-not-allowed disabled:opacity-40 ${rich ? "items-start gap-3 px-4 py-3.5 text-left" : "items-center justify-center px-1 text-center"} ${on ? "border-kit-accent bg-kit-selected text-kit-accent" : "border-kit-line bg-kit-field text-kit-soft enabled:hover:text-kit-text"}`}
          >
            {option.icon}
            <span className="min-w-0">
              <span className={rich ? `block font-medium ${on ? "" : "text-kit-text"}` : undefined}>{option.label}</span>
              {option.hint && <span className="block text-kit-small text-kit-soft">{option.hint}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
