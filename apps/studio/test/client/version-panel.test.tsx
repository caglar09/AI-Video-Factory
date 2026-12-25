// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OldRenderPlayer, VersionPanel } from "../../src/app/videos/[id]/version-panel.tsx";
import { json, makeData, makeState, renderIn, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("video history", () => {
  it("lists videos and Shorts, watches or downloads the selected render, and supports keyboard tabs", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ versions: [], voices: [], renders: [{ id: "main", kind: "main", at: "today", version: 2 }, { id: "short", kind: "short", at: "today" }] })));
    const onWatch = vi.fn();
    renderIn(<VersionPanel data={makeData(makeState())} onWatch={onWatch} />);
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
    renderIn(<VersionPanel data={makeData(makeState())} onWatch={() => {}} />);
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain(tr("history.failed"));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("common.retry") })); });
    fireEvent.click(screen.getByRole("tab", { name: tr("history.videos") }));
    expect(screen.getByText(tr("history.noVideos"))).toBeTruthy();
  });
});
