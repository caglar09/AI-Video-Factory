// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("../../src/app/episodes/[id]/quality-issue-board", () => ({
  QualityIssueBoard: (p: { onSeek: (output: "short", seconds: number) => void; onInspect: (issue: unknown) => void; onScene: (id: string) => void }) => (
    <div>
      <button type="button" onClick={() => p.onSeek("short", 4)}>board:short</button>
      <button type="button" onClick={() => p.onInspect({ id: "q" })}>board:issue</button>
      <button type="button" onClick={() => p.onScene("s2")}>board:scene</button>
    </div>
  ),
}));

// "Sesi değiştir" bölümü kendi testindedir (voice-change.test.tsx); burada yalnız yeri.
vi.mock("../../src/app/videos/[id]/voice-change", async (original) => ({ ...(await original<Record<string, unknown>>()), VoiceChange: () => <div data-voice-change="" /> }));
vi.mock("../../src/app/videos/[id]/version-panel", () => ({ VersionPanel: (p: { onWatch: (id: string) => void; onWatchVersion: (n: number) => void; onListenVoice: (n: number) => void; onRestored: () => void }) => <div data-version-panel=""><button onClick={() => p.onWatch("r")}>history:video</button><button onClick={() => p.onWatchVersion(2)}>history:version</button><button onClick={() => p.onListenVoice(3)}>history:voice</button><button onClick={p.onRestored}>history:restore</button></div>, OldRenderPlayer: (p: { onClose: () => void }) => <button data-old-render="" onClick={p.onClose}>history:close</button> }));
const dynamicPlayer = vi.hoisted(() => ({ loader: undefined as undefined | (() => Promise<unknown>) }));
vi.mock("next/dynamic", () => ({ default: (loader: () => Promise<unknown>) => { dynamicPlayer.loader = loader; return () => <div data-timeline-player="" />; } }));
vi.mock("../../src/app/episodes/[id]/timeline-player", () => ({ default: "timeline-player" }));

import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { chaptersOf, DoneStop } from "../../src/app/videos/[id]/done-stop.tsx";
import { grabFrame, saveFrame } from "../../src/ui/kit/frame-grab.ts";
import type { EpisodeResponse } from "../../src/lib/types.ts";
import { en, json, makeData, makeState, okAct, renderIn, tr } from "./fixtures.tsx";

const ID = "2026-10-31-kahve-abc123";
const AT = "2026-10-31T12:00:00Z";
const BASE = `/api/episodes/${ID}/video`;
const SRC = `${BASE}?v=${encodeURIComponent(AT)}`;
const render = { path: "/x/v.mp4", at: AT };
const pkg = { title: "Gökyüzü neden mor değil?", thumbnailText: "K", description: "Açıklama\n\n0:00 Giriş\n0:42 Güneş ışığı\n1:02:03 Son söz", tags: ["gökyüzü", "ışık"], at: "t" };
const short = { path: "/x/v.short.mp4", title: "Kısa başlık", scenes: ["s2"], sec: 42, at: "s-at" };
const audit = { status: "complete" as const, at: "now", findingsCount: 0, findings: [], checks: [], reportKey: "r" };
const done = { style: "t", story: "t", script: "t", concept: "t", voice: "t", timeline: "t", render: "t", package: "t" };

/** Gerçek videosu olmayan happy-dom'da süre ve boyut okunsun. */
function loaded(video: HTMLVideoElement, duration = 55) {
  Object.defineProperty(video, "duration", { value: duration, configurable: true });
  fireEvent.loadedMetadata(video);
}
const player = () => document.querySelector("video")!;
const state = (over: Partial<EpisodeResponse["state"]> = {}, input: Partial<EpisodeResponse["state"]["input"]> = {}) =>
  makeState({ done, render: { ...render, audit }, package: pkg, ...over }, input);

