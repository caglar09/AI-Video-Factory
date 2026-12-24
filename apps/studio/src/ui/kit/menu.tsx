"use client";

import Link from "next/link";
import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useI18n } from "../../app/locale-provider";
import { buttonClass, type ButtonLook, type ButtonSize } from "./button";
import { nextIndex } from "./list-keys";
import { useOutsidePress } from "./use-outside-press";
import { usePopup } from "./use-popup";

/** `download` verilen bağlantı dosyayı indirir (değer önerilen dosya adı); Next bağlantısı yerine düz `<a>` çizilir. */
export type MenuItem = { label: string; danger?: boolean; disabled?: boolean } & ({ onSelect: () => void; href?: never; download?: never } | { href: string; download?: string; onSelect?: never });

/**
 * "⋯" düğmesi ve menüsü. Menü ekrana sabitlenir; taşanı kesen kartların içinde de tam görünür.
 * `trigger` verilirse "⋯" yerine yazılı düğme çizilir (05'teki "Kullan"); düğmenin adı yazısıdır, `label` menünün adıdır.
 */
export function Menu({ items, label, trigger }: { items: readonly MenuItem[]; label?: string; trigger?: { text: string; look?: ButtonLook; size?: ButtonSize } }) {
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
  // Sayfa kayınca menü kapanır.
  usePopup(open, button, menu, "right", close);
  useLayoutEffect(() => {
    if (!open) return;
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
        aria-label={trigger ? undefined : name}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open ? close() : show("first"))}
        onKeyDown={(event) => {
          if (open || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
          event.preventDefault();
          show(event.key === "ArrowDown" ? "first" : "last");
        }}
        className={trigger ? buttonClass(trigger.look ?? "secondary", trigger.size ?? 44) : "kit-focus size-10 cursor-pointer rounded-xl border border-kit-line bg-kit-field text-kit text-kit-text hover:border-kit-dashed"}
      >
        {trigger ? trigger.text : "⋯"}
      </button>
      {open && (
        <div ref={menu} id={id} role="menu" aria-label={name} onKeyDown={onKeyDown} className="fixed z-50 min-w-48 no-scrollbar overflow-y-auto rounded-[14px] border border-kit-line-strong bg-kit-card p-1.5 text-kit shadow-xl">
          {items.map((item) => {
            const className = `flex min-h-11 w-full items-center rounded-[10px] px-3 text-left -outline-offset-2 hover:bg-kit-field focus:bg-kit-field aria-disabled:cursor-not-allowed aria-disabled:opacity-40 ${item.danger ? "text-kit-red" : "text-kit-text"}`;
            if (item.href && item.download !== undefined && !item.disabled) return <a key={item.label} href={item.href} download={item.download} role="menuitem" tabIndex={-1} onClick={back} className={className}>{item.label}</a>;
            if (item.href && !item.disabled) return <Link key={item.label} href={item.href} role="menuitem" tabIndex={-1} onClick={back} className={className}>{item.label}</Link>;
            // Odak önce düğmeye döner; açılacak pencere kapanınca oraya geri verir.
            return <button key={item.label} type="button" role="menuitem" tabIndex={-1} aria-disabled={item.disabled || undefined} onClick={() => { if (item.disabled) return; back(); item.onSelect!(); }} className={`cursor-pointer ${className}`}>{item.label}</button>;
          })}
        </div>
      )}
    </div>
  );
}
