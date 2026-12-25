// @vitest-environment happy-dom
import type { EpisodeState, Fix, FixesView, MotionView, PlannedShotState, QualityIssue } from "@ys/pipeline/light";
import { act as reactAct, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));

type PlayerProps = { children?: (at: { words: { text: string; startMs: number; endMs: number }[]; ms: number; pause: () => void }) => ReactNode; id: string; shot?: string; seconds?: number; seek: number; version?: string; onDuration: (seconds: number) => void; onShot: (shotId: string) => void };
// Oynatıcı ayrı parçadır (kendi testi var): burada ona verilenler okunur ve oynatma olayları testten tetiklenir.
const player = vi.hoisted(() => ({ props: undefined as unknown, loaded: [] as { loader: () => Promise<{ default: unknown }>; options: unknown }[] }));
vi.mock("next/dynamic", () => ({
  default: (loader: () => Promise<{ default: unknown }>, options: unknown) => {
    player.loaded.push({ loader, options });
    return (props: unknown) => { player.props = props; return <div data-testid="player" />; };
  },
}));
vi.mock("../../src/app/episodes/[id]/timeline-player", () => ({ default: "oynatici" }));

import { PreviewStop } from "../../src/app/videos/[id]/preview-stop.tsx";
// "Sesi değiştir" bölümü kendi testindedir (voice-change.test.tsx); burada yalnız yeri.
vi.mock("../../src/app/videos/[id]/voice-change", async (original) => ({ ...(await original<Record<string, unknown>>()), VoiceChange: () => <div data-voice-change="" /> }));
vi.mock("../../src/app/videos/[id]/version-panel", () => ({ VersionPanel: (p: { onWatch: (id: string) => void; onWatchVersion: (n: number) => void; onListenVoice: (n: number) => void; onRestored: () => void }) => <div data-version-panel=""><button onClick={() => p.onWatch("r")}>history:video</button><button onClick={() => p.onWatchVersion(2)}>history:version</button><button onClick={() => p.onListenVoice(3)}>history:voice</button><button onClick={p.onRestored}>history:restore</button></div>, OldRenderPlayer: (p: { onClose: () => void }) => <button data-old-render="" onClick={p.onClose}>history:close</button> }));

import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import type { EpisodeResponse } from "../../src/lib/types.ts";
import { en, fmtTr, json, makeData, makeEstimate, makeState, okAct, renderIn, row, tr } from "./fixtures.tsx";

const ID = "2026-10-31-kahve-abc123";
const shot = (id: string, sceneId: string, over: Partial<PlannedShotState> = {}): PlannedShotState => ({
  id, sceneId, kind: "still_motion", startMs: 0, endMs: 2500, description: `${id} tarifi`, imagePrompt: "", motionPrompt: "", camera: "static", ...over,
});
const SHOTS = [shot("sh1", "s1"), shot("sh2", "s1"), shot("sh3", "s2"), shot("sh4", "s2")];
const script = {
  scenes: [
    { id: "s1", beatId: "b1", narration: "Kahve.", visualIntent: "", emotion: "merak", location: "Kahvehane" },
    { id: "s2", beatId: "b2", narration: "Yasak.", visualIntent: "", emotion: "korku", location: "Saray" },
  ],
};
const png = (key: string) => ({ key, mimeType: "image/png" });
const archived = { ...png("arsiv.jpg"), source: { title: "Harita" } };

function videoState(over: Partial<EpisodeState> = {}, input: Parameters<typeof makeState>[1] = {}) {
  return makeState({
    script,
    shots: SHOTS,
    keyframes: { sh1: png("kf1.png"), sh2: png("kf2.png"), sh3: png("kf3.png") },
    done: { timeline: "t1" } as EpisodeState["done"],
    ...over,
  }, input);
}

const fix = (id: string, over: Partial<Fix> = {}): Fix => ({
  id, shotId: id, sceneId: "s1", atMs: 0, severity: "major", action: "redraw", reasons: [{ code: "empty", source: "draft", detail: `${id} detail` }], ...over,
});
type View = FixesView & { motion?: MotionView };
const view = (fixes: Fix[] = [], over: Partial<View> = {}): View => ({ fixes, accepted: 0, voiceAudit: "current", ...over });

/** Ağ sahtesi: liste, arşiv, galeri ve yükleme uçları. */
function api(fixes: () => View, routes: Record<string, (init?: RequestInit) => Response | Promise<Response>> = {}) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === `/api/episodes/${ID}/fixes`) return json(fixes());
    const route = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    if (!route) throw new Error(`beklenmeyen istek: ${url}`);
    return routes[route]!(init);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

interface Shown { data?: EpisodeResponse; busy?: boolean; act?: ReturnType<typeof okAct>; issue?: QualityIssue; locale?: "tr" | "en"; projectId?: string }
async function show({ data = makeData(videoState()), busy = false, act = okAct(), issue, locale = "tr", projectId }: Shown = {}) {
  const onScene = vi.fn();
  const element = (next: Shown) => <PreviewStop data={next.data ?? data} busy={next.busy ?? busy} act={next.act ?? act} issue={next.issue ?? issue} onScene={onScene} doneHref={`/videos/${ID}/done`} projectId={projectId} />;
  const out = renderIn(element({}), locale);
  await reactAct(async () => {});
  return { ...out, act, onScene, again: async (next: Shown) => { out.rerender(<LocaleProvider locale={locale}>{element(next)}</LocaleProvider>); await reactAct(async () => {}); } };
}

