// @vitest-environment happy-dom
import type { EpisodeState } from "@ys/pipeline/light";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), scene: null as string | null, query: "" }));
vi.mock("next/navigation", () => ({ useRouter: () => nav, useSearchParams: () => new URLSearchParams(nav.scene ? `scene=${nav.scene}` : nav.query) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));

type Props = Record<string, unknown> & { act: (action: Record<string, unknown>, onBody?: (body: Record<string, unknown>) => void) => Promise<boolean>; busy: boolean };
/** Eylem yanıtının gövdesi durak sahtesinden buraya düşer. */
const replies = vi.hoisted(() => [] as unknown[]);
/** Eski sekmelerin ve durak gövdelerinin sahteleri: hangi gövdenin hangi verilerle çizildiği okunur. */
const stub = (name: string) => (props: Props) => (
  <div data-body={name} data-busy={String(props.busy)} data-focus={JSON.stringify(props.focusScene ?? null)} data-issue={JSON.stringify(props.issue ?? null)} data-done={String(props.doneHref)} data-project={String(props.projectId)} data-output={String(props.initialOutput)} data-time={String(props.initialTime)}>
    <button type="button" onClick={() => void props.act({ type: "resume" })}>{`${name}:act`}</button>
    <button type="button" onClick={() => void props.act({ type: "approve-concept" })}>{`${name}:approve`}</button>
    <button type="button" onClick={() => void props.act({ type: "edit-narration" }, (reply) => replies.push(reply))}>{`${name}:reply`}</button>
    {typeof props.onScene === "function" && <button type="button" onClick={() => (props.onScene as (id: string) => void)("s2")}>{`${name}:scene`}</button>}
    {typeof props.onInspect === "function" && <button type="button" onClick={() => (props.onInspect as (issue: unknown) => void)({ id: "q1", shotId: "s1-sh1" })}>{`${name}:issue`}</button>}
  </div>
);
vi.mock("../../src/app/videos/[id]/script-stop", () => ({ ScriptStop: (p: Props) => stub("script-stop")(p) }));
vi.mock("../../src/app/videos/[id]/details", () => ({ Details: (p: Props) => stub("details")(p) }));
vi.mock("../../src/app/videos/[id]/stop-status", () => ({
  StopStatus: ({ onSeeShots, detailsHref }: { onSeeShots: () => void; detailsHref: string }) => <button type="button" data-status={detailsHref} onClick={onSeeShots}>status</button>,
}));
vi.mock("../../src/app/videos/[id]/cast-stop", () => ({ CastStop: (p: Props) => stub("cast-stop")(p) }));
vi.mock("../../src/app/videos/[id]/preview-stop", () => ({ PreviewStop: (p: Props) => stub("preview-stop")(p) }));
vi.mock("../../src/app/videos/[id]/done-stop", () => ({ DoneStop: (p: Props) => stub("done-stop")(p) }));
vi.mock("../../src/app/videos/[id]/edit-stop", () => ({ EditStop: (p: Props) => stub("edit-stop")(p) }));
vi.mock("../../src/app/videos/[id]/film-stop", () => ({ FilmStop: (p: Props) => stub("film-stop")(p) }));
vi.mock("../../src/app/videos/[id]/analysis-stop", () => ({ AnalysisStop: (p: Props) => stub("analysis-stop")(p) }));
vi.mock("../../src/app/videos/[id]/shorts-stop", () => ({ ShortsStop: (p: Props) => stub("shorts-stop")(p) }));

// "Sesi değiştir" bölümü kendi testindedir (voice-change.test.tsx); burada yalnız yeri.
vi.mock("../../src/app/videos/[id]/voice-change", async (original) => ({ ...(await original<Record<string, unknown>>()), VoiceChange: () => <div data-voice-change="" /> }));

import { VideoShell, type ShellStop } from "../../src/app/videos/[id]/video-shell.tsx";
import { VideoEntry } from "../../src/app/videos/[id]/video-entry.tsx";
import type { EpisodePanel, EpisodeResponse } from "../../src/lib/types.ts";
import { en, json, makeData, makeState, renderIn, tr } from "./fixtures.tsx";

const ID = "2026-10-31-kahve-abc123";
const PANEL: Record<ShellStop, EpisodePanel> = { script: "script", edit: "script", cast: "concept", preview: "shots", done: "overview", analysis: "youtube", shorts: "youtube", details: "details" };

type Reply = (body: Record<string, unknown>) => Response | Promise<Response>;
/** Bölüm API sahtesi: durum başlığı, panel ve eylem istekleri ayrı sayılır. */
function mockApi(data: () => EpisodeResponse, onAction: Reply = () => json({ ok: true })) {
  const calls = { status: 0, panel: 0, actions: [] as Record<string, unknown>[] };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      expect(url).toBe(`/api/episodes/${ID}/action`);
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      calls.actions.push(body);
      return onAction(body);
    }
    expect(url).toBe(`/api/episodes/${ID}`);
    const headers = init!.headers as Record<string, string>;
    const current = data();
    if (headers["x-ys-status"]) {
      calls.status++;
      return json({ revision: current.revision ?? "r1", status: current.status, progress: current.progress, summary: {} });
    }
    calls.panel++;
    return json({ ...current, panel: headers["x-ys-panel"] });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, calls };
}

