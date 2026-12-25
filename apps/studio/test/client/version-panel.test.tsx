// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OldRenderPlayer, VersionPanel } from "../../src/app/videos/[id]/version-panel.tsx";
import { fmtTr, json, makeData, makeState, okAct, renderIn, tr } from "./fixtures.tsx";

const props = () => ({ data: makeData(makeState()), busy: false, act: okAct(), onWatch: vi.fn(), onWatchVersion: vi.fn(), onListenVoice: vi.fn(), onRestored: vi.fn() });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("video history", () => {
  it("lists videos and Shorts, watches or downloads the selected render, and supports keyboard tabs", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ versions: [], voices: [], renders: [{ id: "main", kind: "main", at: "2026-12-25T08:00:00Z", version: 2, sec: 30 }, { id: "short", kind: "short", at: "today" }] })));
    const onWatch = vi.fn();
    renderIn(<VersionPanel {...props()} onWatch={onWatch} />);
    await act(async () => {});
    const voices = screen.getByRole("tab", { name: tr("video-stops.history.voices") });
    fireEvent.keyDown(voices, { key: "End" });
    expect(screen.getByRole("tab", { name: tr("video-stops.history.videos") }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(tr("video-stops.history.short"))).toBeTruthy();
    expect(screen.getByText(new RegExp(fmtTr.date("2026-12-25T08:00:00Z")))).toBeTruthy();
    expect(screen.getByText(/30 sn/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: tr("video-stops.history.watch") })[0]!);
    expect(onWatch).toHaveBeenCalledWith("main");
    expect(screen.getAllByRole("link", { name: tr("video-stops.history.download") })[1]!.getAttribute("href")).toContain("/renders/short?download");
    expect(screen.getAllByRole("link", { name: tr("video-stops.history.download") })[1]!.hasAttribute("download")).toBe(true);
  });

  it("reports a missing file and returns to the current player", () => {
    const close = vi.fn();
    renderIn(<OldRenderPlayer episodeId="ep" renderId="r" onClose={close} />);
    fireEvent.error(screen.getByLabelText(tr("video-stops.history.watching")));
    expect(screen.getByRole("alert").textContent).toBe(tr("video-stops.history.fileGone"));
    fireEvent.click(screen.getByRole("button", { name: tr("video-stops.history.current") }));
    expect(close).toHaveBeenCalledOnce();
  });

  it("offers retry when history cannot be loaded", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json({}, 500)).mockResolvedValueOnce(json({ versions: [], voices: [], renders: [] }));
    vi.stubGlobal("fetch", fetcher);
    renderIn(<VersionPanel {...props()} />);
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain(tr("video-stops.history.failed"));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("common.retry") })); });
    fireEvent.click(screen.getByRole("tab", { name: tr("video-stops.history.videos") }));
    expect(screen.getByText(tr("video-stops.history.noVideos"))).toBeTruthy();
  });

  it("views versions without changing them, confirms restore and enforces three pins", async () => {
    const versions = [1, 2, 3, 4].map((n) => ({ n, at: "today", pinned: n < 4, current: n === 1, rendered: n === 2 }));
    vi.stubGlobal("fetch", vi.fn(async () => json({ versions, voices: [], renders: [] })));
    const p = props();
    renderIn(<VersionPanel {...p} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("tab", { name: tr("video-stops.history.versions") }));
    fireEvent.click(screen.getAllByRole("button", { name: tr("video-stops.history.look") })[0]!);
    expect(p.onWatchVersion).toHaveBeenCalledWith(2);
    expect(p.act).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: tr("video-stops.history.pinLabel", { n: 4 }) }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("video-stops.history.unpinLabel", { n: 2 }) })); });
    expect(p.act).toHaveBeenCalledWith({ type: "unpin-version", version: 2 });
    fireEvent.click(screen.getAllByRole("button", { name: tr("video-stops.history.restore") })[0]!);
    expect(screen.getByRole("dialog", { name: tr("video-stops.history.restoreTitle", { n: 2 }) }).textContent).toContain(tr("video-stops.history.restoreDetails"));
    await act(async () => { fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: tr("video-stops.history.restore") })); });
    expect(p.act).toHaveBeenCalledWith({ type: "restore-version", version: 2 });
    expect(p.onRestored).toHaveBeenCalledOnce();
  });

  it("listens and switches ready voices, explains stale voices and reuses the voice form", async () => {
    const voices = [
      { version: 1, at: "a", voiceId: "current", current: true },
      { version: 2, at: "b", providerId: "tts:fake", voiceId: "new", current: false },
      ...(["text", "pronunciation", "plan"] as const).map((stale, i) => ({ version: i + 3, at: "c", voiceId: stale, current: false, stale })),
    ];
    vi.stubGlobal("fetch", vi.fn(async () => json({ versions: [], voices, renders: [] })));
    const p = props();
    renderIn(<VersionPanel {...p} />);
    await act(async () => {});
    expect(screen.getByText(tr("video-stops.history.voiceCurrent"))).toBeTruthy();
    for (const reason of ["text", "pronunciation", "plan"] as const) expect(screen.getByText(tr(`video-stops.history.stale.${reason}`))).toBeTruthy();
    expect(screen.getAllByRole("button", { name: tr("video-stops.history.useVoice") }).filter((b) => (b as HTMLButtonElement).disabled)).toHaveLength(3);
    fireEvent.click(screen.getAllByRole("button", { name: tr("video-stops.history.listen") })[1]!);
    expect(p.onListenVoice).toHaveBeenCalledWith(2);
    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: tr("video-stops.history.useVoice") })[0]!); });
    expect(p.act).toHaveBeenCalledWith({ type: "use-voice", version: 2 });
    expect(p.onRestored).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: tr("video-stops.voice.title") })).toBeTruthy();
  });

  it("supports all tab keys and empty versions", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ versions: [], voices: [{ version: 1, at: "a", current: true }, { version: 2, at: "b", current: false, providerId: "service" }], renders: [] })));
    renderIn(<VersionPanel {...props()} />);
    await act(async () => {});
    expect(screen.getByText(tr("video-stops.history.automatic"))).toBeTruthy();
    expect(screen.getByText("service")).toBeTruthy();
    const current = () => screen.getByRole("tab", { selected: true });
    fireEvent.keyDown(current(), { key: "ArrowRight" });
    expect(screen.getByText(tr("video-stops.history.noVersions"))).toBeTruthy();
    fireEvent.keyDown(current(), { key: "ArrowLeft" });
    fireEvent.keyDown(current(), { key: "Home" });
    fireEvent.keyDown(current(), { key: "Enter" });
    expect(current().textContent).toBe(tr("video-stops.history.voices"));
  });

  it("can cancel a restore, pin a version and keep the dialog when an action fails", async () => {
    const versions = [{ n: 2, at: "a", pinned: false, current: false, rendered: false }];
    vi.stubGlobal("fetch", vi.fn(async () => json({ versions, voices: [], renders: [] })));
    const p = props();
    p.act.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    renderIn(<VersionPanel {...p} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("tab", { name: tr("video-stops.history.versions") }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("video-stops.history.pinLabel", { n: 2 }) })); });
    expect(p.act).toHaveBeenCalledWith({ type: "pin-version", version: 2 });
    fireEvent.click(screen.getByRole("button", { name: tr("video-stops.history.restore") }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: tr("common.cancel") }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tr("video-stops.history.restore") }));
    await act(async () => { fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: tr("video-stops.history.restore") })); });
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: tr("common.close") }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ignores a history request after it is cancelled", async () => {
    let finish!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { finish = resolve; })));
    const view = renderIn(<VersionPanel {...props()} />);
    view.unmount();
    await act(async () => { finish(json({ versions: [], voices: [], renders: [] })); });
    let fail!: (error: Error) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((_resolve, reject) => { fail = reject; })));
    const second = renderIn(<VersionPanel {...props()} />);
    second.unmount();
    await act(async () => { fail(new Error("aborted")); });
  });
});
