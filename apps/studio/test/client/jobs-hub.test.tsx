// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { firstJob, groupOf, rowLine, stageText, statusText, whenText } from "../../src/app/jobs/job-line.ts";
import { waitingAction } from "../../src/app/jobs/job-detail.tsx";
import { JobsView } from "../../src/app/jobs/jobs-view.tsx";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import type { HubData, HubItem } from "../../src/lib/jobs-hub-types.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

const item = (id: string, over: Partial<HubItem> = {}): HubItem => ({ id, kind: "photo", status: "draft", projectId: "p", title: `Job ${id}`, at: "2026-12-22T09:00:00.000Z", href: `/projects/p/works/${id}`, logHref: `/projects/p/works/${id}`, activity: [], ...over });
const hub = (items: HubItem[], over: Partial<HubData> = {}): HubData => ({
  items, truncated: false,
  counts: { running: 0, waiting: 0, error: 0, draft: 0, done: 0, total: items.length },
  ...over,
});
const NO_LOG = { attempts: null, activity: [] };
type Extra = (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;
/** Liste, log ve (varsa) testin kendi uçları. */
const serve = (items: HubItem[], extra?: Extra, over: Partial<HubData> = {}) => vi.fn(async (url: string, init?: RequestInit) => {
  const own = await extra?.(url, init);
  if (own) return own;
  return url.startsWith("/api/jobs/logs") ? json(NO_LOG) : json(hub(items, over));
});
const posts = (method = "POST") => vi.mocked(fetch).mock.calls
  .filter(([, init]) => (init as RequestInit | undefined)?.method === method)
  .map(([url, init]) => [url as string, JSON.parse((init as RequestInit).body as string)]);
const row = (title: string) => screen.findByRole("button", { name: new RegExp(title) });
const group = (name: "needs" | "running" | "done") => within(screen.getByRole("region", { name: tr(`jobs.view.group.${name}`) }));

const five = [
  item("run", { status: "running", cardState: "running", stage: "generate" }),
  item("bad", { status: "error", cardState: "error", stage: "generate", error: "Servise bağlanılamadı", failureAction: "connections", failureButton: "Bağlantılarda düzelt" }),
  item("wait", { status: "waiting", cardState: "waiting", kind: "video", episodeId: "e1", gate: "script", href: "/videos/e1" }),
  item("halt", { status: "stalled", cardState: "stopped", stage: "generate" }),
  item("ok", { status: "done", cardState: "done" }),
];

describe("İşler", () => {
  it("reformats the saved failure sentence when the UI language changes without reloading", async () => {
    const failed = item("lang", { status: "error", cardState: "error", stage: "generate", error: "Üretim yarıda kaldı" });
    failed.failureByLocale = { tr: { error: "Üretim yarıda kaldı" }, en: { error: "Generate stopped halfway" } };
    vi.stubGlobal("fetch", serve([failed]));
    const view = renderIn(<JobsView />);
    await row("Job lang");
    expect(screen.getAllByText("Üretim yarıda kaldı")).toHaveLength(2);
    view.rerender(<LocaleProvider locale="en"><JobsView /></LocaleProvider>);
    expect(await screen.findAllByText("Generate stopped halfway")).toHaveLength(2);
    expect(screen.queryByText("Üretim yarıda kaldı")).toBeNull();
  });

  it("shows the saved production error beside the short failure sentence", async () => {
    const game = item("atlas", { kind: "game-asset", status: "error", cardState: "error", error: "Üretim yarıda kaldı", failureDetail: "Atlas çıktısı bulunamadı" });
    vi.stubGlobal("fetch", serve([game]));
    renderIn(<JobsView />);
    await row("Job atlas");
    expect(screen.getByText(tr("jobs.view.failureDetail", { message: "Atlas çıktısı bulunamadı" }))).toBeTruthy();
  });

  it("beş durumu üç grupta gösterir ve ilk iş düşeni seçer", async () => {
    vi.stubGlobal("fetch", serve(five));
    renderIn(<JobsView />);
    expect((await row("Job bad")).getAttribute("aria-pressed")).toBe("true");
    for (const id of ["bad", "wait", "halt"]) expect(group("needs").getByRole("button", { name: new RegExp(`Job ${id}`) })).toBeTruthy();
    expect(group("running").getByRole("button", { name: /Job run/ })).toBeTruthy();
    expect(group("done").getByRole("button", { name: /Job ok/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: new RegExp(tr("jobs.view.tab.jobs")) }).textContent).toContain("5");
    // Hata cümlesi satırda ve "Ne oldu?" kutusunda aynıdır.
    expect(screen.getAllByText("Servise bağlanılamadı")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Bağlantılarda düzelt" }).getAttribute("href")).toBe("/settings/connections");
  });

  it("onay bekleyende kendi ekranına, bitende işe gider; seçim adrese yazılır", async () => {
    vi.stubGlobal("fetch", serve(five));
    const replace = vi.spyOn(window.history, "replaceState");
    renderIn(<JobsView initialGroup="waiting" />);
    expect((await row("Job wait")).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", { name: tr("studio.action.script") }).getAttribute("href")).toContain("/videos/e1");
    fireEvent.click(await row("Job ok"));
    expect(screen.getByRole("link", { name: tr("jobs.view.openWork") }).getAttribute("href")).toBe("/projects/p/works/ok");
    expect(screen.queryByText(tr("jobs.view.what"))).toBeNull();
    expect(replace).toHaveBeenLastCalledWith(null, "", "/jobs?job=ok");
  });

  it("tekrar dene: işte works ucuna, videoda bölümün eylemine gider; hata cevabı yazılır", async () => {
    const list = [five[1]!, item("vid", { status: "stalled", cardState: "stopped", kind: "video", episodeId: "e2", href: "/videos/e2" })];
    let fail = false;
    vi.stubGlobal("fetch", serve(list, (_url, init) => (init?.method === "POST" ? (fail ? json({ error: "Meşgul" }, 409) : json({})) : undefined)));
    renderIn(<JobsView />);
    await row("Job bad");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("job-failure.button.retry") })));
    expect(screen.getByText(tr("jobs.view.started"))).toBeTruthy();
    fireEvent.click(await row("Job vid"));
    fail = true;
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("studio.action.resume") })));
    expect((await screen.findByRole("alert")).textContent).toBe("Meşgul");
    expect(posts()).toEqual([["/api/projects/p/works", { workId: "bad" }], ["/api/episodes/e2/action", { type: "resume" }]]);
  });

  it("karakter bankası çizimi sürdürülemez; olayları listeden gösterilir", async () => {
    const bank = item("bank", { kind: "character", status: "error", cardState: "error", projectId: undefined, href: "/?tool=character", error: "Çizilemedi" });
    vi.stubGlobal("fetch", serve([bank], (url) => (url.startsWith("/api/jobs/logs") ? json({ error: "yok" }, 404) : undefined)));
    renderIn(<JobsView />);
    // Hiç olayı olmayan iş "eski sürümde yapıldı" demez.
    await waitFor(() => expect(screen.getAllByText(tr("job-failure.attempts.empty")).length).toBeGreaterThan(0));
    expect(screen.queryByText(tr("job-failure.attempts.legacy"))).toBeNull();
    expect(screen.queryByRole("button", { name: tr("job-failure.button.retry") })).toBeNull();
  });

  it("hata veren banka çiziminin süreç logu gösterilir, eski sürüm notu çıkmaz", async () => {
    const bank = item("bank", { kind: "character", status: "error", cardState: "error", projectId: undefined, href: "/?tool=character", activity: [{ at: "2026-12-23T21:53:05.000Z", stage: "concept", level: "info", msg: "ajan: likeness-analyst (m)" }] });
    vi.stubGlobal("fetch", serve([bank], (url) => (url.startsWith("/api/jobs/logs") ? json({ error: "yok" }, 404) : undefined)));
    renderIn(<JobsView />);
    await screen.findAllByText(/likeness-analyst/);
    expect(screen.queryByText(tr("job-failure.attempts.legacy"))).toBeNull();
  });

  it("yarım kalan oyun varlığı öğeleri iş sayfasından yeniden denenir", async () => {
    const game = item("game", { kind: "game-asset", status: "error", cardState: "error", stage: "generate", itemRetry: true });
    const failed = { id: "a", at: "2026-12-22T09:00:00.000Z", stage: "generate", durationMs: 1, outcome: "failed", capability: "t2i", providerId: "demo" };
    vi.stubGlobal("fetch", serve([game], (url) => (url.startsWith("/api/jobs/logs") ? json({ attempts: [failed], activity: [] }) : undefined)));
    renderIn(<JobsView />);
    await screen.findByRole("table");
    expect(screen.getByRole("link", { name: tr("job-failure.button.retry") }).getAttribute("href")).toBe("/projects/p/works/game");
    expect(screen.queryByRole("button", { name: tr("job-failure.button.retry") })).toBeNull();
    expect(screen.queryByRole("button", { name: tr("job-failure.button.model") })).toBeNull();
  });

  it("çizim hakkı dolan fotoğraf iş sayfasından sürer; aynı hatayı verecek model seçimi çıkmaz", async () => {
    const photo = item("shot", { status: "error", cardState: "error", stage: "generate", itemRetry: true });
    const failed = { id: "a", at: "2026-12-22T09:00:00.000Z", stage: "generate", durationMs: 1, outcome: "failed", capability: "t2i", providerId: "demo" };
    vi.stubGlobal("fetch", serve([photo], (url) => (url.startsWith("/api/jobs/logs") ? json({ attempts: [failed], activity: [] }) : undefined)));
    renderIn(<JobsView />);
    await screen.findByRole("table");
    expect(screen.getByRole("link", { name: tr("job-failure.button.retry") }).getAttribute("href")).toBe(photo.href);
    expect(screen.queryByRole("button", { name: tr("job-failure.button.model") })).toBeNull();
  });

  it("içerik reddinde tarif düğmesi fotoğrafta forma, videoda videonun ekranına gider", async () => {
    const recipe = { status: "error", cardState: "error", stage: "generate", failureAction: "other-model", failureButton: tr("job-failure.button.recipe"), failureRecipe: true } as const;
    const list = [item("shot", recipe), item("vid", { ...recipe, kind: "video", stage: "keyframes", episodeId: "e2", href: "/videos/e2" })];
    const failed = { id: "a", at: "2026-12-22T09:00:00.000Z", stage: "generate", durationMs: 1, outcome: "failed", capability: "t2i", providerId: "demo" };
    vi.stubGlobal("fetch", serve(list, (url) => (url.startsWith("/api/jobs/logs") && url.includes("job=shot") ? json({ attempts: [failed], activity: [] }) : undefined)));
    renderIn(<JobsView />);
    // Model listesi kurulabilse de tarif düğmesi kalır.
    await screen.findByRole("button", { name: tr("job-failure.button.model") });
    const link = () => screen.getByRole("link", { name: tr("job-failure.button.recipe") }).getAttribute("href")!;
    expect(link()).toContain("fromWork=shot");
    fireEvent.click(await row("Job vid"));
    expect(link()).toBe("/videos/e2");
  });

  it("toplu silme: süren ve bekleyen seçilemez; bitenler `done` ile gider, soru neyin gideceğini söyler", async () => {
    const list = [five[0]!, item("game", { kind: "game-asset", status: "done", cardState: "done", projectIds: ["p", "q"] }), item("film", { kind: "video", status: "done", cardState: "done" })];
    vi.stubGlobal("fetch", serve(list, (_url, init) => init?.method === "DELETE" ? json({ results: JSON.parse(init.body as string).items.map((i: { id: string }) => ({ id: i.id, ok: true })) }) : undefined));
    renderIn(<JobsView />);
    await row("Job game");
    expect(group("running").queryByRole("button", { name: tr("jobs.view.select") })).toBeNull();
    fireEvent.click(group("done").getByRole("button", { name: tr("jobs.view.select") }));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.selectAll", { n: 2 }) }));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.deleteSelected", { n: 2 }) }));
    const ask = screen.getByRole("alertdialog").textContent;
    expect(ask).toContain(tr("jobs.view.delete.videos", { n: 1 }));
    expect(ask).toContain(tr("jobs.view.delete.gameFiles"));
    expect(ask).toContain(tr("jobs.view.delete.shared"));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.delete.keep") }));
    expect(posts("DELETE")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.deleteSelected", { n: 2 }) }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.delete.confirm") })));
    expect(posts("DELETE")).toEqual([["/api/jobs/hub", { items: [{ id: "game", projectId: "p" }, { id: "film", projectId: "p" }], done: true }]]);
    expect(await screen.findByText(tr("jobs.hub.delete.done", { n: 2 }))).toBeTruthy();
  });

  it("kısmi silmede silinemeyenin işareti durur; ağ hatası söylenir; tek iş ayrıntıdan silinir", async () => {
    const list = [item("a", { status: "error", cardState: "error" }), item("b", { status: "error", cardState: "error" })];
    let mode: "partial" | "offline" = "partial";
    vi.stubGlobal("fetch", serve(list, (_url, init) => {
      if (init?.method !== "DELETE") return undefined;
      if (mode === "offline") throw new Error("offline");
      return json({ results: [{ id: "a", ok: false, title: "Job a", error: "kilitli" }, { id: "b", ok: true }] });
    }));
    renderIn(<JobsView />);
    await row("Job a");
    fireEvent.click(group("needs").getByRole("button", { name: tr("jobs.view.select") }));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.selectAll", { n: 2 }) }));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.deleteSelected", { n: 2 }) }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.delete.confirm") })));
    expect(await screen.findByText(tr("jobs.hub.delete.partial", { ok: 1, failed: 1, reason: "Job a: kilitli" }))).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: tr("jobs.view.selectOne", { title: "Job a" }) }) as HTMLInputElement).checked).toBe(true);
    mode = "offline";
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.selectDone") }));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.delete") }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.delete.confirm") })));
    expect(await screen.findByText(tr("common.actionFailed"))).toBeTruthy();
  });

  it("onay bekleyen iş ayrıntıdan `waiting` ile silinir; süren işte Sil yoktur", async () => {
    const list = [item("w", { status: "waiting", cardState: "waiting", gate: "review" }), item("r", { status: "running", cardState: "running" })];
    vi.stubGlobal("fetch", serve(list, (_url, init) => init?.method === "DELETE" ? json({ results: [{ id: "w", ok: true }] }) : undefined));
    renderIn(<JobsView />);
    // Log isteği gidince ilk seçimin effect'i de çalışmıştır: daha önce tıklanırsa o effect seçimi geri alır.
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).startsWith("/api/jobs/logs"))).toBe(true));
    fireEvent.click(await row("Job r"));
    expect(screen.queryByRole("button", { name: tr("jobs.view.delete") })).toBeNull();
    fireEvent.click(await row("Job w"));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.delete") }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.delete.confirm") })));
    expect(posts("DELETE")).toEqual([["/api/jobs/hub", { items: [{ id: "w", projectId: "p" }], waiting: true }]]);
  });

  it("proje süzgeci ve daha fazlası aynı isteğe girer", async () => {
    vi.stubGlobal("fetch", serve([five[1]!], undefined, { projects: [{ id: "p 1", name: "Mavi" }], truncated: true }));
    renderIn(<JobsView initialJob="bad" />);
    await row("Job bad");
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.hub.showMore") }));
    fireEvent.change(await screen.findByLabelText(tr("job-failure.hub.projectFilter")), { target: { value: "p 1" } });
    await waitFor(() => {
      const last = vi.mocked(fetch).mock.calls.map(([url]) => url as string).filter((url) => url.startsWith("/api/jobs/hub")).at(-1)!;
      expect(Object.fromEntries(new URL(last, "http://x").searchParams)).toMatchObject({ project: "p 1", job: "bad" });
    });
  });

  it("hiç iş yoksa yeni iş önerir; yüklenemezse söyler", async () => {
    vi.stubGlobal("fetch", serve([]));
    renderIn(<JobsView />);
    expect((await screen.findByRole("link", { name: tr("jobs.hub.create") })).getAttribute("href")).toBe("/");
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    renderIn(<JobsView />);
    expect((await screen.findByRole("alert")).textContent).toBe(tr("jobs.hub.loadFailed"));
  });
});