let fetchMock: ReturnType<typeof vi.fn<(url: string, init?: RequestInit) => Promise<Response>>>;
beforeEach(() => {
  nav.push.mockClear();
  fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 206, headers: { "content-range": "bytes 0-0/23068672" } }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function show(data: EpisodeResponse, props: Partial<Parameters<typeof DoneStop>[0]> = {}, locale: "tr" | "en" = "tr") {
  const actions = props.act ?? okAct();
  const onInspect = vi.fn();
  const onScene = vi.fn();
  const view = renderIn(<DoneStop data={data} busy={false} onInspect={onInspect} onScene={onScene} {...props} act={actions} />, locale);
  await act(async () => {});
  return { ...view, act: actions as ReturnType<typeof okAct>, onInspect, onScene };
}
const click = async (element: Element) => { await act(async () => { fireEvent.click(element); }); };
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const link = (name: string) => screen.getByRole("link", { name });

it("switches between saved outputs and the current player", async () => {
  expect(await dynamicPlayer.loader!()).toEqual({ default: "timeline-player" });
  await show(makeData(state()));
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
  await click(button("history:video"));
  await click(button("0:42 Güneş ışığı"));
  expect(document.querySelector("[data-old-render]")).toBeNull();
});

describe("DoneStop: altyazıdan okunuş", () => {
  const reads = { lang: "tr", revision: 1, fingerprint: "fp", effective: [], shared: [], overrides: {}, pending: null, lines: {}, outdated: [] };
  beforeEach(() => {
    fetchMock.mockImplementation(async (url) => {
      if (url.endsWith("/pronunciations")) return json(reads);
      if (url.endsWith("/timeline?words")) return json({ words: [{ text: "Kahve", startMs: 0, endMs: 500 }, { text: "sonra", startMs: 6000, endMs: 6500 }] });
      return new Response(null, { status: 206, headers: { "content-range": "bytes 0-0/1024" } });
    });
  });

  it("videonun anındaki kelimeyi gösterir, basınca videoyu durdurur ve sesin yerinde değişmeyeceğini söyler", async () => {
    await show(makeData(state({ short })));
    expect(screen.getByText(tr("video-stops.words.finished"))).toBeTruthy();
    const video = player();
    const pause = vi.spyOn(video, "pause").mockImplementation(() => undefined);
    act(() => { Object.defineProperty(video, "currentTime", { value: 6.2, writable: true, configurable: true }); fireEvent.timeUpdate(video); });
    await click(button(tr("video-stops.words.fix", { word: "sonra" })));
    expect(pause).toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: tr("video-stops.reads.label") })).toBeTruthy();
  });

  it("dikey Short'ta kelimeler yerine ana videoyu seçmesini söyler", async () => {
    await show(makeData(state({ short })));
    await click(within(screen.getByRole("group", { name: tr("done.outputs") })).getByRole("button", { name: tr("done.short") }));
    expect(screen.getByText(tr("video-stops.words.mainOnly"))).toBeTruthy();
    expect(screen.queryByRole("group", { name: tr("video-stops.words.label") })).toBeNull();
  });
});

describe("chaptersOf", () => {
  it("yalnız zamanla başlayan satırları bölüm sayar", () => {
    expect(chaptersOf(pkg.description)).toEqual([{ at: 0, label: "Giriş" }, { at: 42, label: "Güneş ışığı" }, { at: 3723, label: "Son söz" }]);
    expect(chaptersOf("Düz açıklama")).toEqual([]);
  });
});

