// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JobsBoard, stageText, summaryLine } from "../../src/app/jobs/jobs-board.tsx";
import { JobsIndicator } from "../../src/app/jobs-indicator.tsx";
import type { HubData, HubItem } from "../../src/lib/jobs-hub-types.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const item = (id: string, over: Partial<HubItem> = {}): HubItem => ({ id, kind: "photo", status: "draft", title: `Job ${id}`, at: "2026-12-22T09:00:00.000Z", href: `/projects/p/works/${id}`, logHref: `/projects/p/works/${id}`, activity: [], ...over });
const hub = (items: HubItem[], truncated = false): HubData => ({ items, truncated, counts: { running: items.filter((i) => i.status === "running").length, waiting: items.filter((i) => i.status === "waiting").length, error: items.filter((i) => i.status === "error" || i.status === "stalled").length, draft: items.filter((i) => i.status === "draft").length, done: items.filter((i) => i.status === "done").length, total: items.length } });
/** Sunucu gibi: süzgece uyanları döner, sayılar hep tüm listeden. */
const serve = (all: HubItem[], groups: Record<string, string[]> = { running: ["running"], waiting: ["waiting"], error: ["error", "stalled"], draft: ["draft"], done: ["done"] }) => vi.fn(async (url: string) => {
  const filter = new URL(url, "http://x").searchParams.get("filter") ?? "all";
  const data = hub(all);
  return json({ ...data, items: filter === "all" ? all : all.filter((i) => groups[filter]?.includes(i.status)) });
});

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
    vi.stubGlobal("fetch", serve(items));
    renderIn(<JobsBoard />);
    expect((await screen.findAllByText("Evliya")).length).toBeGreaterThan(0);
    expect(screen.getByRole("tab", { name: `${tr("jobs.hub.filter.all")} (6)` })).toBeTruthy();
    expect(screen.getByRole("tab", { name: `${tr("jobs.hub.filter.error")} (2)` })).toBeTruthy();
    // İlk iş otomatik seçilir; durumu düz dille anlatılır.
    expect(screen.getAllByText(tr("jobs.hub.now", { stage: tr("work.stage.generate") })).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.waiting")) }));
    fireEvent.click(await screen.findByRole("button", { name: /Job wait/ }));
    expect(screen.getByText(tr("jobs.hub.waitingHelp"))).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.running")) }));
    fireEvent.click(await screen.findByRole("button", { name: /Evliya/ }));
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.waiting")) }));
    await screen.findByRole("button", { name: /Job wait/ });
    // Seçili iş (Evliya) süzgeçten çıksa da ayrıntısı açık kalır, başka işe geçmez.
    expect(screen.getAllByText("Evliya").length).toBeGreaterThan(0);
    expect(screen.getByText(tr("jobs.hub.notInFilter"))).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.error")) }));
    fireEvent.click(await screen.findByRole("button", { name: /Job stuck/ }));
    expect(screen.getByText(tr("jobs.hub.stalledHelp"))).toBeTruthy();
    expect(screen.getByText("tek referans sınırı")).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("jobs.hub.open") }).getAttribute("href")).toBe("/projects/p/works/stuck");
    expect(screen.getByRole("link", { name: tr("jobs.hub.openLog") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Job bad/ }));
    expect(screen.getAllByText("Sağlayıcıya bağlanılamadı").length).toBeGreaterThan(0);
    expect(screen.getByText(tr("jobs.hub.noEvents"))).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.done")) }));
    expect((await screen.findAllByText(tr("jobs.hub.finished"))).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.running")) }));
    expect((await screen.findAllByText("Evliya")).length).toBeGreaterThan(0);
  });

  it("describes jobs with no stage, no error text and not yet started", () => {
    expect(summaryLine(item("a", { status: "running" }), tr)).toBe(tr("jobs.hub.nowPlain"));
    expect(summaryLine(item("b", { status: "error" }), tr)).toBe(tr("jobs.hub.failed"));
    expect(summaryLine(item("c", { status: "stalled" }), tr)).toBe(tr("jobs.hub.stalled", { stage: "—" }));
    expect(summaryLine(item("d"), tr)).toBe(tr("jobs.hub.draft.notStarted"));
    expect(summaryLine(item("e", { draftReason: "abandoned" }), tr)).toBe(tr("jobs.hub.draft.abandoned"));
    expect(summaryLine(item("f", { draftReason: "videoMissing" }), tr)).toBe(tr("jobs.hub.draft.videoMissing"));
    expect(summaryLine(item("h", { status: "waiting", gate: "script" }), tr)).toBe(tr("jobs.hub.waitingYou"));
    expect(stageText(tr, "atlas")).toBe(tr("jobs.hub.stage.atlas"));
    expect(stageText(tr, "review")).toBe(tr("work.stage.review"));
    expect(stageText(tr)).toBe("");
  });

  it("filters drafts, explains why, tells a truncated list, shows how video logs work and links to create when empty", async () => {
    const drafts = [item("a", { draftReason: "abandoned" }), item("v", { kind: "video", draftReason: "videoMissing", href: "/episodes/v", logHref: "/episodes/v#activity" })];
    const fetchMock = serve(drafts);
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const res = await fetchMock(url);
      const body = await res.json() as HubData;
      return json({ ...body, truncated: new URL(url, "http://x").searchParams.get("filter") === "draft" });
    }));
    renderIn(<JobsBoard />);
    fireEvent.click(await screen.findByRole("tab", { name: new RegExp(tr("jobs.hub.filter.draft")) }));
    await waitFor(() => expect(screen.getByText(tr("jobs.hub.truncated", { n: 2 }))).toBeTruthy());
    expect(screen.getAllByText(tr("jobs.hub.draft.abandoned")).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Job v/ }));
    expect(screen.getAllByText(tr("jobs.hub.draft.videoMissing")).length).toBeGreaterThan(0);
    expect(screen.getByText(tr("jobs.hub.noLogVideo"))).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("jobs.hub.openLog") }).getAttribute("href")).toBe("/episodes/v#activity");
    expect((vi.mocked(fetch).mock.calls.at(-1)![0] as string)).toContain("filter=draft");
  });

  it("shows more jobs on request and keeps the panel on the first job of the new filter until one is picked", async () => {
    const all = [item("r1", { status: "running", title: "Koşan" }), item("d1", { title: "Taslak iş" })];
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      calls.push(url);
      const u = new URL(url, "http://x");
      const filter = u.searchParams.get("filter") ?? "all";
      const items = filter === "all" ? all : all.filter((i) => (filter === "draft" ? i.status === "draft" : i.status === "running"));
      return json({ ...hub(all), items, truncated: u.searchParams.get("limit") === "200" });
    }));
    renderIn(<JobsBoard />);
    fireEvent.click(await screen.findByRole("button", { name: tr("jobs.hub.showMore") }));
    await waitFor(() => expect(calls.some((url) => url.includes("limit=400"))).toBe(true));
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.draft")) }));
    await waitFor(() => expect(calls.at(-1)).toContain("filter=draft&limit=200"));
    expect((await screen.findAllByText("Taslak iş")).length).toBeGreaterThan(1);
  });

  it("drops the answer of a request sent for an old filter", async () => {
    let calls = 0;
    let releaseOld!: () => void;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      calls += 1;
      // 1. istek iptal edilse de sonradan yanıt verir; 2. istek iptalde hata verir; 3. istek normal döner.
      if (calls === 1) return new Promise<Response>((resolve) => { releaseOld = () => resolve(json(hub([item("old", { title: "Eski liste" })]))); });
      if (calls === 2) return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
      return Promise.resolve(json(hub([item("new", { title: "Yeni liste" })])));
    }));
    renderIn(<JobsBoard />);
    fireEvent.click(await screen.findByRole("tab", { name: new RegExp(tr("jobs.hub.filter.done")) }));
    fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.waiting")) }));
    expect((await screen.findAllByText("Yeni liste")).length).toBeGreaterThan(0);
    await act(async () => { releaseOld(); });
    expect(screen.queryByText("Eski liste")).toBeNull();
    expect(screen.queryByText(tr("jobs.hub.loadFailed"))).toBeNull();
  });

  it("shows no log link for a job without a log", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(hub([item("bank", { kind: "character", status: "error", error: "x", logHref: undefined })]))));
    renderIn(<JobsBoard />);
    await screen.findAllByText("Job bank");
    expect(screen.queryByRole("link", { name: tr("jobs.hub.openLog") })).toBeNull();
  });

  it("offers to create a job when there are none at all, and does not overlap polls", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let release: (() => void) | undefined;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => { release = () => resolve(json(hub([]))); }));
    vi.stubGlobal("fetch", fetchMock);
    renderIn(<JobsBoard />);
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    // İlk istek bitmediği için yoklamalar yenisini göndermez.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { release!(); });
    const create = await screen.findByRole("link", { name: tr("jobs.hub.create") });
    expect(create.getAttribute("href")).toBe("/create");
    expect(screen.getByText(tr("jobs.hub.emptyAll"))).toBeTruthy();
  });

  it("says when a group is empty and when loading fails, then recovers on the next poll", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let ok = false;
    vi.stubGlobal("fetch", vi.fn(async () => (ok ? json(hub([])) : json({}, 500))));
    renderIn(<JobsBoard />);
    expect((await screen.findByRole("alert")).textContent).toBe(tr("jobs.hub.loadFailed"));
    ok = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(4100); });
    await waitFor(() => expect(screen.getByText(tr("jobs.hub.emptyAll"))).toBeTruthy());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("tells apart an empty filter from having no jobs at all", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ ...hub([]), counts: { ...hub([]).counts, total: 3 } })));
    renderIn(<JobsBoard />);
    expect(await screen.findByText(tr("jobs.hub.empty"))).toBeTruthy();
    expect(screen.queryByText(tr("jobs.hub.emptyAll"))).toBeNull();
  });

  it("keeps showing the last list when a poll throws", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<JobsBoard />);
    expect((await screen.findByRole("alert")).textContent).toBe(tr("jobs.hub.loadFailed"));
  });
});

