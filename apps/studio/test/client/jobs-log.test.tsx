// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AttemptRecord, WorkActivityEntry } from "@ys/pipeline/light";
import { AllLogsView } from "../../src/app/jobs/all-logs.tsx";
import { choiceOf, currentFailure, retryTarget } from "../../src/app/jobs/other-model.tsx";
import { JobsView } from "../../src/app/jobs/jobs-view.tsx";
import { allLogsText, durationText, jobLogLines, logDownloadHref, safeTimeZone } from "../../src/lib/job-log-text.ts";
import type { HubItem } from "../../src/lib/jobs-hub-types.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const attempt = (over: Partial<AttemptRecord> = {}): AttemptRecord => ({ id: "a", at: "2026-12-22T09:33:49Z", stage: "generate", durationMs: 5000, providerId: "demo", model: "m1", httpStatus: 400, outcome: "failed", message: "tek örnek resim", raw: "only one reference\nsecond line", capability: "t2i", ...over });
const line: WorkActivityEntry = { at: "2026-12-22T09:00:00Z", stage: "generate", level: "info", msg: "eski satır" };
const utc = { timeZone: "UTC" };

describe("log metni", () => {
  it("altı alanı yazar; devam satırları girintilidir", () => {
    const lines = jobLogLines(tr, "tr", { attempts: [attempt()] }, utc);
    expect(lines[0]).toBe("09:33:49  Üretim  demo · m1  HTTP 400  Başarısız  5 sn.");
    expect(lines.slice(1)).toEqual(["          tek örnek resim", "          only one reference", "          second line"]);
  });
  it("yalnız hatalar, eski iş ve günlere yayılan kayıt", () => {
    expect(jobLogLines(tr, "tr", { attempts: [attempt({ outcome: "ok" })] }, { errors: true })).toEqual([]);
    expect(jobLogLines(tr, "tr", { attempts: null, activity: [line] }, utc)).toEqual(["09:00:00  eski satır"]);
    const two = jobLogLines(tr, "tr", { attempts: [attempt({ message: undefined, raw: undefined }), attempt({ id: "b", at: "2026-12-23T01:00:00Z", message: undefined, raw: undefined })] }, utc);
    expect([two[0], two[2]]).toEqual(["22 Aralık 2026", "23 Aralık 2026"]);
    expect(jobLogLines(tr, "tr", { attempts: null, activity: [{ ...line, at: "t" }] })[0]).toBe("t  eski satır");
  });
  it("süre, saat dilimi, indirme adresi ve bütün loglar", () => {
    expect([durationText(713, "tr"), durationText(5000, "tr"), durationText(546_000, "tr")]).toEqual(["713 msn", "5 sn.", "9 dk. 6 sn."]);
    expect([safeTimeZone("Europe/Istanbul"), safeTimeZone("Yok/Yer"), safeTimeZone(null)]).toEqual(["Europe/Istanbul", undefined, undefined]);
    expect(logDownloadHref("/x?download=1", true, "UTC")).toBe("/x?download=1&errors=1&tz=UTC");
    expect(logDownloadHref("/x?download=1", false, "")).toBe("/x?download=1");
    const text = allLogsText(tr, "tr", [{ title: "A", attempts: null, activity: [line] }, { title: "Boş", attempts: [] }], utc);
    expect(text).toBe("== A ==\n09:00:00  eski satır");
  });
});