describe("DoneStop: oynatıcı ve indirmeler", () => {
  it("video yoksa bunu söyler", async () => {
    await show(makeData(makeState()));
    expect(screen.getByText(tr("done.noVideo"))).toBeTruthy();
    expect(player()).toBeNull();
  });

  it("videoyu kapağıyla gösterir; indirmeler doğru adreslere gider, süre ve boy yazar", async () => {
    await show(makeData(state({ render: { ...render, audit, thumbnail: "v.jpg" }, short })));
    expect(player().getAttribute("src")).toBe(SRC);
    expect(player().getAttribute("poster")).toBe(`${SRC}&thumb`);
    expect(fetchMock).toHaveBeenCalledWith(SRC, { headers: { range: "bytes=0-0" } });
    act(() => loaded(player()));
    expect(screen.getByText(/22 MB/)).toBeTruthy();
    expect(link(tr("done.download")).getAttribute("href")).toBe(`${SRC}&download`);
    expect(link(tr("done.thumbnail")).getAttribute("href")).toBe(`${SRC}&thumb&download`);
    expect(link(tr("done.srt")).getAttribute("href")).toBe(`${SRC}&srt`);
    expect(link(tr("done.package")).getAttribute("href")).toBe(`${SRC}&package`);
    // Short indirmesi kendi sürümüyle.
    const downloads = within(document.querySelector('[data-part="yan-panel"]') as HTMLElement);
    expect(downloads.getByRole("link", { name: tr("done.short") }).getAttribute("href")).toBe(`${BASE}?v=s-at&short&download`);
  });

  it("aralık cevabı boy vermezse satır yazılmaz", async () => {
    fetchMock.mockResolvedValue(new Response("x"));
    await show(makeData(state()));
    act(() => loaded(player()));
    expect(screen.queryByText(/MB/)).toBeNull();
  });

  it("altyazı dosyası yoksa indirmeyi kapatır", async () => {
    fetchMock.mockImplementation(async (_url, init) => init?.method === "HEAD" ? new Response(null, { status: 404 }) : new Response(null, { status: 206, headers: { "content-range": "bytes 0-0/1024" } }));
    await show(makeData(state()));
    expect((button(tr("done.srt")) as HTMLButtonElement).disabled).toBe(true);
  });

  it("küçük dosyanın boyunu KB olarak gösterir", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 206, headers: { "content-range": "bytes 0-0/1024" } }));
    await show(makeData(state()));
    act(() => loaded(player()));
    expect(screen.getByText(/1 KB/)).toBeTruthy();
  });

  it("boy okunamazsa satır yazılmaz; küçük resim ve paylaşım metni yoksa düğmeleri kapalı", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    await show(makeData(state({ package: undefined })));
    act(() => loaded(player()));
    expect(screen.queryByText(/MB/)).toBeNull();
    expect(player().getAttribute("poster")).toBeNull();
    expect((button(tr("done.thumbnail")) as HTMLButtonElement).disabled).toBe(true);
    expect((button(tr("done.package")) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(tr("done.noPackage"))).toBeTruthy();
  });

  it("Video ve Dikey Short arasında geçer; Short sürerken Short atlaması orada kalır", async () => {
    await show(makeData(state({ short: { ...short, audit: { ...audit, findingsCount: 1 } } })));
    const toggle = () => within(screen.getByRole("group", { name: tr("done.outputs") }));
    expect(toggle().getByRole("button", { name: tr("done.main") }).getAttribute("aria-pressed")).toBe("true");
    await click(toggle().getByRole("button", { name: tr("done.short") }));
    expect(player().getAttribute("src")).toBe(`${SRC}&vshort=s-at&short`);
    act(() => loaded(player(), 42));
    await click(button(new RegExp(tr("done.check.details"))));
    await click(button("board:short"));
    expect(player().currentTime).toBe(4);
    await click(button("board:issue"));
    await click(button("board:scene"));
  });

  it("Short kaynağını kendi saniyesinde açar", async () => {
    await show(makeData(state({ short })), { initialOutput: "short", initialTime: 12.5 });
    expect(player().getAttribute("src")).toContain("&short");
    act(() => loaded(player(), 42));
    expect(player().currentTime).toBe(12.5);
  });

  it("Short yoksa adresteki Short saniyesi ana videoya uygulanmaz", async () => {
    await show(makeData(state()), { initialOutput: "short", initialTime: 12.5 });
    act(() => loaded(player()));
    expect(player().currentTime).toBe(0);
  });

  it("ekran kapandıktan sonra gelen altyazı cevabı yok sayılır", async () => {
    let answer: (response: Response) => void = () => {};
    fetchMock.mockImplementation((_url, init) => init?.method === "HEAD" ? new Promise<Response>((r) => { answer = r; }) : Promise.resolve(new Response("x")));
    const { unmount } = await show(makeData(state()));
    unmount();
    await act(async () => answer(new Response(null)));
    expect(document.querySelector("video")).toBeNull();
  });

  it("başka çıktıdaki ana atlama önce o videoyu açar", async () => {
    const { onInspect, onScene } = await show(makeData(state({ short })));
    await click(button(new RegExp(tr("done.check.details"))));
    await click(button("board:short"));
    expect(player().getAttribute("src")).toContain("&short");
    act(() => loaded(player(), 42));
    expect(player().currentTime).toBe(4);
    await click(button("board:issue"));
    await click(button("board:scene"));
    expect(onInspect).toHaveBeenCalledWith({ id: "q" });
    expect(onScene).toHaveBeenCalledWith("s2");
  });

  it("yatay videoda Short yoksa 'Short çıkar' ayarı açar ve devam ettirir; dikeyde ve footage'da düğme yok", async () => {
    const { act: actions } = await show(makeData(state()));
    await click(button(tr("done.makeShort")));
    expect(actions.mock.calls).toEqual([[{ type: "set-short", enabled: true }], [{ type: "resume" }]]);
    cleanup();
    const refused = vi.fn(async () => false);
    await show(makeData(state()), { act: refused });
    await click(button(tr("done.makeShort")));
    expect(refused).toHaveBeenCalledTimes(1);
    cleanup();
    await show(makeData(state({}, { width: 1080, height: 1920 })));
    expect(screen.queryByRole("button", { name: tr("done.makeShort") })).toBeNull();
    cleanup();
    await show(makeData(state({}, { footage: { sources: [] } } as never)));
    expect(screen.queryByRole("button", { name: tr("done.makeShort") })).toBeNull();
  });

  it("videodan eski Short'u 'önceki videoya ait' diye söyler; güncel Short'ta not yok", async () => {
    await show(makeData(state({ short: { ...short, at: "2026-10-31T13:00:00Z" } })));
    expect(screen.queryByText(tr("done.shortStale"))).toBeNull();
    cleanup();
    const { act: actions } = await show(makeData(state({ short: { ...short, at: "2026-10-31T11:00:00Z" } })));
    expect(screen.getByText(tr("done.shortStale"))).toBeTruthy();
    expect(actions).not.toHaveBeenCalled();
    await click(button(tr("done.makeShort")));
    expect(actions.mock.calls).toEqual([[{ type: "set-short", enabled: true }], [{ type: "resume" }]]);
  });
});

