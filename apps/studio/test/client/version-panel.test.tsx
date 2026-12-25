// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OldRenderPlayer, VersionPanel } from "../../src/app/videos/[id]/version-panel.tsx";
import { json, makeData, makeState, okAct, renderIn, tr } from "./fixtures.tsx";

const props = () => ({ data: makeData(makeState()), busy: false, act: okAct(), onWatch: vi.fn(), onWatchVersion: vi.fn(), onListenVoice: vi.fn(), onRestored: vi.fn() });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("video history", () => {
  it("lists videos and Shorts, watches or downloads the selected render, and supports keyboard tabs", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ versions: [], voices: [], renders: [{ id: "main", kind: "main", at: "today", version: 2 }, { id: "short", kind: "short", at: "today" }] })));
    const onWatch = vi.fn();
    renderIn(<VersionPanel {...props()} onWatch={onWatch} />);
    await act(async () => {});
    const voices = screen.getByRole("tab", { name: tr("history.voices") });
    fireEvent.keyDown(voices, { key: "End" });
    expect(screen.getByRole("tab", { name: tr("history.videos") }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(tr("history.short"))).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: tr("history.watch") })[0]!);
    expect(onWatch).toHaveBeenCalledWith("main");
    expect(screen.getAllByRole("link", { name: tr("history.download") })[1]!.getAttribute("href")).toContain("/renders/short?download");
  });

  it("reports a missing file and returns to the current player", () => {
    const close = vi.fn();
    renderIn(<OldRenderPlayer episodeId="ep" renderId="r" onClose={close} />);
    fireEvent.error(screen.getByLabelText(tr("history.watching")));
    expect(screen.getByRole("alert").textContent).toBe(tr("history.fileGone"));
    fireEvent.click(screen.getByRole("button", { name: tr("history.current") }));
    expect(close).toHaveBeenCalledOnce();
  });

  it("offers retry when history cannot be loaded", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json({}, 500)).mockResolvedValueOnce(json({ versions: [], voices: [], renders: [] }));
    vi.stubGlobal("fetch", fetcher);
    renderIn(<VersionPanel {...props()} />);
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain(tr("history.failed"));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("common.retry") })); });
    fireEvent.click(screen.getByRole("tab", { name: tr("history.videos") }));
    expect(screen.getByText(tr("history.noVideos"))).toBeTruthy();
  });

  it("views versions without changing them, confirms restore and enforces three pins", async () => {
    const versions = [1, 2, 3, 4].map((n) => ({ n, at: "today", pinned: n < 4, current: n === 1, rendered: n === 2 }));
    vi.stubGlobal("fetch", vi.fn(async () => json({ versions, voices: [], renders: [] })));
    const p = props();
    renderIn(<VersionPanel {...p} />);
    await act(async () => {});
    fireEvent.click(screen.getByRole("tab", { name: tr("history.versions") }));
    fireEvent.click(screen.getAllByRole("button", { name: tr("history.look") })[0]!);
    expect(p.onWatchVersion).toHaveBeenCalledWith(2);
    expect(p.act).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: tr("history.pinLabel", { n: 4 }) }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("history.unpinLabel", { n: 2 }) })); });
    expect(p.act).toHaveBeenCalledWith({ type: "unpin-version", version: 2 });
    fireEvent.click(screen.getAllByRole("button", { name: tr("history.restore") })[0]!);
    expect(screen.getByRole("dialog", { name: tr("history.restoreTitle", { n: 2 }) }).textContent).toContain(tr("history.restoreDetails"));
    await act(async () => { fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: tr("history.restore") })); });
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
    expect(screen.getByText(tr("history.voiceCurrent"))).toBeTruthy();
    for (const reason of ["text", "pronunciation", "plan"] as const) expect(screen.getByText(tr(`history.stale.${reason}`))).toBeTruthy();
    expect(screen.getAllByRole("button", { name: tr("history.useVoice") }).filter((b) => (b as HTMLButtonElement).disabled)).toHaveLength(3);
    fireEvent.click(screen.getAllByRole("button", { name: tr("history.listen") })[1]!);
    expect(p.onListenVoice).toHaveBeenCalledWith(2);
    await act(async () => { fireEvent.click(screen.getAllByRole("button", { name: tr("history.useVoice") })[0]!); });
    expect(p.act).toHaveBeenCalledWith({ type: "use-voice", version: 2 });
    expect(p.onRestored).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: tr("video-stops.voice.title") })).toBeTruthy();
  });
});
