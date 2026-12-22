// @vitest-environment happy-dom
import type { ActivityEntry, EpisodeState } from "@ys/pipeline/light";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { EpisodeView } from "../../src/app/episodes/[id]/episode-view.tsx";
import type { EpisodeResponse } from "../../src/lib/types.ts";
import { en, fmtTr, json, makeData, makeState, renderIn, tr } from "./fixtures.tsx";

const NOW = Date.parse("2026-10-31T10:10:00.000Z");
const ID = "2026-10-31-kahve-abc123";

type ActionHandler = (body: Record<string, unknown>) => Response | Promise<Response>;

/** API sahtesi: GET bölüm yanıtı, POST eylem; gönderilen eylemler kaydedilir. */
function mockApi(data: EpisodeResponse | (() => EpisodeResponse), onAction: ActionHandler = () => json({ ok: true })) {
  const actions: Record<string, unknown>[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      expect(url).toBe(`/api/episodes/${ID}/action`);
      expect((init.headers as Record<string, string>)["content-type"]).toBe("application/json");
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      actions.push(body);
      return onAction(body);
    }
    expect(url).toBe(`/api/episodes/${ID}`);
    return json(typeof data === "function" ? data() : data);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, actions };
}

async function show(data: EpisodeResponse, locale: "tr" | "en" = "tr", onAction?: ActionHandler) {
  const api = mockApi(data, onAction);
  const view = renderIn(<EpisodeView id={ID} />, locale);
  await screen.findByRole("tablist");
  return { ...api, view };
}

const click = async (el: Element) => act(async () => void fireEvent.click(el));
const activity: ActivityEntry[] = [
  { at: "2026-10-31T10:00:00Z", stage: "script", level: "stage", msg: "▶ script" },
  { at: "2026-10-31T10:01:00Z", stage: "script", level: "info", msg: "senaryo yazıldı" },
  { at: "2026-10-31T10:02:00Z", stage: "story", level: "warn", msg: "uzun beat" },
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  window.location.hash = "";
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("EpisodeView: yükleme ve üst bilgi", () => {
  it("sınırsız bölümde harcama onayı bekleyince tutarı sorar ve onayı görülen tutarla gönderir", async () => {
    const costRequest = { usd: 0.4, at: "x", spentUsd: 0, providerId: "fal:x", ceilingUsd: 0.5, unknownProviders: [] };
    const state = makeState({ waitingFor: "cost", costRequest }, { budgetUsd: undefined });
    const { actions } = await show(makeData(state, { status: { status: "waiting", stage: "voice", cost: true } }));
    expect(document.body.textContent).toContain(`/ ${tr("limit.none")}`);
    await click(screen.getByRole("button", { name: tr("cost.approve.action") }));
    expect(actions).toEqual([{ type: "approve-cost", usd: 0.4 }]);
  });

  it("hareketli çekim sorusundan Çekimler sekmesine geçilir", async () => {
    const costRequest = { usd: 1, at: "x", spentUsd: 0, providerId: "fal:x", ceilingUsd: 1.25, unknownProviders: [], clips: { shots: 4, moving: 2 } };
    await show(makeData(makeState({ waitingFor: "cost", costRequest }), { status: { status: "waiting", stage: "clips", cost: true } }));
    await click(screen.getByRole("button", { name: tr("cost.approve.seeShots") }));
    expect(screen.getByRole("tab", { name: new RegExp(tr("tab.shots")) }).getAttribute("aria-selected")).toBe("true");
  });

  it("veri gelene kadar yükleniyor; sonra başlık, rozet, dil, süre, mod, kalite ve harcama", async () => {
    mockApi(makeData(makeState({ story: { title: "Kahve Yasağı", logline: "", premise: "", hook: "", beats: [] } }), { spentUsd: 19 }));
    renderIn(<EpisodeView id={ID} />);
    expect(screen.getByText(tr("common.loading"))).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Kahve Yasağı" })).toBeTruthy();
    expect(screen.getAllByText(tr("status.idle")).length).toBeGreaterThan(0);
    const meta = screen.getByRole("heading", { name: "Kahve Yasağı" }).parentElement!.nextElementSibling!;
    expect(meta.textContent).toBe(`TR·${fmtTr.duration(180)}·${tr("motion.still")}·${tr("form.tier.standard")}`);
    expect(screen.getByText(tr("ep.claude", { usd: fmtTr.usd(0.75) }))).toBeTruthy();
    // %95 harcandı → kırmızı çubuk.
    expect(document.querySelector(".bg-bad[style]")).toBeTruthy();
    expect(screen.getByText(tr("series.none"))).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("nav.episodes") }).getAttribute("href")).toBe("/videos");
  });

  it("discloses an initial GET failure and offers retry instead of remaining in loading", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "x" }, 500)));
    renderIn(<EpisodeView id={ID} />);
    await act(async () => {});
    expect(screen.queryByText(tr("common.loading"))).toBeNull();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: tr("common.retry") })).toBeTruthy();
  });

  it("seri etiketi bağlantıdır; kalemle düzenlenir, kaydedilir ya da vazgeçilir", async () => {
    const { actions } = await show(makeData(makeState({}, { series: "Osmanlı Sırları" })));
    const link = screen.getByRole("link", { name: tr("series.label", { name: "Osmanlı Sırları" }) });
    expect(link.getAttribute("href")).toBe(`/videos?series=${encodeURIComponent("Osmanlı Sırları")}`);
    expect(document.querySelector(".bg-accent[style]")).toBeTruthy();
    await click(screen.getByTitle(tr("series.edit")));
    const input = screen.getByPlaceholderText(tr("series.placeholder")) as HTMLInputElement;
    expect(input.value).toBe("Osmanlı Sırları");
    fireEvent.change(input, { target: { value: "Yeni Seri" } });
    await act(async () => void fireEvent.submit(input.closest("form")!));
    expect(actions).toEqual([{ type: "set-series", series: "Yeni Seri" }]);
    expect(screen.queryByPlaceholderText(tr("series.placeholder"))).toBeNull();
    await click(screen.getByTitle(tr("series.edit")));
    await click(screen.getByRole("button", { name: tr("gate.cancel") }));
    expect(screen.queryByPlaceholderText(tr("series.placeholder"))).toBeNull();
    expect(actions).toHaveLength(1);
  });
});

