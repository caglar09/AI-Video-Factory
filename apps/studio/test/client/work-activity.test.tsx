// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { msg } from "@ys/core";
import type { WorkState, WorkStatusInfo } from "@ys/pipeline/light";
import { describeWorkFailure, resolveStageLabel, tryAnotherModelHref, workErrorDetailText, workErrorSummaryText } from "../../src/lib/work-failure.ts";
import { ActivityLine, ActivityLog } from "../../src/ui/activity-log.tsx";
import { WorkLivePanel } from "../../src/ui/work-activity-panel.tsx";
import { WorkFailureSummary } from "../../src/ui/work-failure-summary.tsx";
import { WorkRunningSummary } from "../../src/ui/work-running-summary.tsx";
import { WorkRetryButton } from "../../src/ui/work-retry-button.tsx";
import { VideoWorkActivity } from "../../src/app/projects/[id]/works/[workId]/video-work-activity.tsx";
import { json, renderIn, tr } from "./fixtures.tsx";

const router = { refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  router.refresh.mockReset();
});

const baseWork = (over: Partial<WorkState> = {}): WorkState => ({
  id: "w1",
  projectId: "p1",
  kind: "photo",
  createdAt: "2026-12-04T10:00:00.000Z",
  input: { prompt: "Red bicycle", budgetUsd: 1 },
  done: { brief: "t", prompt: "t" },
  approved: {},
  stats: {},
  ...over,
});

describe("WorkLivePanel harcama onayı", () => {
  const costRequest = { usd: 0.4, at: "x", spentUsd: 0, providerId: "fal:x", ceilingUsd: 0.5, unknownProviders: [] };
  const waiting = () => baseWork({ waitingFor: "cost", costRequest });

  it("soru değiştiği için reddedilince kayıt yeniden okunur; onaylanınca iş yoklanır", async () => {
    let answer = () => json({ error: "Harcama sorusu değişti" }, 409);
    const api = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? answer() : json({ work: baseWork({ waitingFor: "cost", costRequest: { ...costRequest, usd: 0.9, ceilingUsd: 1.13 } }), job: null }));
    vi.stubGlobal("fetch", api);
    renderIn(<WorkLivePanel initialWork={waiting()} initialJob={null} initialStatus={{ status: "waiting", gate: "cost" }} title="İş" subtitle="alt" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: tr("cost.approve.action") })));
    expect(screen.getByText("Harcama sorusu değişti")).toBeTruthy();
    expect(screen.getByRole("heading", { name: tr("cost.approve.title", { amount: "$0,90" }) })).toBeTruthy();
    answer = () => json({});
    await act(async () => fireEvent.click(screen.getByRole("button", { name: tr("cost.approve.action") })));
    expect(screen.queryByText("Harcama sorusu değişti")).toBeNull();
  });
});

