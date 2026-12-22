"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "../../app/locale-provider";
import { nextIndex } from "./list-keys";
import { useOutsidePress } from "./use-outside-press";

export type MenuItem = { label: string; danger?: boolean; disabled?: boolean } & ({ onSelect: () => void; href?: never } | { href: string; onSelect?: never });

const GAP = 6;

/** "⋯" düğmesi ve menüsü. Menü ekrana sabitlenir; taşanı kesen kartların içinde de tam görünür. */
export function Menu({ items, label }: { items: readonly MenuItem[]; label?: string }) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const start = useRef<"first" | "last">("first");
  const name = label ?? t("common.more");

  const close = useCallback(() => setOpen(false), []);
  useOutsidePress(root, open, close);
  // Sayfa kayınca sabit duran menü düğmesinden kopar; kapanır.
  useEffect(() => {
    if (!open) return;
    const onScroll = (event: Event) => { if (!menu.current!.contains(event.target as Node)) close(); };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, close]);
  useLayoutEffect(() => {
    if (!open) return;
    const at = button.current!.getBoundingClientRect();
    const own = menu.current!.getBoundingClientRect();
    const below = at.bottom + GAP + own.height <= window.innerHeight;
    menu.current!.style.top = `${below ? at.bottom + GAP : Math.max(GAP, at.top - GAP - own.height)}px`;
    menu.current!.style.left = `${Math.max(GAP, at.right - own.width)}px`;
    const list = rows();
    list[start.current === "first" ? 0 : list.length - 1]?.focus({ preventScroll: true });
  }, [open]);

  const rows = () => [...menu.current!.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')];
  const show = (from: "first" | "last") => { start.current = from; setOpen(true); };
  const back = () => { close(); button.current!.focus(); };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Tab") { close(); return; }
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); back(); return; }
    const list = rows();
    const to = nextIndex(event.key, list.indexOf(event.target as HTMLElement), list.length);
    if (to === undefined) return;
    event.preventDefault();
    list[to]!.focus();
  };
  return (
    <div ref={root} className="inline-block">
      <button
        ref={button}
        type="button"
        aria-label={name}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open ? close() : show("first"))}
        onKeyDown={(event) => {
          if (open || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
          event.preventDefault();
          show(event.key === "ArrowDown" ? "first" : "last");
        }}
        className="kit-focus size-10 cursor-pointer rounded-xl border border-kit-line bg-kit-field text-kit text-kit-text hover:border-kit-dashed"
      >
        ⋯
      </button>
      {open && (
        <div ref={menu} id={id} role="menu" aria-label={name} onKeyDown={onKeyDown} className="fixed z-50 max-h-[calc(100dvh-12px)] min-w-48 overflow-y-auto rounded-[14px] border border-kit-line-strong bg-kit-card p-1.5 text-kit shadow-xl">
          {items.map((item) => {
            const className = `flex min-h-11 w-full items-center rounded-[10px] px-3 text-left -outline-offset-2 hover:bg-kit-field focus:bg-kit-field aria-disabled:cursor-not-allowed aria-disabled:opacity-40 ${item.danger ? "text-kit-red" : "text-kit-text"}`;
            if (item.href && !item.disabled) return <Link key={item.label} href={item.href} role="menuitem" tabIndex={-1} onClick={back} className={className}>{item.label}</Link>;
            // Odak önce düğmeye döner; açılacak pencere kapanınca oraya geri verir.
            return <button key={item.label} type="button" role="menuitem" tabIndex={-1} aria-disabled={item.disabled || undefined} onClick={() => { if (item.disabled) return; back(); item.onSelect!(); }} className={`cursor-pointer ${className}`}>{item.label}</button>;
          })}
        </div>
      )}
    </div>
  );
}
