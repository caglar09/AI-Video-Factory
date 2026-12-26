// @vitest-environment happy-dom
// İşler ekranının hata ve seyrek yolları (yeni arayüz kapsam tamamlaması).
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { rowLine, stageText, statusText, whenText } from "../../src/app/jobs/job-line.ts";
import { JobsView } from "../../src/app/jobs/jobs-view.tsx";
import JobsPage from "../../src/app/jobs/page.tsx";
import { AllLogsView } from "../../src/app/jobs/all-logs.tsx";
import { OtherModel, retryTarget } from "../../src/app/jobs/other-model.tsx";
import type { HubData, HubItem } from "../../src/lib/jobs-hub-types.ts";
import { HUB_LIMIT_MAX } from "../../src/lib/jobs-hub-types.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

const item = (id: string, over: Partial<HubItem> = {}): HubItem => ({ id, kind: "photo", status: "error", cardState: "error", projectId: "p", title: `Job ${id}`, at: "2026-12-22T09:00:00.000Z", href: `/projects/p/works/${id}`, logHref: `/projects/p/works/${id}`, activity: [], ...over });
const hub = (items: HubItem[], over: Partial<HubData> = {}): HubData => ({ items, truncated: false, counts: { running: 0, waiting: 0, error: 0, draft: 0, done: 0, total: items.length }, ...over });
const failed = (over: object = {}) => ({ id: "a", at: "2026-12-22T09:00:00.000Z", stage: "generate", durationMs: 1, outcome: "failed", capability: "t2i", providerId: "demo", ...over });
type Extra = (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;
const serve = (items: HubItem[], extra?: Extra, over: Partial<HubData> = {}) => vi.fn(async (url: string, init?: RequestInit) => {
  const own = await extra?.(url, init);
  if (own) return own;
  return url.startsWith("/api/jobs/logs") ? json({ attempts: null, activity: [] }) : json(hub(items, over));
});
const logs = (attempts: unknown[]): Extra => (url) => (url.startsWith("/api/jobs/logs") ? json({ attempts, activity: [] }) : undefined);
const row = (title: string) => screen.findByRole("button", { name: new RegExp(title) });
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

describe("iş ayrıntısı", () => {
  it("düzeltme bağlantısı eyleme göre: bağlantılar (denenen servisle), görev modelleri, sınır; etiket yoksa varsayılanı", async () => {
    const list = [
      item("conn", { failureAction: "connections", stage: "generate" }),
      item("mods", { failureAction: "models" }),
      item("cost", { failureAction: "approve-cost" }),
    ];
    vi.stubGlobal("fetch", serve(list, logs([failed()])));
    renderIn(<JobsView />);
    await screen.findByRole("table");
    expect(screen.getByRole("link", { name: tr("job-failure.button.connections") }).getAttribute("href")).toBe("/settings/connections?service=demo");
    fireEvent.click(await row("Job mods"));
    expect(screen.getByRole("link", { name: tr("job-failure.button.models") }).getAttribute("href")).toBe("/settings/models");
    fireEvent.click(await row("Job cost"));
    expect(screen.getByRole("link", { name: tr("job-failure.button.limit") }).getAttribute("href")).toBe("/projects/p/works/cost");
  });

  it("model listesi kurulamıyorsa 'Başka modelle dene' videoda Görev modelleri'ne, ötekinde forma gider; projesiz işte araca", async () => {
    const other = { failureAction: "other-model" } as const;
    const list = [
      item("vid", { ...other, kind: "video", episodeId: "e", href: "/videos/e" }),
      item("form", other),
      item("loose", { ...other, projectId: undefined, failureRecipe: true }),
    ];
    vi.stubGlobal("fetch", serve(list));
    renderIn(<JobsView />);
    const link = async () => (await screen.findByRole("link", { name: tr("job-failure.button.model") })).getAttribute("href")!;
    await screen.findByRole("button", { name: /Job vid/ });
    fireEvent.click(await row("Job vid"));
    await waitFor(async () => expect(await link()).toBe("/settings/models"));
    fireEvent.click(await row("Job form"));
    await waitFor(async () => expect(await link()).toContain("fromWork=form"));
    fireEvent.click(await row("Job loose"));
    await waitFor(async () => expect(await link()).toBe("/?tool=photo"));
  });

  it("başlanmamış duran iş 'Başlat' der; yanıtsız ret ve ağ hatası genel cümleyi yazar", async () => {
    const list = [item("idle", { status: "draft", cardState: "stopped", draftReason: "notStarted" })];
    let offline = false;
    vi.stubGlobal("fetch", serve(list, (_url, init) => {
      if (init?.method !== "POST") return undefined;
      if (offline) throw new Error("offline");
      return new Response("html", { status: 500 });
    }));
    renderIn(<JobsView />);
    await row("Job idle");
    await press(tr("jobs.view.start"));
    expect((await screen.findByRole("alert")).textContent).toBe(tr("common.actionFailed"));
    offline = true;
    await press(tr("jobs.view.start"));
    expect((await screen.findByRole("alert")).textContent).toBe(tr("common.actionFailed"));
  });

  it("log okunamazsa söyler; iş güncellenince iptal edilen istek hata sayılmaz", async () => {
    vi.stubGlobal("fetch", serve([item("bad")], (url) => (url.startsWith("/api/jobs/logs") ? json({}, 500) : undefined)));
    renderIn(<JobsView />);
    expect((await screen.findByRole("alert")).textContent).toBe(tr("jobs.view.logsFailed"));
    cleanup();
    // İlk log isteği bekletilir; liste yenilenince işin zamanı değişir ve o istek iptal edilir.
    let drop: ((error: Error) => void) | undefined;
    let at = "2026-12-22T09:00:00.000Z";
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (!url.startsWith("/api/jobs/logs")) return json(hub([item("bad", { status: "running", cardState: "running", at })]));
      return drop ? json({ attempts: null, activity: [] }) : new Promise<Response>((_ok, no) => { drop = no; });
    }));
    renderIn(<JobsView />);
    await row("Job bad");
    await waitFor(() => expect(drop).toBeDefined());
    at = "2026-12-22T09:05:00.000Z";
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    await act(async () => drop!(new Error("aborted")));
    expect(screen.queryByText(tr("jobs.view.logsFailed"))).toBeNull();
  });

  it("ayrıntıdaki silme sorusu vazgeçilince kapanır", async () => {
    vi.stubGlobal("fetch", serve([item("bad")]));
    renderIn(<JobsView />);
    await row("Job bad");
    await press(tr("jobs.view.delete"));
    await press(tr("jobs.view.delete.keep"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("ayrıntıdan silme onayı işi siler ve soruyu kapatır", async () => {
    vi.stubGlobal("fetch", serve([item("bad")], (_url, init) => (init?.method === "DELETE" ? json({ results: [{ id: "bad", ok: false }] }) : undefined)));
    renderIn(<JobsView />);
    await row("Job bad");
    await press(tr("jobs.view.delete"));
    await press(tr("jobs.view.delete.confirm"));
    expect(await screen.findByText(tr("jobs.hub.delete.partial", { ok: 0, failed: 1, reason: "bad:" }))).toBeTruthy();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("İşler listesi", () => {
  it("sekmeler adresi değiştirir; loglar sekmesi bütün logları açar", async () => {
    vi.stubGlobal("fetch", serve([item("bad")], (url) => (url.includes("view=all") ? json({ items: [] }) : undefined)));
    const replace = vi.spyOn(window.history, "replaceState");
    renderIn(<JobsView />);
    await row("Job bad");
    fireEvent.click(screen.getByRole("tab", { name: tr("jobs.view.tab.logs") }));
    expect(replace).toHaveBeenLastCalledWith(null, "", "/jobs?tab=logs");
    expect(await screen.findByText(tr("jobs.view.logsEmpty"))).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.view.tab.jobs")) }));
    expect(replace).toHaveBeenLastCalledWith(null, "", "/jobs");
  });

  it("sayfa adresteki sekmeyi açar", async () => {
    vi.stubGlobal("fetch", serve([], (url) => (url.includes("view=all") ? json({ items: [] }) : undefined)));
    renderIn(await JobsPage({ searchParams: Promise.resolve({ tab: "logs" }) }));
    expect(screen.getByRole("tab", { name: tr("jobs.view.tab.logs") }).getAttribute("aria-selected")).toBe("true");
    cleanup();
    renderIn(await JobsPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("tab", { name: new RegExp(tr("jobs.view.tab.jobs")) }).getAttribute("aria-selected")).toBe("true");
  });

  it("seçim tek tek işaretlenir; seçilemeyen satır boşluk alır; projesiz iş yalnız kimliğiyle silinir; reddedilen silme nedeni yazar", async () => {
    const list = [item("loose", { projectId: undefined }), item("wait", { status: "waiting", cardState: "waiting" })];
    let answer: () => Response = () => json({ error: "Meşgul" }, 409);
    vi.stubGlobal("fetch", serve(list, (_url, init) => (init?.method === "DELETE" ? answer() : undefined)));
    renderIn(<JobsView />);
    await row("Job loose");
    await press(tr("jobs.view.select"));
    expect(screen.queryByRole("checkbox", { name: tr("jobs.view.selectOne", { title: "Job wait" }) })).toBeNull();
    const box = screen.getByRole("checkbox", { name: tr("jobs.view.selectOne", { title: "Job loose" }) }) as HTMLInputElement;
    fireEvent.click(box);
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    await press(tr("jobs.view.deleteSelected", { n: 1 }));
    await press(tr("jobs.view.delete.confirm"));
    expect(await screen.findByText("Meşgul")).toBeTruthy();
    const sent = vi.mocked(fetch).mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === "DELETE")!;
    expect(JSON.parse((sent[1] as RequestInit).body as string)).toEqual({ items: [{ id: "loose" }] });
    answer = () => new Response("html", { status: 200 });
    await press(tr("jobs.view.delete.confirm"));
    expect(await screen.findByText(tr("common.actionFailed"))).toBeTruthy();
  });

  it("süzgeç boş dönerse projeye özel cümle; üst sınıra gelince daha fazlası yerine uyarı", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.startsWith("/api/jobs/logs")) return json({ attempts: null, activity: [] });
      const query = new URL(url, "http://x").searchParams;
      if (query.get("project")) return json(hub([], { projects: [{ id: "p", name: "Mavi" }] }));
      return json(hub([item("bad")], { projects: [{ id: "p", name: "Mavi" }], truncated: true }));
    }));
    renderIn(<JobsView />);
    await row("Job bad");
    for (let limit = 0; limit < 12 && screen.queryByRole("button", { name: tr("jobs.hub.showMore") }); limit++) await press(tr("jobs.hub.showMore"));
    expect(await screen.findByText(tr("jobs.hub.maxReached", { n: HUB_LIMIT_MAX }))).toBeTruthy();
    fireEvent.change(screen.getByLabelText(tr("job-failure.hub.projectFilter")), { target: { value: "p" } });
    expect(await screen.findByText(tr("jobs.hub.empty"))).toBeTruthy();
  });

  it.each(["yanıtı", "hatası"])("süzgeç değişince eski isteğin %s ekrana yazılmaz", async (late) => {
    const waiting: { resolve: (r: Response) => void; reject: (e: Error) => void; url: string }[] = [];
    let hold = false;
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      if (url.startsWith("/api/jobs/logs")) return Promise.resolve(json({ attempts: null, activity: [] }));
      if (hold && !url.includes("project=")) return new Promise<Response>((resolve, reject) => waiting.push({ resolve, reject, url }));
      return Promise.resolve(json(hub([item(url.includes("project=") ? "yeni" : "ilk", { status: "running", cardState: "running" })], { projects: [{ id: "p", name: "Mavi" }] })));
    }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderIn(<JobsView />);
    await row("Job ilk");
    hold = true;
    // Yoklama iki istek açar (görünürlük olayı), sonra süzgeç değişir.
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(waiting).toHaveLength(1);
    fireEvent.change(screen.getByLabelText(tr("job-failure.hub.projectFilter")), { target: { value: "p" } });
    await row("Job yeni");
    await act(async () => {
      if (late === "yanıtı") waiting[0]!.resolve(json(hub([item("eski")])));
      else waiting[0]!.reject(new Error("eski"));
    });
    expect(screen.queryByRole("button", { name: /Job eski/ })).toBeNull();
    expect(screen.queryByText(tr("jobs.hub.loadFailed"))).toBeNull();
  });
});