describe("İşler sözleri", () => {
  it("grubu, ilk seçimi ve satırı durumdan çıkarır", () => {
    expect(groupOf(item("a", { status: "error" }))).toBe("needs");
    expect(groupOf(item("a", { status: "running" }))).toBe("running");
    expect(groupOf(item("a", { status: "done" }))).toBe("done");
    expect(firstJob(five, "error")!.id).toBe("bad");
    expect(firstJob(five, "failed")!.id).toBe("bad");
    expect(firstJob(five, "bilinmiyor")!.id).toBe("bad");
    expect(firstJob([])).toBeUndefined();
    expect(rowLine(item("a", { status: "running" }), tr, "tr")).toBe(tr("jobs.hub.nowPlain"));
    expect(rowLine(item("b", { status: "error" }), tr, "tr")).toBe(tr("jobs.hub.failed"));
    expect(rowLine(item("c", { status: "stalled" }), tr, "tr")).toBe(tr("jobs.hub.stalled", { stage: "—" }));
    expect(rowLine(item("d"), tr, "tr")).toBe(tr("jobs.hub.draft.notStarted"));
    expect(rowLine(item("f", { draftReason: "videoMissing" }), tr, "tr")).toBe(tr("jobs.hub.draft.videoMissing"));
    expect(rowLine(item("g", { status: "waiting" }), tr, "tr")).toBe(tr("jobs.view.waiting.other"));
    expect(rowLine(item("h", { status: "waiting", gate: "script" }), tr, "tr")).toBe(tr("jobs.view.waiting.script"));
    expect(rowLine(item("i", { status: "running", cardState: "stopped" }), tr, "tr")).toBe(tr("jobs.view.stoppedByUser"));
    expect(statusText(item("j", { status: "error" }), tr, "tr")).toBe(tr("jobs.view.status.errorPlain"));
    expect(statusText(item("k", { status: "error", stage: "generate" }), tr, "tr")).toBe(tr("jobs.view.status.error", { step: stageText(tr, "generate") }));
    expect(statusText(item("l", { draftReason: "abandoned" }), tr, "tr")).toBe(tr("jobs.view.status.stoppedPlain"));
    expect(statusText(item("m", { draftReason: "notStarted" }), tr, "tr")).toBe(tr("jobs.hub.draft.notStarted"));
    expect(stageText(tr, "atlas")).toBe(tr("jobs.hub.stage.atlas"));
    expect(stageText(tr, "review")).toBe(tr("work.stage.review"));
    expect(stageText(tr)).toBe("");
    expect(whenText("2026-12-22T09:00:00Z", "tr", new Date("2026-12-23T09:00:00Z"))).toBe("22 Aralık");
    expect(whenText("yok", "tr")).toBe("");
  });

  it("onay bekleyen her işin kendi düğmesi var", () => {
    const video = (gate?: string) => waitingAction(item("v", { kind: "video", episodeId: "e", gate })).label;
    expect([video("script"), video("concept"), video("preview"), video(), video("cost")]).toEqual(["studio.action.script", "studio.action.cast", "studio.action.preview", "studio.action.analysis", "studio.action.approve"]);
    expect(waitingAction(item("a", { gate: "review" })).label).toBe("studio.action.review");
    expect(waitingAction(item("b", { kind: "character", gate: "main" })).label).toBe("studio.action.views");
    expect(waitingAction(item("c", { kind: "model3d", gate: "preview" })).label).toBe("studio.action.open");
  });
});