async function show(stop: ShellStop, data: EpisodeResponse | (() => EpisodeResponse), opts: { locale?: "tr" | "en"; projectName?: string; onAction?: Reply } = {}) {
  const api = mockApi(typeof data === "function" ? data : () => data, opts.onAction);
  const view = renderIn(<VideoShell id={ID} stop={stop} projectName={opts.projectName} />, opts.locale);
  await act(async () => {});
  return { ...api, view };
}
const click = async (el: Element) => act(async () => void fireEvent.click(el));
const body = () => document.querySelector("[data-body]")?.getAttribute("data-body");
const script = { scenes: [{ id: "s1", beatId: "b", narration: "x", visualIntent: "", emotion: "", location: "" }] };

beforeEach(() => {
  nav.push.mockReset();
  nav.replace.mockReset();
  nav.scene = null;
  nav.query = "";
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("VideoShell: title and stops", () => {
  it("shows the title, the kind, the length, the project and the stops with their state", async () => {
    await show("script", makeData(makeState({ story: { title: "Kahve Yasağı", logline: "", premise: "", hook: "", beats: [] } })), { projectName: "Belgeseller" });
    expect(screen.getByRole("heading", { level: 1, name: "Kahve Yasağı" })).toBeTruthy();
    expect(document.body.textContent).toContain([tr("video-stops.kind.topic"), tr("video-stops.minutes", { n: 3 }), tr("video-stops.project", { name: "Belgeseller" })].join(", "));
    const current = screen.getByRole("link", { name: tr("video-stops.stop.script") });
    expect(current.getAttribute("href")).toBe(`/videos/${ID}/script`);
    expect(current.getAttribute("aria-current")).toBe("step");
    // İlerideki duraklar bağlantı değildir.
    expect(screen.queryByRole("link", { name: tr("video-stops.stop.cast") })).toBeNull();
    expect(screen.getByRole("link", { name: tr("common.stops.details") }).getAttribute("href")).toBe(`/videos/${ID}/details`);
    expect(body()).toBe("script-stop");
    expect(document.querySelector("[data-status]")!.getAttribute("data-status")).toBe(`/videos/${ID}/details`);
    await click(screen.getByRole("button", { name: "status" }));
    expect(nav.push).toHaveBeenCalledWith(`/videos/${ID}/preview`);
  });

  it("shows a short video in seconds and the topic before a story exists", async () => {
    await show("script", makeData(makeState({}, { targetSec: 25, topic: "Kısa konu" })), { locale: "en" });
    expect(screen.getByRole("heading", { level: 1, name: "Kısa konu" })).toBeTruthy();
    expect(document.body.textContent).toContain(`${en("video-stops.kind.topic")}, ${en("video-stops.seconds", { n: 25 })}`);
  });

  it("marks passed stops, draws no status on a passed stop and marks the details page", async () => {
    const state = makeState({ script, done: { style: "x", story: "x", script: "x" } as EpisodeState["done"], approvals: { script: "x" } });
    await show("script", makeData(state));
    // Çizgi bulunulan sayfayı işaretler; sıradaki durak artık bağlantıdır.
    expect(screen.getByRole("link", { name: new RegExp(tr("video-stops.stop.script")) }).getAttribute("aria-current")).toBe("step");
    expect(screen.getByRole("link", { name: tr("video-stops.stop.cast") }).getAttribute("aria-current")).toBeNull();
    expect(document.querySelector("[data-status]")).toBeNull();
    cleanup();
    await show("details", makeData(state));
    expect(body()).toBe("details");
    expect(screen.queryByRole("link", { name: tr("common.stops.details") })).toBeNull();
  });
});

describe("VideoShell: delete an unfinished video", () => {
  const name = () => screen.queryByRole("button", { name: tr("video-stops.delete") });

  it("offers it while the video is unfinished, not while it runs or once it is done", async () => {
    for (const status of ["waiting", "error", "idle", "stalled"] as const) {
      await show("script", { ...makeData(makeState()), status: { status } });
      expect(name()).not.toBeNull();
      cleanup();
    }
    for (const status of ["running", "done"] as const) {
      await show("script", { ...makeData(makeState()), status: { status } });
      expect(name()).toBeNull();
      cleanup();
    }
  });

  it("asks first, deletes the episode and returns to the Studio", async () => {
    const data = { ...makeData(makeState({}, { topic: "Yarım konu" })), status: { status: "error" as const } };
    const { fetchMock } = await show("script", data);
    await click(name()!);
    const dialog = screen.getByRole("dialog", { name: tr("studio.delete.title") });
    expect(dialog.textContent).toContain(tr("studio.delete.video", { name: "Yarım konu" }));
    await click(screen.getByRole("button", { name: tr("common.cancel") }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);

    const replies: (() => Response | Promise<Response>)[] = [
      () => json({ error: "Video çalışıyor" }, 409),
      () => new Response("x", { status: 500 }),
      () => json({}, 500),
      () => Promise.reject(new Error("offline")),
      () => json({ ok: true }),
    ];
    const sent: [string, string][] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      sent.push([url, String(init?.method)]);
      return replies.shift()!();
    }));
    await click(name()!);
    const confirm = async () => click(screen.getByRole("button", { name: tr("studio.menu.delete") }));
    await confirm();
    expect(screen.getByRole("alert").textContent).toBe("Video çalışıyor");
    for (let i = 0; i < 3; i++) {
      await confirm();
      expect(screen.getByRole("alert").textContent).toBe(tr("common.actionFailed"));
    }
    expect(nav.push).not.toHaveBeenCalled();
    await confirm();
    expect(nav.push).toHaveBeenCalledWith("/");
    expect(sent.at(-1)).toEqual([`/api/episodes/${ID}`, "DELETE"]);
  });
});

