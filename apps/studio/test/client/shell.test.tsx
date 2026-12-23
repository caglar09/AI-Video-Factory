// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const router = { refresh: vi.fn(), push: vi.fn() };
const nav = { path: "/" as string | null };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => nav.path }));

import { AutoRefresh } from "../../src/app/auto-refresh.tsx";
import { useI18n } from "../../src/app/locale-provider.tsx";
import { NavMenu } from "../../src/app/nav-menu.tsx";
import { SettingsMenu } from "../../src/app/settings/settings-menu.tsx";
import { renderIn } from "./fixtures.tsx";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

describe("useI18n", () => {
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

describe("SettingsMenu", () => {
  it("sayfaları sırayla gösterir, etkin olanı ve çalışan sürümü söyler", () => {
    nav.path = "/settings/connections";
    renderIn(<SettingsMenu version="0.9.1" />);
    expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Bağlantılar", "/settings/connections"], ["Görev modelleri", "/settings/models"], ["MCP", "/settings/mcp"], ["Fiyatlar", "/settings/pricing"], ["Maliyetler", "/settings/costs"],
      ["Kurallar", "/settings/rules"], ["Dersler", "/settings/lessons"], ["Geliştirici araçları", "/settings/dev-tools"],
    ]);
    expect(screen.getByRole("link", { name: "Bağlantılar" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Kurallar" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByText("Sürüm 0.9.1")).toBeTruthy();
    expect(screen.queryByText(/^Yeni sürüm/)).toBeNull();
  });

  it("yeni sürümü, nasıl güncelleneceğini ve notlarını gösterir", () => {
    renderIn(<SettingsMenu version="0.9.1" latest={{ version: "1.0.0", url: "https://github.com/r/v1.0.0", publishedAt: "t" }} />, "en");
    expect(screen.getByText("New version: 1.0.0")).toBeTruthy();
    expect(screen.getByText("git pull && pnpm install && pnpm studio:build")).toBeTruthy();
    expect(screen.getByRole("link", { name: "What changed" }).getAttribute("href")).toBe("https://github.com/r/v1.0.0");
  });
});

describe("Studio header", () => {
  function counts(running: number, waiting = 0, error = 0) {
    return Response.json({ counts: { running, waiting, error } });
  }

  it("lists the new destinations, marks the active section and hides zero badges", async () => {
    const fetcher = vi.fn(async () => counts(0));
    vi.stubGlobal("fetch", fetcher);
    nav.path = "/projects/p1";
    renderIn(<NavMenu />, "tr");
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "AI Video Factory", "Stüdyo", "Projeler", "Karakterler", "Kütüphane", "İşler", "Ayarlar",
    ]);
    expect(screen.getByRole("link", { name: "Projeler" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "İşler" }).getAttribute("href")).toBe("/jobs");
  });

  it("marks a video's stops under Studio and the video list under Library", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => counts(0)));
    nav.path = "/videos/ep1/script";
    renderIn(<NavMenu />, "tr");
    expect(screen.getByRole("link", { name: "Stüdyo" }).getAttribute("aria-current")).toBe("page");
    cleanup();
    nav.path = "/videos";
    renderIn(<NavMenu />, "tr");
    expect(screen.getByRole("link", { name: "Kütüphane" }).getAttribute("aria-current")).toBe("page");
    await act(async () => {});
  });

  it("links each badge to its group and supports locale changes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => counts(1, 2, 3)));
    nav.path = "/settings/pricing";
    renderIn(<NavMenu />, "en");
    expect((await screen.findByRole("link", { name: "1 running" })).getAttribute("href")).toBe("/jobs?group=running");
    expect(screen.getByRole("link", { name: "2 need you" }).getAttribute("href")).toBe("/jobs?group=waiting");
    expect(screen.getByRole("link", { name: "3 failed" }).getAttribute("href")).toBe("/jobs?group=failed");
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByRole("button", { name: "tr" }));
    expect(document.cookie).toContain("ys-lang=tr");
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("pauses hidden polls and retries a failed or offline summary", async () => {
    vi.useFakeTimers();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const fetcher = vi.fn().mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(new Response(null, { status: 500 })).mockImplementation(async () => counts(0, 1));
    vi.stubGlobal("fetch", fetcher);
    nav.path = null;
    renderIn(<NavMenu />);
    expect(fetcher).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("link", { name: "1 iş onay bekliyor" })).toBeTruthy();
  });

  it("keeps only one outstanding poll and aborts it on unmount", async () => {
    vi.useFakeTimers();
    let finish!: (res: Response) => void;
    const fetcher = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", fetcher);
    const view = renderIn(<NavMenu />);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(fetcher).toHaveBeenCalledTimes(1);
    view.unmount();
    expect(fetcher.mock.calls[0]?.[1].signal?.aborted).toBe(true);
    await act(async () => finish(counts(1)));
  });
});
