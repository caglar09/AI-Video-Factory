// @vitest-environment happy-dom
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MainFrame } from "../../src/app/main-frame.tsx";
import { renderIn } from "./fixtures.tsx";

const nav = vi.hoisted(() => ({ path: null as string | null }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<object>()), usePathname: () => nav.path }));

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); nav.path = null; });

describe("Stüdyo sayfası", () => {
  it("Stüdyo ve video gövdesi kenardan kenara açılır", async () => {
    nav.path = "/";
    renderIn(<MainFrame><p>Sayfa</p></MainFrame>);
    expect(screen.getByRole("main").className).toBe("focus:outline-none");
    cleanup();
    nav.path = "/projects";
    renderIn(<MainFrame><p>Sayfa</p></MainFrame>);
    expect(screen.getByRole("main").className).toContain("max-w-screen-2xl");
    cleanup();
    // Video durakları kendi çizgisini kenardan kenara çizer; video listesi ortalanır.
    nav.path = "/videos/ep1/script";
    renderIn(<MainFrame><p>Sayfa</p></MainFrame>);
    expect(screen.getByRole("main").className).toBe("focus:outline-none");
    cleanup();
    nav.path = "/videos";
    renderIn(<MainFrame><p>Sayfa</p></MainFrame>);
    expect(screen.getByRole("main").className).toContain("max-w-screen-2xl");
    cleanup();
    nav.path = null;
    renderIn(<MainFrame><p>Sayfa</p></MainFrame>);
    expect(screen.getByRole("main").className).toContain("max-w-screen-2xl");
    cleanup();
    // Sonuç ekranı (03) da kenardan kenara; Kütüphane listesi ortalı kalır.
    nav.path = "/library/00000002-0000-4000-8000-000000000001";
    renderIn(<MainFrame><p>Sonuç</p></MainFrame>);
    expect(screen.getByRole("main").className).toBe("focus:outline-none");
    cleanup();
    nav.path = "/library";
    renderIn(<MainFrame><p>Liste</p></MainFrame>);
    expect(screen.getByRole("main").className).toContain("max-w-screen-2xl");
  });
});
