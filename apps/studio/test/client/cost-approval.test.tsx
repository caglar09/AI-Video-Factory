// @vitest-environment happy-dom
import { costQuestion } from "@ys/core/cost";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CostRequest } from "@ys/core";
import type { WorkState } from "@ys/pipeline/light";
import { approveWorkCostRequest, CostApprovalCard } from "../../src/ui/cost-approval-card.tsx";
import { money } from "../../src/ui/kit/cost-line.tsx";
import { LimitNote } from "../../src/ui/limit-note.tsx";
import { WorkLivePanel } from "../../src/ui/work-activity-panel.tsx";
import { limitOf } from "../../src/lib/limit.ts";
import { en, json, renderIn, tr } from "./fixtures.tsx";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const request: CostRequest = { usd: 0.4, at: "x", spentUsd: 0, providerId: "fal:x", ceilingUsd: 0.5, unknownProviders: [] };
const approveButton = () => screen.getByRole("button", { name: tr("cost.approve.action") });
const click = () => act(async () => void fireEvent.click(approveButton()));

describe("harcama sınırı alanı", () => {
  it("yalnız pozitif sayı sınırdır", () => {
    expect(limitOf("2.5")).toBe(2.5);
    for (const value of ["", "0", "-1", "abc", undefined, null]) expect(limitOf(value)).toBeUndefined();
  });

  it("fiyat bildirmeyen servis yoksa not yazılmaz; bir ya da birkaç servis adıyla yazılır", () => {
    const { container } = renderIn(<LimitNote services={[]} />);
    expect(container.textContent).toBe("");
    cleanup();
    renderIn(<LimitNote services={["OmniRoute"]} />);
    expect(screen.getByText(tr("limit.unknown", { service: "OmniRoute" }))).toBeTruthy();
    cleanup();
    renderIn(<LimitNote services={["OmniRoute", "Yerel"]} />);
    expect(screen.getByText(tr("limit.unknownMany", { service: "OmniRoute ve Yerel" }))).toBeTruthy();
  });

});