const props = () => player.props as PlayerProps;
const click = async (element: Element) => { await reactAct(async () => { fireEvent.click(element); }); };
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) => screen.queryByRole("button", { name });
const strip = () => within(screen.getByRole("group", { name: tr("preview.strip") }));
const selected = () => strip().getAllByRole("button").find((b) => b.getAttribute("aria-current") === "true")!.getAttribute("aria-label");
const row1 = (n: number, reason = "checks.empty") => button(`${tr("preview.row.shot", { n })} ${tr(reason as never)}`);
const noteBox = (n: number) => screen.getByRole("textbox", { name: tr("preview.note", { n }) }) as HTMLTextAreaElement;
const type = (element: Element, value: string) => fireEvent.change(element, { target: { value } });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); player.props = undefined; });

it("shows a selected saved video or draft without altering the current draft", async () => {
  api(() => view());
  await show();
  await click(button("history:video"));
  expect(document.querySelector("[data-old-render]")).toBeTruthy();
  await click(button("history:close"));
  await click(button("history:version"));
  expect(screen.getByText(tr("video-stops.history.viewingVersion", { n: 2 }))).toBeTruthy();
  await click(button("history:voice"));
  expect(screen.getByText(tr("video-stops.history.listening", { n: 3 }))).toBeTruthy();
  await click(button(tr("video-stops.history.current")));
  await click(button("history:version"));
  await click(button("history:restore"));
  expect(screen.queryByText(tr("video-stops.history.viewingVersion", { n: 2 }))).toBeNull();
});

describe("PreviewStop: altyazıdan okunuş", () => {
  const reads = () => json({ lang: "tr", revision: 1, fingerprint: "fp", effective: [], shared: [], overrides: {}, pending: null, lines: {}, outdated: ["s1"] });
  const at = { words: [{ text: "Kahve.", startMs: 0, endMs: 500 }], ms: 0, pause: vi.fn() };
  it.each([
    ["video çıkmadıysa sesi yenilemeyi", {}, "video-stops.reads.redo"],
    ["çıkmış videoda kopyayı", { render: "t" }, "video-stops.words.copy"],
  ] as const)("oynatıcının altına kelimeleri koyar; %s önerir", async (_name, done, label) => {
    api(() => view(), { [`/api/episodes/${ID}/pronunciations`]: reads });
    await show({ data: makeData(videoState({ done: { timeline: "t1", concept: "t", ...done } as EpisodeState["done"] })) });
    renderIn(<>{props().children!(at)}</>);
    await reactAct(async () => {});
    expect(button(tr("video-stops.words.fix", { word: "Kahve." }))).toBeTruthy();
    expect(button(tr(label))).toBeTruthy();
  });
});

