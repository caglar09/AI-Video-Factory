// @vitest-environment happy-dom
import { act as reactAct, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, renderIn, tr } from "./fixtures.tsx";

// Gerçek oynatıcı (Remotion) ve sahne kodu (three, pixi, paper) testte yüklenmez: oynatıcıya verilenler kaydedilir.
const played = vi.hoisted(() => [] as Record<string, unknown>[]);
// Oynatıcının denetimleri (ref): atlama ve oynatma çağrıları kaydedilir, olaylar testten tetiklenir.
const controls = vi.hoisted(() => ({ calls: [] as string[], listeners: new Map<string, (e: { detail: { frame: number } }) => void>() }));
vi.mock("@remotion/player", async () => {
  const { forwardRef, useImperativeHandle } = await import("react");
  return {
    Player: forwardRef((props: Record<string, unknown>, ref) => {
      useImperativeHandle(ref, () => ({
        seekTo: (f: number) => controls.calls.push(`seek:${f}`),
        play: () => controls.calls.push("play"),
        pause: () => controls.calls.push("pause"),
        toggle: () => controls.calls.push("toggle"),
        addEventListener: (name: string, listener: (e: { detail: { frame: number } }) => void) => controls.listeners.set(name, listener),
        removeEventListener: (name: string) => controls.listeners.delete(name),
      }));
      played.push(props);
      return <div data-testid="player" />;
    }),
  };
});
vi.mock("@ys/video", () => ({ Episode: () => null }));

const { LocaleProvider } = await import("../../src/app/locale-provider.tsx");
const { default: TimelinePlayer, STATIC_BASE } = await import("../../src/app/episodes/[id]/timeline-player.tsx");

const TIMELINE = {
  episodeId: "e1",
  fps: 30,
  width: 1920,
  height: 1080,
  durationInFrames: 2400,
  visuals: [{ shotId: "sh1", fromFrame: 0 }, { shotId: "sh2", fromFrame: 150 }],
  audio: [],
  captions: [],
};

const open = async (props: Parameters<typeof TimelinePlayer>[0]) => {
  const view = renderIn(<TimelinePlayer {...props} />);
  await reactAct(async () => {});
  await screen.findByTestId("player");
  return view;
};
const emit = (name: string, frame = 0) => reactAct(async () => controls.listeners.get(name)!({ detail: { frame } }));
const seeks = () => controls.calls.filter((c) => c.startsWith("seek:"));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  played.length = 0;
  controls.calls.length = 0;
  controls.listeners.clear();
  delete (window as { remotion_staticBase?: string }).remotion_staticBase;
});