describe("VideoShell: stop bodies", () => {
  it("draws the cast stop as its own screen", async () => {
    await show("cast", makeData(makeState()));
    expect(body()).toBe("cast-stop");
    expect(document.querySelector("section.card")).toBeNull();
  });

  it.each([
    ["edit", "edit-stop", { footage: { sources: [] } }],
    ["script", "edit-stop", { footage: { sources: [] } }],
    ["script", "film-stop", { motion: {} }],
    ["script", "script-stop", {}],
    ["analysis", "analysis-stop", { youtube: { url: "https://youtu.be/x" } }],
    ["shorts", "shorts-stop", { youtube: { url: "https://youtu.be/x" } }],
  ] as const)("draws the %s stop as %s with its own layout", async (stop, name, input) => {
    // AnalysisStop eylem almaz; sahtesi aynıdır.
    await show(stop, makeData(makeState({}, input as unknown as Partial<EpisodeState["input"]>)));
    expect(body()).toBe(name);
    expect(document.querySelector("section.card [data-body]")).toBeNull();
  });

  it("draws the Done stop with its own layout", async () => {
    await show("done", makeData(makeState()));
    expect(body()).toBe("done-stop");
    expect(document.querySelector("section.card [data-body]")).toBeNull();
  });

  it("Bitti durağına adresteki çıktıyı ve saniyeyi verir; bozuk saniyeyi vermez", async () => {
    const drawn = async (query: string) => {
      cleanup();
      nav.query = query;
      await show("done", makeData(makeState()));
      const element = document.querySelector("[data-body]")!;
      return [element.getAttribute("data-output"), element.getAttribute("data-time")];
    };
    expect(await drawn("")).toEqual(["main", "undefined"]);
    expect(await drawn("output=short&at=12.5")).toEqual(["short", "12.5"]);
    expect(await drawn("at=-1")).toEqual(["main", "undefined"]);
    expect(await drawn("at=x")).toEqual(["main", "undefined"]);
  });

  it("draws the preview stop with its own layout, the way to Done and the project", async () => {
    mockApi(() => makeData(makeState()));
    renderIn(<VideoShell id={ID} stop="preview" projectId="p1" />);
    await act(async () => {});
    await act(async () => {});
    const drawn = document.querySelector("[data-body]")!;
    expect(drawn.getAttribute("data-body")).toBe("preview-stop");
    expect(document.querySelector("section.card [data-body]")).toBeNull();
    expect(drawn.getAttribute("data-done")).toBe(`/videos/${ID}/done`);
    expect(drawn.getAttribute("data-project")).toBe("p1");
  });

  it("asks for the stop's panel and waits for it", async () => {
    let resolve: (r: Response) => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = init!.headers as Record<string, string>;
      expect(headers["x-ys-panel"]).toBe(PANEL.cast);
      if (headers["x-ys-status"]) return json({ revision: "r1", status: { status: "idle" }, progress: null, summary: {} });
      return new Promise<Response>((r) => { resolve = r; });
    }));
    renderIn(<VideoShell id={ID} stop="cast" />);
    expect(screen.getByText(tr("common.loading"))).toBeTruthy();
    await act(async () => {});
    await act(async () => resolve(json({ ...makeData(makeState()), panel: "script" })));
    // Başka panelin cevabı gövdeyi çizdirmez.
    expect(body()).toBeUndefined();
    expect(screen.getByText(tr("common.loading"))).toBeTruthy();
  });

  it("passes the scene from the address to the script views", async () => {
    nav.scene = "s3";
    await show("script", makeData(makeState({}, { motion: {} } as never)));
    expect(document.querySelector("[data-body]")!.getAttribute("data-focus")).toBe(JSON.stringify("s3"));
    cleanup();
    await show("script", makeData(makeState()));
    expect(document.querySelector("[data-body]")!.getAttribute("data-focus")).toBe(JSON.stringify("s3"));
  });

  it("opens a scene in the script stop and an issue in the preview stop", async () => {
    await show("done", makeData(makeState()));
    await click(screen.getByRole("button", { name: "done-stop:scene" }));
    expect(nav.push).toHaveBeenCalledWith(`/videos/${ID}/script?scene=s2`);
    await click(screen.getByRole("button", { name: "done-stop:issue" }));
    expect(nav.push).toHaveBeenLastCalledWith(`/videos/${ID}/preview`);
    expect(JSON.parse(sessionStorage.getItem(`ys.issue.${ID}`)!)).toEqual({ id: "q1", shotId: "s1-sh1" });
    cleanup();
    await show("preview", makeData(makeState({}, { footage: { sources: [] } } as never)));
    expect(document.querySelector("[data-body]")!.getAttribute("data-issue")).toBe(JSON.stringify({ id: "q1", shotId: "s1-sh1" }));
    expect(sessionStorage.getItem(`ys.issue.${ID}`)).toBeNull();
    await click(screen.getByRole("button", { name: "preview-stop:scene" }));
    expect(nav.push).toHaveBeenLastCalledWith(`/videos/${ID}/edit?scene=s2`);
    cleanup();
    // Kayıt yoksa önizleme bulgu açmaz.
    await show("preview", makeData(makeState()));
    expect(document.querySelector("[data-body]")!.getAttribute("data-issue")).toBe("null");
  });

  it("is busy while the video runs or an action waits", async () => {
    await show("cast", makeData(makeState(), { status: { status: "running", stage: "cast" } }));
    expect(document.querySelector("[data-body]")!.getAttribute("data-busy")).toBe("true");
    cleanup();
    await show("cast", makeData(makeState(), { job: { status: "running" } as EpisodeResponse["job"] }));
    expect(document.querySelector("[data-body]")!.getAttribute("data-busy")).toBe("true");
  });
});

