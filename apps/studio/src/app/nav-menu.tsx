"use client";

import { WORK_KINDS } from "@ys/core";
import { ChevronDown, Plus, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { MessageKey } from "../lib/i18n";
import { useI18n } from "./locale-provider";

const PRIMARY_LINKS: { href: string; label: MessageKey }[] = [
  { href: "/", label: "nav.home" },
  { href: "/projects", label: "nav.projects" },
  { href: "/library", label: "nav.library" },
  { href: "/characters", label: "nav.characters" },
];

const SETTINGS_ITEMS: { href: string; label: MessageKey }[] = [
  { href: "/settings/agents", label: "nav.models" },
  { href: "/settings/pricing", label: "nav.pricing" },
  { href: "/settings/rules", label: "nav.rules" },
  { href: "/settings/lessons", label: "nav.lessons" },
  { href: "/settings/costs", label: "nav.costs" },
  { href: "/settings/dev-tools", label: "nav.devTools" },
];

type MenuId = "create" | "settings";

/** Geçerli yoldan proje kimliğini çıkarır (/projects/[id] altında ise). */
export function projectIdFromPath(path: string): string | undefined {
  const match = /^\/projects\/([^/]+)/.exec(path);
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return match[1];
  }
}

/** Oluşturma bağlantısına aktif proje bağlamını ekler. */
export function createHref(baseHref: string, projectId?: string): string {
  return projectId ? `${baseHref}?project=${encodeURIComponent(projectId)}` : baseHref;
}

/** Menü öğesinin geçerli sayfayı temsil edip etmediğini belirler. */
export function isActive(href: string, path: string): boolean {
  if (!path) return false;
  if (href === "/") return path === "/" || path === "/videos" || (path.startsWith("/episodes/") && path !== "/episodes/new");
  if (href === "/create") return path === "/create" || path.startsWith("/create/") || path === "/episodes/new";
  return path === href || path.startsWith(`${href}/`);
}

function focusMenuItem(menu: HTMLDivElement, index: number | "first" | "last"): void {
  const items = menu.querySelectorAll<HTMLElement>('[role="menuitem"]');
  const target = index === "first" ? 0 : index === "last" ? items.length - 1 : ((index % items.length) + items.length) % items.length;
  items[target]!.focus();
}

function NavDropdown({
  id,
  label,
  icon,
  buttonClass,
  active,
  open,
  onOpen,
  onClose,
  items,
  path,
}: {
  id: MenuId;
  label: string;
  icon: ReactNode;
  buttonClass: string;
  active: boolean;
  open: boolean;
  onOpen: (id: MenuId) => void;
  onClose: () => void;
  items: { href: string; label: string; dividerBefore?: boolean }[];
  path: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<"first" | "last" | null>(null);

  useEffect(() => {
    if (!open) return;
    if (pendingFocus.current) {
      focusMenuItem(menuRef.current!, pendingFocus.current);
      pendingFocus.current = null;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, onClose]);

  function onButtonKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const target = event.key === "ArrowDown" ? "first" : "last";
      if (open) focusMenuItem(menuRef.current!, target);
      else {
        pendingFocus.current = target;
        onOpen(id);
      }
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      onClose();
    }
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const elements = [...menuRef.current!.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const currentIndex = elements.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      buttonRef.current?.focus();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      focusMenuItem(menuRef.current!, currentIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusMenuItem(menuRef.current!, currentIndex <= 0 ? "last" : currentIndex - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusMenuItem(menuRef.current!, "first");
    } else if (event.key === "End") {
      event.preventDefault();
      focusMenuItem(menuRef.current!, "last");
    } else if (event.key === "Tab") {
      onClose();
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `nav-menu-${id}` : undefined}
        onClick={() => (open ? onClose() : onOpen(id))}
        onKeyDown={onButtonKeyDown}
        className={`${buttonClass} ${active ? "ring-2 ring-accent/40" : ""}`}
      >
        {icon}
        <span>{label}</span>
        <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          ref={menuRef}
          id={`nav-menu-${id}`}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          className="absolute right-0 z-30 mt-1.5 min-w-52 rounded-xl border border-line bg-panel p-1.5 shadow-xl"
        >
          {items.map((item) => {
            const baseHref = item.href.split("?")[0]!;
            const itemActive = isActive(baseHref, path);
            return (
              <div key={item.href}>
                {item.dividerBefore && <div className="my-1 border-t border-line" role="separator" />}
                <Link
                  href={item.href}
                  role="menuitem"
                  aria-current={itemActive ? "page" : undefined}
                  onClick={onClose}
                  className={`block rounded-lg px-3 py-2 text-sm transition focus:bg-panel-2 focus:text-white focus:outline-none ${
                    itemActive ? "bg-panel-2 font-medium text-white" : "text-muted hover:bg-panel-2 hover:text-white"
                  }`}
                >
                  {item.label}
                </Link>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Birincil üst gezinme: Ana sayfa, Projeler, Kütüphane, Karakterler, + Oluştur ▾ ve Ayarlar ▾. */
export function NavMenu() {
  const { t } = useI18n();
  // Next dışında (sunucu testinde) yol bağlamı yoktur.
  const path = usePathname() ?? "";
  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);
  const closeMenu = useCallback(() => setOpenMenu(null), []);
  const projectId = projectIdFromPath(path);

  useEffect(() => {
    setOpenMenu(null);
  }, [path]);

  const createItems = [
    ...WORK_KINDS.map((kind) => ({
      href: createHref(`/create/${kind}`, projectId),
      label: t(`work.kind.${kind}.title` as MessageKey),
    })),
    { href: createHref("/create", projectId), label: t("nav.createAll"), dividerBefore: true },
  ];

  const settingsItems = SETTINGS_ITEMS.map((item) => ({
    href: item.href,
    label: t(item.label),
  }));

  return (
    <nav aria-label={t("nav.label")} className="flex flex-wrap items-center gap-1.5 text-sm">
      {PRIMARY_LINKS.map((item) => {
        const on = isActive(item.href, path);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={on ? "page" : undefined}
            className={`rounded-lg border px-3 py-1.5 transition ${
              on ? "border-line bg-panel-2 text-white" : "border-transparent text-muted hover:border-line hover:text-white"
            }`}
          >
            {t(item.label)}
          </Link>
        );
      })}
      <NavDropdown
        id="create"
        label={t("nav.create")}
        icon={<Plus size={15} />}
        buttonClass="btn-primary px-3 py-1.5"
        active={isActive("/create", path)}
        open={openMenu === "create"}
        onOpen={setOpenMenu}
        onClose={closeMenu}
        items={createItems}
        path={path}
      />
      <NavDropdown
        id="settings"
        label={t("nav.settings")}
        icon={<Settings size={15} />}
        buttonClass="flex items-center gap-1.5 rounded-lg border border-transparent px-3 py-1.5 text-muted transition hover:border-line hover:text-white"
        active={isActive("/settings", path)}
        open={openMenu === "settings"}
        onOpen={setOpenMenu}
        onClose={closeMenu}
        items={settingsItems}
        path={path}
      />
    </nav>
  );
}