describe("harcama onayı kartı", () => {
  it("tutarı sorar; hata kartta yazar; boş hata genel cümleyle yazılır", async () => {
    const approve = vi.fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("Tutar değişti"))
      .mockRejectedValueOnce("x")
      .mockResolvedValueOnce();
    renderIn(<CostApprovalCard request={{ ...request, unknownProviders: ["OmniRoute"] }} onApprove={approve} />);
    expect(document.body.textContent).toContain("0,40");
    expect(document.body.textContent).not.toContain("$0,00");
    expect(screen.getByText(tr("limit.unknown", { service: "OmniRoute" }))).toBeTruthy();
    await click();
    expect(screen.getByRole("alert").textContent).toBe("Tutar değişti");
    await click();
    expect(screen.getByRole("alert").textContent).toBe(tr("cost.approve.failed"));
    await click();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(approve).toHaveBeenCalledTimes(3);
  });

  it("tutarın tamamı fiyat bildirmeyen servisteyse $0 da ücretsiz de yazılmaz", () => {
    renderIn(<CostApprovalCard request={{ ...request, usd: 0, ceilingUsd: 0, unknownProviders: ["OmniRoute"], trial: true }} onApprove={async () => {}} />);
    expect(screen.getByText(tr("cost.approve.unpriced"))).toBeTruthy();
    // Servis adıyla yazılır; "sınır durduramaz" notu yerine onayın yalnız ona geçtiği söylenir.
    expect(document.body.textContent).toContain("OmniRoute");
    expect(screen.getByText(tr("cost.approve.noteUnpriced"))).toBeTruthy();
    expect(screen.queryByText(tr("limit.unknown", { service: "OmniRoute" }))).toBeNull();
    expect(document.body.textContent).not.toContain(money(0, "tr"));
    expect(document.body.textContent).not.toContain(tr("common.cost.none"));
  });

  it("hareketli çekimlerin fiyatı bildirilmiyorsa çekim sayısı ve fiyatın bilinmediği birlikte yazar", () => {
    for (const [locale, text] of [["tr", tr], ["en", en]] as const) {
      renderIn(<CostApprovalCard request={{ ...request, usd: 0, ceilingUsd: 0, unknownProviders: ["OmniRoute"], clips: { shots: 30, moving: 8 } }} onApprove={async () => {}} />, locale);
      expect(screen.getByText(text("cost.approve.clipsUnpriced", { total: 30, n: 8 }))).toBeTruthy();
      expect(document.body.textContent).not.toContain(money(0, locale));
      cleanup();
    }
  });

  it("hareket notlu video: ilk soru kliplerin sonra sorulacağını, ikincisi çekim sayısını yazar ve çekimleri açar", async () => {
    renderIn(<CostApprovalCard request={{ ...request, clipUpperUsd: 3 }} onApprove={async () => {}} onSeeShots={() => {}} />);
    expect(screen.getByText(tr("cost.approve.clipsLater", { amount: money(3, "tr") }))).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("cost.approve.seeShots") })).toBeNull();
    cleanup();
    const seeShots = vi.fn();
    const clips = { ...request, clips: { shots: 30, moving: 8 } };
    renderIn(<CostApprovalCard request={clips} onApprove={async () => {}} onSeeShots={seeShots} />);
    expect(screen.getByText(tr("cost.approve.clips", { total: 30, n: 8, amount: money(0.4, "tr") }))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("cost.approve.seeShots") }));
    expect(seeShots).toHaveBeenCalledOnce();
    cleanup();
    renderIn(<CostApprovalCard request={clips} onApprove={async () => {}} />);
    expect(screen.queryByRole("button", { name: tr("cost.approve.seeShots") })).toBeNull();
  });

  it("onay isteği görülen tutarı gönderir; sunucu hatasını taşır", async () => {
    const api = vi.fn(async (_url: string, _init?: RequestInit) => json({}));
    vi.stubGlobal("fetch", api);
    await approveWorkCostRequest("p1", "w1", request);
    expect(api.mock.calls[0]![0]).toBe("/api/projects/p1/works/w1");
    expect(JSON.parse(String(api.mock.calls[0]![1]!.body))).toEqual({ action: "approve-cost", usd: 0.4, question: costQuestion(request) });
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "bayat" }, 400)));
    await expect(approveWorkCostRequest("p1", "w1", request)).rejects.toThrow("bayat");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bozuk", { status: 500 })));
    await expect(approveWorkCostRequest("p1", "w1", request)).rejects.toThrow();
  });

  it("iş sayfasında: onay bekleyen iş kartı gösterir ve onaylar; iş sürerken göstermez", async () => {
    const work: WorkState = { id: "w1", projectId: "p1", kind: "photo", createdAt: "2026-12-22T10:00:00.000Z", input: { prompt: "x" }, done: {}, approved: {}, stats: {}, waitingFor: "cost", costRequest: request };
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toContain("/works/w1");
      return init?.method === "POST" ? json({ work }) : json({ work, job: { status: "running" } });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<WorkLivePanel initialWork={work} initialJob={null} initialStatus={{ status: "waiting", stage: "generate" }} title="İş" subtitle="alt" />);
    await click();
    expect(api.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    cleanup();
    renderIn(<WorkLivePanel initialWork={work} initialJob={{ status: "running", log: [], label: "job.photo", startedAt: "t" }} initialStatus={{ status: "running", stage: "generate" }} title="İş" subtitle="alt" />);
    expect(screen.queryByRole("button", { name: tr("cost.approve.action") })).toBeNull();
  });
});

describe("harcama onayı kartında önceki harcama", () => {
  it("daha önce harcama varsa birikimli toplamı ayrıca yazar", () => {
    renderIn(<CostApprovalCard request={{ ...request, spentUsd: 0.3 }} onApprove={async () => {}} />);
    expect(document.body.textContent).toContain("0,30");
    expect(document.body.textContent).toContain("0,80");
  });
});
