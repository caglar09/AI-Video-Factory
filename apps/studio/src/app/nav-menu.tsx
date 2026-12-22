"use client";

import { toolHref } from "../lib/routes";
import { WORK_KINDS } from "@ys/core";
import { ChevronDown, Menu, Plus, Settings, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { MessageKey } from "../lib/i18n";
import { useI18n } from "./locale-provider";

const PRIMARY_LINKS: { href: string; label: MessageKey }[] = [
  { href: "/", label: "nav.home" },
  { href: "/projects", label: "nav.projects" },
  { href: "/videos", label: "nav.episodes" },
  { href: "/jobs", label: "nav.jobs" },
  { href: "/characters", label: "nav.characters" },
  { href: "/library", label: "nav.library" },
];

const SETTINGS_ITEMS: { href: string; label: MessageKey; group?: MessageKey }[] = [
  { href: "/settings/agents", label: "nav.models" },
  { href: "/settings/pricing", label: "nav.pricing" },
  { href: "/settings/costs", label: "nav.costs" },
  // "Gelişmiş": üretimi yönetmek için gerekmeyen, uzmanlara yönelik ayarlar.
  { href: "/settings/rules", label: "nav.rules", group: "nav.advanced" },
  { href: "/settings/lessons", label: "nav.lessons" },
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
  if (href === "/videos") return path === "/videos" || path.startsWith("/videos/") || (path.startsWith("/episodes/") && path !== "/episodes/new");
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
  items: { href: string; label: string; dividerBefore?: boolean; groupLabel?: string }[];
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
          className="absolute right-0 z-30 mt-1.5 min-w-52 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-panel p-1.5 shadow-xl"
        >
          {items.map((item) => {
            const baseHref = item.href.split("?")[0]!;
            const itemActive = isActive(baseHref, path);
            return (
              <div key={item.href}>
                {item.dividerBefore && <div className="my-1 border-t border-line" role="separator" />}
                {item.groupLabel && <div className="px-3 pt-1 text-xs font-medium tracking-wide text-muted uppercase">{item.groupLabel}</div>}
                <Link
                  href={item.href}
                  role="menuitem"
                  aria-current={itemActive ? "page" : undefined}
                  onClick={onClose}
                  className={`flex min-h-11 items-center rounded-lg px-3 py-2 text-sm transition focus:bg-panel-2 focus:text-white focus-visible:outline-2 focus-visible:outline-accent ${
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

/** Birincil üst gezinme: masaüstünde yatay çubuk ve açılır menüler; mobilde hamburger çekmece ve alt Oluştur çubuğu. */
export function NavMenu() {
  const { t } = useI18n();
  // Next dışında (sunucu testinde) yol bağlamı yoktur.
  const path = usePathname() ?? "";
  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMenu = useCallback(() => setOpenMenu(null), []);
  const projectId = projectIdFromPath(path);

  useEffect(() => {
    setOpenMenu(null);
    setMobileOpen(false);
  }, [path]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const createItems = [
    ...WORK_KINDS.map((kind) => ({
      href: createHref(toolHref(kind), projectId),
      label: t(`work.kind.${kind}.title` as MessageKey),
    })),
    { href: createHref("/create", projectId), label: t("nav.createAll"), dividerBefore: true },
  ];

  const settingsItems = SETTINGS_ITEMS.map((item) => ({
    href: item.href,
    label: t(item.label),
    ...(item.group ? { dividerBefore: true, groupLabel: t(item.group) } : {}),
  }));

  return (
    <nav aria-label={t("nav.label")} className="flex items-center">
      <div className="hidden flex-wrap items-center gap-1.5 text-sm xl:flex">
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
      </div>

      <button
        type="button"
        aria-expanded={mobileOpen}
        aria-controls="mobile-nav-drawer"
        aria-label={t(mobileOpen ? "nav.closeMenu" : "nav.menu")}
        onClick={() => setMobileOpen((open) => !open)}
        className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border border-line bg-panel-2 text-white xl:hidden"
      >
        {mobileOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
      </button>

      {mobileOpen && (
        <div
          id="mobile-nav-drawer"
          className="fixed inset-x-0 top-[69px] bottom-16 z-40 overflow-y-auto border-b border-line bg-panel p-4 shadow-2xl xl:hidden"
        >
          <div className="grid gap-4 text-sm">
            <div className="grid gap-1">
              {PRIMARY_LINKS.map((item) => {
                const on = isActive(item.href, path);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={on ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={`flex min-h-11 items-center rounded-lg border px-3 py-2 ${
                      on ? "border-line bg-panel-2 font-medium text-white" : "border-transparent text-muted hover:bg-panel-2 hover:text-white"
                    }`}
                  >
                    {t(item.label)}
                  </Link>
                );
              })}
            </div>
            <div className="grid gap-1 border-t border-line pt-3">
              <div className="px-3 text-xs font-medium tracking-wide text-muted uppercase">{t("nav.create")}</div>
              {createItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className="flex min-h-11 items-center rounded-lg px-3 py-2 text-muted hover:bg-panel-2 hover:text-white"
                >
                  {item.label}
                </Link>
              ))}
            </div>
            <div className="grid gap-1 border-t border-line pt-3">
              <div className="px-3 text-xs font-medium tracking-wide text-muted uppercase">{t("nav.settings")}</div>
              {settingsItems.map((item) => (
                <div key={item.href} className="grid gap-1">
                  {item.groupLabel && <div className="px-3 pt-2 text-xs font-medium tracking-wide text-muted uppercase">{item.groupLabel}</div>}
                  <Link
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center rounded-lg px-3 py-2 text-muted hover:bg-panel-2 hover:text-white"
                  >
                    {item.label}
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel/95 px-4 py-2 backdrop-blur xl:hidden">
        <Link href={createHref("/create", projectId)} className="btn-primary flex min-h-11 w-full justify-center">
          <Plus size={16} aria-hidden="true" /> {t("nav.create")}
        </Link>
      </div>
    </nav>
  );
}