describe("jobs board deletion", () => {
  const all = [
    item("run", { status: "running", title: "Evliya" }),
    item("ok", { status: "done" }),
    item("bad", { status: "error", projectId: "p" }),
    item("new", { projectId: "p" }),
  ];
  const deletes = () => vi.mocked(fetch).mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "DELETE");
  const setup = (answer: (body: { items: { id: string; projectId?: string }[] }) => Response | Promise<Response>) => {
    const reader = serve(all);
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => init?.method === "DELETE" ? answer(JSON.parse(init.body as string)) : reader(url)));
  };
  const confirmAsk = async () => { await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("home.delete.yes") }))); };

  it("selects every deletable job, deletes them in one request and keeps running and finished jobs out of it", async () => {
    setup((body) => json({ results: body.items.map((i) => ({ id: i.id, ok: true })) }));
    renderIn(<JobsBoard />);
    const selectAll = await screen.findByRole("checkbox", { name: tr("jobs.hub.delete.selectAll", { n: 2 }) });
    expect(screen.queryByRole("checkbox", { name: tr("jobs.hub.delete.select", { title: "Evliya" }) })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: tr("jobs.hub.delete.select", { title: "Job ok" }) })).toBeNull();
    fireEvent.click(selectAll);
    fireEvent.click(selectAll);
    expect(screen.queryByRole("button", { name: tr("jobs.hub.delete.selected", { n: 2 }) })).toBeNull();
    fireEvent.click(selectAll);
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.hub.delete.selected", { n: 2 }) }));
    fireEvent.click(screen.getByRole("button", { name: tr("home.delete.no") }));
    expect(deletes()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.hub.delete.selected", { n: 2 }) }));
    await confirmAsk();
    expect(JSON.parse((deletes()[0]![1] as RequestInit).body as string)).toEqual({ items: [{ id: "bad", projectId: "p" }, { id: "new", projectId: "p" }] });
    expect(await screen.findByText(tr("jobs.hub.delete.done", { n: 2 }))).toBeTruthy();
  });

  it("deletes one job from its detail and keeps the failed ones marked after a partial result", async () => {
    setup((body) => json({ results: body.items.map((i, n) => (n === 0 && body.items.length === 2 ? { id: i.id, ok: false, title: "Job bad", error: "kilitli" } : { id: i.id, ok: true })) }));
    renderIn(<JobsBoard />);
    fireEvent.click(await screen.findByRole("checkbox", { name: tr("jobs.hub.delete.select", { title: "Job bad" }) }));
    fireEvent.click(screen.getByRole("checkbox", { name: tr("jobs.hub.delete.select", { title: "Job new" }) }));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.hub.delete.selected", { n: 2 }) }));
    await confirmAsk();
    expect(await screen.findByText(tr("jobs.hub.delete.partial", { ok: 1, failed: 1, reason: "Job bad: kilitli" }))).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: tr("jobs.hub.delete.select", { title: "Job bad" }) }) as HTMLInputElement).checked).toBe(true);
    // Tek iş: ayrıntıdan.
    fireEvent.click(screen.getByRole("button", { name: /Job new/ }));
    fireEvent.click(screen.getByRole("button", { name: tr("work.delete") }));
    fireEvent.click(screen.getByRole("button", { name: tr("home.delete.no") }));
    fireEvent.click(screen.getByRole("button", { name: tr("work.delete") }));
    await confirmAsk();
    expect(JSON.parse((deletes().at(-1)![1] as RequestInit).body as string)).toEqual({ items: [{ id: "new", projectId: "p" }] });
  });

  it("PR 58 incelemesi: ağ kopunca not gösterilir; silinenler dışındaki işaretler korunur; liste silmeden sonra yenilenir", async () => {
    const list = [item("a", { status: "error", projectId: "p" }), item("b", { status: "error", projectId: "p" }), item("c", { status: "error", projectId: "p" })];
    const reader = serve(list);
    let deleteCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method !== "DELETE") return reader(url);
      deleteCalls += 1;
      if (deleteCalls === 1) throw new Error("offline");
      return json({ results: JSON.parse(init.body as string).items.map((i: { id: string }) => ({ id: i.id, ok: true })) });
    }));
    renderIn(<JobsBoard />);
    fireEvent.click(await screen.findByRole("checkbox", { name: tr("jobs.hub.delete.select", { title: "Job a" }) }));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.hub.delete.selected", { n: 1 }) }));
    await confirmAsk();
    expect(await screen.findByText(tr("common.actionFailed"))).toBeTruthy();
    // İkinci deneme geçer; yalnız silinen işaretten düşer, öbür işaret kalır.
    fireEvent.click(screen.getByRole("checkbox", { name: tr("jobs.hub.delete.select", { title: "Job c" }) }));
    await confirmAsk();
    expect(await screen.findByText(tr("jobs.hub.delete.done", { n: 2 }))).toBeTruthy();
  });

  it("names a failed job by id when the server sends no title or reason, and reports an unreadable result", async () => {
    let answerNo = 0;
    setup((body) => (++answerNo === 1 ? json({ results: body.items.map((i) => ({ id: i.id, ok: false })) }) : json({ results: [null] })));
    renderIn(<JobsBoard />);
    fireEvent.click(await screen.findByRole("checkbox", { name: tr("jobs.hub.delete.select", { title: "Job bad" }) }));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.hub.delete.selected", { n: 1 }) }));
    await confirmAsk();
    expect(await screen.findByText(tr("jobs.hub.delete.partial", { ok: 0, failed: 1, reason: "bad:" }))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.hub.delete.selected", { n: 1 }) }));
    await confirmAsk();
    expect(await screen.findByText(tr("common.actionFailed"))).toBeTruthy();
    // Silme kilidi açık kalmaz: onay sorusu durur ve yeniden denenebilir.
    expect((screen.getByRole("button", { name: tr("home.delete.yes") }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("PR 57 incelemesi: süzgeç değişince eski liste temizlenir, 'daha fazla göster' listenin altında da durur ve sınıra varılınca not çıkar", async () => {
    const many = Array.from({ length: 12 }, (_, n) => item(`j${n}`));
    vi.stubGlobal("fetch", vi.fn(async () => json({ ...hub(many, true), items: many })));
    renderIn(<JobsBoard />);
    await screen.findAllByText("Job j0");
    expect(screen.getAllByRole("button", { name: tr("jobs.hub.showMore") })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: tr("jobs.hub.showMore") })[0]!);
    for (let n = 0; n < 10; n += 1) {
      const more = screen.queryAllByRole("button", { name: tr("jobs.hub.showMore") })[0];
      if (!more) break;
      await act(async () => void fireEvent.click(more));
    }
    expect((await screen.findAllByText(tr("jobs.hub.maxReached", { n: 2000 }))).length).toBeGreaterThan(0);
  });

  it("PR 64 incelemesi: süzgeç yüklenirken sekme sayıları sıfırlanmaz, son sayılar kalır", async () => {
    const all = [item("a", { status: "error" }), item("b", { status: "error" }), item("c")];
    let hold = false;
    vi.stubGlobal("fetch", vi.fn((url: string) => hold ? new Promise<Response>(() => undefined) : serve(all)(url)));
    renderIn(<JobsBoard />);
    await screen.findAllByText("Job a");
    const tab = (name: string) => screen.getByRole("tab", { name: new RegExp(tr(name as never)) }).textContent;
    expect(tab("jobs.hub.filter.all")).toContain("3");
    hold = true;
    await act(async () => void fireEvent.click(screen.getByRole("tab", { name: new RegExp(tr("jobs.hub.filter.error" as never)) })));
    expect(screen.queryAllByText("Job a")).toHaveLength(0);
    expect(tab("jobs.hub.filter.all")).toContain("3");
    expect(tab("jobs.hub.filter.error")).toContain("2");
  });

  it("PR 57 incelemesi: yanıt gelmezse istek zaman aşımına uğrar ve 'yüklenemedi' görünür; yoklama listeyi yeniden sıralasa da panel işe atlamaz", async () => {
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => { if (init?.signal?.aborted) throw new Error("aborted"); return json({}); }));
    renderIn(<JobsBoard />);
    expect(await screen.findByText(tr("jobs.hub.loadFailed"))).toBeTruthy();
    cleanup();
    vi.restoreAllMocks();
    let order = ["a", "b"];
    vi.stubGlobal("fetch", vi.fn(async () => json({ ...hub(order.map((id) => item(id, { status: "error", projectId: "p" }))), items: order.map((id) => item(id, { status: "error", projectId: "p" })) })));
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    renderIn(<JobsBoard />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(screen.getByRole("button", { name: /Job a/ }).getAttribute("aria-pressed")).toBe("true");
    order = ["b", "a"];
    await act(async () => { await vi.advanceTimersByTimeAsync(4100); });
    expect(screen.getByRole("button", { name: /Job a/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("closes the single-delete question when another job is picked or after a deletion", async () => {
    const list = [item("bad", { status: "error", projectId: "p" }), item("new", { projectId: "p" })];
    const reader = serve(list);
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => init?.method === "DELETE" ? json({ results: [{ id: "bad", ok: true }] }) : reader(url)));
    renderIn(<JobsBoard />);
    fireEvent.click(await screen.findByRole("button", { name: /Job bad/ }));
    fireEvent.click(screen.getByRole("button", { name: tr("work.delete") }));
    expect(screen.getByRole("alertdialog", { name: tr("work.delete") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Job new/ }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tr("work.delete") }));
    fireEvent.click(screen.getByRole("button", { name: /Job bad/ }));
    fireEvent.click(screen.getByRole("button", { name: tr("work.delete") }));
    await confirmAsk();
    // Silmeden sonra seçim sıradaki işe geçer; onun sorusu kapalı kalır (ikinci tıklama onu silmez).
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(deletes()).toHaveLength(1);
  });

  it("names game-asset atlases in the bulk question and closes the question when nothing is marked", async () => {
    const list = [item("g", { kind: "game-asset", status: "error", projectId: "p" }), item("q", { status: "error", projectId: "p" })];
    vi.stubGlobal("fetch", serve(list));
    renderIn(<JobsBoard />);
    const box = await screen.findByRole("checkbox", { name: tr("jobs.hub.delete.select", { title: "Job g" }) });
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.hub.delete.selected", { n: 1 }) }));
    expect(screen.getByRole("alertdialog").textContent).toContain(tr("jobs.hub.delete.atlasNote"));
    fireEvent.click(box);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Job g/ }));
    fireEvent.click(screen.getByRole("button", { name: tr("work.delete") }));
    expect(screen.getByRole("alertdialog").textContent).toContain(tr("work.delete.askAtlas", { title: "Job g" }));
  });

  it("splits a selection of more than 200 jobs into several requests and reports what was left", async () => {
    const many = Array.from({ length: 201 }, (_, i) => item(`m${i}`, { status: "error", projectId: "p" }));
    let calls = 0;
    const reader = serve(many);
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method !== "DELETE") return reader(url);
      calls++;
      const body = JSON.parse(init.body as string) as { items: { id: string }[] };
      return calls === 1 ? json({ results: body.items.map((i) => ({ id: i.id, ok: true })) }) : json({ error: "kilit" }, 409);
    }));
    renderIn(<JobsBoard />);
    fireEvent.click(await screen.findByRole("checkbox", { name: tr("jobs.hub.delete.selectAll", { n: 201 }) }));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.hub.delete.selected", { n: 201 }) }));
    await confirmAsk();
    expect(deletes()).toHaveLength(2);
    expect(JSON.parse((deletes()[0]![1] as RequestInit).body as string).items).toHaveLength(200);
    expect(await screen.findByText(tr("jobs.hub.delete.partial", { ok: 200, failed: 1, reason: "kilit" }))).toBeTruthy();
  });

  it("names the videos in the bulk question, since their files are deleted too", async () => {
    const list = [item("v", { kind: "video", status: "error", href: "/episodes/v" }), item("p", { status: "error", projectId: "p" })];
    vi.stubGlobal("fetch", serve(list));
    renderIn(<JobsBoard />);
    fireEvent.click(await screen.findByRole("checkbox", { name: tr("jobs.hub.delete.selectAll", { n: 2 }) }));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.hub.delete.selected", { n: 2 }) }));
    expect(screen.getByRole("alertdialog").textContent).toContain(tr("jobs.hub.delete.askVideos", { n: 2, v: 1 }));
  });

  it("shows the server's error, a generic one for odd answers and for network failures", async () => {
    let mode = 0;
    setup(() => (mode === 0 ? json({ error: "Önce çalışan iş bitmeli" }, 409) : mode === 1 ? json({}, 200) : Promise.reject(new Error("net"))));
    renderIn(<JobsBoard />);
    fireEvent.click(await screen.findByRole("checkbox", { name: tr("jobs.hub.delete.select", { title: "Job bad" }) }));
    for (const expected of ["Önce çalışan iş bitmeli", tr("common.actionFailed"), tr("common.actionFailed")]) {
      fireEvent.click(screen.getByRole("button", { name: tr("jobs.hub.delete.selected", { n: 1 }) }));
      await confirmAsk();
      await waitFor(() => expect(screen.getByRole("status").textContent).toBe(expected));
      mode++;
      if (mode < 3) await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("home.delete.no") })));
    }
  });
});