describe("başka modelle dene", () => {
  it("takılan görevi bulur", () => {
    expect(retryTarget({ kind: "photo" }, [attempt()])).toEqual({ capability: "t2i", current: "demo" });
    expect(retryTarget({ kind: "video" }, [attempt()])).toBeUndefined();
    expect(retryTarget({ kind: "video" }, [attempt({ capability: "i2v" })])).toEqual({ capability: "i2v", current: "demo" });
    expect(retryTarget({ kind: "model3d" }, [attempt()])).toBeUndefined();
    expect(retryTarget({ kind: "video" }, [attempt({ capability: undefined, agent: "screenwriter" })])).toEqual({ role: "screenwriter", current: "m1" });
    expect(retryTarget({ kind: "photo" }, [attempt({ outcome: "ok" })])).toBeUndefined();
    expect(retryTarget({ kind: "photo" }, null)).toBeUndefined();
    expect(choiceOf({ capability: "t2i" }, "x")).toEqual({ providerId: "x" });
    expect(choiceOf({ role: "screenwriter" }, "x").agentModels).toEqual({ screenwriter: "x", "script-doctor": "x", "dialogue-writer": "x" });
  });

  it("aşılmış ve önceki adımda kalmış hata suçlanmaz; oyun varlığında servis seçtirilmez", () => {
    const fallback = [attempt({ item: "s1" }), attempt({ id: "b", item: "s1", outcome: "ok", providerId: "yedek" })];
    expect(currentFailure({}, fallback)).toBeUndefined();
    expect(currentFailure({}, [...fallback, attempt({ id: "c", item: "s2" })])?.id).toBe("c");
    expect(currentFailure({}, [attempt({ item: "s1" }), attempt({ id: "b", item: "s2", outcome: "ok" })])?.id).toBe("a");
    expect(currentFailure({}, [attempt(), attempt({ id: "b", outcome: "cached" })])).toBeUndefined();
    expect(retryTarget({ kind: "video", stage: "render" }, [attempt({ stage: "clips", capability: "i2v" })])).toBeUndefined();
    expect(retryTarget({ kind: "game-asset" }, [attempt()])).toBeUndefined();
    expect(retryTarget({ kind: "character" }, [attempt()])).toEqual({ capability: "t2i", current: "demo" });
  });

  it("listeden seçince iş o servisle sürer", async () => {
    const work: HubItem = { id: "w", kind: "photo", status: "error", cardState: "error", projectId: "p", title: "Cam şişe", at: "2026-12-22T09:00:00Z", href: "/projects/p/works/w", activity: [] };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({});
      if (url.startsWith("/api/model-options")) return json({ providers: [{ id: "demo", name: "Demo" }, { id: "other", name: "Öteki" }] });
      if (url.startsWith("/api/jobs/logs")) return json({ attempts: [attempt()], activity: [] });
      return json({ items: [work], truncated: false, counts: { total: 1 } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { container } = renderIn(<JobsView />);
    await screen.findByRole("button", { name: /Cam şişe/ });
    // Tasarımın gövde genişliği (24 px yan boşluk sayfa çerçevesinden gelir).
    expect(container.querySelector("[data-part=is-listesi]")!.closest(".mx-auto")!.className).toContain("max-w-[1312px]");
    fireEvent.click(await screen.findByRole("button", { name: tr("job-failure.button.model") }));
    expect(screen.queryByRole("button", { name: "Demo" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Öteki" }));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(JSON.parse(post[1]!.body as string)).toEqual({ workId: "w", providerId: "other" });
    expect(screen.getByRole("link", { name: tr("job-failure.attempts.download") }).getAttribute("href")).toContain("/api/jobs/logs?job=w&project=p&download=1");
  });
});

describe("çizim işinin logu", () => {
  it("deneme tablosu yerine teknik log gösterilir ve indirilebilir", async () => {
    const card: HubItem = { id: "drawing-x", kind: "character", status: "error", cardState: "error", projectIds: [], title: "Evliya", at: "2026-12-22T09:00:00Z", href: "/characters/drawing/x", activity: [line] };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.startsWith("/api/jobs/logs") ? json({ attempts: null, activity: [line] }) : json({ items: [card], truncated: false, counts: { total: 1 } })));
    renderIn(<JobsView />);
    expect(await screen.findByText(/eski satır/)).toBeTruthy();
    expect(screen.queryByText(tr("jobs.view.attempts"))).toBeNull();
    expect(screen.getByRole("link", { name: tr("job-failure.attempts.download") }).getAttribute("href")).toContain("/api/jobs/logs?job=drawing-x&download=1");
  });
});

describe("bütün loglar", () => {
  const item = (key: string) => ({ key, id: key, title: `İş ${key}`, at: line.at, attempts: null, activity: [line] });

  it("sayfa sayfa yükler, süzgeç isteğe girer ve dosya adresi verir", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      urls.push(url);
      return json(url.includes("cursor=") ? { items: [item("2")] } : { items: [item("1")], nextCursor: "c1" });
    }));
    renderIn(<AllLogsView />);
    fireEvent.click(await screen.findByRole("button", { name: tr("jobs.view.logsMore") }));
    expect(await screen.findByRole("region", { name: "İş 2" })).toBeTruthy();
    // Sayfa başlığının altındaki kutu ikinci düzey başlıktır (düzey atlanmaz).
    expect(screen.getByRole("heading", { level: 2, name: tr("job-failure.attempts.log") })).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("job-failure.attempts.download") }).getAttribute("href")).toContain("/api/jobs/logs?download=1");
    fireEvent.click(screen.getByRole("button", { name: tr("jobs.view.errorsOnly") }));
    await waitFor(() => expect(urls.at(-1)).toContain("errors=1"));
    await waitFor(() => expect(screen.getByText(tr("jobs.view.logsEmpty"))).toBeTruthy());
  });

  it("yüklenemezse söyler", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    renderIn(<AllLogsView />);
    expect((await screen.findByRole("alert")).textContent).toBe(tr("jobs.view.logsFailed"));
  });
});
