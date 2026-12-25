// @vitest-environment happy-dom
import { costQuestion } from "@ys/core/cost";
import type { EpisodeState } from "@ys/pipeline/light";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
// Hata cümlesi kendi testinde; burada iletisi ve eylemi okunur.
vi.mock("../../src/lib/work-failure", () => ({
  explainStoredFailure: (failure: { message: string }, attempts: unknown[] | null) => ({ sentence: `${failure.message}:${attempts ? attempts.length : "yok"}`, action: failure.message.includes("model") ? "other-model" : "retry", button: "Tekrar" }),
}));

import { StopStatus } from "../../src/app/videos/[id]/stop-status.tsx";
import type { EpisodeResponse } from "../../src/lib/types.ts";
import { fmtTr, json, makeData, makeState, renderIn, tr } from "./fixtures.tsx";

const NOW = Date.parse("2026-10-31T10:10:00.000Z");
const job = (status: "running" | "done" | "error", log: string[] = []) => ({ id: "j", label: "job.script", status, log, startedAt: "x" }) as unknown as EpisodeResponse["job"];

function show(over: Partial<EpisodeState>, data: Partial<EpisodeResponse>, busy = false) {
  const act = vi.fn(async (_action: Record<string, unknown>) => true);
  const onSeeShots = vi.fn();
  const view = renderIn(<StopStatus data={makeData(makeState(over), data)} busy={busy} act={act} detailsHref="/videos/e/details" onSeeShots={onSeeShots} />);
  return { act, onSeeShots, view };
}
const click = async (el: Element) => act(async () => void fireEvent.click(el));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  nav.push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("StopStatus", () => {
  it("shows the running step, its hint, progress, time left, elapsed time and a stop button", async () => {
    const { act: send } = show(
      { stats: { voice: { startedAt: "2026-10-31T10:08:00.000Z" } } as EpisodeState["stats"] },
      { status: { status: "running", stage: "voice" }, progress: { stage: "voice", done: 2, total: 8, etaSec: 90 } as EpisodeResponse["progress"], job: job("running") },
    );
    expect(screen.getByRole("heading", { name: tr("video-stops.live.now", { step: tr("stage.voice") }) })).toBeTruthy();
    expect(screen.getByText(tr("hint.voice"))).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("2");
    expect(screen.getByText(tr("video-stops.live.left", { time: fmtTr.duration(90) }))).toBeTruthy();
    expect(screen.getByText(tr("video-stops.live.elapsed", { time: fmtTr.duration(120) }))).toBeTruthy();
    expect(screen.queryByText(tr("video-stops.live.external"))).toBeNull();
    await click(screen.getByRole("button", { name: tr("video-stops.live.stop") }));
    expect(send).toHaveBeenCalledWith({ type: "cancel" });
  });

  it("says a command-line run cannot be stopped here and draws no bar without a count", () => {
    show({}, { status: { status: "running", stage: "render" }, progress: { stage: "render", done: 0, total: 0 } as EpisodeResponse["progress"] });
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByText(tr("video-stops.live.external"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("video-stops.live.stop") })).toBeNull();
    cleanup();
    show({}, { status: { status: "running" }, progress: { stage: "voice", done: 1, total: 3 } as EpisodeResponse["progress"] });
    expect(screen.getByRole("heading", { name: tr("video-stops.live.working") })).toBeTruthy();
    expect(screen.queryByText(/geçti/)).toBeNull();
    expect(screen.queryByText(tr("video-stops.live.left", { time: "" }).trim())).toBeNull();
  });

  it("asks for the spending approval and passes the amount it showed", async () => {
    const costRequest = { usd: 0.4, at: "x", spentUsd: 0, providerId: "fal:x", ceilingUsd: 0.5, unknownProviders: [], clips: { shots: 4, moving: 2 } };
    const { act: send, onSeeShots } = show({ waitingFor: "cost", costRequest } as Partial<EpisodeState>, { status: { status: "waiting", stage: "clips", cost: true } });
    await click(screen.getByRole("button", { name: tr("cost.approve.seeShots") }));
    expect(onSeeShots).toHaveBeenCalled();
    await click(screen.getByRole("button", { name: tr("cost.approve.action") }));
    expect(send).toHaveBeenCalledWith({ type: "approve-cost", usd: 0.4, question: costQuestion(costRequest) });
  });

  it("offers to resume a stopped or a stalled run", async () => {
    const stopped = show({ stoppedAt: "2026-10-31T10:00:00Z" } as Partial<EpisodeState>, { status: { status: "idle", stage: "voice" } });
    expect(screen.getByText(tr("video-stops.live.stopped", { step: tr("stage.voice") }))).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("video-stops.live.resume") }));
    expect(stopped.act).toHaveBeenCalledWith({ type: "resume" });
    cleanup();
    show({ stoppedAt: "x" } as Partial<EpisodeState>, { status: { status: "idle" } });
    expect(screen.getByText(tr("video-stops.live.stoppedAny"))).toBeTruthy();
    cleanup();
    show({ heartbeatAt: "2026-10-31T10:05:00.000Z" } as Partial<EpisodeState>, { status: { status: "stalled", stage: "keyframes" } });
    expect(screen.getByText(tr("video-stops.live.stalled", { step: tr("stage.keyframes"), ago: fmtTr.ago("2026-10-31T10:05:00.000Z") }))).toBeTruthy();
    cleanup();
    show({}, { status: { status: "stalled", stage: "keyframes" } });
    expect(screen.getByText(tr("video-stops.live.stalled", { step: tr("stage.keyframes"), ago: fmtTr.ago("2026-10-31T10:00:00.000Z") }))).toBeTruthy();
  });

  it("explains an error with its attempts, offers another voice on a voice quota and links the reason", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(url); return json({ attempts: [{ id: "a" }] }); }));
    const lastError = { stage: "voice", message: "ElevenLabs kota doldu", at: "2026-10-31T10:01:00Z" };
    const { act: send } = show({ lastError } as Partial<EpisodeState>, { status: { status: "error", stage: "voice" } });
    expect(await screen.findByText("ElevenLabs kota doldu:1")).toBeTruthy();
    expect(calls).toEqual([`/api/jobs/logs?job=${encodeURIComponent("2026-10-31-kahve-abc123")}&errors=1`]);
    await click(screen.getByRole("button", { name: "Tekrar" }));
    expect(send).toHaveBeenCalledWith({ type: "resume" });
    await click(screen.getByRole("button", { name: tr("video-stops.live.otherVoice") }));
    expect(send).toHaveBeenCalledWith({ type: "change-voice", voiceId: "" });
    expect(screen.getByRole("link", { name: tr("video-stops.live.why") }).getAttribute("href")).toBe("/videos/e/details");
  });

  it("sends a model failure to the model settings and survives an unreadable log", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", { status: 500 })));
    show({ lastError: { stage: "script", message: "model kapandı", at: "x" } } as Partial<EpisodeState>, { status: { status: "error", stage: "script" } });
    await act(async () => {});
    expect(screen.getByText("model kapandı:yok")).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("video-stops.live.otherVoice") })).toBeNull();
    await click(screen.getByRole("button", { name: "Tekrar" }));
    expect(nav.push).toHaveBeenCalledWith("/settings/models");
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ağ"); }));
    show({ lastError: { stage: "voice", message: "başka", at: "x" } } as Partial<EpisodeState>, { status: { status: "error", stage: "voice" } });
    await act(async () => {});
    expect(screen.getByText("başka:yok")).toBeTruthy();
  });

  it("falls back to the job's last line or a plain sentence when no error was recorded", () => {
    show({}, { status: { status: "error" }, job: job("error", ["önce", "çöktü"]) });
    expect(screen.getByText("çöktü")).toBeTruthy();
    cleanup();
    show({}, { status: { status: "error" } });
    expect(screen.getByText(tr("video-stops.live.crashed"))).toBeTruthy();
  });

  it("starts the script or resumes an idle video, and draws nothing while a gate waits", async () => {
    const fresh = show({}, { status: { status: "idle", stage: "style" } });
    expect(screen.getByText(tr("video-stops.live.noScript"))).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("video-stops.live.writeScript") }));
    expect(fresh.act).toHaveBeenCalledWith({ type: "generate-script" });
    cleanup();
    const later = show({ script: { scenes: [] } } as unknown as Partial<EpisodeState>, { status: { status: "idle", stage: "cast" } });
    expect(screen.getByText(tr("video-stops.live.idle"))).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("video-stops.live.resume") }));
    expect(later.act).toHaveBeenCalledWith({ type: "resume" });
    cleanup();
    const youtube = show({ input: { youtube: { url: "u" } } } as unknown as Partial<EpisodeState>, { status: { status: "idle", stage: "script" } });
    await click(screen.getByRole("button", { name: tr("video-stops.live.resume") }));
    expect(youtube.act).toHaveBeenCalledWith({ type: "resume" });
    cleanup();
    const waiting = show({}, { status: { status: "waiting", stage: "cast" } });
    expect(waiting.view.container.textContent).toBe("");
    cleanup();
    // Tutar sorusu kaydı yoksa kart çizilmez.
    expect(show({}, { status: { status: "waiting", stage: "cast", cost: true } }).view.container.textContent).toBe("");
  });
});
