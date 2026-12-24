"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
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
 * Seçililer rozet olarak üstte durur; kutuya yazınca keşfedilen modeller gruplu bir listede süzülür.
 * Ok tuşları listede gezer, Enter seçer. Liste yoksa ya da model listede değilse yazılan ad Enter ile eklenir.
 * `showDefault` açıkken ilk seçili model "varsayılan" olarak işaretlenir ve diğerleri "varsayılan yap" düğmesi alır.
 */
export function ModelMultiSelect({
  label,
  models,
  selected,
  disabled,
  showDefault = true,
  onChange,
  onPendingChange,
}: {
  label: string;
  models: readonly string[];
  selected: readonly string[];
  disabled?: boolean;
  /** İlk seçilenin varsayılan olduğunu gösterir (sohbet modellerinde sıranın anlamı yok: kapalı tutun). */
  showDefault?: boolean;
  onChange: (next: string[]) => void;
  /** Kutuda eklenmemiş yazı kaldığında (boş değilse) üst bileşene bildirir; kaydetme bunu uyarıya çevirir. */
  onPendingChange?: (text: string) => void;
}) {
  const { t } = useI18n();
  const uid = useId();
  const listId = `${uid}-list`;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const pendingRef = useRef(onPendingChange);
  pendingRef.current = onPendingChange;
  useEffect(() => {
    pendingRef.current?.(query.trim());
  }, [query]);
  // Yetenek kapatılınca ya da kart silinince bileşen kalkar; bekleyen yazı da silinir.
  useEffect(() => () => pendingRef.current?.(""), []);
  const picked = new Set(selected);
  const q = query.trim();
  const groups = useMemo(() => groupModels(models.filter((m) => !picked.has(m)), query), [models, selected, query]);
  const flat = groups.flatMap((g) => g.models);
  const shownIds = flat.slice(0, MAX_SHOWN);
  // Büyük/küçük harf farkıyla eşleşen bir model varsa "adını ekle" satırı çıkmaz: Enter o modeli ekler.
  const canAdd = q !== "" && !picked.has(q) && !models.some((m) => m.toLowerCase() === q.toLowerCase());
  // Listede gezilen satırlar, görünen sırayla: önce gruplar, en sonda (varsa) "adını ekle".
  const rows: string[] = [...groups.flatMap((g) => g.models.filter((m) => shownIds.includes(m))), ...(canAdd ? [q] : [])];
  const addIndex = canAdd ? rows.length - 1 : -1;
  const inputRef = useRef<HTMLInputElement>(null);
  const optionId = (i: number) => `${uid}-opt-${i}`;
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${uid}-opt-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, uid]);
  const add = (id: string) => {
    onChange([...selected, id]);
    setQuery("");
    setActive(-1);
  };
  const remove = (id: string) => {
    onChange(selected.filter((m) => m !== id));
    setActive(-1);
  };
  const makeDefault = (id: string) => {
    onChange([id, ...selected.filter((m) => m !== id)]);
    // Basılan düğme kalkacağı için odak kutuya dönsün.
    inputRef.current?.focus();
  };
  const enterText = () => {
    if (q === "") return;
    // Tam eşleşme, sonra yalnız büyük/küçük harf farkıyla eşleşen; yoksa yazılan ad olduğu gibi eklenir.
    const lower = q.toLowerCase();
    const resolved = models.find((m) => m === q) ?? models.find((m) => m.toLowerCase() === lower) ?? q;
    if (picked.has(q) || picked.has(resolved)) setQuery("");
    else add(resolved);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      setActive((i) => Math.min(rows.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (open) setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && active >= 0 && rows[active] !== undefined) add(rows[active]!);
      else enterText();
    } else if (e.key === "Escape") {
      setOpen(false);
      setActive(-1);
    } else if (e.key === "Backspace" && !e.repeat && query === "" && selected.length > 0) {
      // Basılı tutulan Backspace birden çok modeli silmesin: yalnız ilk basış sayılır.
      remove(selected[selected.length - 1]!);
    }
  };
  const showList = open && rows.length > 0;
  return (
    <div className="relative grid gap-1">
      <span className="text-muted">{label}</span>
      <div className="field flex flex-wrap items-center gap-1 py-1">
        {selected.map((id, i) => (
          <span key={id} className="flex items-center gap-1 rounded border border-line bg-panel px-1.5 py-0.5 text-[11px]">
            <code>{id}</code>
            {showDefault && i === 0 && selected.length > 1 && <span className="text-accent">{t("chatpick.default")}</span>}
            {showDefault && i > 0 && (
              <button type="button" className="underline" aria-label={`${t("chatpick.makeDefault")} ${id}`} disabled={disabled} onClick={() => makeDefault(id)}>
                {t("chatpick.makeDefault")}
              </button>
            )}
            <button type="button" aria-label={`${t("chatpick.remove")} ${id}`} title={t("chatpick.remove")} disabled={disabled} onClick={() => remove(id)}>
              ✕
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? optionId(active) : undefined}
          aria-label={label}
          className="min-w-[10rem] flex-1 bg-transparent font-mono text-xs outline-none"
          placeholder={selected.length === 0 ? t("chatpick.placeholder") : t("chatpick.more")}
          value={query}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            setActive(-1);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label={label}
        className={`absolute left-0 right-0 top-full z-20 mt-1 max-h-64 gap-0.5 no-scrollbar overflow-y-auto rounded border border-line bg-panel p-1 shadow-lg ${showList ? "grid" : "hidden"}`}
      >
        {showList &&
          groups.map((g) => {
            const list = g.models.filter((m) => shownIds.includes(m));
            if (list.length === 0) return null;
            return (
              <div key={g.name || "_other"} className="grid">
                <span className="px-2 pt-1 text-[10px] uppercase tracking-wide text-muted">{g.name || t("chatpick.other")}</span>
                {list.map((id) => {
                  const i = rows.indexOf(id);
                  return (
                    <button
                      key={id}
                      id={optionId(i)}
                      type="button"
                      role="option"
                      aria-selected={active === i}
                      className={`rounded px-2 py-1 text-left font-mono text-xs hover:bg-line/40 ${active === i ? "bg-line/40" : ""}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => add(id)}
                    >
                      {id}
                    </button>
                  );
                })}
              </div>
            );
          })}
        {showList && canAdd && (
          <button
            id={optionId(addIndex)}
            type="button"
            role="option"
            aria-selected={active === addIndex}
            className={`rounded px-2 py-1 text-left text-xs hover:bg-line/40 ${active === addIndex ? "bg-line/40" : ""}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => add(q)}
          >
            {t("chatpick.add", { name: q })}
          </button>
        )}
        {showList && flat.length > MAX_SHOWN && <span className="px-2 py-1 text-[11px] text-muted">{t("chatpick.truncated", { n: flat.length - MAX_SHOWN })}</span>}
      </div>
    </div>
  );
}
