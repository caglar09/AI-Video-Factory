"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "../../app/locale-provider";
import { Dugme } from "./button";
import { OkSimgesi, TikSimgesi } from "./icons";
import { nextIndex } from "./list-keys";
import { useOutsidePress } from "./use-outside-press";
import { usePopup } from "./use-popup";

export interface ProjectChoice { id: string; name: string; image?: string }

/** Çalışılan proje: Projesiz, projeler ve "Yeni proje". Yeni proje burada açılır, onChange onun kimliğiyle çağrılır. */
export function ProjeSecici({ projects, value, onChange }: { projects: readonly ProjectChoice[]; value: string | undefined; onChange: (id: string | undefined) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Sayfa listeyi yenileyene kadar yeni proje burada durur.
  const [added, setAdded] = useState<ProjectChoice[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const close = useCallback(() => { setOpen(false); setCreating(false); setError(""); }, []);
  useOutsidePress(root, open, close);
  // Kaydırınca kapanmaz: telefonda ad yazmaya başlamak da sayfayı kaydırır.
  usePopup(open, button, popup, "left");
  useEffect(() => {
    if (open) list.current!.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
  }, [open]);

  const all = [...projects, ...added.filter((project) => !projects.some((known) => known.id === project.id))];
  const current = all.find((project) => project.id === value);
  const rows: { id: string | undefined; name: string }[] = [{ id: undefined, name: t("common.project.noneOption") }, ...all];

  const pick = (id: string | undefined) => {
    close();
    button.current!.focus();
    // Seçili proje listede olmayabilir (silinmiş); o zaman "Projesiz" de bir değişikliktir.
    if (id !== value) onChange(id);
  };
  const onListKey = (event: KeyboardEvent<HTMLUListElement>) => {
    const items = [...event.currentTarget.children] as HTMLElement[];
    const at = items.indexOf(event.target as HTMLElement);
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      pick(rows[at]!.id);
      return;
    }
    const to = nextIndex(event.key, at, items.length);
    if (to === undefined) return;
    event.preventDefault();
    items[to]!.focus();
  };
  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: name.trim() }) });
      const body = (await response.json()) as { project?: ProjectChoice; error?: string };
      if (!response.ok || !body.project) throw new Error(body.error);
      setAdded((known) => [...known, body.project!]);
      setName("");
      pick(body.project.id);
    } catch (cause) {
      setError((cause as Error).message || t("common.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={root} className="inline-block max-w-full text-kit text-kit-text" onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close(); }} onKeyDown={(event) => { if (open && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); button.current!.focus(); } }}>
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        data-part="proje-secici"
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(event) => { if (!open && event.key === "ArrowDown") { event.preventDefault(); setOpen(true); } }}
        className={`kit-focus flex max-w-full cursor-pointer items-center gap-3 rounded-[14px] border border-kit-line bg-kit-card pr-3.5 text-left hover:border-kit-line-strong ${current ? "min-h-[52px] py-1.5 pl-1.5" : "min-h-12 py-1.5 pl-3.5"}`}
      >
        {current ? (
          <>
            {current.image
              ? <img src={current.image} alt="" className="size-10 flex-none rounded-[10px] object-cover object-[50%_10%]" />
              : <span aria-hidden="true" className="flex size-10 flex-none items-center justify-center rounded-[10px] bg-kit-field text-kit-soft">{current.name.slice(0, 1)}</span>}
            <span className="flex min-w-0 flex-col">
              <span className="text-kit-tiny text-kit-soft">{t("common.project.current")}</span>
              <span className="truncate text-[15px]/5 font-semibold">{current.name}</span>
            </span>
          </>
        ) : t("common.project.none")}
        <span className="text-kit-soft"><OkSimgesi /></span>
      </button>
      {open && (
        <div ref={popup} className="fixed z-50 flex w-72 max-w-[calc(100vw-2rem)] flex-col no-scrollbar overflow-y-auto rounded-[14px] border border-kit-line-strong bg-kit-card p-1.5 shadow-xl">
          <ul ref={list} role="listbox" aria-label={t("common.project.list")} onKeyDown={onListKey} className="max-h-72 min-h-11 no-scrollbar overflow-y-auto">
            {rows.map((row) => {
              const on = row.id === current?.id;
              return (
                <li key={row.id ?? ""} role="option" aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => pick(row.id)} className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 -outline-offset-2 hover:bg-kit-field focus:bg-kit-field ${on ? "text-kit-accent" : ""}`}>
                  <span className="truncate">{row.name}</span>
                  {on && <TikSimgesi />}
                </li>
              );
            })}
          </ul>
          <div className="mt-1.5 flex-none border-t border-kit-line pt-1.5">
            {creating ? (
              <form className="flex flex-col gap-2 p-1.5" onSubmit={(event) => { event.preventDefault(); void create(); }}>
                <input autoFocus value={name} maxLength={100} aria-label={t("common.project.name")} placeholder={t("common.project.name")} onChange={(event) => setName(event.target.value)} className="kit-focus min-h-11 rounded-xl border border-kit-line bg-kit-field px-3 placeholder:text-kit-dim" />
                {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
                <Dugme type="submit" look="primary" busy={busy} disabled={!name.trim()}>{t("common.project.create")}</Dugme>
              </form>
            ) : (
              <button type="button" onClick={() => setCreating(true)} className="kit-focus flex min-h-11 w-full cursor-pointer items-center rounded-[10px] px-3 text-left hover:bg-kit-field">{t("common.project.new")}</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