describe("EpisodeView: sekmeler", () => {
  it("supports roving keyboard focus with arrows, Home and End while ignoring other keys", async () => {
    await show(makeData(makeState()));
    const tab = (name: string) => screen.getByRole("tab", { name });
    await act(async () => void fireEvent.keyDown(tab(tr("tab.overview")), { key: "ArrowRight" }));
    expect(document.activeElement).toBe(tab(tr("tab.script")));
    await act(async () => void fireEvent.keyDown(tab(tr("tab.script")), { key: "ArrowLeft" }));
    expect(document.activeElement).toBe(tab(tr("tab.overview")));
    await act(async () => void fireEvent.keyDown(tab(tr("tab.overview")), { key: "End" }));
    expect(document.activeElement).toBe(tab(tr("tab.activity")));
    await act(async () => void fireEvent.keyDown(tab(tr("tab.activity")), { key: "Home" }));
    expect(document.activeElement).toBe(tab(tr("tab.overview")));
    fireEvent.keyDown(tab(tr("tab.overview")), { key: "Enter" });
    expect(tab(tr("tab.overview")).getAttribute("tabindex")).toBe("0");
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(tab(tr("tab.overview")).id);
  });
  it("sekme tıklanınca içerik değişir ve adres çubuğuna yazılır; sayaçlar görünür", async () => {
    const shots = [{ id: "sh1", sceneId: "s1", kind: "still_motion" as const, startMs: 0, endMs: 1000, description: "", imagePrompt: "", motionPrompt: "", camera: "static" as const }];
    await show(makeData(makeState({ shots, activity })));
    const tabs = screen.getByRole("tablist");
    expect(within(tabs).getByRole("tab", { name: tr("tab.overview") }).getAttribute("aria-selected")).toBe("true");
    expect(within(tabs).getByRole("tab", { name: new RegExp(`^${tr("tab.shots")}\\s*1$`) })).toBeTruthy();
    expect(within(tabs).getByRole("tab", { name: new RegExp(`^${tr("tab.activity")}\\s*3$`) })).toBeTruthy();
    const expectations: [string, string][] = [
      ["script", tr("script.none")],
      ["concept", tr("concept.none")],
      ["shots", "#1"],
      ["costs", tr("ct.col.basis")],
      ["activity", tr("act.all")],
      ["overview", tr("ov.facts")],
    ];
    for (const [tab, text] of expectations) {
      await click(within(tabs).getByRole("tab", { name: new RegExp(`^${tr(`tab.${tab}` as "tab.script")}`) }));
      expect(window.location.hash).toBe(`#${tab}`);
      expect(screen.getAllByText(text, { exact: false }).length).toBeGreaterThan(0);
    }
  });

  it("adresteki sekme açılışta ve hashchange ile uygulanır; geçersiz sekme yok sayılır", async () => {
    window.location.hash = "#costs";
    await show(makeData(makeState()));
    expect(screen.getByRole("tab", { name: tr("tab.costs") }).getAttribute("aria-selected")).toBe("true");
    await act(async () => {
      window.location.hash = "#script";
      window.dispatchEvent(new Event("hashchange"));
    });
    expect(screen.getByRole("tab", { name: tr("tab.script") }).getAttribute("aria-selected")).toBe("true");
    await act(async () => {
      window.location.hash = "#yok";
      window.dispatchEvent(new Event("hashchange"));
    });
    expect(screen.getByRole("tab", { name: tr("tab.script") }).getAttribute("aria-selected")).toBe("true");
  });

  it("normalizes a legacy hash URL and keeps the previous query and tab", async () => {
    const start = window.location.href;
    window.history.replaceState(null, "", `/episodes/${ID}?return=%2F#script`);
    try {
      await show(makeData(makeState()));
      expect(window.location.pathname + window.location.search + window.location.hash).toBe(`/videos/${ID}/script?return=%2F`);
      expect(screen.getByRole("tab", { name: tr("tab.script") }).getAttribute("aria-selected")).toBe("true");
    } finally {
      window.history.replaceState(null, "", start);
    }
  });

  it("footage bölümünde konsept sekmesi yok; adresteki konsept sekmesi genel bakışa düşer", async () => {
    window.location.hash = "#concept";
    await show(makeData(makeState({}, { footage: { sources: [], narration: true, transcribe: true, texts: [] } })));
    expect(screen.queryByRole("tab", { name: tr("tab.concept") })).toBeNull();
    expect(screen.getByRole("tab", { name: tr("tab.overview") }).getAttribute("aria-selected")).toBe("true");
  });

  it("aşama şeridinden aşamaya tıklanınca günlük o aşamaya süzülür", async () => {
    await show(makeData(makeState({ activity })));
    const disclosure = screen.getByText(new RegExp(tr("next.details"))).closest("details")!;
    expect(disclosure.open).toBe(false);
    fireEvent.click(disclosure.querySelector("summary")!);
    await click(screen.getAllByTitle(tr("pipe.open"))[1]!);
    expect(window.location.hash).toBe("#activity");
    expect(screen.getByRole("button", { name: tr("stage.story") }).className).toContain("chip-on");
    expect(screen.getByText(tr("act.count", { n: 1 }))).toBeTruthy();
    // Günlük sekmesinde "Tümü" süzgeci kaldırır.
    await click(screen.getByRole("button", { name: tr("act.all") }));
    expect(screen.getByText(tr("act.count", { n: 3 }))).toBeTruthy();
  });
});