describe("TimelinePlayer: bölümü render etmeden oynatır", () => {
  it("saklanan taslağı kendi adresinden yükler", async () => {
    const fetchMock = vi.fn(async () => json(TIMELINE));
    vi.stubGlobal("fetch", fetchMock);
    renderIn(<TimelinePlayer id="e1" kept version="once" />);
    expect(await screen.findByTestId("player")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/episodes/e1/timeline?draft=kept", expect.objectContaining({ cache: "no-store" }));
  });

  it("seçilen sürümü salt izleme adresinden yükler", async () => {
    const fetchMock = vi.fn(async () => json(TIMELINE));
    vi.stubGlobal("fetch", fetchMock);
    renderIn(<TimelinePlayer id="e1" savedVersion={3} />);
    expect(await screen.findByTestId("player")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/episodes/e1/timeline?version=3", expect.objectContaining({ cache: "no-store" }));
  });

  it("zaman çizelgesini yükler, statik kökü ayarlar, oynatıcıya boyutları verir ve süreyi bildirir", async () => {
    const fetchMock = vi.fn(async () => json(TIMELINE));
    vi.stubGlobal("fetch", fetchMock);
    const duration = vi.fn();
    renderIn(<TimelinePlayer id="e1" onDuration={duration} />);
    expect(screen.getByText(tr("shots.play.loading"))).toBeTruthy();
    expect(await screen.findByTestId("player")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/episodes/e1/timeline", expect.objectContaining({ cache: "no-store" }));
    expect(window.remotion_staticBase).toBe(STATIC_BASE);
    expect(played.at(-1)).toMatchObject({ inputProps: { timeline: TIMELINE }, durationInFrames: 2400, fps: 30, compositionWidth: 1920, compositionHeight: 1080, clickToPlay: true });
    expect(duration).toHaveBeenCalledWith(80);
    expect(screen.getByText("0:00 / 1:20")).toBeTruthy();
    // Görüntü yüzeyi erişilebilirlik ağacında değildir; denetim çubuğu ağaçta kalır.
    expect(screen.getByTestId("player").closest("[aria-hidden=true]")).toBeTruthy();
    expect(screen.getByRole("slider").closest("[aria-hidden=true]")).toBeNull();
    // Çekim istenmeden açılan oynatıcı başta durur.
    expect(controls.calls).toEqual([]);
  });

  it("kendi denetim çubuğu: oynat ve durdur, sürükleyince atlama, geçen süre", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(TIMELINE)));
    await open({ id: "e1" });
    fireEvent.click(screen.getByRole("button", { name: tr("preview.play") }));
    expect(controls.calls).toEqual(["toggle"]);
    await emit("play");
    expect(screen.getByRole("button", { name: tr("preview.pause") })).toBeTruthy();
    await emit("pause");
    expect(screen.getByRole("button", { name: tr("preview.play") })).toBeTruthy();
    await emit("play");
    await emit("ended");
    expect(screen.getByRole("button", { name: tr("preview.play") })).toBeTruthy();
    fireEvent.change(screen.getByRole("slider", { name: tr("preview.seek") }), { target: { value: "1950" } });
    expect(controls.calls.at(-1)).toBe("seek:1950");
    expect(screen.getByText("1:05 / 1:20")).toBeTruthy();
  });

  it("altına o anki zamanı, anlatımın kelimelerini ve durdurmayı verir", async () => {
    const speech = [{ text: "merhaba", startMs: 0, endMs: 900 }];
    vi.stubGlobal("fetch", vi.fn(async () => json({ ...TIMELINE, speech })));
    const below = vi.fn((_at: { words: unknown; ms: number; pause: () => void }) => <p>altında</p>);
    await open({ id: "e1", children: below });
    await emit("frameupdate", 60);
    expect(screen.getByText("altında")).toBeTruthy();
    // Altyazı gömülmese de (captions boş) kelimeler anlatımdan gelir.
    expect(below.mock.lastCall![0]).toMatchObject({ words: speech, ms: 2000 });
    below.mock.lastCall![0].pause();
    expect(controls.calls.at(-1)).toBe("pause");
  });

  it("oynarken ekrandaki çekimi bir kez bildirir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(TIMELINE)));
    const shown = vi.fn();
    await open({ id: "e1", onShot: shown });
    await emit("frameupdate", 10);
    await emit("frameupdate", 11);
    await emit("frameupdate", 200);
    expect(shown.mock.calls).toEqual([["sh1"], ["sh2"]]);
  });

  it("istenen çekime atlar; aynı çekim yeniden istenebilir, bilinmeyen çekim yok sayılır, play verilince oynar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(TIMELINE)));
    const view = await open({ id: "e1", shot: "sh2", seek: 1 });
    // İki çekim ayrı sahnede: 18 karelik sahne geçişi bitince gelen çekim görünür.
    expect(controls.calls).toEqual(["seek:168", "pause"]);
    const again = (props: Partial<Parameters<typeof TimelinePlayer>[0]>) => view.rerender(<LocaleProvider locale="tr"><TimelinePlayer id="e1" {...props} /></LocaleProvider>);
    again({ shot: "sh2", seek: 2 });
    expect(seeks()).toEqual(["seek:168", "seek:168"]);
    again({ shot: "nope", seek: 3 });
    expect(seeks()).toHaveLength(2);
    again({ shot: "sh1", seek: 4, play: true });
    expect(controls.calls.slice(-2)).toEqual(["seek:0", "play"]);
    // Saniye verilirse çekim yerine o an; videonun dışına taşmaz.
    again({ seconds: 2, seek: 5 });
    expect(seeks().at(-1)).toBe("seek:60");
    again({ seconds: 1000, seek: 6 });
    expect(seeks().at(-1)).toBe("seek:2399");
    again({ seconds: -5, seek: 7 });
    expect(seeks().at(-1)).toBe("seek:0");
    // İlk çekimin geçişi yoktur.
    again({ shot: "sh1", seek: 8 });
    expect(seeks().at(-1)).toBe("seek:0");
  });

  it("kapanınca dinleyicileri bırakır ve durdurur", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(TIMELINE)));
    for (let cycle = 0; cycle < 5; cycle++) {
      const view = await open({ id: "e1" });
      expect(controls.listeners.size).toBe(4);
      view.unmount();
      expect(controls.listeners.size).toBe(0);
      expect(controls.calls.at(-1)).toBe("pause");
    }
  });

  it("yeni zaman çizelgesi gelince açık oynatıcıyı yeniler", async () => {
    let current = TIMELINE;
    const request = vi.fn(async () => json(current));
    vi.stubGlobal("fetch", request);
    const view = await open({ id: "e1", version: "first" });
    current = { ...TIMELINE, durationInFrames: 600 };
    await reactAct(async () => { view.rerender(<LocaleProvider locale="tr"><TimelinePlayer id="e1" version="second" /></LocaleProvider>); });
    expect(request).toHaveBeenCalledTimes(2);
    expect(played.at(-1)!.durationInFrames).toBe(600);
  });

  it("zaman aşımında isteği keser ve hatayı gösterir", async () => {
    vi.useFakeTimers();
    let signal!: AbortSignal;
    vi.stubGlobal("fetch", vi.fn((_url, options) => { signal = options.signal; return new Promise(() => {}); }));
    const view = renderIn(<TimelinePlayer id="e1" />);
    await reactAct(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(signal.aborted).toBe(true);
    expect(screen.getByRole("alert")).toHaveProperty("textContent", tr("shots.play.error"));
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sunucunun hatasını gösterir; hata metni yoksa ya da istek düşerse genel hata", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Zaman çizelgesi yok" }, 404)));
    const first = renderIn(<TimelinePlayer id="e1" />);
    expect((await screen.findByRole("alert")).textContent).toBe("Zaman çizelgesi yok");
    first.unmount();

    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    const second = renderIn(<TimelinePlayer id="e2" />);
    expect((await screen.findByRole("alert")).textContent).toBe(tr("shots.play.error"));
    second.unmount();

    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("ağ yok"); }));
    renderIn(<TimelinePlayer id="e3" />);
    expect((await screen.findByRole("alert")).textContent).toBe(tr("shots.play.error"));
    expect(played).toHaveLength(0);
  });

  it("kaldırılan oynatıcıya geç gelen yanıt (başarılı ya da hatalı) durumu değiştirmez", async () => {
    let answer!: (r: Response) => void;
    let fail!: (e: Error) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((res) => { answer = res; })));
    const ok = renderIn(<TimelinePlayer id="e1" />);
    ok.unmount();
    await reactAct(async () => { answer(json(TIMELINE)); });

    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((_, rej) => { fail = rej; })));
    const bad = renderIn(<TimelinePlayer id="e2" />);
    bad.unmount();
    await reactAct(async () => { fail(new Error("iptal")); });
    expect(played).toHaveLength(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