describe("PreviewStop: oynatıcı, şerit ve liste", () => {
  it("oynatıcıyı yalnız tarayıcıda yüklenen ayrı parça olarak alır", async () => {
    expect(player.loaded).toHaveLength(1);
    expect(player.loaded[0]!.options).toEqual({ ssr: false });
    expect((await player.loaded[0]!.loader()).default).toBe("oynatici");
  });

  it("yazı tipini gerekçesiyle gösterir; değişiklik hemen gönderilir ve oynatıcı taslağı yeniden ister", async () => {
    api(() => view(), { "/api/fonts": () => json({ fonts: [] }) });
    const face = { id: "lora", family: "Lora", version: "5.0.0", weight: 700, generic: "serif" as const, em: 0.5, files: { latin: "a", "latin-ext": "b" } };
    const fonts = { body: face, reason: { heading: "Varsayılan.", body: "Konuya uyuyor." }, captionLook: "plain" as const };
    const { act } = await show({ data: makeData(videoState({ fonts })) });
    const row = document.querySelector("[data-part=yazi-satiri]")!;
    expect(row.textContent).toContain("Altyazı: Lora");
    expect(row.textContent).toContain("Neden: Konuya uyuyor.");
    expect(props().version).toBe('t1 {"heading":"","body":"lora","captionLook":"plain"}');
    await click(button(tr("fonts.change.label")));
    await click(screen.getByRole("radio", { name: tr("fonts.look.bold") }));
    await click(button(tr("fonts.use")));
    expect(act).toHaveBeenCalledExactlyOnceWith({ type: "set-fonts", fontChoice: { body: "lora", captionLook: "bold" } });
  });

  it("yeni taslak çıkmadıysa saklanan taslağı oynatır ve onayı kapalı tutar", async () => {
    api(() => view());
    await show({ data: makeData(videoState({ done: { concept: "t" } as EpisodeState["done"], keptDraft: { at: "once" } })) });
    expect(screen.getByTestId("player")).toBeTruthy();
    expect(player.props).toMatchObject({ kept: true, version: "once" });
    await reactAct(async () => (player.props as PlayerProps).onDuration(10));
    expect((screen.getByRole("button", { name: tr("preview.approve") }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("ilk zayıf çekimi seçer, şeritte işaretler; süre gelince onay kartında yazar ve onaylar", async () => {
    api(() => view([fix("sh2"), fix("sh4", { sceneId: "s2" })]));
    const { act } = await show();
    expect(screen.getByRole("heading", { name: tr("preview.weak.title", { n: 2 }) })).toBeTruthy();
    expect(props()).toMatchObject({ id: ID, shot: "sh2", seek: 1, version: "t1" });
    expect(selected()).toBe(tr("preview.shotWeak", { n: 2 }));
    expect(strip().getByRole("button", { name: tr("preview.shot", { n: 1 }) })).toBeTruthy();
    expect(noteBox(2)).toBeTruthy();

    expect(screen.queryByText(tr("preview.summary", { time: "1:05", weak: 2 }))).toBeNull();
    await reactAct(async () => props().onDuration(65.4));
    expect(screen.getByText(tr("preview.summary", { time: "1:05", weak: 2 }))).toBeTruthy();
    await click(button(tr("preview.approve")));
    expect(act).toHaveBeenCalledWith({ type: "approve-preview" });

    await click(strip().getByRole("button", { name: tr("preview.shot", { n: 1 }) }));
    expect(props()).toMatchObject({ shot: "sh1", seek: 2 });
    expect(selected()).toBe(tr("preview.shot", { n: 1 }));
  });

  it("durum değişince listeyi yeniler; elle seçim korunur", async () => {
    let current = view([fix("sh2")]);
    const fetchMock = api(() => current);
    const data = makeData(videoState(), { revision: "r1" });
    const shown = await show({ data });
    expect(screen.getByRole("heading", { name: tr("preview.weak.one") })).toBeTruthy();
    await reactAct(async () => props().onDuration(30));
    expect(screen.getByText(tr("preview.summaryOne", { time: "0:30" }))).toBeTruthy();
    current = view();
    await shown.again({ data: { ...data, revision: "r2" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { name: tr("preview.list.none") })).toBeTruthy();
    expect(props().seek).toBe(1);
    await reactAct(async () => props().onDuration(30));
    expect(screen.getByText(tr("preview.summaryClean", { time: "0:30" }))).toBeTruthy();
  });

  it("liste alınamazsa söyler ve yeniden dener", async () => {
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async () => (fail ? json({ error: "x" }, 500) : json(view()))));
    await show();
    expect(screen.getByRole("alert").textContent).toContain(tr("preview.list.failed"));
    expect(screen.getByRole("heading", { name: tr("preview.list.loading") })).toBeTruthy();
    fail = false;
    await click(button(tr("common.retry")));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("heading", { name: tr("preview.list.none") })).toBeTruthy();
  });

  it("kaldırılan ekrana geç gelen cevap (başarılı ya da hatalı) işlenmez", async () => {
    let answer!: (r: Response) => void;
    let fail!: (e: Error) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((res) => { answer = res; })));
    (await show()).unmount();
    await reactAct(async () => answer(json(view([fix("sh2")]))));
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((_, rej) => { fail = rej; })));
    (await show()).unmount();
    await reactAct(async () => fail(new Error("iptal")));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("üçten fazla büyük bulguda liste kısa kalır; Hepsi ve küçük notlar açılır", async () => {
    const majors = ["sh1", "sh2", "sh3", "sh4"].map((id) => fix(id));
    api(() => view([...majors, fix("video", { shotId: undefined, sceneId: undefined, severity: "minor", action: "none", atMs: 4000, reasons: [{ code: "black", source: "audit", detail: "" }] })]));
    await show();
    expect(screen.getByRole("heading", { name: tr("preview.weak.title", { n: 4 }) })).toBeTruthy();
    expect(noButton(`${tr("preview.row.shot", { n: 4 })} ${tr("checks.empty")}`)).toBeNull();
    await click(button(tr("preview.list.all", { n: 4 })));
    expect(row1(4)).toBeTruthy();
    await click(button(tr("preview.list.fewer")));
    expect(noButton(`${tr("preview.row.shot", { n: 4 })} ${tr("checks.empty")}`)).toBeNull();
    await click(button(tr("preview.list.minor", { n: 1 })));
    await click(button(`${tr("preview.row.video")} ${tr("checks.black")}`));
    expect(props()).toMatchObject({ seconds: 4 });
    // Açık satır, küçük notlar gizlense de görünür kalır.
    expect(button(tr("preview.leave"))).toBeTruthy();
    await click(button(tr("preview.list.minorHide")));
    expect(button(tr("preview.leave"))).toBeTruthy();
    expect(noButton(tr("preview.redraw"))).toBeTruthy();
  });

  it("senaryosu olmayan sahne satırı ve yalnız kimlik puanı olan satır da yazılır", async () => {
    api(() => view([fix("claim:s1", { shotId: undefined, action: "script" }), fix("sh2", { identity: 5 })]));
    await show({ data: makeData(videoState({ script: undefined })) });
    expect(button(`${tr("preview.row.scene", { n: 0 })} ${tr("checks.empty")}`)).toBeTruthy();
    await click(row1(2));
    expect(screen.getByText(tr("preview.identity", { n: 5 }))).toBeTruthy();
  });

  it("yalnız küçük notlar ve sahne bulguları başlıkta sayılır", async () => {
    api(() => view([fix("claim:s2", { shotId: undefined, sceneId: "s2", action: "script", reasons: [{ code: "claim_disputed", source: "research", detail: "" }] })]));
    await show();
    expect(screen.getByRole("heading", { name: tr("preview.list.titleOne") })).toBeTruthy();
    cleanup();
    api(() => view([fix("sh1", { severity: "minor" }), fix("sh2", { severity: "minor" })]));
    await show();
    expect(screen.getByRole("heading", { name: tr("preview.list.title", { n: 2 }) })).toBeTruthy();
    expect(noButton(tr("preview.fixOne"))).toBeNull();
  });

  it("açık satır nedenini yazar, böyle kalsın der ve aynı satır kapanır", async () => {
    const shots = [SHOTS[0]!, shot("sh2", "s1", { intent: { subject: "a", action: "hold", narration: { startWord: 0, endWord: 0 }, payoff: "Fincan görünmeli", reveal: 0.5, holdSec: 1 } }), ...SHOTS.slice(2)];
    api(() => view([fix("sh2", { score: 4, identity: 6, reasons: [{ code: "empty", source: "draft", detail: "" }, { code: "yeni_kod", source: "frame", detail: "" }] }), fix("sh3", { sceneId: "s2", score: 7 })]));
    const { act } = await show({ data: makeData(videoState({ shots })) });
    await click(row1(2));
    expect(screen.getByText(tr("preview.why"))).toBeTruthy();
    expect(screen.getByText(`${tr("preview.score", { n: 4 })} · ${tr("preview.identity", { n: 6 })}`)).toBeTruthy();
    expect(screen.getByText(tr("checks.other"))).toBeTruthy();
    expect(screen.getByText(tr("preview.shows", { text: "Fincan görünmeli" }))).toBeTruthy();
    await click(button(tr("preview.leave")));
    expect(act).toHaveBeenCalledWith({ type: "accept-weak", id: "sh2" });
    await click(row1(2));
    expect(screen.queryByText(tr("preview.why"))).toBeNull();
    await click(row1(3));
    expect(screen.getByText(tr("preview.score", { n: 7 }))).toBeTruthy();
    expect(screen.getByText(tr("preview.shows", { text: "sh3 tarifi" }))).toBeTruthy();
    expect(props()).toMatchObject({ shot: "sh3" });
  });

  it("ses satırı: dinle, onayla yenile; render edilmiş videoda yenileme yok", async () => {
    const sounds: { src: string; paused: boolean }[] = [];
    vi.stubGlobal("Audio", class { paused = true; constructor(public src: string) { sounds.push(this); } async play() { this.paused = false; } pause() { this.paused = true; } });
    const voice = fix("s2", { shotId: undefined, sceneId: "s2", action: "voice", reasons: [{ code: "voice_silent", source: "voice", detail: "" }] });
    api(() => view([voice]));
    const state = videoState({ voice: { s2: { key: "ses/s2.mp3", durationMs: 2000, words: [] } } as never });
    const shown = await show({ data: makeData(state) });
    const name = `${tr("preview.row.scene", { n: 2 })} ${tr("checks.voice_silent")}`;
    await click(button(name));
    expect(props()).toMatchObject({ shot: "sh3" });
    await click(button(tr("preview.listen")));
    await click(button(tr("preview.listen")));
    expect(sounds.map((s) => [s.src, s.paused])).toEqual([["/api/assets/ses/s2.mp3", true], ["/api/assets/ses/s2.mp3", false]]);
    await click(button(tr("preview.revoice")));
    expect(screen.getByRole("dialog").textContent).toContain(tr("preview.revoiceWarn"));
    await click(button(tr("common.cancel")));
    expect(screen.queryByRole("dialog")).toBeNull();
    await click(button(tr("preview.revoice")));
    await click(button(tr("common.close")));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(shown.act).not.toHaveBeenCalled();
    await click(button(tr("preview.revoice")));
    await click(within(screen.getByRole("dialog")).getByRole("button", { name: tr("preview.revoiceConfirm") }));
    expect(shown.act).toHaveBeenCalledWith({ type: "revoice", sceneId: "s2" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await shown.again({ data: makeData(videoState({ done: { timeline: "t1", render: "r" } as EpisodeState["done"] })) });
    expect(noButton(tr("preview.revoice"))).toBeNull();
    // Sesi olmayan sahnede dinlenecek bir şey yok.
    expect(noButton(tr("preview.listen"))).toBeNull();
    shown.unmount();
    expect(sounds.every((s) => s.paused)).toBe(true);
  });

  it("senaryo satırı sahneyi açar; çekimi olmayan sahne saniyeye gider", async () => {
    api(() => view([fix("claim:s9", { shotId: undefined, sceneId: "s9", atMs: 9000, action: "script", reasons: [{ code: "claim_disputed", source: "research", detail: "" }] })]));
    const { onScene } = await show();
    await click(button(`${tr("preview.row.scene", { n: 0 })} ${tr("checks.claim_disputed")}`));
    expect(props()).toMatchObject({ seconds: 9 });
    await click(button(tr("preview.showScript")));
    expect(onScene).toHaveBeenCalledWith("s9");
  });

  it("şerit oynatıcıyı izler; not yazılırken seçim yerinde kalır", async () => {
    api(() => view());
    await show();
    expect(selected()).toBe(tr("preview.shot", { n: 1 }));
    await reactAct(async () => props().onShot("sh3"));
    expect(selected()).toBe(tr("preview.shot", { n: 3 }));
    fireEvent.focus(noteBox(3));
    await reactAct(async () => props().onShot("sh4"));
    expect(selected()).toBe(tr("preview.shot", { n: 3 }));
    fireEvent.blur(noteBox(3));
    type(noteBox(3), "yüzü görünsün");
    await reactAct(async () => props().onShot("sh4"));
    expect(selected()).toBe(tr("preview.shot", { n: 3 }));
    type(noteBox(3), "");
    await reactAct(async () => props().onShot("sh4"));
    expect(selected()).toBe(tr("preview.shot", { n: 4 }));
  });

  it("Bitti'den gelen bulguda çekime ya da saniyeye gider ve satırını açar", async () => {
    api(() => view([...["sh1", "sh2", "sh3", "sh4"].map((id) => fix(id))]));
    const base = { key: "k", evidence: "", status: "open" as const, detail: "d", kind: "empty" };
    const shown = await show({ issue: { ...base, source: "review", target: "plan", shotId: "sh4" } });
    expect(props()).toMatchObject({ shot: "sh4" });
    expect(row1(4).getAttribute("aria-expanded")).toBe("true");
    await shown.again({ issue: { ...base, source: "audit", target: "main", seconds: 7 } });
    expect(props()).toMatchObject({ seconds: 7 });
    await shown.again({ issue: { ...base, source: "voice", target: "plan", shotId: "s2" } });
    expect(props()).toMatchObject({ shot: "sh3" });
    const seek = props().seek;
    await shown.again({ issue: { ...base, source: "review", target: "plan", shotId: "yok" } });
    expect(props().seek).toBe(seek);
  });

  it("zaman çizelgesi yokken bunu söyler; onay kilitli, çekim yoksa şerit ve not yok", async () => {
    api(() => view());
    await show({ data: makeData(videoState({ shots: undefined, done: {} as EpisodeState["done"] })) });
    expect(screen.getByText(tr("preview.notReady"))).toBeTruthy();
    expect(screen.queryByTestId("player")).toBeNull();
    expect(screen.queryByRole("group", { name: tr("preview.strip") })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect((button(tr("preview.approve")) as HTMLButtonElement).disabled).toBe(true);
  });

  it("onay durumları: verildi, video hazır, otomatik onayda barajı geçemeyen varsa yine sorar", async () => {
    api(() => view());
    const shown = await show({ data: makeData(videoState({ approvals: { preview: "x" } })) });
    expect(screen.getByText(tr("preview.approved"))).toBeTruthy();
    await shown.again({ data: makeData(videoState({ approvals: { preview: "x" }, done: { timeline: "t", render: "r" } as EpisodeState["done"] })) });
    expect(screen.getByText(tr("preview.done"))).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("preview.toDone") }).getAttribute("href")).toBe(`/videos/${ID}/done`);
    await shown.again({ data: makeData(videoState({ draftReview: { at: "t", shots: {}, lessons: [], avg: 0, revisedScenes: [], rubric: 1 } }, { autoApprove: true })) });
    expect(button(tr("preview.approve"))).toBeTruthy();
  });

  it("bekleyen yeniden kurulumlar sahne numarasıyla yazılır; İngilizce", async () => {
    api(() => view([fix("sh2")]));
    await show({ locale: "en", data: makeData(videoState({ replans: { s2: { note: "", shots: [], findings: [], at: "t" } } })) });
    expect(screen.getByText(en("preview.pending", { scenes: "2" }))).toBeTruthy();
    expect(screen.getByRole("heading", { name: en("preview.weak.one") })).toBeTruthy();
    expect(screen.getByRole("button", { name: en("preview.approve") })).toBeTruthy();
  });
});

describe("PreviewStop: not ve yeniden çizim", () => {
  it("animasyonda notla yeniden çizer; reddedilirse not kalır; fiyat kare başına yazar", async () => {
    api(() => view([fix("sh2")]));
    const act = okAct();
    act.mockResolvedValueOnce(false);
    await show({ act });
    expect(noteBox(2).maxLength).toBe(300);
    expect(screen.getByText(tr("preview.costHint", { usd: fmtTr.usd(0.1) }))).toBeTruthy();
    expect(screen.queryByText(tr("preview.neighbours"))).toBeNull();
    type(noteBox(2), " yüzü görünsün ");
    await click(button(tr("preview.redraw")));
    expect(act).toHaveBeenLastCalledWith({ type: "redraw", shotIds: ["sh2"], note: "yüzü görünsün" });
    expect(noteBox(2).value).toBe(" yüzü görünsün ");
    await click(button(tr("preview.redraw")));
    expect(noteBox(2).value).toBe("");
    // Notsuz: bulgunun ayrıntısı nota yazılır; bulgusu olmayan çekim yalnız yeniden çizilir.
    await click(row1(2));
    await click(screen.getAllByRole("button", { name: tr("preview.redraw") })[0]!);
    expect(act).toHaveBeenLastCalledWith({ type: "redraw", shotIds: ["sh2"], note: "sh2 detail" });
    await click(strip().getByRole("button", { name: tr("preview.shot", { n: 1 }) }));
    await click(screen.getAllByRole("button", { name: tr("preview.redraw") }).at(-1)!);
    expect(act).toHaveBeenLastCalledWith({ type: "redraw", shotIds: ["sh1"] });
  });

  it("fiyat tahmini yoksa satır yazılmaz; bilinmeyen fiyat sayıyla yazılmaz", async () => {
    api(() => view());
    const none = makeData(videoState());
    none.estimates.mixed = makeEstimate("mixed", { rows: [] });
    none.estimates.still = makeEstimate("still", { rows: [] });
    const shown = await show({ data: none });
    expect(screen.queryByText(tr("preview.costHint", { usd: "" }).trim(), { exact: false })).toBeNull();
    const unknown = makeData(videoState({}, { motionMode: "mixed" }));
    unknown.estimates.mixed = makeEstimate("mixed", { rows: [row({ stage: "keyframes", quantity: 0, costUsd: 0, priceKnown: false })] });
    await shown.again({ data: unknown });
    expect(screen.getByText(tr("preview.costHint", { usd: tr("limit.unpriced") }))).toBeTruthy();
  });

  it("çizgi videoda sahne yeniden kurulur: not, inceleme bulgusu, denetim ayrıntısı ya da yalnız yeniden çizim", async () => {
    api(() => view([fix("sh1"), fix("sh2")]));
    const state = videoState({ draftReview: { at: "t", shots: { sh2: { score: 3, issues: [{ type: "empty", detail: "boş" }] } }, lessons: [], avg: 3, revisedScenes: [] } }, { motionMode: "vector" });
    const data = makeData(state);
    data.estimates.vector = makeEstimate("vector", { rows: [row({ stage: "shots", quantity: 2, costUsd: 0.4 })] });
    const { act } = await show({ data });
    expect(screen.getByText(tr("preview.neighbours"))).toBeTruthy();
    expect(screen.getByText(tr("preview.costHint", { usd: fmtTr.usd(0.2) }))).toBeTruthy();
    expect(noteBox(1).maxLength).toBe(1500);
    const redraw = () => click(screen.getAllByRole("button", { name: tr("preview.redraw") }).at(-1)!);
    await redraw();
    expect(act).toHaveBeenLastCalledWith({ type: "replan", shotIds: ["sh1"], note: "sh1 detail" });
    type(noteBox(1), "daha yakın");
    await redraw();
    expect(act).toHaveBeenLastCalledWith({ type: "replan", shotIds: ["sh1"], note: "daha yakın" });
    await click(strip().getByRole("button", { name: tr("preview.shotWeak", { n: 2 }) }));
    await redraw();
    expect(act).toHaveBeenLastCalledWith({ type: "replan", shotIds: ["sh2"], note: "" });
    // Bulgusu ve notu olmayan çekimde yeniden kurulacak bir şey yoktur: düğme not yazılana kadar kapalı.
    await click(strip().getByRole("button", { name: tr("preview.shot", { n: 3 }) }));
    const button3 = () => screen.getAllByRole("button", { name: tr("preview.redraw") }).at(-1) as HTMLButtonElement;
    expect(button3().disabled).toBe(true);
    type(noteBox(3), "daha geniş");
    expect(button3().disabled).toBe(false);
  });

  it("zayıfları birden düzeltir: çizgi videoda bulgusu olmayanların ayrıntısı notta", async () => {
    let current = view([fix("sh1"), fix("sh2")]);
    api(() => current);
    const reviewed = { at: "t", shots: { sh2: { score: 3, issues: [{ type: "empty" as const, detail: "boş" }] } }, lessons: [], avg: 3, revisedScenes: [] };
    const data = makeData(videoState({ draftReview: reviewed }, { motionMode: "vector" }), { revision: "r1" });
    const { act, again } = await show({ data });
    await click(button(tr("preview.fixAll", { n: 2 })));
    expect(act).toHaveBeenLastCalledWith({ type: "replan", shotIds: ["sh1", "sh2"], note: "sh1 detail" });
    current = view([fix("sh2")]);
    await again({ data: { ...data, revision: "r2" } });
    await click(button(tr("preview.fixOne")));
    expect(act).toHaveBeenLastCalledWith({ type: "replan", shotIds: ["sh2"], note: "" });
    current = view([fix("sh3", { reasons: [{ code: "black", source: "audit", detail: "" }] })]);
    await again({ data: { ...data, revision: "r3" } });
    expect(noButton(tr("preview.fixOne"))).toBeNull();
  });

  it("liste gelmeden zayıf çekim yok denmez", async () => {
    api(() => { throw new Error("ağ"); });
    await show();
    await reactAct(async () => { (player.props as PlayerProps).onDuration!(30); });
    expect(screen.queryByText(tr("preview.summaryClean", { time: "0:30" }))).toBeNull();
  });

  it("animasyonda toplu düzeltme yeniden çizer; hazır resimli çekim dışarıda kalır", async () => {
    api(() => view([fix("sh1"), fix("sh2"), fix("sh3")]));
    const { act } = await show({ data: makeData(videoState({ archives: { sh1: archived } as never })) });
    await click(button(tr("preview.fixAll", { n: 2 })));
    expect(act).toHaveBeenLastCalledWith({ type: "redraw", shotIds: ["sh2", "sh3"] });
  });

  it("hazır resimli çekimde yeniden çizim yok; eskisine dönülür", async () => {
    api(() => view([fix("sh1")]));
    const state = videoState({ archives: { sh1: archived } as never, shotImages: { sh2: png("benim.png") } as never });
    const { act } = await show({ data: makeData(state) });
    expect(screen.getByText(tr("preview.archiveLabel"))).toBeTruthy();
    expect(screen.getByText(tr("preview.noRedraw"))).toBeTruthy();
    await click(row1(1));
    expect(noButton(tr("preview.redraw"))).toBeNull();
    await click(button(tr("preview.restore")));
    expect(act.mock.calls.slice(-2)).toEqual([[{ type: "remove-archive", shotId: "sh1" }], [{ type: "resume" }]]);
    await click(strip().getByRole("button", { name: tr("preview.shot", { n: 2 }) }));
    expect(screen.getByText(tr("preview.galleryLabel"))).toBeTruthy();
    await click(button(tr("preview.restore")));
    expect(act.mock.calls.slice(-2)).toEqual([[{ type: "remove-image", shotId: "sh2" }], [{ type: "resume" }]]);
  });

  it("footage ve grafik filmde yalnız izlenir ve bulgu kabul edilir; küçük resim taranmış kareden", async () => {
    api(() => view([fix("sh1")]));
    const footage = videoState(
      { keyframes: {}, footageCuts: [{ id: "sh1", source: "f1", fromMs: 0, toMs: 2000 }] as never, footageScan: { f1: { frames: [{ atMs: 1000, key: "fr/1.jpg" }] } } as never },
      { footage: { sources: [] } } as never,
    );
    const shown = await show({ data: makeData(footage) });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(noButton(tr("preview.picture"))).toBeNull();
    expect(noButton(tr("preview.fixOne"))).toBeNull();
    await click(row1(1));
    expect(noButton(tr("preview.redraw"))).toBeNull();
    expect(button(tr("preview.leave"))).toBeTruthy();
    expect(strip().getByRole("button", { name: tr("preview.shotWeak", { n: 1 }) }).querySelector("img")!.getAttribute("src")).toBe("/api/assets/fr/1.jpg");
    await shown.again({ data: makeData(videoState({ keyframes: {}, stills: { sh1: png("still.png") } }, { motion: {} } as never)) });
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(strip().getByRole("button", { name: tr("preview.shotWeak", { n: 1 }) }).querySelector("img")!.getAttribute("src")).toBe("/api/assets/still.png");
    expect(strip().getByRole("button", { name: tr("preview.shot", { n: 2 }) }).querySelector("img")).toBeNull();
  });

  it("ses denetimini eksik ya da eskiyse bir kez kendisi başlatır", async () => {
    api(() => view([], { voiceAudit: "missing" }));
    const act = okAct();
    const data = makeData(videoState(), { revision: "r1" });
    const shown = await show({ data, act, busy: true });
    expect(act).not.toHaveBeenCalled();
    await shown.again({ busy: false });
    await shown.again({ data: { ...data, revision: "r2" } });
    expect(act.mock.calls).toEqual([[{ type: "audit-voice" }]]);
    cleanup();
    api(() => view([], { voiceAudit: "stale" }));
    const none = await show({ data: makeData(videoState({ done: {} as EpisodeState["done"] })) });
    expect(none.act).not.toHaveBeenCalled();
  });
});

describe("PreviewStop: hareketli ve sabit", () => {
  const motion: MotionView = {
    reason: "Yalnız koşu sahneleri hareketli.",
    shots: { sh1: { moving: true }, sh2: { moving: false, usd: 0.35 }, sh3: { moving: false }, sh4: { moving: false, blocked: "noFrame" } },
  };

  it("tutarı basmadan önce yazar, iki yöne çevirir, çizilmemiş kare kilitli", async () => {
    api(() => view([], { motion }));
    const { act } = await show();
    expect(screen.getByText(tr("preview.reason", { reason: motion.reason! }))).toBeTruthy();
    const priced = button(tr("preview.makeMovingCost", { n: 2, usd: fmtTr.usd(0.35) }));
    expect(priced.textContent).toBe(`${tr("preview.still")}+${fmtTr.usd(0.35)}`);
    await click(priced);
    expect(act).toHaveBeenLastCalledWith({ type: "set-shot-motion", shotIds: ["sh2"], moving: true });
    await click(button(tr("preview.makeStill", { n: 1 })));
    expect(act).toHaveBeenLastCalledWith({ type: "set-shot-motion", shotIds: ["sh1"], moving: false });
    expect(button(tr("preview.makeMoving", { n: 3 })).textContent).toBe(tr("preview.still"));
    const blocked = button(tr("preview.makeMoving", { n: 4 })) as HTMLButtonElement;
    expect(blocked.disabled).toBe(true);
    expect(blocked.title).toBe(tr("preview.blocked.noFrame"));
  });

  it("klip onayı beklenirken oynatıcı yerine kareler ve işaretler görünür", async () => {
    api(() => view([], { motion }));
    await show({ data: makeData(videoState({ waitingFor: "cost", costRequest: { clips: { shots: 4, moving: 1 } } as never })) });
    expect(screen.getByText(tr("preview.costWait"))).toBeTruthy();
    expect(screen.queryByTestId("player")).toBeNull();
    expect(button(tr("preview.makeStill", { n: 1 }))).toBeTruthy();
  });
});

describe("PreviewStop: başka görsel kullan", () => {
  const results = {
    query: "q", at: "t",
    items: [{ id: "a1", provider: "nasa", title: "Apollo", creator: "NASA", date: "1969", sourceUrl: "https://example.org/a1" }],
    errors: [{ provider: "aic", message: "x" }],
  };
  const open = async () => click(button(tr("preview.picture")));

  it("arşivde tarifle arar, kaynağı gösterir ve çekimde kullanır", async () => {
    api(() => view(), { "/api/archive?": () => json(results) });
    const act = okAct();
    act.mockResolvedValueOnce(false);
    await show({ act });
    await open();
    const query = screen.getByRole("textbox", { name: tr("preview.picker.query") }) as HTMLInputElement;
    expect(query.value).toBe("sh1 tarifi");
    await reactAct(async () => fireEvent.submit(query.closest("form")!));
    expect(screen.getByText(tr("preview.picker.partial", { names: "aic" }))).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("preview.picker.source") }).getAttribute("href")).toBe("https://example.org/a1");
    const use = () => click(button(tr("preview.picker.useNamed", { name: "Apollo" })));
    await use();
    expect(act).toHaveBeenLastCalledWith({ type: "use-archive", candidateId: "a1", shotId: "sh1" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    await use();
    expect(act.mock.calls.slice(-2)).toEqual([[{ type: "use-archive", candidateId: "a1", shotId: "sh1" }], [{ type: "resume" }]]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("boş sonuç, hata ve yazınca eski sonucun silinmesi", async () => {
    let reply = () => json({ ...results, items: [], errors: [] });
    api(() => view(), { "/api/archive?": () => reply() });
    await show();
    await open();
    const query = () => screen.getByRole("textbox", { name: tr("preview.picker.query") });
    const search = () => reactAct(async () => fireEvent.submit(query().closest("form")!));
    await search();
    expect(screen.getByText(tr("preview.picker.empty"))).toBeTruthy();
    type(query(), "harita");
    expect(screen.queryByText(tr("preview.picker.empty"))).toBeNull();
    reply = () => json({ error: "Arşiv kapalı" }, 502);
    await search();
    expect(screen.getByRole("alert").textContent).toBe("Arşiv kapalı");
    reply = () => json({}, 500);
    await search();
    expect(screen.getByRole("alert").textContent).toBe(tr("common.actionFailed"));
  });

  it("kapatılan pencereye geç gelen arama cevabı işlenmez", async () => {
    const answers: { resolve: (r: Response) => void; reject: (e: Error) => void }[] = [];
    api(() => view(), { "/api/archive?": () => new Promise<Response>((resolve, reject) => { answers.push({ resolve, reject }); }) });
    await show();
    for (let i = 0; i < 2; i++) {
      await open();
      await reactAct(async () => fireEvent.submit(screen.getByRole("textbox", { name: tr("preview.picker.query") }).closest("form")!));
      expect(screen.getByRole("button", { name: tr("preview.picker.searching") })).toBeTruthy();
      await click(button(tr("common.close")));
    }
    await reactAct(async () => { answers[0]!.resolve(json(results)); answers[1]!.reject(new Error("iptal")); });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("kütüphaneden seçilen resmi o çekime koyar", async () => {
    const fetchMock = api(() => view(), { "/api/gallery?": () => json({ items: [{ id: "g1", media: "image", key: "g/1.png", title: "Benim" }], nextOffset: null }) });
    const { act } = await show({ projectId: "p1" });
    await open();
    await click(screen.getByRole("tab", { name: tr("preview.picker.mine") }));
    await click(button(tr("tools.ref.libraryPick", { name: "Benim" })));
    await click(button(tr("preview.picker.use")));
    expect(fetchMock.mock.calls.some(([url]) => url.includes("project=p1"))).toBe(true);
    expect(act.mock.calls.slice(-2)).toEqual([[{ type: "use-image", itemId: "g1", shotId: "sh1" }], [{ type: "resume" }]]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("yüklenen dosyayı galeriye kaydedip çekimde kullanır; hata görünür", async () => {
    let reply = () => json({ error: "Dosya büyük" }, 413);
    const fetchMock = api(() => view(), { "/api/gallery/upload": () => reply() });
    const { act } = await show({ projectId: "p1" });
    await open();
    await click(screen.getByRole("tab", { name: tr("preview.picker.upload") }));
    const input = () => screen.getByLabelText(tr("preview.picker.file")) as HTMLInputElement;
    const file = new File(["x"], "kedi resmi.png", { type: "image/png" });
    const send = () => reactAct(async () => fireEvent.change(input(), { target: { files: [file] } }));
    await reactAct(async () => fireEvent.change(input(), { target: { files: [] } }));
    expect(act).not.toHaveBeenCalled();
    await send();
    expect(screen.getByRole("alert").textContent).toBe("Dosya büyük");
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toBe("/api/gallery/upload?project=p1");
    expect((init!.headers as Record<string, string>)["x-file-name"]).toBe("kedi%20resmi.png");
    reply = () => new Response("bozuk", { status: 500 });
    await send();
    expect(screen.getByRole("alert").textContent).toBe(tr("common.actionFailed"));
    reply = () => json({ item: { id: "g9" } });
    await send();
    expect(act.mock.calls.slice(-2)).toEqual([[{ type: "use-image", itemId: "g9", shotId: "sh1" }], [{ type: "resume" }]]);
  });

  it("projesiz videoda yükleme adresi yalın", async () => {
    const fetchMock = api(() => view(), { "/api/gallery/upload": () => json({ item: { id: "g9" } }) });
    await show();
    await open();
    await click(screen.getByRole("tab", { name: tr("preview.picker.upload") }));
    await reactAct(async () => fireEvent.change(screen.getByLabelText(tr("preview.picker.file")), { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } }));
    expect(fetchMock.mock.calls.at(-1)![0]).toBe("/api/gallery/upload");
    await open();
    await click(button(tr("common.close")));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
