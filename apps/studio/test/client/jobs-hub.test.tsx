// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JobsBoard, summaryLine } from "../../src/app/jobs/jobs-board.tsx";
import { JobsIndicator } from "../../src/app/jobs-indicator.tsx";
import type { HubData, HubItem } from "../../src/lib/jobs-hub.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const item = (id: string, over: Partial<HubItem> = {}): HubItem => ({ id, kind: "photo", status: "draft", title: `Job ${id}`, at: "2026-12-22T09:00:00.000Z", href: `/projects/p/works/${id}`, logHref: `/projects/p/works/${id}`, activity: [], ...over });
const hub = (items: HubItem[]): HubData => ({ items, counts: { running: items.filter((i) => i.status === "running").length, waiting: items.filter((i) => i.status === "waiting").length, error: items.filter((i) => i.status === "error" || i.status === "stalled").length, done: items.filter((i) => i.status === "done").length, total: items.length } });

describe("jobs board", () => {
  const items = [
    item("run", { status: "running", stage: "generate", title: "Evliya", kind: "character", projectName: "Proje" }),
    item("wait", { status: "waiting", kind: "video", href: "/episodes/wait" }),
    item("bad", { status: "error", error: "Sağlayıcıya bağlanılamadı" }),
    item("stuck", { status: "stalled", stage: "generate", activity: [{ at: "2026-12-22T09:01:00.000Z", stage: "generate", level: "info", msg: "tek referans sınırı" }] }),
    item("ok", { status: "done" }),
    item("new"),
  ];

  it("shows every job, filters by plain-language group and explains the selected job", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(hub(items))));
    renderIn(<JobsBoard />);
    expect((await screen.findAllByText("Evliya")).length).toBeGreaterThan(0);
    expect(screen.getByRole("tab", { name: `${tr("jobs.hub.filter.all")} (6)` })).toBeTruthy();
    expect(screen.getByRole("tab", { name: `${tr("jobs.hub.filter.error")} (2)` })).toBeTruthy();
    // İlk iş otomatik seçilir; durumu düz dille anlatılır.
    expect(screen.getAllByText(tr("jobs.hub.now", { stage: tr("work.stage.generate") })).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.waiting")) }));
    expect(screen.queryByText("Evliya")).toBeNull();
    expect(screen.getByText(tr("jobs.hub.waitingHelp"))).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.error")) }));
    fireEvent.click(screen.getByRole("button", { name: /Job stuck/ }));
    expect(screen.getByText(tr("jobs.hub.stalledHelp"))).toBeTruthy();
    expect(screen.getByText("tek referans sınırı")).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("jobs.hub.open") }).getAttribute("href")).toBe("/projects/p/works/stuck");
    expect(screen.getByRole("link", { name: tr("jobs.hub.openLog") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Job bad/ }));
    expect(screen.getAllByText("Sağlayıcıya bağlanılamadı").length).toBeGreaterThan(0);
    expect(screen.getByText(tr("jobs.hub.noLog"))).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.done")) }));
    expect(screen.getAllByText(tr("jobs.hub.finished")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.running")) }));
    expect(screen.getAllByText("Evliya").length).toBeGreaterThan(0);
  });

  it("describes jobs with no stage, no error text and not yet started", () => {
    expect(summaryLine(item("a", { status: "running" }), tr)).toBe(tr("jobs.hub.nowPlain"));
    expect(summaryLine(item("b", { status: "error" }), tr)).toBe(tr("jobs.hub.failed"));
    expect(summaryLine(item("c", { status: "stalled" }), tr)).toBe(tr("jobs.hub.stalled", { stage: "—" }));
    expect(summaryLine(item("d"), tr)).toBe(tr("jobs.hub.notStarted"));
  });

  it("says when a group is empty and when loading fails, then recovers on the next poll", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let ok = false;
    vi.stubGlobal("fetch", vi.fn(async () => (ok ? json(hub([])) : json({}, 500))));
    renderIn(<JobsBoard />);
    expect((await screen.findByRole("alert")).textContent).toBe(tr("jobs.hub.loadFailed"));
    ok = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(4100); });
    await waitFor(() => expect(screen.getByText(tr("jobs.hub.empty"))).toBeTruthy());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps showing the last list when a poll throws", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<JobsBoard />);
    expect((await screen.findByRole("alert")).textContent).toBe(tr("jobs.hub.loadFailed"));
  });
});

describe("jobs indicator", () => {
  it("stays hidden when nothing needs attention and links to the jobs page otherwise", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ counts: { running: 0, waiting: 0, error: 0 } })));
    const { container } = renderIn(<JobsIndicator />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.querySelector("a")).toBeNull();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({ counts: { running: 2, waiting: 1, error: 3 } })));
    renderIn(<JobsIndicator />);
    const link = await screen.findByRole("link", { name: tr("jobs.indicator.label", { running: 2, waiting: 1, error: 3 }) });
    expect(link.getAttribute("href")).toBe("/jobs");
    expect(link.textContent).toContain("2");
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({ counts: { running: 0, waiting: 1, error: 0 } })));
    renderIn(<JobsIndicator />);
    expect((await screen.findByRole("link")).textContent).not.toContain("●");
  });

  it("ignores failed or offline polls", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    const { container } = renderIn(<JobsIndicator />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<JobsIndicator />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.querySelector("a")).toBeNull();
  });
});