describe("ActivityLog", () => {
  it("renders localized msg() entries in EN without leaking Turkish strings and shows provider/model/duration/cost", () => {
    const entries: NonNullable<WorkState["activity"]> = [
      {
        at: "2026-12-04T10:00:00.000Z",
        stage: "generate",
        level: "stage",
        msg: "▶ Üretim başladı",
        text: msg("log.work.stageStart", { stage: msg("work.stage.generate") }),
      },
      {
        at: "2026-12-04T10:00:02.000Z",
        stage: "generate",
        level: "info",
        provider: "fal:flux-dev",
        model: "sonnet-5-5",
        durationMs: 2000,
        costMicros: 25_000,
        msg: "  sağlayıcı başarılı: fal:flux-dev · $0.0250 · 2 sn",
        text: msg("log.work.gwSuccess", { provider: "fal:flux-dev", cost: "0.0250", sec: 2 }),
      },
      {
        at: "2026-12-04T10:00:03.000Z",
        stage: "prompt",
        level: "warn",
        msg: "Bearer sk_secret_123",
      },
    ];
    renderIn(
      <ActivityLog
        activity={entries}
        live
        stalled
        job={{ status: "running", label: "job.photo", log: ["Bearer raw_job_secret"] }}
      />,
      "en",
    );

    expect(screen.getByText("▶ Generate started")).toBeTruthy();
    expect(screen.queryByText("▶ Üretim başladı")).toBeNull();
    expect(screen.getByText("provider succeeded: fal:flux-dev · $0.0250 · 2 s")).toBeTruthy();
    expect(screen.getByText("fal:flux-dev")).toBeTruthy();
    expect(screen.getByText("sonnet-5-5")).toBeTruthy();
    expect(screen.getByText(/\$0\.0250/)).toBeTruthy();
    expect(screen.getAllByText("Bearer [gizli]")).toHaveLength(2);
    expect(screen.queryByText(/raw_job_secret/)).toBeNull();
    expect(screen.getByText(/May be stalled|may be stalled/i)).toBeTruthy();
    expect(screen.getByText(/Live/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Prompt" }));
    expect(screen.getByText("1 entries")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getByText("3 entries")).toBeTruthy();
  });

  it("renders empty work activity message", () => {
    renderIn(<ActivityLog activity={[]} emptyMessage={tr("act.work.empty")} />);
    expect(screen.getByText(tr("act.work.empty"))).toBeTruthy();
  });

  it("kayan olay listesi klavyeyle odaklanır ve adıyla okunur", () => {
    renderIn(<ActivityLog activity={[{ at: "2026-12-04T10:00:00.000Z", level: "info", msg: "satır" }]} emptyMessage={tr("act.work.empty")} />);
    expect(screen.getByRole("list", { name: tr("video-stops.details.activity") }).getAttribute("tabindex")).toBe("0");
  });

  it("renders default job label fallback and zero metrics", () => {
    renderIn(
      <ActivityLog
        activity={[{ at: "2026-12-04T10:00:00.000Z", stage: "generate", level: "info", durationMs: 0, costMicros: 0, msg: "zero metrics" }]}
        job={{ status: "running", label: "custom-runner", log: ["line 1"] }}
      />,
      "en",
    );
    expect(screen.getByText("zero metrics")).toBeTruthy();
    expect(screen.getByText(/custom-runner/)).toBeTruthy();
    cleanup();
    renderIn(
      <ActivityLog
        activity={[{ at: "2026-12-04T10:00:00.000Z", stage: "brief", level: "info", msg: "no label" }]}
        job={{ status: "running", log: ["line 2"] }}
      />,
    );
    expect(screen.getByText("no label")).toBeTruthy();
    cleanup();
    renderIn(<ul><ActivityLine entry={{ at: "2026-12-04T10:00:00.000Z", stage: "generate", level: "info", msg: "direct line" }} /></ul>);
    expect(screen.getByText("direct line")).toBeTruthy();
  });
});

describe("work failure explanation and summary", () => {
  it("explains error categories, redacts secrets, and builds tryAnotherModel hooks", () => {
    expect(describeWorkFailure(baseWork(), { status: "done" }, "en")).toBeNull();
    expect(resolveStageLabel((k) => k, undefined)).toBe("work.fail.genericStage");
    expect(resolveStageLabel((k) => k, "custom_stage")).toBe("custom_stage");
    expect(resolveStageLabel((k) => (k === "stage.script" ? "Script" : k), "script")).toBe("Script");

    const stalledFallback = describeWorkFailure(
      baseWork({
        activeStage: undefined,
        lastError: { stage: "prompt", message: "prev", at: "t" },
        activity: [{ at: "t", stage: "prompt", level: "error", provider: "fal:log", model: "claude-x", msg: "err" }],
      }),
      { status: "stalled" },
      "en",
    )!;
    expect(stalledFallback.stage).toBe("prompt");
    expect(stalledFallback.provider).toBe("fal:log");
    expect(stalledFallback.model).toBe("claude-x");

    const errorNoLastErr = describeWorkFailure(baseWork({ lastError: undefined }), { status: "error" }, "en")!;
    expect(errorNoLastErr.reason).toBeTruthy();

    const emptyParamFallback = describeWorkFailure(
      baseWork({ lastError: { stage: "generate", message: "", text: msg("gw.text", { text: "" }), at: "t" } }),
      { status: "error", stage: "generate" },
      "tr",
    )!;
    expect(emptyParamFallback.reason).toBe(tr("dashboard.errorFallback"));

    const errorEmptyMsg = describeWorkFailure(baseWork({ lastError: { stage: "generate", message: "   ", at: "t" } }), { status: "error" }, "en")!;
    expect(errorEmptyMsg.reason).toBeTruthy();

    const cases: Array<{ err: WorkState["lastError"]; expectedNext: RegExp; agentLink?: boolean }> = [
      { err: { stage: "generate", message: "no provider", text: msg("gw.noProvider", { capability: "t2i", quality: "standard", tier: "economy" }), at: "t" }, expectedNext: /Settings → Pricing/ },
      { err: { stage: "generate", message: "budget cap", text: msg("gw.budget", { episode: "w1" }), at: "t" }, expectedNext: /budget cap/ },
      { err: { stage: "plan", message: "agent error", text: msg("agent.apiError", { agent: "model3d-designer", status: " 500", result: "Bearer tok123" }), at: "t", model: "sonnet" }, expectedNext: /Models and providers/, agentLink: true },
      { err: { stage: "generate", message: "gate failed", text: msg("err.photo.qualityGate", { index: 1 }), at: "t" }, expectedNext: /Try another image model/ },
      { err: { stage: "generate", message: "unknown item", text: msg("err.gameAsset.unknown", { index: 1 }), at: "t" }, expectedNext: /unknown or failed items/ },
      { err: { stage: "generate", message: "timeout Bearer secret_999", at: "t" }, expectedNext: /connection or quota/ },
    ];

    for (const c of cases) {
      const work = baseWork({ lastError: c.err });
      const exp = describeWorkFailure(work, { status: "error", stage: c.err!.stage }, "en")!;
      expect(exp.nextStep).toMatch(c.expectedNext);
      expect(exp.reason).not.toContain("tok123");
      expect(exp.reason).not.toContain("secret_999");
      expect(exp.tryAnotherModelHref).toBe("/?tool=photo&project=p1&fromWork=w1");
      if (c.agentLink) expect(exp.agentSettingsHref).toBe("/settings/models");
    }
    expect(tryAnotherModelHref(baseWork(), { fromWork: true })).toBe("/?tool=photo&project=p1&fromWork=w1");
    expect(tryAnotherModelHref(baseWork(), { fromWork: false })).toBe("/?tool=photo&project=p1");
    expect(tryAnotherModelHref(baseWork({ kind: "video" }), { fromWork: true })).toBe("/?tool=video&project=p1&fromWork=w1");

    const leakedBody = JSON.stringify({
      error: { message: "Provider rate limit Bearer tok_leak" },
      prompt: "SECRET_PROMPT_ECHO",
      negativePrompt: "SECRET_NEG_ECHO",
    });
    const httpErr = { message: leakedBody, text: msg("gw.http", { status: 429, url: "https://api.x/gen?api_key=qsec", body: leakedBody }) };
    const summaryText = workErrorSummaryText(httpErr, "en");
    const detailText = workErrorDetailText(httpErr, "en");
    for (const rendered of [summaryText, detailText]) {
      expect(rendered).toContain("429");
      expect(rendered).toContain("Provider rate limit Bearer [gizli]");
      expect(rendered).not.toContain("SECRET_PROMPT_ECHO");
      expect(rendered).not.toContain("SECRET_NEG_ECHO");
      expect(rendered).not.toContain("qsec");
      expect(rendered).not.toContain("tok_leak");
    }
    expect(workErrorSummaryText({ message: "Bearer raw_123" }, "en")).toBe("Bearer [gizli]");
    expect(workErrorSummaryText({ message: "ayrıntı yok", text: msg("gw.noDetails") }, "en")).toMatch(/no safe error reason/i);
    expect(workErrorDetailText({ message: "ayrıntı yok", text: msg("gw.noDetails") }, "tr")).toMatch(/güvenli bir hata nedeni/);
    expect(workErrorSummaryText({ message: "No details available for this error." }, "en")).toBe("No details available for this error.");
    expect(workErrorSummaryText({ message: "generic", text: msg("err.unknown") }, "en")).toBe("Unknown error");
    const nestedNoDetails = { message: "art-director: API hatası 503: ayrıntı yok", text: msg("agent.apiError", { agent: "art-director", status: " 503", result: msg("gw.noDetails") }) };
    expect(workErrorSummaryText(nestedNoDetails, "en")).toContain("503");
    expect(workErrorSummaryText(nestedNoDetails, "en")).toMatch(/no safe error reason/i);
    expect(workErrorSummaryText(nestedNoDetails, "en")).not.toContain("no details");
    expect(workErrorDetailText(nestedNoDetails, "en")).toMatch(/art-director: API error 503/);
    const withProviderModel = baseWork({ lastError: { stage: "prompt", message: "provider failed", text: msg("agent.apiError", { agent: "codex", status: " 429", result: msg("gw.noDetails") }), at: "t", provider: "acp:codex", model: "gpt-6-luna" } });
    renderIn(<WorkFailureSummary work={withProviderModel} status={{ status: "error", stage: "prompt" }} />);
    expect(screen.getByText("acp:codex")).toBeTruthy();
    expect(screen.getByText("gpt-6-luna")).toBeTruthy();
  });

  it("renders WorkFailureSummary for stalled and failed works with Retry and Try another model", async () => {
    const stalled = baseWork({ activeStage: "generate", heartbeatAt: "2020-01-01T00:00:00.000Z" });
    renderIn(<WorkFailureSummary work={stalled} status={{ status: "stalled", stage: "generate" }} />);
    expect(screen.getByText(/takılmış olabilir/)).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("work.fail.tryAnotherModel") }).getAttribute("href")).toBe("/?tool=photo&project=p1&fromWork=w1");
    cleanup();

    const api = vi.fn(async () => json({ work: baseWork({ kind: "character" }) }, 200));
    vi.stubGlobal("fetch", api);
    const onStarted = vi.fn();
    renderIn(
      <WorkFailureSummary
        work={baseWork({
          kind: "character",
          lastError: { stage: "generate", message: "gate failed", text: msg("err.character.qualityGate", { slot: "front" }), at: "t", provider: "fal:flux" },
        })}
        status={{ status: "error", stage: "generate" }}
        onStarted={onStarted}
      />,
    );
    expect(screen.getByText("fal:flux")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: tr("work.fail.retry") }));
    });
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(router.refresh).toHaveBeenCalled();
    cleanup();

    const customRetry = vi.fn();
    renderIn(
      <WorkFailureSummary
        work={baseWork({
          lastError: {
            stage: "plan",
            message: "agent failed",
            text: msg("agent.apiError", { agent: "a", status: " 500", result: "err" }),
            at: "t",
            model: "sonnet-5-5",
          },
        })}
        status={{ status: "error", stage: "plan" }}
        onRetry={customRetry}
      />,
    );
    expect(screen.getByText("sonnet-5-5")).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("work.fail.agentSettings") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("work.fail.retry") }));
    expect(customRetry).toHaveBeenCalledTimes(1);
    cleanup();

    renderIn(
      <WorkFailureSummary
        work={baseWork({ lastError: { stage: "generate", message: "fail", at: "t" } })}
        status={{ status: "error", stage: "generate" }}
        hideRetry
      />,
    );
    expect(screen.queryByRole("button", { name: tr("work.fail.retry") })).toBeNull();
    cleanup();

    renderIn(
      <WorkFailureSummary
        work={baseWork({ kind: "video", lastError: { stage: "render", message: "fail", at: "t" } })}
        status={{ status: "error", stage: "render" }}
      />,
    );
    expect(screen.queryByRole("button", { name: tr("work.fail.retry") })).toBeNull();
  });

  it("lets a work page render the general alternate-model link without duplicating the failure action", () => {
    const work = baseWork({ lastError: { stage: "generate", message: "failed", at: "t" } });
    renderIn(<WorkFailureSummary work={work} status={{ status: "error", stage: "generate" }} hideAnotherModel />);
    expect(screen.queryByRole("link", { name: tr("work.fail.tryAnotherModel") })).toBeNull();
  });

  it("shows a running job over a stale failure and renders live stage/model/heartbeat", () => {
    const stale = baseWork({
      activeStage: "prompt",
      heartbeatAt: "2026-12-04T10:00:10.000Z",
      lastError: { stage: "prompt", message: "previous failure", at: "t" },
      activity: [{ at: "2026-12-04T10:00:10.000Z", stage: "prompt", level: "info", model: "claude-haiku-5-5", msg: "agent started" }],
    });
    renderIn(
      <WorkLivePanel
        initialWork={stale}
        initialJob={{ status: "running", label: "job.photo", log: [], startedAt: "2026-12-04T10:00:00.000Z" }}
        initialStatus={{ status: "error", stage: "prompt" }}
        title="Red bicycle"
        subtitle="Photo"
      />,
    );
    expect(screen.getByText(tr("work.live.title"))).toBeTruthy();
    expect(screen.getByText(tr("work.live.stage", { stage: tr("work.stage.prompt") }))).toBeTruthy();
    expect(screen.getByText(tr("work.live.model", { model: "claude-haiku-5-5" }))).toBeTruthy();
    expect(screen.getByText(/Last update|Son güncelleme/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("work.live.title") })).toBeNull();
    expect(screen.queryByRole("region", { name: tr("work.fail.errorTitle", { stage: tr("work.stage.prompt") }) })).toBeNull();
    expect(screen.queryByRole("button", { name: tr("work.fail.retry") })).toBeNull();
  });

  it("disables a stale failure retry if the underlying job is still running", () => {
    renderIn(<WorkFailureSummary work={baseWork({ lastError: { stage: "prompt", message: "failed", at: "t" } })} status={{ status: "error", stage: "prompt" }} running />);
    expect(screen.getByRole("button", { name: tr("work.live.title") }).hasAttribute("disabled")).toBe(true);
  });

  it("uses input model choices when no activity metadata exists and ticks elapsed time", async () => {
    vi.useFakeTimers();
    const work = baseWork({
      input: { providerId: "fal:local", agentModels: { "art-director": "claude-haiku-5-5", ignored: 1 } },
      activity: [{ at: "2026-12-04T10:00:00.000Z", stage: "prompt", level: "info", msg: "stage started" }],
    });
    renderIn(<WorkRunningSummary work={work} job={null} status={{ status: "running" }} />);
    expect(screen.getByText(tr("work.live.model", { model: "fal:local · Sanat yönetmeni → claude-haiku-5-5" }))).toBeTruthy();
    expect(screen.queryByText(/Şu an/)).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(screen.queryByRole("button", { name: tr("work.live.title") })).toBeNull();
    cleanup();
    renderIn(<WorkRunningSummary work={baseWork({ activeStage: "prompt", activity: [{ at: "2026-12-04T10:00:00.000Z", stage: "prompt", level: "info", model: "claude-haiku-5-5", msg: "agent started", text: msg("log.work.agentStart", { agent: "art-director", model: "claude-haiku-5-5" }) }] })} job={null} status={{ status: "running", stage: "prompt" }} />);
    expect(screen.getByText(tr("work.live.model", { model: "Sanat yönetmeni → claude-haiku-5-5" }))).toBeTruthy();
    cleanup();
    renderIn(<WorkRunningSummary work={work} job={{ status: "done" }} status={{ status: "done" }} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("toplu yeniden deneme sonucu belirsiz öğeyi göndermez", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => json({}));
    vi.stubGlobal("fetch", fetchMock);
    const game = (...statuses: string[]) => baseWork({ kind: "game-asset", items: statuses.map((status, index) => ({ index, idempotencyKey: `k${index}`, status, paidImageCostMicroUsd: 0 })) as WorkState["items"], lastError: { stage: "generate", message: "failed", at: "t" } });
    renderIn(<WorkFailureSummary work={game("unknown", "pending")} status={{ status: "error", stage: "generate" }} />);
    expect(screen.queryByRole("button", { name: tr("work.fail.retry") })).toBeNull();
    cleanup();
    renderIn(<WorkFailureSummary work={game("unknown", "failed", "pending")} status={{ status: "error", stage: "generate" }} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("work.fail.retry") })); });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))).toEqual({ workId: game().id, retryItems: [1, 2] });
  });

  it("handles WorkRetryButton error and non-Error rejection", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "busy" }, 409)));
    renderIn(<WorkRetryButton projectId="p1" workId="w1" retryItems={[0]} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: tr("work.fail.retry") }));
    });
    expect(screen.getByRole("alert").textContent).toBe("busy");

    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad-json", { status: 500 })));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: tr("work.fail.retry") }));
    });
    expect(screen.getByRole("alert").textContent).toBe(tr("work.fail.retryFailed"));

    vi.stubGlobal("fetch", vi.fn(async () => { throw "offline"; }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: tr("work.fail.retry") }));
    });
    expect(screen.getByRole("alert").textContent).toBe(tr("work.fail.retryFailed"));
  });
});