describe("VideoShell: after an approval and while the video is remade", () => {
  const written = { style: "x", story: "x", script: "x", cast: "x", concept: "x" } as EpisodeState["done"];

  it("moves to the next stop after an approval given on the page", async () => {
    let approvals: EpisodeState["approvals"] = { script: "x" };
    let revision = "r1";
    await show("cast", () => makeData(makeState({ script, done: written, approvals }), { revision }), {
      onAction: (action) => { if (action.type === "approve-concept") { approvals = { script: "x", concept: "x" }; revision = "r2"; } return json({ ok: true }); },
    });
    await click(screen.getByRole("button", { name: "cast-stop:act" }));
    expect(nav.push).not.toHaveBeenCalled();
    await click(screen.getByRole("button", { name: "cast-stop:approve" }));
    expect(nav.push).toHaveBeenCalledExactlyOnceWith(`/videos/${ID}/preview`);
  });

  it("stays when the approval is refused or the work moves on by itself", async () => {
    await show("cast", makeData(makeState({ script, done: written, approvals: { script: "x" } })), { onAction: () => json({ error: "x" }, 409) });
    await click(screen.getByRole("button", { name: "cast-stop:approve" }));
    expect(nav.push).not.toHaveBeenCalled();
    cleanup();
    await show("cast", makeData(makeState({ script, done: written, approvals: { script: "x", concept: "x" } })));
    expect(nav.push).not.toHaveBeenCalled();
    cleanup();
    // Onay kabul edildi ama sıra hâlâ bu durakta: sayfa durur.
    await show("cast", makeData(makeState({ script, done: written, approvals: { script: "x" } })));
    await click(screen.getByRole("button", { name: "cast-stop:approve" }));
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("keeps Done linked and shows the progress there while the old video is replaced", async () => {
    const remade = makeState({ script, done: { ...written, voice: "x", shots: "x", keyframes: "x", clips: "x", package: "x", review: "x" } as EpisodeState["done"], approvals: { script: "x", concept: "x", preview: "x" } });
    await show("done", makeData(remade, { hasVideo: true, status: { status: "running", stage: "timeline" } }));
    expect(body()).toBe("done-stop");
    expect(document.querySelector("[data-status]")).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("video-stops.stop.done") }).getAttribute("href")).toBe(`/videos/${ID}/done`);
    cleanup();
    await show("preview", makeData(remade));
    expect(screen.queryByRole("link", { name: tr("video-stops.stop.done") })).toBeNull();
  });
});