describe("DoneStop: oynatıcı düğmeleri", () => {
  it("oynatır, duraklatır, çubukla atlar, sesi kapatır ve tam ekran açar", async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValueOnce(new Error("blocked")).mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    await show(makeData(state()));
    act(() => loaded(player()));
    await click(button(tr("done.play")));
    expect(play).toHaveBeenCalledTimes(1);
    await click(player());
    expect(play).toHaveBeenCalledTimes(2);
    fireEvent.play(player());
    await click(button(tr("done.pause")));
    expect(pause).toHaveBeenCalledTimes(1);
    fireEvent.pause(player());
    expect(button(tr("done.play"))).toBeTruthy();
    fireEvent.change(screen.getByRole("slider", { name: tr("done.seek") }), { target: { value: "12" } });
    expect(player().currentTime).toBe(12);
    expect(screen.getByText("0:12 / 0:55")).toBeTruthy();
    await click(button(tr("done.mute")));
    expect(player().muted).toBe(true);
    await click(button(tr("done.unmute")));
    const full = vi.fn();
    Object.defineProperty(player(), "requestFullscreen", { value: full, configurable: true });
    await click(button(tr("done.fullscreen")));
    expect(full).toHaveBeenCalled();
  });
});

describe("DoneStop: yayın metinleri", () => {
  it("kopyalar, iki saniye 'Kopyalandı' yazar; bölüm düğmesi oynatıcıyı o ana götürür", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await show(makeData(state({ short })));
    const card = within(document.querySelector('[data-part="youtube-metinleri"]') as HTMLElement);
    await click(card.getByRole("button", { name: tr("done.copyLabel", { what: tr("done.tags") }) }));
    expect(writeText).toHaveBeenCalledWith("gökyüzü, ışık");
    expect(card.getByRole("status").textContent).toBe(tr("done.copied"));
    expect(card.getByRole("button", { name: tr("done.copyLabel", { what: tr("done.tags") }) }).textContent).toBe(tr("done.copied"));
    await act(async () => vi.advanceTimersByTime(2000));
    expect(card.queryByText(tr("done.copied"))).toBeNull();
    expect(card.getByRole("status").textContent).toBe("");
    expect(card.getByText("Kısa başlık")).toBeTruthy();
    writeText.mockRejectedValueOnce(new Error("denied"));
    await click(card.getByRole("button", { name: tr("done.copyLabel", { what: tr("done.title") }) }));
    expect(card.getByRole("status").textContent).toBe(tr("done.copyFailed"));
    await click(card.getByRole("button", { name: /0:42 Güneş ışığı/ }));
    expect(player().currentTime).toBe(42);
  });

  it("bölümsüz açıklamada bölüm başlığı yok", async () => {
    await show(makeData(state({ package: { ...pkg, description: "Düz" } })), {}, "en");
    expect(screen.queryByText(en("done.chapters"))).toBeNull();
  });
});