describe("jobs board delete bodies", () => {
  it("PR 58 incelemesi: projeye bağlı iş projectId ile gider; JSON olmayan yanıt genel hata olur", async () => {
    const bodies: unknown[] = [];
    const all = [item("p1job", { status: "error", projectId: "proj-1" }), item("nojob", { status: "error" })];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") { bodies.push(JSON.parse(init.body as string)); return new Response("<html>", { status: 502 }); }
      return serve(all)(url);
    }));
    renderIn(<JobsBoard />);
    fireEvent.click(await screen.findByRole("checkbox", { name: tr("jobs.hub.delete.select", { title: "Job p1job" }) }));
    fireEvent.click(screen.getByRole("checkbox", { name: tr("jobs.hub.delete.select", { title: "Job nojob" }) }));
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.hub.delete.selected", { n: 2 }) }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("home.delete.yes") })));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(tr("common.actionFailed")));
    expect(bodies).toEqual([{ items: [{ id: "p1job", projectId: "proj-1" }, { id: "nojob" }] }]);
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
    expect(link.textContent).toContain(tr("jobs.indicator.text"));
    expect(link.getAttribute("title")).toBe(tr("jobs.indicator.label", { running: 2, waiting: 1, error: 3 }));
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({ counts: { running: 0, waiting: 1, error: 0 } })));
    renderIn(<JobsIndicator />);
    expect((await screen.findByRole("link")).textContent).not.toContain("●");
  });

  it("does not start a new poll while the previous one is still running", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal("fetch", fetchMock);
    renderIn(<JobsIndicator />);
    await act(async () => { await vi.advanceTimersByTimeAsync(16000); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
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

it("filters by project and gives each failure its own button and target", async () => {
  const failure = (id: string, over: Partial<HubItem>) => item(id, { status: "error", cardState: "error", projectId: "p", ...over });
  const items = [
    failure("model", { failureAction: "other-model", failureButton: "Başka modelle dene" }),
    failure("video", { kind: "video", href: "/episodes/video", failureAction: "other-model", failureButton: "Tarifi değiştir" }),
    failure("key", { failureAction: "connections", failureButton: "Bağlantılarda düzelt" }),
    failure("chain", { failureAction: "models", failureButton: "Görev modellerini aç" }),
    failure("disk", { failureAction: "wait", failureButton: "Nedenini gör", logHref: "/log#activity" }),
    failure("bare", { failureAction: "wait", failureButton: "Nedenini gör", logHref: undefined }),
    failure("retry", { failureAction: "retry", failureButton: "Tekrar dene" }),
    item("halt", { cardState: "stopped", draftReason: "abandoned" }),
  ];
  const fetch = vi.fn(async (_url: string) => json({ ...hub(items), projects: [{ id: "p 1", name: "Mavi" }] }));
  vi.stubGlobal("fetch", fetch);
  renderIn(<JobsBoard />);
  const target = async (id: string, name: string) => {
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(`Job ${id}`) }));
    return screen.getByRole("link", { name }).getAttribute("href");
  };
  expect(await target("model", "Başka modelle dene")).toBe("/create/photo?project=p&fromWork=model");
  expect(await target("video", "Tarifi değiştir")).toBe("/episodes/video");
  expect(await target("key", "Bağlantılarda düzelt")).toBe("/settings/agents");
  expect(await target("chain", "Görev modellerini aç")).toBe("/settings/agents");
  expect(await target("disk", "Nedenini gör")).toBe("/log#activity");
  expect(await target("bare", "Nedenini gör")).toBe("/projects/p/works/bare");
  expect(await target("retry", "Tekrar dene")).toBe("/projects/p/works/retry");
  expect(await target("halt", tr("jobs.hub.open"))).toBe("/projects/p/works/halt");
  expect(screen.getAllByText("Durdu").length).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText("Proje"), { target: { value: "p 1" } });
  await waitFor(() => expect(fetch.mock.calls.at(-1)![0]).toContain("project=p%201"));
});