describe("log ve durum sözleri", () => {
  it("bugünkü bitiş saatle, duran iş adımıyla yazılır", () => {
    expect(whenText("2026-12-22T09:00:00Z", "tr", new Date("2026-12-22T10:00:00Z"))).toMatch(/^\d{2}:\d{2}$/);
    const stopped = item("s", { status: "stalled", cardState: "stopped", stage: "generate" });
    expect(statusText(stopped, tr, "tr")).toBe(tr("jobs.view.status.stopped", { step: stageText(tr, "generate") }));
    expect(rowLine(stopped, tr, "tr")).toBe(tr("jobs.hub.stalled", { stage: stageText(tr, "generate") }));
  });

  it("bütün loglarda süzgeç değişince iptal edilen istek hata göstermez", async () => {
    let drop!: (error: Error) => void;
    vi.stubGlobal("fetch", vi.fn((url: string) => (url.includes("errors=1") ? Promise.resolve(json({ items: [] })) : new Promise<Response>((_ok, no) => { drop = no; }))));
    renderIn(<AllLogsView />);
    await press(tr("jobs.view.errorsOnly"));
    await act(async () => drop(new Error("aborted")));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(tr("jobs.view.logsEmpty"))).toBeTruthy();
  });
});

describe("model listesi", () => {
  it("rol için ajan seçeneklerini grubuyla listeler; açıp kapatınca yeniden istemez", async () => {
    const onPick = vi.fn();
    const fetchMock = vi.fn(async () => json({ agentOptions: [{ value: "m1", label: "Eski" }, { value: "m2", label: "Yeni", group: "ACP" }, { value: "m3", label: "Düz" }] }));
    vi.stubGlobal("fetch", fetchMock);
    renderIn(<OtherModel target={{ role: "screenwriter", current: "m1" }} busy={false} onPick={onPick} />);
    const toggle = () => press(tr("job-failure.button.model"));
    await toggle();
    expect(screen.getByRole("button", { name: "Yeni · ACP" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Eski" })).toBeNull();
    await toggle();
    await toggle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await press("Düz");
    expect(onPick).toHaveBeenCalledWith({ agentModels: { screenwriter: "m3", "script-doctor": "m3", "dialogue-writer": "m3" } });
  });

  it("fotoğrafta çok referanslı çizim de yeniden denenebilir; adsız servis kimliğiyle yazılır", async () => {
    const attempts = [failed({ capability: "i2i_multiref" })] as unknown as Parameters<typeof retryTarget>[1];
    expect(retryTarget({ kind: "photo", stage: "generate" }, attempts)).toEqual({ capability: "i2i_multiref", current: "demo" });
    vi.stubGlobal("fetch", vi.fn(async () => json({ providers: [{ id: "fal:x" }] })));
    renderIn(<OtherModel target={{ capability: "t2i", current: "demo" }} busy={false} onPick={vi.fn()} />);
    await press(tr("job-failure.button.model"));
    expect(screen.getByRole("button", { name: "fal:x" })).toBeTruthy();
  });

  it("boş liste Görev modelleri'ne yollar; yüklenemeyen liste söylenir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({})));
    renderIn(<OtherModel target={{ capability: "t2i" }} busy={false} onPick={vi.fn()} />);
    await press(tr("job-failure.button.model"));
    expect(screen.getByText(tr("jobs.view.other.none"))).toBeTruthy();
    cleanup();
    renderIn(<OtherModel target={{ role: "screenwriter" }} busy={false} onPick={vi.fn()} />);
    await press(tr("job-failure.button.model"));
    expect(screen.getByText(tr("jobs.view.other.none"))).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    renderIn(<OtherModel target={{ capability: "t2i" }} busy={false} onPick={vi.fn()} />);
    await press(tr("job-failure.button.model"));
    expect(within(document.body).getByRole("alert").textContent).toBe(tr("jobs.view.other.loadFailed"));
  });
});
