"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../locale-provider";

/** Model kimliğinin ilk "/" öncesi parçası grup adıdır ("auto/x" → "auto"); yoksa boş döner. */
export function modelGroupOf(id: string): string {
  const i = id.indexOf("/");
  return i > 0 ? id.slice(0, i) : "";
}

export interface ModelGroup {
  name: string;
  models: string[];
}

/** Modelleri arama süzgecinden geçirip gruplara böler; büyük gruplar önce, "diğer" en sonda. */
export function groupModels(models: readonly string[], query: string): ModelGroup[] {
  const q = query.trim().toLowerCase();
  const map = new Map<string, string[]>();
  for (const id of models) {
    if (q && !id.toLowerCase().includes(q)) continue;
    const g = modelGroupOf(id);
    const list = map.get(g);
    if (list) list.push(id);
    else map.set(g, [id]);
  }
  return [...map.entries()]
    .map(([name, list]) => ({ name, models: list.sort((a, b) => a.localeCompare(b)) }))
    .sort((a, b) => (a.name === "" ? 1 : b.name === "" ? -1 : b.models.length - a.models.length || a.name.localeCompare(b.name)));
}

const MAX_SHOWN = 80;

/**
 * Tek bir yetenek (sohbet, görsel, video, ses) için model seçici (combobox).
 * Seçililer rozet olarak üstte durur (ilki varsayılan); kutuya yazınca keşfedilen modeller
 * gruplu bir listede süzülür. Liste yoksa ya da model listede değilse yazılan ad Enter ile eklenir.
 */
export function ModelMultiSelect({
  label,
  models,
  selected,
  disabled,
  onChange,
  onPendingChange,
}: {
  label: string;
  models: readonly string[];
  selected: readonly string[];
  disabled?: boolean;
  onChange: (next: string[]) => void;
  /** Kutuda eklenmemiş yazı kaldığında (boş değilse) üst bileşene bildirir; kaydetme bunu uyarıya çevirir. */
  onPendingChange?: (text: string) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const pendingRef = useRef(onPendingChange);
  pendingRef.current = onPendingChange;
  useEffect(() => {
    pendingRef.current?.(query.trim());
  }, [query]);
  // Yetenek kapatılınca ya da kart silinince bileşen kalkar; bekleyen yazı da silinir.
  useEffect(() => () => pendingRef.current?.(""), []);
  const [open, setOpen] = useState(false);
  const picked = new Set(selected);
  const q = query.trim();
  const groups = useMemo(() => groupModels(models.filter((m) => !picked.has(m)), query), [models, selected, query]);
  const flat = groups.flatMap((g) => g.models);
  const visible = new Set(flat.slice(0, MAX_SHOWN));
  const canAdd = q !== "" && !picked.has(q) && !models.includes(q);
  const add = (id: string) => {
    onChange([...selected, id]);
    setQuery("");
  };
  const remove = (id: string) => onChange(selected.filter((m) => m !== id));
  return (
    <div className="relative grid gap-1">
      <span className="text-muted">{label}</span>
      <div className="field flex flex-wrap items-center gap-1 py-1">
        {selected.map((id, i) => (
          <span key={id} className="flex items-center gap-1 rounded border border-line bg-panel px-1.5 py-0.5 text-[11px]">
            <code>{id}</code>
            {i === 0 && selected.length > 1 && <span className="text-accent">{t("chatpick.default")}</span>}
            <button type="button" aria-label={`${t("chatpick.remove")} ${id}`} title={t("chatpick.remove")} disabled={disabled} onClick={() => remove(id)}>
              ✕
            </button>
          </span>
        ))}
        <input
          role="combobox"
          aria-expanded={open}
          aria-label={label}
          className="min-w-[10rem] flex-1 bg-transparent font-mono text-xs outline-none"
          placeholder={selected.length === 0 ? t("chatpick.placeholder") : t("chatpick.more")}
          value={query}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (q === "") return;
              // Tam eşleşme, sonra yalnız büyük/küçük harf farkıyla eşleşen; yoksa yazılan ad olduğu gibi eklenir.
              const lower = q.toLowerCase();
              const resolved = models.find((m) => m === q) ?? models.find((m) => m.toLowerCase() === lower) ?? q;
              if (picked.has(q) || picked.has(resolved)) setQuery("");
              else add(resolved);
            } else if (e.key === "Escape") setOpen(false);
            else if (e.key === "Backspace" && query === "" && selected.length > 0) remove(selected[selected.length - 1]!);
          }}
        />
      </div>
      {open && (flat.length > 0 || canAdd) && (
        <div role="listbox" aria-label={label} className="absolute left-0 right-0 top-full z-20 mt-1 grid max-h-64 gap-0.5 overflow-y-auto rounded border border-line bg-panel p-1 shadow-lg">
          {canAdd && (
            <button type="button" role="option" aria-selected={false} className="rounded px-2 py-1 text-left text-xs hover:bg-line/40" onMouseDown={(e) => e.preventDefault()} onClick={() => add(q)}>
              {t("chatpick.add", { name: q })}
            </button>
          )}
          {groups.map((g) => {
            const list = g.models.filter((m) => visible.has(m));
            if (list.length === 0) return null;
            return (
              <div key={g.name || "_other"} className="grid">
                <span className="px-2 pt-1 text-[10px] uppercase tracking-wide text-muted">{g.name || t("chatpick.other")}</span>
                {list.map((id) => (
                  <button key={id} type="button" role="option" aria-selected={false} className="rounded px-2 py-1 text-left font-mono text-xs hover:bg-line/40" onMouseDown={(e) => e.preventDefault()} onClick={() => add(id)}>
                    {id}
                  </button>
                ))}
              </div>
            );
          })}
          {flat.length > MAX_SHOWN && <span className="px-2 py-1 text-[11px] text-muted">{t("chatpick.truncated", { n: flat.length - MAX_SHOWN })}</span>}
        </div>
      )}
    </div>
  );
}
