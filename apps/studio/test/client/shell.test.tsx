// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = { refresh: vi.fn(), push: vi.fn() };
const nav = { path: "/" as string | null };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => nav.path }));

import { AutoRefresh } from "../../src/app/auto-refresh.tsx";
import { LanguageSwitch, useI18n } from "../../src/app/locale-provider.tsx";
import { createHref, isActive, NavMenu, projectIdFromPath } from "../../src/app/nav-menu.tsx";
import { renderIn } from "./fixtures.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  router.refresh.mockReset();
  nav.path = "/";
});

describe("AutoRefresh", () => {
  it("verilen aralıkla sayfayı yeniler, kaldırılınca durur", () => {
    vi.useFakeTimers();
    const view = render(<AutoRefresh everyMs={1000} />);
    expect(view.container.innerHTML).toBe("");
    act(() => void vi.advanceTimersByTime(3000));
    expect(router.refresh).toHaveBeenCalledTimes(3);
    view.unmount();
    act(() => void vi.advanceTimersByTime(5000));
    expect(router.refresh).toHaveBeenCalledTimes(3);
  });
});

describe("LanguageSwitch / useI18n", () => {
  it("geçerli dili basılı gösterir; başka dil seçilince çerez yazılır ve sayfa yenilenir", () => {
    renderIn(<LanguageSwitch />, "tr");
    const trBtn = screen.getByRole("button", { name: "tr" });
    const enBtn = screen.getByRole("button", { name: "en" });
    expect(trBtn.getAttribute("aria-pressed")).toBe("true");
    expect(enBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(enBtn);
    expect(document.cookie).toContain("ys-lang=en");
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("İngilizce sağlayıcıda EN basılıdır", () => {
    renderIn(<LanguageSwitch />, "en");
    expect(screen.getByRole("button", { name: "en" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("sağlayıcı yoksa varsayılan dil Türkçe", () => {
    function Probe() {
      const { locale, t } = useI18n();
      return (
        <span>
          {locale}:{t("common.loading")}
        </span>
      );
    }
    render(<Probe />);
    expect(screen.getByText("tr:Yükleniyor…")).toBeTruthy();
  });
});

describe("NavMenu", () => {
  it("yeni birincil menüyü, aktif sayfayı ve açılır menü öğelerini gösterir", () => {
    nav.path = "/";
    renderIn(<NavMenu />, "tr");
    expect(screen.getByRole("navigation", { name: "Ana gezinme" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ana sayfa" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Projeler" }).getAttribute("href")).toBe("/projects");
    expect(screen.getByRole("link", { name: "Kütüphane" }).getAttribute("href")).toBe("/library");
    expect(screen.getByRole("link", { name: "Karakterler" }).getAttribute("href")).toBe("/characters");
    expect(screen.getByRole("link", { name: "Videolar" }).getAttribute("href")).toBe("/videos");
    expect(screen.getByRole("button", { name: "Oluştur" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("button", { name: "Oluştur" }).getAttribute("aria-controls")).toBeNull();
    expect(screen.getByRole("button", { name: "Ayarlar" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("button", { name: "Ayarlar" }).getAttribute("aria-controls")).toBeNull();

    cleanup();
    nav.path = "/settings/agents";
    renderIn(<NavMenu />, "tr");
    const settingsBtn = screen.getByRole("button", { name: "Ayarlar" });
    expect(settingsBtn.className).toContain("ring-2");
    fireEvent.click(settingsBtn);
    expect(settingsBtn.getAttribute("aria-expanded")).toBe("true");
    expect(settingsBtn.getAttribute("aria-controls")).toBe("nav-menu-settings");
    const agentsItem = screen.getByRole("menuitem", { name: "Model ve sağlayıcı ayarları" });
    expect(agentsItem.getAttribute("href")).toBe("/settings/agents");
    expect(agentsItem.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("menuitem", { name: "Fiyatlar" }).getAttribute("href")).toBe("/settings/pricing");
    // Uzmanlara yönelik ayarlar "Gelişmiş" başlığının altında toplanır.
    expect(screen.getByText("Gelişmiş")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Kurallar" }).getAttribute("href")).toBe("/settings/rules");
    expect(screen.getByRole("menuitem", { name: "Dersler" }).getAttribute("href")).toBe("/settings/lessons");
    expect(screen.getByRole("menuitem", { name: "Maliyetler" }).getAttribute("href")).toBe("/settings/costs");
    expect(screen.getByRole("menuitem", { name: "Geliştirici araçları" }).getAttribute("href")).toBe("/settings/dev-tools");
    fireEvent.click(settingsBtn);
    expect(settingsBtn.getAttribute("aria-expanded")).toBe("false");

    cleanup();
    // Next dışında yol yoksa hiçbir öğe seçili değil.
    nav.path = null;
    renderIn(<NavMenu />, "en");
    expect(screen.queryByRole("link", { current: "page" })).toBeNull();
  });

  it("+ Oluştur menüsü proje bağlamındayken projeyi önceden seçer", () => {
    nav.path = "/projects/proj-1/photos";
    renderIn(<NavMenu />, "tr");
    const createBtn = screen.getByRole("button", { name: "Oluştur" });
    fireEvent.click(createBtn);
    expect(screen.getByRole("menuitem", { name: "Video" }).getAttribute("href")).toBe("/create/video?project=proj-1");
    expect(screen.getByRole("menuitem", { name: "Fotoğraf" }).getAttribute("href")).toBe("/create/photo?project=proj-1");
    expect(screen.getByRole("menuitem", { name: "Karakter" }).getAttribute("href")).toBe("/create/character?project=proj-1");
    expect(screen.getByRole("menuitem", { name: "Oyun varlığı" }).getAttribute("href")).toBe("/create/game-asset?project=proj-1");
    expect(screen.getByRole("menuitem", { name: "3D model" }).getAttribute("href")).toBe("/create/model3d?project=proj-1");
    expect(screen.getByRole("menuitem", { name: "Tüm üretim türleri" }).getAttribute("href")).toBe("/create?project=proj-1");
    fireEvent.click(screen.getByRole("menuitem", { name: "Fotoğraf" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("açılır menülerde klavye gezinmesi, Escape ve dışarı tıklama çalışır", () => {
    nav.path = "/create/photo";
    renderIn(<NavMenu />, "tr");
    const createBtn = screen.getByRole("button", { name: "Oluştur" });
    expect(createBtn.className).toContain("ring-2");

    // ArrowDown ile aç ve ilk öğeye odaklan
    fireEvent.keyDown(createBtn, { key: "ArrowDown" });
    const menu = screen.getByRole("menu", { name: "Oluştur" });
    const items = screen.getAllByRole("menuitem");
    expect(document.activeElement).toBe(items[0]);

    // Düğmede açıkken ArrowUp son öğeye gider, Escape kapatır
    fireEvent.keyDown(createBtn, { key: "ArrowUp" });
    expect(document.activeElement).toBe(items.at(-1));
    fireEvent.keyDown(createBtn, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();

    // ArrowUp ile aç ve son öğeye odaklan
    fireEvent.keyDown(createBtn, { key: "ArrowUp" });
    const itemsReopened = screen.getAllByRole("menuitem");
    expect(document.activeElement).toBe(itemsReopened.at(-1));

    // Menü içinde Home, End, ArrowDown, ArrowUp, Escape
    const reopenedMenu = screen.getByRole("menu", { name: "Oluştur" });
    fireEvent.keyDown(reopenedMenu, { key: "Home" });
    expect(document.activeElement).toBe(itemsReopened[0]);
    fireEvent.keyDown(reopenedMenu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(itemsReopened[1]);
    fireEvent.keyDown(reopenedMenu, { key: "ArrowUp" });
    expect(document.activeElement).toBe(itemsReopened[0]);
    fireEvent.keyDown(reopenedMenu, { key: "ArrowUp" });
    expect(document.activeElement).toBe(itemsReopened.at(-1));
    fireEvent.keyDown(reopenedMenu, { key: "End" });
    expect(document.activeElement).toBe(itemsReopened.at(-1));
    fireEvent.keyDown(reopenedMenu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(createBtn);

    // Tab menüyü kapatır; diğer tuşlar ve kapalı düğmede Escape menüyü etkilemez
    fireEvent.keyDown(createBtn, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(createBtn);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Enter" });
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();

    // Dışarı tıklama menüyü kapatır; içeride pointerdown kapatmaz
    fireEvent.click(createBtn);
    const activeMenu = screen.getByRole("menu");
    fireEvent.pointerDown(activeMenu);
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
    void menu;
  });

  it("isActive, projectIdFromPath ve createHref yardımcılarını doğrular", () => {
    expect(isActive("/", "")).toBe(false);
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/", "/videos")).toBe(false);
    expect(isActive("/", "/episodes/e1")).toBe(false);
    expect(isActive("/videos", "/videos")).toBe(true);
    expect(isActive("/videos", "/videos/x")).toBe(true);
    expect(isActive("/videos", "/episodes/e1")).toBe(true);
    expect(isActive("/videos", "/episodes/new")).toBe(false);
    expect(isActive("/projects", "/projects/p1")).toBe(true);
    expect(isActive("/library", "/library/item-1")).toBe(true);
    expect(isActive("/characters", "/characters/x")).toBe(true);
    expect(isActive("/create", "/create")).toBe(true);
    expect(isActive("/create", "/create/photo")).toBe(true);
    expect(isActive("/create", "/episodes/new")).toBe(true);
    expect(isActive("/settings", "/settings/costs")).toBe(true);
    expect(isActive("/settings", "/settingsx")).toBe(false);

    expect(projectIdFromPath("/projects/abc%201/videos")).toBe("abc 1");
    expect(projectIdFromPath("/projects/%E0%A4%A")).toBe("%E0%A4%A");
    expect(projectIdFromPath("/library")).toBeUndefined();
    expect(createHref("/create/photo", "p1")).toBe("/create/photo?project=p1");
    expect(createHref("/create/photo")).toBe("/create/photo");
  });

  it("mobilde çekmece menüsünü açıp kapatır ve alt Oluştur bağlantısında proje bağlamını korur", () => {
    nav.path = "/projects/proj-9";
    renderIn(<NavMenu />, "tr");
    const toggle = screen.getByRole("button", { name: "Menüyü aç" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-controls")).toBe("mobile-nav-drawer");
    expect(document.getElementById("mobile-nav-drawer")).toBeNull();

    // Sabit alt çubuktaki + Oluştur bağlantısı aktif projeyi taşır
    expect(screen.getByRole("link", { name: "Oluştur" }).getAttribute("href")).toBe("/create?project=proj-9");

    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Menüyü kapat" }).getAttribute("aria-expanded")).toBe("true");
    const drawer = document.getElementById("mobile-nav-drawer")!;
    expect(drawer).toBeTruthy();
    expect(drawer.querySelector('a[href="/projects"][aria-current="page"]')).toBeTruthy();
    expect(drawer.querySelector('a[href="/create/photo?project=proj-9"]')).toBeTruthy();
    expect(drawer.querySelector('a[href="/settings/agents"]')).toBeTruthy();
    expect(drawer.textContent).toContain("Gelişmiş");
    expect(drawer.querySelector('a[href="/videos"]')).toBeTruthy();

    // Diğer Escape tuşu dışı tuşlar kapatmaz, Escape kapatır
    fireEvent.keyDown(document, { key: "Enter" });
    expect(document.getElementById("mobile-nav-drawer")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.getElementById("mobile-nav-drawer")).toBeNull();

    // Çekmecedeki bir bağlantıya tıklayınca kapanır
    fireEvent.click(screen.getByRole("button", { name: "Menüyü aç" }));
    const link = document.getElementById("mobile-nav-drawer")!.querySelector('a[href="/library"]')!;
    fireEvent.click(link);
    expect(document.getElementById("mobile-nav-drawer")).toBeNull();

    // Birincil, Oluştur ve Ayarlar bağlantılarının hepsi tıklanınca çekmeceyi kapatır
    fireEvent.click(screen.getByRole("button", { name: "Menüyü aç" }));
    fireEvent.click(document.getElementById("mobile-nav-drawer")!.querySelector('a[href="/create/photo?project=proj-9"]')!);
    expect(document.getElementById("mobile-nav-drawer")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Menüyü aç" }));
    fireEvent.click(document.getElementById("mobile-nav-drawer")!.querySelector('a[href="/settings/agents"]')!);
    expect(document.getElementById("mobile-nav-drawer")).toBeNull();
  });
});