describe("DoneStop: son kontrol", () => {
  const style = {
    styleReference: { key: "reference.jpg", profile: { version: 1 as const, sha256: "a".repeat(64), width: 1, height: 1, sampledPixels: 1, palette: [{ color: "#ffffff", share: 1 }], tone: { p10: 1, median: 1, p90: 1, darkShare: 0, lightShare: 1 }, contrastSpan: 0, edgeDensity: 0 } },
    styleSampling: { eligible: 1, excludedArchive: 0, samples: [{ shotId: "s1", seconds: 2 }] },
  };

  it("zaman çizelgesi ve render aralıkları yoksa otomatik denetim istemez", async () => {
    const actions = okAct();
    await show(makeData(state({ render })), { act: actions });
    expect(actions).not.toHaveBeenCalled();
  });

  it("eski render zaman çizelgesi varsa denetim ister", async () => {
    const actions = okAct();
    await show({ ...makeData(state({ render })), hasAuditTimeline: true }, { act: actions });
    expect(actions).toHaveBeenCalledExactlyOnceWith({ type: "audit-render" });
  });

  it("kaydı olmayan videoda denetimi bir kez kendisi başlatır; işin durumunu yazar", async () => {
    const actions = okAct();
    const data = makeData(state({ render: { ...render, auditRanges: [{ id: "s1", startSec: 0, endSec: 1 }] } }));
    await show(data, { act: actions });
    expect(actions).toHaveBeenCalledExactlyOnceWith({ type: "audit-render" });
    expect(screen.getByText(tr("done.check.none"))).toBeTruthy();
    cleanup();
    const busy = okAct();
    await show(data, { act: busy, busy: true });
    expect(busy).not.toHaveBeenCalled();
    expect(screen.getByText(tr("done.check.queued"))).toBeTruthy();
  });

  it("aynı render için ikinci kez istemez", async () => {
    const actions = okAct();
    const data = makeData(state({ render: { ...render, auditRanges: [{ id: "s1", startSec: 0, endSec: 1 }] } }));
    const view = await show(data, { act: actions });
    view.rerender(<LocaleProvider locale="tr"><DoneStop data={data} busy act={actions} onInspect={vi.fn()} onScene={vi.fn()} /></LocaleProvider>);
    view.rerender(<LocaleProvider locale="tr"><DoneStop data={data} busy={false} act={actions} onInspect={vi.fn()} onScene={vi.fn()} /></LocaleProvider>);
    expect(actions).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ ...audit, status: "running" as const }, true, "done.check.running"],
    [{ ...audit, status: "running" as const }, false, "done.check.stopped"],
    [audit, false, "done.check.clean"],
    [{ ...audit, status: "failed" as const }, false, "done.check.stopped"],
  ] as const)("denetim durumunu tek cümleyle yazar", async (value, busy, key) => {
    await show(makeData(state({ render: { ...render, audit: value as never } })), { busy });
    expect(screen.getByText(tr(key))).toBeTruthy();
  });

  it("bulguları düğme olarak verir (en çok üç) ve ayrıntıda iki denetimi açar", async () => {
    const findings = [3, 10, 20, 30].map((startSec) => ({ id: `f${startSec}`, kind: "freeze" as const, startSec, endSec: startSec + 1, detail: "x" }));
    await show(makeData(state({ render: { ...render, audit: { ...audit, findingsCount: 4, findings } }, short: { ...short, audit: { ...audit, findingsCount: 1, findings: [findings[1]!] } } })));
    const line = within(document.querySelector('[data-part="son-kontrol"]') as HTMLElement);
    expect(line.getByText(tr("done.check.findings", { n: 4 }))).toBeTruthy();
    expect(line.queryByRole("button", { name: new RegExp("0:30") })).toBeNull();
    await click(line.getByRole("button", { name: `0:03 ${tr("audit.finding.freeze")}` }));
    expect(player().currentTime).toBe(3);
    const details = line.getByRole("button", { name: new RegExp(tr("done.check.details")) });
    expect(details.getAttribute("aria-expanded")).toBe("false");
    await click(details);
    expect(details.getAttribute("aria-expanded")).toBe("true");
    const shortPanel = within(screen.getByRole("region", { name: tr("audit.shortTitle") }));
    await click(shortPanel.getByRole("button", { name: /0:10–0:11/ }));
    expect(player().getAttribute("src")).toContain("&short");
    const mainPanel = within(screen.getByRole("region", { name: tr("audit.title") }));
    await click(mainPanel.getByRole("button", { name: /0:20–0:21/ }));
    expect(player().getAttribute("src")).toBe(SRC);
  });

  it("ayrıntıdan iki çıktının denetimi ayrı ayrı yeniden istenir", async () => {
    const { act: actions } = await show(makeData(state({ short: { ...short, audit } })));
    await click(button(new RegExp(tr("done.check.details"))));
    for (const title of ["audit.title", "audit.shortTitle"] as const) await click(within(screen.getByRole("region", { name: tr(title) })).getByRole("button", { name: tr("audit.rerun") }));
    expect(actions.mock.calls.map(([action]) => action)).toEqual([{ type: "audit-render" }, { type: "audit-render", target: "short" }]);
  });

  it("örnek resmi olan videoda karşılaştırmayı yan yana açar ve karşılaştırma yoksa ister", async () => {
    const { act: actions } = await show(makeData(state({ render: { ...render, audit, ...style } })));
    expect(screen.getByText(tr("done.compare.question"))).toBeTruthy();
    await click(button(tr("done.compare.open")));
    expect(actions).toHaveBeenCalledWith({ type: "compare-style" });
    expect(screen.getByAltText(tr("done.compare.reference")).getAttribute("src")).toBe("/api/assets/reference.jpg");
    const frame = button(new RegExp(tr("done.compare.frame", { time: "0:02" })));
    expect(frame.querySelector("video")!.getAttribute("src")).toBe(`${SRC}#t=2.00`);
    await click(frame);
    expect(player().currentTime).toBe(2);
    await click(button(tr("done.compare.close")));
    expect(screen.queryByAltText(tr("done.compare.reference"))).toBeNull();
  });

  it("yapılmış karşılaştırmada fark bulunan kareler gösterilir, yeniden istenmez", async () => {
    const styleComparison = { at: "t", status: "complete" as const, eligible: 1, excludedArchive: 0, compared: 1, findings: [{ shotId: "s9", seconds: 7, flags: ["palette" as const] }] };
    const { act: actions } = await show(makeData(state({ render: { ...render, audit, ...style, styleComparison } })));
    await click(button(tr("done.compare.open")));
    expect(actions).not.toHaveBeenCalled();
    expect(button(new RegExp(tr("done.compare.frame", { time: "0:07" })))).toBeTruthy();
    // Ayrıntıdaki karşılaştırma kartı da aynı oynatıcıyı atlatır.
    await click(button(new RegExp(tr("done.check.details"))));
    await click(button("s9 · 7.0s"));
    expect(player().currentTime).toBe(7);
  });

  it("örnek karesi yoksa yalnız resmi gösterir; meşgulken istemez", async () => {
    const { act: actions } = await show(makeData(state({ render: { ...render, audit, ...style, styleSampling: { eligible: 0, excludedArchive: 0 } as never } })), { busy: true });
    await click(button(tr("done.compare.open")));
    expect(actions).not.toHaveBeenCalled();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThan(0);
  });
});

