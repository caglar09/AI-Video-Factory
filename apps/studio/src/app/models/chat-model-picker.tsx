"use client";

import { useMemo, useState } from "react";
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

/** Yüzlerce keşfedilmiş sohbet modelini aranabilir, gruplu ve açılıp kapanır biçimde seçtirir. */
export function ChatModelPicker({
  models,
  selected,
  disabled,
  title,
  onChange,
}: {
  models: readonly string[];
  selected: readonly string[];
  disabled?: boolean;
  /** Başlık (varsayılan: "Keşfedilen modeller"). */
  title?: string;
  onChange: (next: string[]) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const groups = useMemo(() => groupModels(models, query), [models, query]);
  const picked = new Set(selected);
  const shown = groups.reduce((n, g) => n + g.models.length, 0);
  const searching = query.trim() !== "";
  const toggleGroup = (name: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  const toggle = (id: string) => onChange(picked.has(id) ? selected.filter((m) => m !== id) : [...selected, id]);
  const setMany = (ids: string[], on: boolean) => {
    const set = new Set(selected);
    for (const id of ids) {
      if (on) set.add(id);
      else set.delete(id);
    }
    onChange([...set]);
  };

  return (
    <details className="rounded border border-line bg-panel/60 p-2">
      <summary className="cursor-pointer text-xs font-medium">
        {title ?? t("chatpick.summary")}{" "}
        <span className="font-normal text-muted">
          {t("chatpick.count", { shown, total: models.length, selected: selected.length })}
        </span>
      </summary>
      <div className="mt-2 grid gap-2">
        <input
          className="field py-1 text-xs"
          type="search"
          placeholder={t("chatpick.search")}
          aria-label={t("chatpick.search")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="grid gap-1">
          <span className="text-[11px] text-muted">{t("chatpick.selected")}</span>
          {selected.length === 0 ? (
            <span className="text-[11px] text-muted">{t("chatpick.none")}</span>
          ) : (
            <div className="flex flex-wrap gap-1">
              {selected.map((id) => (
                <button
                  key={id}
                  type="button"
                  className="rounded border border-line bg-panel px-1.5 py-0.5 text-[11px]"
                  title={t("chatpick.remove")}
                  disabled={disabled}
                  onClick={() => toggle(id)}
                >
                  <code>{id}</code> ✕
                </button>
              ))}
            </div>
          )}
        </div>
        {groups.length === 0 && <p className="text-[11px] text-muted">{t("chatpick.noMatch")}</p>}
        <div className="grid max-h-80 gap-1 overflow-y-auto">
          {groups.map((g) => {
            const isOpen = searching || open.has(g.name);
            const label = g.name || t("chatpick.other");
            const chosen = g.models.filter((m) => picked.has(m)).length;
            return (
              <div key={g.name || "_other"} className="rounded border border-line/70">
                <div className="flex items-center justify-between gap-2 px-2 py-1">
                  <button
                    type="button"
                    className="text-left text-xs font-medium"
                    aria-expanded={isOpen}
                    onClick={() => toggleGroup(g.name)}
                  >
                    {isOpen ? "▾" : "▸"} {label}{" "}
                    <span className="font-normal text-muted">
                      ({chosen}/{g.models.length})
                    </span>
                  </button>
                  <span className="flex gap-2 text-[11px]">
                    <button type="button" className="underline" disabled={disabled} onClick={() => setMany(g.models, true)}>
                      {t("chatpick.selectAll")}
                    </button>
                    <button type="button" className="underline" disabled={disabled} onClick={() => setMany(g.models, false)}>
                      {t("chatpick.clear")}
                    </button>
                  </span>
                </div>
                {isOpen && (
                  <div className="flex flex-wrap gap-1 border-t border-line/70 p-2">
                    {g.models.map((id) => (
                      <label key={id} className="flex items-center gap-1 rounded border border-line bg-panel px-2 py-0.5 text-[11px]">
                        <input type="checkbox" checked={picked.has(id)} disabled={disabled} onChange={() => toggle(id)} />
                        <code>{id}</code>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </details>
  );
}