describe("elle durdurulan iş", () => {
  it.each(["photo", "character"] as const)("%s: hata sayılmaz, 'Durdu' yazar ve 'Yeniden dene' ile sürdürülür", async (kind) => {
    const api = vi.fn(async (_url: string, _init?: RequestInit) => json({ job: { status: "running" } }));
    vi.stubGlobal("fetch", api);
    renderIn(
      <WorkLivePanel
        initialWork={baseWork({ kind, stoppedAt: "2026-12-04T10:01:00.000Z" })}
        initialJob={null}
        initialStatus={{ status: "draft", stage: "generate" }}
        title="Red bicycle"
        subtitle="Photo"
      />,
    );
    expect(screen.getByText(tr("job-failure.hub.cardStopped"))).toBeTruthy();
    expect(screen.queryByText(tr("work.status.draft"))).toBeNull();
    expect(screen.getByRole("region", { name: tr("job-failure.stopped.title", { step: tr("work.stage.generate") }) }).textContent).toContain(tr("job-failure.stopped.next"));
    fireEvent.click(screen.getByRole("button", { name: kind === "photo" ? tr("projects.detail.retryPhoto") : tr("work.fail.retry") }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(JSON.parse(String(api.mock.calls[0]![1]!.body))).toMatchObject({ workId: "w1" });
  });

  it("yeniden çalışırken ya da durdurulmamış taslakta kutu çıkmaz", () => {
    expect(describeWorkFailure(baseWork({ stoppedAt: "t" }), { status: "running", stage: "generate" }, "tr")).toBeNull();
    expect(describeWorkFailure(baseWork(), { status: "draft", stage: "generate" }, "tr")).toBeNull();
  });
});

describe("WorkLivePanel polling", () => {
  it("polls after settlement, handles transient fetch error, stops on completion, and aborts on unmount", async () => {
    vi.useFakeTimers();
    let step = 0;
    const api = vi.fn(async () => {
      step++;
      if (step === 1) return json({}, 500);
      if (step === 2) {
        return json({
          work: baseWork({
            activity: [{ at: "2026-12-04T10:00:05.000Z", stage: "generate", level: "info", msg: "çalışıyor", text: msg("log.work.gwAttempt", { provider: "fal:a", capability: "t2i", attempt: 1, total: 1 }) }],
          }),
          job: { status: "running", label: "job.photo", log: [], startedAt: "t" },
          status: { status: "running", stage: "generate" },
        });
      }
      return json({
        work: baseWork({ done: { brief: "t", prompt: "t", generate: "t", review: "t" } }),
        job: { status: "done", label: "job.photo", log: [], startedAt: "t" },
        status: { status: "done" },
      });
    });
    vi.stubGlobal("fetch", api);

    const view = renderIn(
      <WorkLivePanel
        initialWork={baseWork()}
        initialJob={{ status: "running", label: "job.photo", log: [], startedAt: "t" }}
        initialStatus={{ status: "running", stage: "generate" }}
        title="Red bicycle"
        subtitle="Fotoğraf"
      />,
    );

    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByText(tr("work.fail.staleWarning"))).toBeTruthy();

    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.queryByText(tr("work.fail.staleWarning"))).toBeNull();
    expect(screen.getByText(/fal:a/)).toBeTruthy();

    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByText(tr("work.status.done"))).toBeTruthy();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it("ignores late poll responses after unmount", async () => {
    vi.useFakeTimers();
    let resolveFetch!: (res: Response) => void;
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((resolve) => {
      resolveFetch = resolve;
      init?.signal?.addEventListener("abort", () => resolve(json({}, 200)), { once: true });
    })));
    const view = renderIn(
      <WorkLivePanel
        initialWork={baseWork()}
        initialJob={{ status: "running", label: "job.photo", log: [], startedAt: "t" }}
        initialStatus={{ status: "running", stage: "generate" }}
        title="Unmount test"
        subtitle="Fotoğraf"
      />,
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    view.unmount();
    await act(async () => { resolveFetch(json({ work: baseWork(), job: null, status: { status: "done" } })); });
  });

  it("handles timeout aborts, missing status/job fallbacks, and manual retry from stalled panel", async () => {
    vi.useFakeTimers();
    let call = 0;
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ work: baseWork({ activeStage: "generate" }) }, 200);
      call++;
      if (call === 1) {
        return await new Promise<Response>((resolve) => {
          init?.signal?.addEventListener("abort", () => resolve(json({}, 408)), { once: true });
        });
      }
      if (call === 2) return json({ work: baseWork({ waitingFor: "review" }) });
      if (call === 3) return json({ work: baseWork({ lastError: { stage: "generate", message: "boom", at: "t" } }) });
      if (call === 4) return json({ work: baseWork(), job: { status: "running", label: "job.photo", log: [], startedAt: "t" } });
      return json({ work: baseWork({ done: { brief: "t", prompt: "t", generate: "t", review: "t" } }) });
    });
    vi.stubGlobal("fetch", api);

    const view = renderIn(
      <WorkLivePanel
        initialWork={baseWork({ activeStage: "generate", heartbeatAt: "2020-01-01T00:00:00.000Z" })}
        initialJob={null}
        initialStatus={{ status: "stalled", stage: "generate" }}
        title="Retry stalled"
        subtitle="Fotoğraf"
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: tr("work.fail.retry") }));
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(screen.getByText(tr("work.fail.staleWarning"))).toBeTruthy();

    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByText(tr("work.status.waiting"))).toBeTruthy();
    view.unmount();
    cleanup();

    call = 2;
    const view2 = renderIn(
      <WorkLivePanel
        initialWork={baseWork()}
        initialJob={{ status: "running", label: "job.photo", log: [], startedAt: "t" }}
        initialStatus={{ status: "running", stage: "generate" }}
        title="Error fallback"
        subtitle="Fotoğraf"
      />,
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByText(tr("work.status.error"))).toBeTruthy();
    view2.unmount();
    cleanup();

    call = 3;
    const view3 = renderIn(
      <WorkLivePanel
        initialWork={baseWork()}
        initialJob={{ status: "running", label: "job.photo", log: [], startedAt: "t" }}
        initialStatus={{ status: "running", stage: "generate" }}
        title="Done fallback"
        subtitle="Fotoğraf"
      />,
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByText(tr("work.status.running"))).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByText(tr("work.status.done"))).toBeTruthy();
    view3.unmount();
    cleanup();

    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_res, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })));
    const view4 = renderIn(
      <WorkLivePanel
        initialWork={baseWork()}
        initialJob={{ status: "running", label: "job.photo", log: [], startedAt: "t" }}
        initialStatus={{ status: "running", stage: "generate" }}
        title="Abort reject"
        subtitle="Fotoğraf"
      />,
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    await act(async () => { view4.unmount(); });
    cleanup();

    // CLI'da çalışıyor olabilecek takılmış işte (job yoksa bile) yoklama sürer ve tamamlanınca durur.
    let cliPoll = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      cliPoll++;
      return cliPoll === 1
        ? json({ work: baseWork({ activeStage: "generate" }), job: null, status: { status: "stalled", stage: "generate" } })
        : json({ work: baseWork({ done: { brief: "t", prompt: "t", generate: "t", review: "t" } }), job: null, status: { status: "done" } });
    }));
    const stalledView = renderIn(
      <WorkLivePanel
        initialWork={baseWork({ activeStage: "generate", heartbeatAt: "2020-01-01T00:00:00.000Z" })}
        initialJob={null}
        initialStatus={{ status: "stalled", stage: "generate" }}
        title="CLI stalled poll"
        subtitle="Fotoğraf"
      />,
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(cliPoll).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(cliPoll).toBe(2);
    expect(screen.getByText(tr("work.status.done"))).toBeTruthy();
    stalledView.unmount();
    cleanup();

    // VideoWorkActivity bağlı bölümün günlüğünü yoklar ve günceller (hata uyarısı, status/activity yokluğu ve done).
    let vPoll = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      vPoll++;
      if (vPoll === 1) return json({}, 500);
      if (vPoll === 2) {
        return json({
          work: baseWork({ kind: "video", input: { episodeId: "ep-1" } }),
          job: null,
          status: { status: "running", stage: "render" },
          activity: [{ at: "2026-12-04T10:00:05.000Z", stage: "render", level: "info", msg: "render completed" }],
        });
      }
      return json({
        work: baseWork({ kind: "video", input: { episodeId: "ep-1" }, done: { brief: "t", plan: "t", assets: "t", render: "t" } }),
        job: null,
      });
    }));
    const videoView = renderIn(
      <VideoWorkActivity
        initialWork={baseWork({ kind: "video", input: { episodeId: "ep-1" } })}
        initialJob={null}
        initialStatus={{ status: "running", stage: "brief" }}
        initialActivity={[]}
        episodeId="ep-1"
        title="Video Work"
      />,
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByText(tr("work.fail.staleWarning"))).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByText("render completed")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByText(tr("work.status.done"))).toBeTruthy();
    videoView.unmount();
  });
});