describe("EpisodeView: YouTube analizi", () => {
  it("analiz bölümü rapor sekmesiyle açılır; konsept ve çekim sekmeleri yok", async () => {
    const state = makeState({ youtube: {} } as Partial<EpisodeState>, { youtube: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", videoId: "dQw4w9WgXcQ", count: 6, minSec: 20, maxSec: 60 } });
    await show(makeData(state));
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs).toEqual([tr("tab.youtube"), tr("tab.costs"), tr("tab.activity")]);
    expect(screen.getByRole("tab", { name: tr("tab.youtube") }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("youtube-steps")).toBeTruthy();
  });
});

describe("EpisodeView: durum panelleri", () => {
  it("offers script creation, discloses local-only work and opens a completed output without generation", async () => {
    const first = await show(makeData(makeState(), { status: { status: "idle", stage: "style" } }));
    await click(screen.getByRole("button", { name: tr("next.openScript") }));
    expect(first.actions).toEqual([]);
    expect(window.location.hash).toBe("#script");
    await click(screen.getByRole("button", { name: tr("script.generate") }));
    expect(first.actions).toEqual([{ type: "generate-script" }]);
    cleanup(); window.location.hash = "";
    await show(makeData(makeState({ done: { package: "t", review: "t" } }), { status: { status: "waiting", stage: "render" } }));
    expect(screen.getByText(tr("next.local"))).toBeTruthy();
    expect(screen.queryByText(tr("next.paid"))).toBeNull();
    cleanup(); window.location.hash = "#costs";
    const done = await show(makeData(makeState(), { status: { status: "done" } }));
    await click(screen.getByRole("button", { name: tr("next.export") }));
    expect(window.location.hash).toBe("#overview");
    expect(done.actions).toEqual([]);
  });
  const stats = {
    style: { startedAt: "2026-10-31T10:00:00Z", endedAt: "2026-10-31T10:00:30Z", durationMs: 30_000 },
    keyframes: { startedAt: "2026-10-31T10:08:00Z" },
    render: { startedAt: "2026-10-31T10:09:00Z" },
  };

  it("çalışırken: aşama ipucu, ilerleme, kalan süre, geçen süre, son güncelleme ve durdurma", async () => {
    const state = makeState({ done: { style: "t" }, stats, heartbeatAt: "2026-10-31T10:09:30Z", activity });
    const { actions } = await show(
      makeData(state, {
        status: { status: "running", stage: "keyframes" },
        progress: { stage: "keyframes", label: "kare", done: 3, total: 12, etaSec: 90 },
        job: { label: "job.produce", status: "running", log: [], startedAt: "t" },
        actual: { byStage: [{ key: "style", calls: 1, cacheHits: 0, failures: 0, micros: 120_000, durationMs: 0, units: 1 }, { key: "cast", calls: 1, cacheHits: 0, failures: 0, micros: 0, unpriced: 1, durationMs: 0, units: 1 }], byProvider: [] },
      }),
    );
    // Çalışan bölümde varsayılan sekme günlük.
    expect(screen.getByRole("tab", { name: /^Günlük/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("heading", { name: tr("live.now", { stage: tr("stage.keyframes") }) })).toBeTruthy();
    expect(screen.getByText(tr("hint.keyframes"))).toBeTruthy();
    expect(screen.getByText("3/12")).toBeTruthy();
    expect(screen.getByText(tr("live.left", { time: fmtTr.duration(90) }))).toBeTruthy();
    expect(screen.getByText(tr("live.elapsed", { time: fmtTr.duration(120) }))).toBeTruthy();
    expect(screen.getByText(tr("live.heartbeat", { ago: fmtTr.ago("2026-10-31T10:09:30Z", NOW) }))).toBeTruthy();
    expect(screen.queryByText(tr("live.external"))).toBeNull();
    // Şerit: bitmiş aşamanın süresi ve maliyeti, çalışanın geçen süresi ve ilerleme çubuğu, bekleyenin tahmini.
    const rail = screen.getAllByTitle(tr("pipe.open"));
    expect(rail[0]!.textContent).toContain(fmtTr.duration(30));
    expect(rail[0]!.textContent).toContain(fmtTr.usd(0.12));
    expect(rail[7]!.textContent).toContain(fmtTr.duration(120));
    expect((rail[7]!.querySelector("[style]") as HTMLElement).style.width).toBe("25%");
    expect(rail[1]!.textContent).toContain(tr("pipe.est", { v: fmtTr.duration(0) }));
    // Studio işi durdurulabilir; iş sürerken eylemler kilitli.
    await click(screen.getByRole("button", { name: tr("ep.job.stop") }));
    expect(actions).toEqual([{ type: "cancel" }]);
    // Son olaylar en yeni önce; "Tüm günlük" sekmeye geçer.
    await click(screen.getByRole("button", { name: `${tr("live.allLog")} →` }));
    expect(window.location.hash).toBe("#activity");
  });

  it("CLI'dan çalışırken: render yüzdesi, ilerleme olmadan nabız çizgisi, dış iş uyarısı; aşamasız çalışma", async () => {
    const state = makeState({ stats });
    const { view } = await show(
      makeData(state, { status: { status: "running", stage: "render" }, progress: { stage: "render", label: "", done: 40, total: 100 } }),
    );
    expect(screen.getByText("40/100%")).toBeTruthy();
    expect(screen.getByText(tr("live.external"))).toBeTruthy();
    expect(screen.queryByText(tr("live.heartbeat", { ago: "" }).trim())).toBeNull();
    expect(screen.queryByRole("button", { name: tr("ep.job.stop") })).toBeNull();
    view.unmount();

    // İlerleme başka aşamada ya da toplamı 0: çubuk yok, nabız çizgisi var.
    await show(makeData(state, { status: { status: "running", stage: "keyframes" }, progress: { stage: "voice", label: "", done: 0, total: 0 } }));
    expect(document.querySelector(".animate-pulse")).toBeTruthy();
    cleanup();
    await show(makeData(makeState(), { status: { status: "running" } }));
    expect(screen.getByRole("heading", { name: tr("live.now", { stage: "" }).trim() })).toBeTruthy();
    expect(screen.queryByText(tr("hint.keyframes"))).toBeNull();
  });

  it("takıldı: son güncelleme, aşama başlangıcı ya da oluşturma zamanından; devam eylemi", async () => {
    const base = { status: { status: "stalled" as const, stage: "keyframes" as const } };
    const { actions } = await show(makeData(makeState({ heartbeatAt: "2026-10-31T09:50:00Z", stats }), base));
    expect(screen.getByText(tr("live.stalled", { stage: tr("stage.keyframes"), ago: fmtTr.ago("2026-10-31T09:50:00Z", NOW) }))).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("ep.err.resume") }));
    expect(actions).toEqual([{ type: "resume" }]);
    cleanup();
    await show(makeData(makeState({ stats }), base));
    expect(screen.getByText(tr("live.stalled", { stage: tr("stage.keyframes"), ago: fmtTr.ago("2026-10-31T10:08:00Z", NOW) }))).toBeTruthy();
    cleanup();
    await show(makeData(makeState(), { ...base, job: { label: "x", status: "running", log: [], startedAt: "t" } }));
    expect(screen.getByText(tr("live.stalled", { stage: tr("stage.keyframes"), ago: fmtTr.ago("2026-10-31T10:00:00.000Z", NOW) }))).toBeTruthy();
    // Studio işi sürerken devam kilitli.
    expect((screen.getByRole("button", { name: tr("ep.err.resume") }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("hata: mesaj, ses kotası hatasında Gemini'ye geçiş; başka hatada yalnız devam", async () => {
    const err = (stage: "voice" | "keyframes", message: string): Partial<EpisodeState> => ({ lastError: { stage, message, at: "t" } });
    const { actions } = await show(makeData(makeState(err("voice", "ElevenLabs quota exceeded")), { status: { status: "error", stage: "voice" } }));
    expect(screen.getByRole("heading", { name: tr("ep.err.stopped", { stage: tr("stage.voice") }) })).toBeTruthy();
    expect(screen.getByText("ElevenLabs quota exceeded")).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("ep.err.toGemini") }));
    await click(screen.getByRole("button", { name: tr("ep.err.resume") }));
    expect(actions).toEqual([{ type: "change-voice", voiceId: "" }, { type: "resume" }]);
    cleanup();
    await show(makeData(makeState(err("keyframes", "kota doldu")), { status: { status: "error", stage: "keyframes" } }));
    expect(screen.queryByRole("button", { name: tr("ep.err.toGemini") })).toBeNull();
    cleanup();
    await show(makeData(makeState(err("voice", "zaman aşımı")), { status: { status: "error", stage: "voice" } }));
    expect(screen.queryByRole("button", { name: tr("ep.err.toGemini") })).toBeNull();
  });

  it("çevrilebilir hata seçili dilde gösterilir", async () => {
    const lastError = { stage: "keyframes" as const, message: "Bilinmeyen hata", text: { key: "err.unknown" as const }, at: "t" };
    await show(makeData(makeState({ lastError }), { status: { status: "error", stage: "keyframes" } }), "en");
    expect(screen.getByText("Unknown error")).toBeTruthy();
  });

  it("hata kaydı yoksa (çöken Stüdyo işi): sürecin son satırı, o da yoksa genel mesaj; sayfa çökmez", async () => {
    const job = (log: string[]) => ({ job: { label: "x", status: "error" as const, log, startedAt: "t" }, status: { status: "error" as const, stage: "keyframes" as const } });
    await show(makeData(makeState(), job(["başladı", "Süreç çıkış kodu: 3221226505 (0xC0000409)"])));
    expect(screen.getByText("Süreç çıkış kodu: 3221226505 (0xC0000409)")).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("ep.err.toGemini") })).toBeNull();
    cleanup();
    await show(makeData(makeState(), { status: { status: "error", stage: "keyframes" } }));
    expect(screen.getByText(tr("ep.err.crashed"))).toBeTruthy();
  });

  it("onay bekliyor: senaryo ya da konsept sekmesi açılır, düğme oraya götürür", async () => {
    await show(makeData(makeState(), { status: { status: "waiting", stage: "cast" } }));
    expect(screen.getByRole("tab", { name: tr("tab.script") }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(tr("live.waiting.script"))).toBeTruthy();
    expect(screen.getByText(tr("next.reviewOnly"))).toBeTruthy();
    expect(screen.getByText(tr("next.work", { stages: `${tr("stage.cast")}, ${tr("stage.concept")}` }))).toBeTruthy();
    expect(screen.getAllByText(`${tr("status.waiting")} · ${tr("step.script")}`).length).toBeGreaterThan(0);
    await click(screen.getByRole("tab", { name: tr("tab.costs") }));
    await click(screen.getByRole("button", { name: tr("live.goApprove") }));
    expect(window.location.hash).toBe("#script");
    cleanup();
    window.location.hash = "";
    await show(makeData(makeState(), { status: { status: "waiting", stage: "voice" } }));
    expect(screen.getByRole("tab", { name: tr("tab.concept") }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(tr("live.waiting.concept"))).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("live.goApprove") }));
    expect(window.location.hash).toBe("#concept");
    cleanup();
    window.location.hash = "";
    // Render öncesi önizleme onayı: Çekimler sekmesi.
    await show(makeData(makeState(), { status: { status: "waiting", stage: "render" } }));
    expect(screen.getByRole("tab", { name: tr("tab.shots") }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(tr("live.waiting.shots"))).toBeTruthy();
    expect(screen.getAllByText(`${tr("status.waiting")} · ${tr("step.preview")}`).length).toBeGreaterThan(0);
    await click(screen.getByRole("tab", { name: tr("tab.costs") }));
    await click(screen.getByRole("button", { name: tr("live.goApprove") }));
    expect(window.location.hash).toBe("#shots");
  });

  it("beklemede: senaryo varsa devam düğmesi; tamamlandıysa canlı panel yok; aşamasız bekleme", async () => {
    const script = { scenes: [{ id: "s1", beatId: "b1", narration: "x", visualIntent: "", emotion: "", location: "" }] };
    const { actions } = await show(makeData(makeState({ script }), { status: { status: "idle", stage: "voice" } }));
    expect(screen.getByRole("heading", { name: tr("live.idle", { stage: tr("stage.voice") }) })).toBeTruthy();
    await click(screen.getByRole("button", { name: tr("live.continue") }));
    expect(actions).toEqual([{ type: "resume" }]);
    cleanup();
    await show(makeData(makeState(), { status: { status: "idle" } }));
    expect(screen.getByRole("heading", { name: tr("live.idle", { stage: "" }).trim() })).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("live.continue") })).toBeNull();
    expect(screen.getByText(tr("act.empty"))).toBeTruthy();
    cleanup();
    await show(makeData(makeState(), { status: { status: "done" } }));
    expect(screen.queryByText(tr("live.recent"))).toBeNull();
  });
});

