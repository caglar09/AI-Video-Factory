// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActiveJobs } from "../../src/app/active-jobs.tsx";
import { MainFrame } from "../../src/app/main-frame.tsx";
import { json, renderIn, tr } from "./fixtures.tsx";

const nav = vi.hoisted(() => ({ path: null as string | null }));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<object>()), usePathname: () => nav.path }));

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); nav.path = null; });

describe("Stüdyo sayfası", () => {
  it("Stüdyo'da süren iş şeridi çizilmez ve yoklamaz; gövde kenardan kenara açılır", async () => {
    nav.path = "/";
    const api = vi.fn(async () => json({ jobs: [{ episodeId: "ep1", label: "job.render", startedAt: "2026-01-01T00:00:00Z" }] }));
    vi.stubGlobal("fetch", api);
    renderIn(<MainFrame><ActiveJobs /></MainFrame>);
    await act(async () => {});
    expect(api).not.toHaveBeenCalled();
    expect(screen.queryByText("ep1")).toBeNull();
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

describe("ActiveJobs", () => {
  it("lists running jobs, cancels one and hides itself when none run", async () => {
    let jobs = [{ episodeId: "ep1", label: "job.render", startedAt: "2026-01-01T00:00:00Z", lastLog: "ajan: x (m)" }];
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url} ${init?.body ?? ""}`);
      if (url === "/api/jobs/cancel") { jobs = []; return json({ ok: true }); }
      return json({ jobs });
    }));
    renderIn(<ActiveJobs />);
    expect(await screen.findByText("ep1")).toBeTruthy();
    expect(screen.getByText("ajan: x (m)")).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByText(tr("jobs.cancel"))));
    expect(calls.some((c) => c.startsWith("POST /api/jobs/cancel") && c.includes("ep1"))).toBe(true);
    expect(screen.queryByText("ep1")).toBeNull();
  });
  it("polls every four seconds and keeps the last list when the server answers with an error", async () => {
    vi.useFakeTimers();
    let polls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++polls === 1 ? json({ jobs: [{ episodeId: "ep7", label: "job.render", startedAt: "2026-01-01T00:00:00Z" }] }) : json({ error: "x" }, 500))));
    renderIn(<ActiveJobs />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    await act(async () => void (await vi.advanceTimersByTimeAsync(4000)));
    expect(polls).toBe(2);
    expect(screen.getByText("ep7")).toBeTruthy();
  });
  it("survives a failing poll", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    const { container } = renderIn(<ActiveJobs />);
    await act(async () => undefined);
    expect(container.textContent).toBe("");
  });
});
