// @vitest-environment happy-dom
import type { EpisodeState } from "@ys/pipeline/light";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("../../src/app/library/[itemId]/usage-panel", () => ({ UsagePanel: ({ episodeId }: { episodeId: string }) => <div data-usage={episodeId} /> }));

import { Details } from "../../src/app/videos/[id]/details.tsx";
import { Badge } from "../../src/app/episodes/[id]/parts.tsx";
import type { EpisodeResponse } from "../../src/lib/types.ts";
import { en, fmtTr, json, makeData, makeState, renderIn, tr } from "./fixtures.tsx";

const NOW = Date.parse("2026-10-31T10:10:00.000Z");
const ID = "2026-10-31-kahve-abc123";
const script = { scenes: [{ id: "s1", beatId: "b", narration: "Bir iki üç", visualIntent: "", emotion: "", location: "" }, { id: "s2", beatId: "b", narration: "dört beş", visualIntent: "", emotion: "", location: "" }] };

function show(over: Partial<EpisodeState> = {}, data: Partial<EpisodeResponse> = {}, input: Partial<EpisodeState["input"]> = {}, locale: "tr" | "en" = "tr") {
  const act = vi.fn(async (_action: Record<string, unknown>) => true);
  const view = renderIn(<Details data={makeData(makeState(over, input), data)} busy={false} act={act} />, locale);
  return { act, view };
}
const step = (name: string) => within(document.querySelector('[data-part="adimlar"] ol') as HTMLElement).getByText(name, { selector: "li > span" }).closest("li")!;
const click = async (el: Element) => act(async () => void fireEvent.click(el));