describe("DoneStop: küçük değişiklik", () => {
  const toggle = (key: "captions" | "music" | "sfx" | "world") => screen.getByRole("switch", { name: tr(`done.${key}`) });

  it("üç anahtarı toplar ve bir kez yeniden çıkarır", async () => {
    const stats = { timeline: { startedAt: AT, durationMs: 30_000 }, render: { startedAt: AT, durationMs: 180_000 }, short: { startedAt: AT, durationMs: 30_000 } };
    const { act: actions } = await show(makeData(state({ stats }, { motionMode: "vector" })));
    expect(screen.queryByRole("button", { name: tr("done.apply") })).toBeNull();
    await click(toggle("captions"));
    await click(toggle("music"));
    await click(toggle("sfx"));
    expect(screen.getByText(tr("done.changesHint"))).toBeTruthy();
    expect(actions).not.toHaveBeenCalled();
    await click(button(tr("done.applyTime", { n: 4 })));
    expect(actions.mock.calls.map(([action]) => action)).toEqual([
      { type: "set-captions", enabled: false },
      { type: "set-music", enabled: false },
      { type: "set-sfx", enabled: false },
      { type: "resume" },
    ]);
  });

  it("yazı tipi değişikliği de toplanır: önce yazı tipi gider, sonra anahtarlar ve tek devam", async () => {
    fetchMock.mockImplementation(async (url: string) => url === "/api/fonts" ? Response.json({ fonts: [] }) : new Response(null, { status: 206 }));
    const face = { id: "lora", family: "Lora", version: "5.0.0", weight: 700, generic: "serif" as const, em: 0.5, files: { latin: "a", "latin-ext": "b" } };
    const fonts = { heading: face, reason: { heading: "Konuya uyuyor.", body: "Varsayılan." }, captionLook: "plain" as const };
    const refused = vi.fn(async () => false);
    const { act: actions } = await show(makeData(state({ fonts })));
    const row = () => document.querySelector("[data-part=yazi-satiri]")!.textContent;
    expect(row()).toContain("Başlık: Lora");
    expect(row()).toContain("Neden: Konuya uyuyor.");
    const pickBold = async () => {
      await click(button(tr("fonts.change.label")));
      await click(screen.getByRole("radio", { name: tr("fonts.look.bold") }));
      await click(button(tr("fonts.use")));
    };
    await pickBold();
    expect(row()).toContain(tr("fonts.boldHint"));
    await click(screen.getByRole("switch", { name: tr("done.captions") }));
    await click(button(tr("done.apply")));
    expect(actions.mock.calls.map(([action]) => action)).toEqual([
      { type: "set-fonts", fontChoice: { heading: "lora", captionLook: "bold" } },
      { type: "set-captions", enabled: false },
      { type: "resume" },
    ]);
    cleanup();
    // İnmeyen yazı tipinde hiçbir ayar gönderilmez.
    await show(makeData(state({ fonts })), { act: refused });
    await pickBold();
    await click(button(tr("done.apply")));
    expect(refused).toHaveBeenCalledExactlyOnceWith({ type: "set-fonts", fontChoice: { heading: "lora", captionLook: "bold" } });
  });

  it("3D sahne açıklamasını yazar; eski değerine dönen anahtar değişiklik sayılmaz", async () => {
    await show(makeData(state({}, { motionMode: "vector", world: true })));
    expect(toggle("world").getAttribute("aria-checked")).toBe("true");
    await click(toggle("world"));
    expect(screen.getByText(tr("done.worldHint"))).toBeTruthy();
    expect(button(tr("done.apply"))).toBeTruthy();
    await click(toggle("world"));
    expect(screen.queryByRole("button", { name: tr("done.apply") })).toBeNull();
  });

  it("çizgi olmayan videoda yalnız altyazı ve müzik; reddedilen ayarda durur", async () => {
    const refused = vi.fn(async () => false);
    await show(makeData(state({}, { captions: false, music: false })), { act: refused });
    expect(screen.queryByRole("switch", { name: tr("done.sfx") })).toBeNull();
    expect(toggle("captions").getAttribute("aria-checked")).toBe("false");
    await click(toggle("captions"));
    await click(button(tr("done.apply")));
    expect(refused).toHaveBeenCalledExactlyOnceWith({ type: "set-captions", enabled: true });
    expect(button(tr("done.apply"))).toBeTruthy();
  });

  it("hareketli çıkmayan çekimleri sayar ve yeniden dener", async () => {
    const data = makeData(state(), { stillClips: ["s1-sh1", "s2-sh1"] });
    data.estimates.still.rows.push({ ...data.estimates.still.rows[0]!, stage: "clips", providerId: "video:fake" });
    const { act: actions } = await show(data);
    expect(screen.getByText(tr("done.stillClips", { n: 2 }))).toBeTruthy();
    await click(button(tr("done.retryClips")));
    expect(actions).toHaveBeenCalledWith({ type: "set-shot-motion", shotIds: ["s1-sh1", "s2-sh1"], moving: true });
  });

  it("klip servisi yoksa yeniden denemeyi kapatır", async () => {
    const { act: actions } = await show(makeData(state(), { stillClips: ["s1-sh1"] }));
    expect((button(tr("done.retryClips")) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(tr("done.retryNoService"))).toBeTruthy();
    expect(actions).not.toHaveBeenCalled();
  });

  it("sürüm panelini gösterir", async () => {
    await show(makeData(state({ done: { ...done, concept: "t" } } as never)));
    expect(document.querySelector("[data-version-panel]")).toBeTruthy();
  });
});

describe("DoneStop: sırada ne var", () => {
  it("aynı karakterle yeni video; serideyse yeni bölüm bağlantısı", async () => {
    await show(makeData(state({}, { series: "Gök" })), { projectId: "p1" });
    expect(link(tr("done.again")).getAttribute("href")).toBe(`/?tool=video&from=${ID}&project=p1`);
    expect(link(`${tr("done.series", { series: "Gök" })} →`).getAttribute("href")).toContain("series=G%C3%B6k");
  });

  it("serisi yoksa önce ad ister, kaydeder ve panele götürür", async () => {
    const actions = vi.fn(async (_action: Record<string, unknown>) => false);
    await show(makeData(state()), { act: actions });
    await click(button(tr("done.makeSeries")));
    const form = screen.getByRole("textbox", { name: tr("done.seriesName") });
    fireEvent.submit(form.closest("form")!);
    expect(actions).not.toHaveBeenCalled();
    fireEvent.change(form, { target: { value: " Gök " } });
    await click(button(tr("done.seriesGo")));
    expect(actions).toHaveBeenCalledWith({ type: "set-series", series: "Gök" });
    expect(nav.push).not.toHaveBeenCalled();
    actions.mockResolvedValue(true);
    await click(button(tr("done.seriesGo")));
    expect(nav.push).toHaveBeenCalledWith(expect.stringContaining(`from=${ID}`));
  });

  it("film videosunda seri satırı yok", async () => {
    await show(makeData(state({}, { motion: { colors: [], images: [], narration: false } } as never)));
    expect(screen.queryByRole("button", { name: tr("done.makeSeries") })).toBeNull();
  });
});

describe("DoneStop: videodan kare", () => {
  const item = { id: "kare-1" };

  function canvas(blob: Blob | null = new Blob(["png"], { type: "image/png" })) {
    const draw = vi.fn();
    const getImageData = () => ({ data: [0, 0, 0, 255] });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: draw, getImageData } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(blob));
    return draw;
  }
  const sized = () => {
    Object.defineProperty(player(), "videoWidth", { value: 1920, configurable: true });
    Object.defineProperty(player(), "videoHeight", { value: 1080, configurable: true });
  };

  it("kareyi kütüphaneye videosu ve saniyesiyle kaydeder", async () => {
    const draw = canvas();
    await show(makeData(state({ story: { title: "Mor: gök/yüzü" } as never })), { projectId: "p1" });
    await click(button(tr("done.grab")));
    sized();
    player().currentTime = 12.5;
    fireEvent.timeUpdate(player());
    expect(screen.getByText(tr("done.grabAt", { time: "0:12" }))).toBeTruthy();
    fetchMock.mockResolvedValueOnce(json({ item }));
    await click(button(tr("done.grabNow")));
    expect(draw).toHaveBeenCalledWith(player(), 0, 0, 1920, 1080);
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toBe(`/api/gallery/upload?episode=${ID}&at=12.50&project=p1`);
    expect(decodeURIComponent((init!.headers as Record<string, string>)["x-file-name"]!)).toBe("Mor  gök yüzü 0.12 karesi.png");
    expect(screen.getByText(tr("done.grabSaved"))).toBeTruthy();
    expect(link(tr("done.grabOpen")).getAttribute("href")).toBe("/library/kare-1");
    await click(button(tr("done.grabCancel")));
    expect(screen.queryByText(tr("done.grabSaved"))).toBeNull();
  });

  it("kare alınamazsa ya da yükleme reddedilirse söyler", async () => {
    await show(makeData(state()));
    await click(button(tr("done.grab")));
    await click(button(tr("done.grabNow")));
    expect(screen.getByRole("alert").textContent).toBe(tr("done.grabFailed"));
    canvas();
    sized();
    fetchMock.mockResolvedValueOnce(json({ error: "büyük" }, 413));
    await click(button(tr("done.grabNow")));
    expect(screen.getByRole("alert").textContent).toBe("büyük");
  });

  it("henüz çözülmemiş kareyi aynı saniyeye atlayıp çözdürür; yine boşsa kaydetmez", async () => {
    let alpha = 0;
    const draw = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: draw, getImageData: () => ({ data: [0, 0, 0, alpha] }) } as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(new Blob(["png"])));
    const video = document.createElement("video");
    Object.defineProperty(video, "videoWidth", { value: 4 });
    Object.defineProperty(video, "videoHeight", { value: 4 });
    const seek = vi.fn(() => { alpha = 255; queueMicrotask(() => video.dispatchEvent(new Event("seeked"))); });
    Object.defineProperty(video, "currentTime", { get: () => 0, set: seek });
    await expect(grabFrame(video)).resolves.toMatchObject({ atSec: 0 });
    expect(seek).toHaveBeenCalledWith(0);
    expect(draw).toHaveBeenCalledTimes(2);
    // Atlama hiç bitmezse süre dolar ve boş resim yerine hata döner.
    vi.useFakeTimers();
    alpha = 0;
    seek.mockImplementation(() => {});
    const failed = expect(grabFrame(video)).rejects.toThrow("frame unavailable");
    await vi.advanceTimersByTimeAsync(3000);
    await failed;
    vi.useRealTimers();
  });

  it("Short karesini Short çıktısıyla kaydeder", async () => {
    canvas();
    await show(makeData(state({ short })), { initialOutput: "short" });
    await click(button(tr("done.grab")));
    sized();
    fetchMock.mockResolvedValueOnce(json({ item }));
    await click(button(tr("done.grabNow")));
    expect(fetchMock.mock.calls.at(-1)![0]).toBe(`/api/gallery/upload?episode=${ID}&at=0.00&output=short`);
  });

  it("boş kare ve cevapsız sunucu hata verir", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const flat = document.createElement("video");
    Object.defineProperty(flat, "videoWidth", { value: 4 });
    await expect(grabFrame(flat)).rejects.toThrow("frame unavailable");
    // Henüz çözülmemiş video: boyut sıfır.
    const empty = document.createElement("video");
    Object.defineProperty(empty, "videoWidth", { value: 0 });
    Object.defineProperty(empty, "videoHeight", { value: 0 });
    await expect(grabFrame(empty)).rejects.toThrow("frame unavailable");
    const video = document.createElement("video");
    Object.defineProperty(video, "videoWidth", { value: 4 });
    Object.defineProperty(video, "videoHeight", { value: 4 });
    canvas(null);
    await expect(grabFrame(video)).rejects.toThrow("frame unavailable");
    fetchMock.mockResolvedValueOnce(new Response("x", { status: 502 }));
    await expect(saveFrame({ blob: new Blob(), atSec: 1 }, { episodeId: ID, name: "a" })).rejects.toThrow("HTTP 502");
    expect(fetchMock.mock.calls.at(-1)![0]).toBe(`/api/gallery/upload?episode=${ID}&at=1.00`);
  });
});
