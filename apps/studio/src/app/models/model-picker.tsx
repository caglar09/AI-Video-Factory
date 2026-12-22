"use client";

import { acpChoice, MODEL_CHOICES, openaiChoice, type AcpBackend } from "@ys/core/models";
import { openaiUsable, type OpenAiProviderConfig } from "@ys/core/openai-providers";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../locale-provider";

export type PickerOption = { value: string; label: string; group: string };

/** Claude + ACP + OpenAI uyumlu ajanların tüm modellerini gruplu düz listeye çevirir. */
export function pickerOptions(
  backends: AcpBackend[],
  claudeLabel: string,
  openaiProviders: readonly OpenAiProviderConfig[] = [],
  claude: readonly { id: string; name: string }[] = MODEL_CHOICES.map((id) => ({ id, name: id })),
): PickerOption[] {
  return [
    ...claude.map((m) => ({ value: m.id, label: m.name, group: claudeLabel })),
    ...backends.flatMap((b) => b.models.map((m) => ({ value: acpChoice(b.id, m.id), label: m.name, group: b.label }))),
    ...openaiProviders
      .filter((p) => openaiUsable(p) && Boolean(p.capabilities.chat) && (p.models.chat?.length ?? 0) > 0)
      .flatMap((p) => p.models.chat!.map((m) => ({ value: openaiChoice(p.id, m), label: m, group: p.label }))),
  ];
}

/** Arama: büyük/küçük harf duyarsız, tüm kelimeler etiket, kimlik ya da sağlayıcı adında geçmeli. */
export function filterOptions(options: PickerOption[], query: string): PickerOption[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return options;
  return options.filter((o) => {
    const hay = `${o.label} ${o.value} ${o.group}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/**
 * Aranabilir, sağlayıcıya göre gruplanmış model seçici (combobox).
 * `value` boşsa varsayılan model kullanılır; ilk satır onu temsil eder.
 */
export function ModelPicker({
  value,
  options,
  defaultLabel,
  resetLabel,
  onChange,
  disabled,
  highlight,
  id,
  className = "",
}: {
  value: string;
  options: PickerOption[];
  defaultLabel: string;
  /** Boş değer satırının metni (verilmezse `defaultLabel`). */
  resetLabel?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  highlight?: boolean;
  id?: string;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  // Görünen satırlar: varsayılan (yalnız aramasızken) + süzülmüş modeller.
  const shown = useMemo(() => filterOptions(options, query), [options, query]);
  const rows: PickerOption[] = useMemo(() => (query.trim() ? shown : [{ value: "", label: resetLabel ?? defaultLabel, group: "" }, ...shown]), [shown, query, defaultLabel, resetLabel]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const current = value ? (options.find((o) => o.value === value)?.label ?? value) : defaultLabel;
  const close = () => {
    setOpen(false);
    setQuery("");
  };
  const pick = (v: string) => {
    close();
    onChange(v);
  };
  const openList = () => {
    const at = rows.findIndex((r) => r.value === value);
    setActive(at < 0 ? 0 : at);
    setOpen(true);
    setTimeout(() => input.current?.focus(), 0);
  };

  return (
    <div ref={root} className={`relative ${className}`}>
      <button
        type="button"
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        className={`flex w-64 max-w-full items-center justify-between gap-2 rounded-md border bg-panel-2 px-2 py-1 text-left text-sm disabled:opacity-60 ${highlight ? "border-accent" : "border-line"}`}
      >
        <span className="truncate">{current}</span>
        <span aria-hidden className="text-muted">▾</span>
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-80 max-w-[90vw] rounded-md border border-line bg-panel shadow-lg">
          <input
            ref={input}
            type="search"
            role="searchbox"
            aria-label={t("models.search")}
            placeholder={t("models.search")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, rows.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                const r = rows[active];
                if (r) pick(r.value);
              } else if (e.key === "Escape") close();
            }}
            className="w-full rounded-t-md border-b border-line bg-panel-2 px-3 py-2 text-sm"
          />
          <ul role="listbox" className="max-h-72 overflow-auto py-1 text-sm">
            {rows.length === 0 && <li className="px-3 py-2 text-muted">{t("models.noMatch")}</li>}
            {rows.map((r, i) => (
              <li key={`${r.group}:${r.value}`}>
                {r.group && r.group !== rows[i - 1]?.group && <div className="px-3 pt-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{r.group}</div>}
                <div
                  role="option"
                  aria-selected={r.value === value}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(r.value);
                  }}
                  className={`cursor-pointer truncate px-3 py-1.5 ${i === active ? "bg-accent/15" : ""} ${r.value === value ? "font-medium text-accent" : ""}`}
                >
                  {r.label}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