let logs: Response | (() => Response);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  logs = json({ attempts: [], activity: [] });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    expect(url.startsWith(`/api/jobs/logs?job=${encodeURIComponent(ID)}`)).toBe(true);
    return typeof logs === "function" ? logs() : logs.clone();
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Details", () => {
  it("lists every stage with its time, model and cost, then the cost table", async () => {
    show(
      {
        done: { style: "x", story: "x" } as EpisodeState["done"],
        stats: { style: { startedAt: "x", durationMs: 4000 }, story: { startedAt: "x", durationMs: 65000 }, script: { startedAt: "2026-10-31T10:09:00.000Z" } } as EpisodeState["stats"],
        activity: [{ at: "x", stage: "story", level: "info", msg: "yazıldı", model: "claude-x" }, { at: "x", stage: "style", level: "info", msg: "seçildi", provider: "local" }],
      } as Partial<EpisodeState>,
      {
        status: { status: "running", stage: "script" },
        progress: { stage: "script", done: 1, total: 3 } as EpisodeResponse["progress"],
        actual: { byStage: [{ key: "story", micros: 250_000, unpriced: false }, { key: "voice", micros: 0, unpriced: true }, { key: "cast", micros: 0, unpriced: false }], byProvider: [] } as unknown as EpisodeResponse["actual"],
      },
    );
    await act(async () => {});
    expect(document.querySelectorAll('[data-part="adimlar"] ol > li')).toHaveLength(14);
    expect(step(tr("stage.style")).textContent).toContain(fmtTr.duration(4));
    expect(step(tr("stage.style")).textContent).toContain("local");
    expect(step(tr("stage.story")).textContent).toContain("claude-x");
    expect(step(tr("stage.story")).textContent).toContain(fmtTr.usd(0.25));
    expect(step(tr("stage.script")).textContent).toContain("1/3");
    expect(step(tr("stage.script")).textContent).toContain(fmtTr.duration(60));
    // Tahmindeki servis modeli yoksa gösterilir; fiyatı bilinmeyen harcama sayı yazmaz.
    expect(step(tr("stage.concept")).textContent).not.toContain("——");
    expect(step(tr("stage.cast")).textContent).toContain("—");
    expect(screen.getByText(tr("video-stops.details.costs"))).toBeTruthy();
    expect((document.querySelector('[data-part="adimlar"]') as HTMLDetailsElement).open).toBe(true);
  });

  it("reads attempts and the log once, offers the download and filters the activity by stage", async () => {
    logs = json({ attempts: [{ id: "a1", stage: "voice", at: "2026-10-31T10:00:00Z", outcome: "failed", providerId: "elevenlabs", message: "429" }], activity: [] });
    show({ activity: [{ at: "2026-10-31T10:00:00Z", stage: "script", level: "stage", msg: "▶ script" }, { at: "2026-10-31T10:01:00Z", stage: "voice", level: "warn", msg: "ses uyarısı" }] } as Partial<EpisodeState>);
    expect(screen.getByText(tr("common.loading"))).toBeTruthy();
    expect((await screen.findByRole("link", { name: tr("job-failure.attempts.download") })).getAttribute("href")).toContain("download=1");
    expect(document.body.textContent).toContain("ses uyarısı");
  });

  it("says when the attempts cannot be read", async () => {
    logs = () => new Response("x", { status: 500 });
    show();
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toBe(tr("video-stops.details.logsFailed"));
  });

  it("does not report a failure after it was closed", async () => {
    let fail: () => void = () => undefined;
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => { fail = () => reject(new Error("abort")); init!.signal!.addEventListener("abort", () => fail()); })));
    const { view } = show();
    view.unmount();
    await act(async () => {});
    expect(document.body.textContent).toBe("");
  });

  it("shows the script stats, the facts, the review and the usage in the card", () => {
    show({ script } as Partial<EpisodeState>);
    expect(screen.getByText(tr("video-stops.details.scriptStats", { scenes: 2, words: fmtTr.number(5), chars: fmtTr.number(18) }))).toBeTruthy();
    expect(document.querySelector(`[data-usage="${ID}"]`)).toBeTruthy();
    expect(screen.getByText(tr("series.none"))).toBeTruthy();
  });

  it("links the series and edits it in place", async () => {
    const { act: send } = show({}, {}, { series: "Osmanlı Sırları" });
    expect(screen.getByRole("link", { name: tr("series.label", { name: "Osmanlı Sırları" }) }).getAttribute("href")).toBe(`/videos?series=${encodeURIComponent("Osmanlı Sırları")}`);
    await click(screen.getByRole("button", { name: tr("series.edit") }));
    const input = screen.getByRole("textbox", { name: tr("series.inputLabel") }) as HTMLInputElement;
    expect(input.value).toBe("Osmanlı Sırları");
    fireEvent.change(input, { target: { value: "Yeni Seri" } });
    await act(async () => void fireEvent.submit(input.closest("form")!));
    expect(send).toHaveBeenCalledWith({ type: "set-series", series: "Yeni Seri" });
    expect(screen.queryByRole("textbox", { name: tr("series.inputLabel") })).toBeNull();
    await click(screen.getByRole("button", { name: tr("series.edit") }));
    await click(screen.getByRole("button", { name: tr("gate.cancel") }));
    expect(screen.queryByRole("textbox", { name: tr("series.inputLabel") })).toBeNull();
  });

  it("keeps the editor open when the server refuses the series and writes in English", async () => {
    const send = vi.fn(async () => false);
    renderIn(<Details data={makeData(makeState())} busy={false} act={send} />, "en");
    await click(screen.getByRole("button", { name: en("series.edit") }));
    await act(async () => void fireEvent.submit(screen.getByRole("textbox", { name: en("series.inputLabel") }).closest("form")!));
    expect(screen.getByRole("textbox", { name: en("series.inputLabel") })).toBeTruthy();
    expect(screen.getByText(en("video-stops.details.steps"))).toBeTruthy();
  });

  it("draws the status badge used in the video list", () => {
    renderIn(<Badge status="error">Hata</Badge>);
    expect(screen.getByText("Hata").querySelector("svg")).toBeTruthy();
  });
});

describe("çekimlerin teknik alanları", () => {
  it("kamera, efekt ve referans planı yalnız olan alanlarla yazılır", () => {
    const shot = (id: string, extra: object) => ({ id, sceneId: "s1", startMs: 0, endMs: 4000, ...extra });
    const shots = [shot("s1-sh1", { camera: "slow push-in", ambience: "rain" }), shot("s1-sh2", { camera: "", ambience: "none" })];
    show({ shots, refPlans: { "s1-sh1": { mode: "sheet", limit: 1, sent: 1, items: ["Mira: front"], locationDropped: false } } } as never);
    const rows = document.querySelectorAll('[data-part="cekimler"] li');
    expect(rows[0]!.textContent).toContain("slow push-in · efekt: rain · referans: karakter sayfası tek görselde (1/1): Mira: front");
    expect(rows[1]!.textContent).not.toContain("efekt");
  });
});