describe("VideoShell: loading, polling and actions", () => {
  it("discloses a failed first load and retries", async () => {
    let ok = false;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (!ok) return json({ error: "x" }, 500);
      const headers = init!.headers as Record<string, string>;
      return headers["x-ys-status"] ? json({ revision: "r1", status: { status: "idle" }, progress: null, summary: {} }) : json({ ...makeData(makeState()), panel: "script" });
    }));
    renderIn(<VideoShell id={ID} stop="script" />);
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain(tr("episode.loadFailed"));
    ok = true;
    await click(screen.getByRole("button", { name: tr("common.retry") }));
    expect(body()).toBe("script-stop");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("fails a panel reply that is not an episode and keeps the last one visible with a stale warning", async () => {
    let mode: "ok" | "bad" | "empty" = "ok";
    let revision = "r1";
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = init!.headers as Record<string, string>;
      if (headers["x-ys-status"]) return json({ revision, status: { status: "idle" }, progress: null, summary: {} });
      if (mode === "bad") return json({ error: "x" }, 500);
      if (mode === "empty") return json({ panel: "script" });
      return json({ ...makeData(makeState()), panel: "script" });
    }));
    renderIn(<VideoShell id={ID} stop="script" />);
    await act(async () => {});
    expect(body()).toBe("script-stop");
    mode = "bad";
    revision = "r2";
    await click(screen.getByRole("button", { name: "script-stop:act" }));
    expect(screen.getByText(tr("episode.stale"))).toBeTruthy();
    expect(body()).toBe("script-stop");
    mode = "empty";
    revision = "r3";
    await click(screen.getByRole("button", { name: tr("common.retry") }));
    expect(screen.getByText(tr("episode.stale"))).toBeTruthy();
  });

  it("polls only the status while the revision stays and reloads the panel when it changes", async () => {
    vi.useFakeTimers();
    let revision = "r1";
    const { calls } = await show("cast", () => makeData(makeState(), { revision, status: { status: "running", stage: "cast" } }));
    expect(calls).toMatchObject({ status: 1, panel: 1 });
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(calls).toMatchObject({ status: 2, panel: 1 });
    revision = "r2";
    await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
    expect(calls).toMatchObject({ status: 3, panel: 2 });
  });

  it("times out a stuck request and ignores an old answer after a newer one", async () => {
    vi.useFakeTimers();
    const resolvers: ((r: Response) => void)[] = [];
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
      resolvers.push(resolve);
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })));
    const view = renderIn(<VideoShell id={ID} stop="script" />);
    await act(async () => { await vi.advanceTimersByTimeAsync(46_000); });
    expect(screen.getByRole("alert").textContent).toContain(tr("episode.loadFailed"));
    // Yeniden denemenin cevabı gelmeden çıkılırsa istek kesilir.
    await click(screen.getByRole("button", { name: tr("common.retry") }));
    const before = resolvers.length;
    view.unmount();
    resolvers.at(-1)!(json({ revision: "r1", status: { status: "idle" }, progress: null, summary: {} }));
    await act(async () => {});
    expect(resolvers.length).toBe(before + 1);
    resolvers.at(-1)!(json({ ...makeData(makeState()), panel: "script" }));
    await act(async () => {});
  });

  it("translates a known action error, shows an unknown one as it is and clears it on the next action", async () => {
    let reply: () => Response = () => json({ error: "Önce çalışan iş bitmeli" }, 409);
    await show("cast", makeData(makeState()), { locale: "en", onAction: () => reply() });
    await click(screen.getByRole("button", { name: "cast-stop:act" }));
    expect(screen.getByRole("alert").textContent).toBe(en("err.busy"));
    reply = () => json({ error: "Tuhaf" }, 500);
    await click(screen.getByRole("button", { name: "cast-stop:act" }));
    expect(screen.getByRole("alert").textContent).toBe("Tuhaf");
    reply = () => new Response("<html>", { status: 502 });
    await click(screen.getByRole("button", { name: "cast-stop:act" }));
    expect(screen.getByRole("alert").textContent).toBe(en("common.actionFailed"));
    reply = () => json({ ok: true });
    await click(screen.getByRole("button", { name: "cast-stop:act" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("başarılı eylemin yanıt gövdesini durağa verir; okunamayan gövde boş sayılır, ret gövde vermez", async () => {
    const answers = [json({ ok: true, seen: "d1" }), new Response("ok"), json({ error: "Değişti" }, 409)];
    await show("script", makeData(makeState({ script })), { onAction: () => answers.shift()! });
    replies.length = 0;
    for (let i = 0; i < 3; i++) await click(screen.getByRole("button", { name: "script-stop:reply" }));
    expect(replies).toEqual([{ ok: true, seen: "d1" }, {}]);
    expect(screen.getByRole("alert").textContent).toContain("Değişti");
  });

  it("shows a network error on an action and unlocks again", async () => {
    const { fetchMock } = await show("cast", makeData(makeState()));
    fetchMock.mockImplementation(async () => { throw new Error("ağ yok"); });
    await click(screen.getByRole("button", { name: "cast-stop:act" }));
    expect(screen.getAllByRole("alert").map((a) => a.textContent).join(" ")).toContain(tr("common.actionFailed"));
    expect(document.querySelector("[data-body]")!.getAttribute("data-busy")).toBe("false");
  });
});

describe("VideoEntry", () => {
  it("replaces the address with the current stop or the old tab's stop", () => {
    renderIn(<VideoEntry id={ID} href={`/videos/${ID}/cast`} />);
    expect(screen.getByText(tr("common.loading"))).toBeTruthy();
    expect(nav.replace).toHaveBeenCalledWith(`/videos/${ID}/cast`);
    cleanup();
    window.history.replaceState(null, "", `/videos/${ID}#costs`);
    renderIn(<VideoEntry id={ID} href={`/videos/${ID}/cast`} />);
    expect(nav.replace).toHaveBeenLastCalledWith(`/videos/${ID}/details`);
    window.history.replaceState(null, "", "/");
  });
});

describe("saklanan taslak kartı", () => {
  it("Önizleme'de, videosu saklıysa Bitti'de de durur; başka durakta yoktur", async () => {
    const card = () => document.querySelector('[data-part="onceki-taslak"]');
    const data = (stop: ShellStop, mark?: EpisodeState["keptDraft"]) => () => ({ ...makeData(makeState({ keptDraft: mark, script: script as never })), panel: PANEL[stop] });
    for (const [stop, mark, shown] of [["preview", { at: "t" }, true], ["done", { at: "t" }, false], ["done", { at: "t", rendered: true as const }, true], ["script", { at: "t" }, false], ["preview", undefined, false]] as const) {
      await show(stop, data(stop, mark));
      expect(Boolean(card()), `${stop} ${JSON.stringify(mark)}`).toBe(shown);
      cleanup();
    }
  });
});