describe("EpisodeView: eylem hataları", () => {
  const script = { scenes: [{ id: "s1", beatId: "b1", narration: "x", visualIntent: "", emotion: "", location: "" }] };
  const idle = () => makeData(makeState({ script }), { status: { status: "idle", stage: "voice" } });
  const resume = () => click(screen.getByRole("button", { name: tr("live.continue") }));

  it("bilinen sunucu hatası sözlükten çevrilir (İngilizce)", async () => {
    await show(idle(), "en", () => json({ error: "Önce çalışan iş bitmeli" }, 409));
    await click(screen.getByRole("button", { name: en("live.continue") }));
    expect(screen.getByText(en("err.busy"))).toBeTruthy();
  });

  it("bilinmeyen hata olduğu gibi; gövdesiz hata genel mesaj; sonraki eylem hatayı temizler", async () => {
    let reply: () => Response = () => json({ error: "Tuhaf bir şey oldu" }, 500);
    await show(idle(), "tr", () => reply());
    await resume();
    expect(screen.getByText("Tuhaf bir şey oldu")).toBeTruthy();
    reply = () => new Response("<html>", { status: 502 });
    await resume();
    expect(screen.getByText(tr("common.actionFailed"))).toBeTruthy();
    reply = () => json({}, 400);
    await resume();
    expect(screen.getByText(tr("common.actionFailed"))).toBeTruthy();
    reply = () => json({ ok: true });
    await resume();
    expect(screen.queryByText(tr("common.actionFailed"))).toBeNull();
  });

  it("ağ hatasında genel mesaj ve düğmeler kilitli kalmaz (yenileme de düşse)", async () => {
    const { fetchMock } = await show(idle());
    fetchMock.mockImplementation(async () => {
      throw new Error("ağ yok");
    });
    await resume();
    expect(screen.getByText(tr("common.actionFailed"))).toBeTruthy();
    expect((screen.getByRole("button", { name: tr("live.continue") }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("EpisodeView: yenileme aralıkları", () => {
  it("polls only compact status for an unchanged revision and loads new panel data on demand", async () => {
    vi.useRealTimers(); vi.useFakeTimers();
    let version = "v1";
    const request = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      const panel = headers["x-ys-panel"] === "auto" ? "overview" : headers["x-ys-panel"];
      const revision = `${version}:${panel}`;
      if (headers["x-ys-status"]) return json({ revision, status: { status: "idle" }, progress: null });
      return json({ ...makeData(makeState({ story: { title: version } as EpisodeState["story"] })), panel, revision, counts: { shots: 4, activity: 9, claims: 0, draftBelow: 0 } });
    });
    vi.stubGlobal("fetch", request);
    renderIn(<EpisodeView id={ID} />); await act(async () => {});
    expect(screen.getByRole("heading", { name: "v1" })).toBeTruthy();
    expect(request.mock.calls.filter(([, init]) => !(init!.headers as Record<string, string>)["x-ys-status"])).toHaveLength(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(request.mock.calls.filter(([, init]) => !(init!.headers as Record<string, string>)["x-ys-status"])).toHaveLength(1);
    version = "v2";
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    expect(screen.getByRole("heading", { name: "v2" })).toBeTruthy();
    await click(screen.getByRole("tab", { name: new RegExp(`^${tr("tab.costs")}`) }));
    expect(request.mock.calls.at(-1)![1]!.headers).toEqual({ "x-ys-panel": "costs" });
    expect(screen.getByText(tr("ct.col.basis"))).toBeTruthy();
    expect(screen.getByRole("tab", { name: new RegExp(`^${tr("tab.shots")}.*4`) })).toBeTruthy();
    expect(screen.getByRole("tab", { name: new RegExp(`^${tr("tab.activity")}.*9`) })).toBeTruthy();
  });

  it.each(["metadata", "invalid-status", "detail", "invalid-detail"])("reports %s errors in the revision protocol", async (failure) => {
    vi.useRealTimers(); vi.useFakeTimers();
    let calls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      calls++;
      if (failure === "metadata") return json({});
      if (failure === "invalid-status") return json({ revision: "invalid" });
      if (calls === 1) return json({ revision: "new", status: { status: "idle" }, progress: null });
      return failure === "detail" ? json({}, 500) : json({});
    }));
    renderIn(<EpisodeView id={ID} />); await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain(tr("episode.loadFailed"));
    expect(screen.queryByText(tr("common.loading"))).toBeNull();
  });

  it("waits for the newly selected panel and ignores an obsolete full-panel response", async () => {
    vi.useRealTimers(); vi.useFakeTimers();
    let version = "v1", hold = false, release!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>, panel = headers["x-ys-panel"] === "auto" ? "overview" : headers["x-ys-panel"];
      const revision = `${version}:${panel}`;
      if (headers["x-ys-status"]) return json({ revision, status: { status: "idle" }, progress: null });
      if (hold && panel === "overview") return new Promise<Response>(r => { release = r; });
      return json({ ...makeData(makeState({ story: { title: version } as EpisodeState["story"] })), panel, revision });
    }));
    renderIn(<EpisodeView id={ID} />); await act(async () => {});
    version = "v2"; hold = true;
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    await click(screen.getByRole("tab", { name: tr("tab.costs") }));
    expect(screen.getByText(tr("ct.col.basis"))).toBeTruthy();
    await act(async () => { release(json({ ...makeData(makeState({ story: { title: "obsolete" } as EpisodeState["story"] })), panel: "overview", revision: "old" })); });
    expect(screen.queryByRole("heading", { name: "obsolete" })).toBeNull();
    expect(screen.getByRole("heading", { name: "v2" })).toBeTruthy();
  });

  it.each([
    ["topic video", "youtube", {}, "overview"],
    ["film", "concept", { motion: {} }, "overview"],
    ["YouTube analysis", "script", { youtube: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", videoId: "dQw4w9WgXcQ", count: 6, minSec: 20, maxSec: 60 } }, "youtube"],
  ] as const)("opens the default panel when a %s stop asks for a tab it does not have (%s)", async (_name, initialTab, input, opened) => {
    vi.useRealTimers(); vi.useFakeTimers();
    const request = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>, panel = headers["x-ys-panel"] === "auto" ? opened : headers["x-ys-panel"];
      if (headers["x-ys-status"]) return json({ revision: panel, status: { status: "idle" }, progress: null });
      return json({ ...makeData(makeState({ youtube: {} } as Partial<EpisodeState>, input as Partial<EpisodeState["input"]>)), panel, revision: panel });
    });
    vi.stubGlobal("fetch", request);
    renderIn(<EpisodeView id={ID} initialTab={initialTab} />); await act(async () => {});
    expect(screen.queryByText(tr("common.loading"))).toBeNull();
    expect(screen.getByRole("tab", { name: tr(`tab.${opened}`) }).getAttribute("aria-selected")).toBe("true");
    expect(request.mock.calls.at(-1)![1]!.headers).toEqual({ "x-ys-panel": "auto" });
  });

  it("does not render empty placeholder controls while a requested panel is loading", async () => {
    vi.useRealTimers(); vi.useFakeTimers();
    let release!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>, panel = headers["x-ys-panel"] === "auto" ? "overview" : headers["x-ys-panel"];
      if (headers["x-ys-status"]) return json({ revision: panel, status: { status: "idle" }, progress: null });
      if (panel === "script") return new Promise<Response>(r => { release = r; });
      return json({ ...makeData(makeState()), panel, revision: panel });
    }));
    renderIn(<EpisodeView id={ID} />); await act(async () => {});
    await click(screen.getByRole("tab", { name: tr("tab.script") }));
    expect(screen.getByText(tr("common.loading"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("script.generate") })).toBeNull();
    await act(async () => { release(json({ ...makeData(makeState()), panel: "script", revision: "script" })); });
    expect(screen.queryByText(tr("common.loading"))).toBeNull();
  });

  it.each(["network", "json", "http"])("shows a safe localized initial error for %s failures and retries automatically", async (failure) => {
    vi.useRealTimers(); vi.useFakeTimers();
    const request = vi.fn(async (): Promise<Response> => {
      if (failure === "network") throw new Error("private transport detail");
      if (failure === "json") return new Response("<html>private response</html>");
      return json({ error: "private server detail" }, 500);
    });
    vi.stubGlobal("fetch", request);
    renderIn(<EpisodeView id={ID} />, "en");
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain(en("episode.loadFailed"));
    expect(screen.getByRole("button", { name: en("common.retry") })).toBeTruthy();
    expect(document.body.textContent).not.toContain("private");
    expect(screen.queryByText(en("common.loading"))).toBeNull();
    request.mockResolvedValue(json(makeData(makeState())));
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    expect(screen.getByRole("heading", { name: makeState().input.topic })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("retries immediately without a scheduled poll interrupting the manual retry", async () => {
    vi.useRealTimers(); vi.useFakeTimers();
    const request = vi.fn().mockResolvedValueOnce(json({}, 503));
    vi.stubGlobal("fetch", request);
    const view = renderIn(<EpisodeView id={ID} />);
    await act(async () => {});
    let finish!: (response: Response) => void;
    request.mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }));
    await click(screen.getByRole("button", { name: tr("common.retry") }));
    expect(request).toHaveBeenCalledTimes(2);
    expect((screen.getByRole("button", { name: tr("common.retrying") }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => { finish(json(makeData(makeState()))); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("heading", { name: makeState().input.topic })).toBeTruthy();
    view.unmount();
  });

  it("keeps the last loaded episode visible with a stale warning until refresh recovers", async () => {
    vi.useRealTimers(); vi.useFakeTimers();
    const data = makeData(makeState());
    const { fetchMock } = mockApi(data);
    renderIn(<EpisodeView id={ID} />, "en");
    await act(async () => {});
    fetchMock.mockResolvedValueOnce(json({}, 500));
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    expect(screen.getByRole("alert").textContent).toContain(en("episode.stale"));
    expect(screen.getByRole("heading", { name: data.state.input.topic })).toBeTruthy();
    await click(screen.getByRole("button", { name: en("common.retry") }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ignores an obsolete poll failure after an action obtains a newer response", async () => {
    vi.useRealTimers(); vi.useFakeTimers();
    const data = makeData(makeState({ script: { scenes: [] } as EpisodeState["script"] }), { status: { status: "idle", stage: "voice" } });
    const { fetchMock } = mockApi(data);
    const view = renderIn(<EpisodeView id={ID} />);
    await act(async () => {});
    let fail!: (error: Error) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((_resolve, reject) => { fail = reject; }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    await click(screen.getByRole("button", { name: tr("live.continue") }));
    await act(async () => { fail(new Error("obsolete failure")); });
    expect(screen.queryByRole("alert")).toBeNull();
    view.unmount();
  });

  it("times out a stuck poll, retries, and aborts its request on unmount", async () => {
    vi.useRealTimers();
    vi.useFakeTimers();
    const data = makeData(makeState());
    let aborted = 0;
    const fetchMock = vi.fn((_url: string, init?: RequestInit): Promise<Response> => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => { aborted++; reject(new Error("aborted")); });
    }));
    vi.stubGlobal("fetch", fetchMock);
    const view = renderIn(<EpisodeView id={ID} />);
    await act(async () => {});
    await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
    expect(aborted).toBe(1);
    expect(screen.getByRole("alert").textContent).toContain(tr("episode.loadFailed"));
    fetchMock.mockResolvedValueOnce(json(data));
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    expect(screen.getByRole("heading", { name: data.state.input.topic })).toBeTruthy();
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    view.unmount();
    await act(async () => {});
    expect(aborted).toBe(2);
  });

  it("waits for a slow poll before scheduling another one", async () => {
    vi.useRealTimers();
    vi.useFakeTimers();
    const data = makeData(makeState());
    const { fetchMock } = mockApi(data);
    const view = renderIn(<EpisodeView id={ID} />);
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    let finish!: (response: Response) => void;
    const response = new Promise<Response>((resolve) => { finish = resolve; });
    fetchMock.mockImplementationOnce(() => response);
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    await act(async () => void (await vi.advanceTimersByTimeAsync(15_000)));
    const callsWhilePending = fetchMock.mock.calls.length;
    await act(async () => { finish(json(data)); });
    expect(callsWhilePending).toBe(2);
    const completed = fetchMock.mock.calls.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    expect(fetchMock.mock.calls.length).toBe(completed + 1);
    view.unmount();
  });

  it("does not let a delayed poll overwrite the response requested after an action", async () => {
    vi.useRealTimers();
    vi.useFakeTimers();
    const script = { scenes: [] } as EpisodeState["script"];
    const old = makeData(makeState({ script, story: { title: "Old snapshot" } as EpisodeState["story"] }), { status: { status: "idle", stage: "voice" } });
    const fresh = makeData(makeState({ script, story: { title: "Fresh snapshot" } as EpisodeState["story"] }), { status: { status: "idle", stage: "voice" } });
    const { fetchMock } = mockApi(old);
    renderIn(<EpisodeView id={ID} />);
    await act(async () => {});
    let finish!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { finish = resolve; }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(5000)));
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) => json(init?.method === "POST" ? { ok: true } : fresh));
    await click(screen.getByRole("button", { name: tr("live.continue") }));
    expect(screen.getByRole("heading", { name: "Fresh snapshot" })).toBeTruthy();
    await act(async () => { finish(json(old)); });
    expect(screen.getByRole("heading", { name: "Fresh snapshot" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Old snapshot" })).toBeNull();
  });

  it("çalışırken 1,5 sn, durunca 5 sn aralıkla yeniler; kaldırılınca durur", async () => {
    vi.useRealTimers();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    let current = makeData(makeState(), { status: { status: "running", stage: "script" } });
    const { fetchMock } = mockApi(() => current);
    const view = renderIn(<EpisodeView id={ID} />);
    await act(async () => {});
    // İlk yükleme + "çalışıyor" görülünce hızlı aralığa geçerken bir yenileme.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    expect(fetchMock).toHaveBeenCalledTimes(4);
    current = makeData(makeState(), { status: { status: "idle", stage: "script" } });
    await act(async () => void (await vi.advanceTimersByTimeAsync(1500)));
    // Durum değişince zamanlayıcı yeniden kurulur (hemen bir yenileme), sonra 5 sn.
    const after = fetchMock.mock.calls.length;
    await act(async () => void (await vi.advanceTimersByTimeAsync(4900)));
    expect(fetchMock.mock.calls.length).toBe(after);
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
    expect(fetchMock.mock.calls.length).toBe(after + 1);
    view.unmount();
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
    expect(fetchMock.mock.calls.length).toBe(after + 1);
  });
});
