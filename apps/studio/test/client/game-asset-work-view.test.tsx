// @vitest-environment happy-dom
import { gameReviewSeen } from "@ys/core";
import { costQuestion } from "@ys/core/cost";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GameAssetWorkView } from "../../src/app/projects/[id]/works/[workId]/game-asset-work-view.tsx";
import { json, renderIn, tr } from "./fixtures.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const baseWork = { id: "w1", projectId: "p1", done: {}, approved: {}, input: {}, items: [] };
const running = { status: "running" as const, label: "job.gameAsset", log: [], startedAt: "2026-12-04T10:00:00.000Z" };

describe("oyun varlığı iş ayrıntısı", () => {
  it("omits an empty metadata separator after a zero cost", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ projects: [], characters: [] })));
    renderIn(<GameAssetWorkView initialWork={{ ...baseWork, items: [{ index: 0, status: "done", providerId: "fake:image", paidImageCostMicroUsd: 0 }] }} />);
    expect(screen.getByText(/\$0\.0000 · Kullanılan: fake:image/)).toBeTruthy();
  });

  it("fiyatı bilinmeyen öğede tutar yazmaz", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ projects: [], characters: [] })));
    renderIn(<GameAssetWorkView initialWork={{ ...baseWork, items: [{ index: 0, status: "done", providerId: "omni:x", paidImageCostMicroUsd: 0, priceKnown: false }] }} />);
    expect(screen.getByText(new RegExp(`${tr("limit.unpriced")} · Kullanılan: omni:x`))).toBeTruthy();
    // Başlıktaki toplam da tutar yazmaz.
    expect(screen.getByText(`${tr("gameAsset.cost")}: ${tr("limit.unpriced")}`)).toBeTruthy();
    expect(document.body.textContent).not.toContain("$0");
  });

  it("shows saved work errors and handles retry responses without a work form", async () => {
    const saved = { ...baseWork, waitingFor: "review", lastError: { message: "provider stopped" }, items: [{ index: 0, status: "failed" as const, paidImageCostMicroUsd: 1 }] };
    let attempts = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (init?.method === "POST" && attempts++ > 0) throw "retry offline";
      return json({ error: "retry rejected" }, 409);
    }));
    renderIn(<GameAssetWorkView initialWork={saved} />);
    await waitFor(() => expect(screen.getByText("Son hata: provider stopped")).toBeTruthy());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Seçilenleri açıkça yeniden dene" })));
    await waitFor(() => expect(screen.getByText("retry rejected")).toBeTruthy());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Seçilenleri açıkça yeniden dene" })));
    await waitFor(() => expect(screen.getByText("İş tamamlanamadı.")).toBeTruthy());
  });

  it("harcama onayı bekleyen iş tutarı sorar; onay görülen tutarla gider", async () => {
    const costRequest = { usd: 0.4, at: "x", spentUsd: 0, providerId: "fal:x", ceilingUsd: 0.5, unknownProviders: [] };
    const saved = { ...baseWork, waitingFor: "cost", costRequest };
    const api = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? json({ work: saved }) : json({ projects: [], characters: [] }));
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetWorkView initialWork={saved} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: tr("cost.approve.action") })));
    const sent = api.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(sent[0]).toBe("/api/projects/p1/works/w1");
    expect(JSON.parse(String(sent[1]!.body))).toEqual({ action: "approve-cost", usd: 0.4, question: costQuestion(costRequest) });
    expect(screen.queryByRole("button", { name: tr("cost.approve.action") })).toBeNull();
  });

  it("reddedilen harcama onayında kayıt yeniden okunur ve güncel soru gösterilir; okunamazsa eldeki kalır", async () => {
    const costRequest = { usd: 0.4, at: "x", spentUsd: 0, providerId: "fal:x", ceilingUsd: 0.5, unknownProviders: [] };
    const saved = { ...baseWork, waitingFor: "cost", costRequest };
    let reads: Array<() => Response> = [
      () => json({ work: { ...saved, costRequest: { ...costRequest, usd: 0.9, ceilingUsd: 1.13 } } }),
      () => json({ error: "yok" }, 404),
      () => { throw new Error("offline"); },
    ];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ error: "Harcama sorusu değişti" }, 409);
      return url === "/api/projects/p1/works/w1" ? reads.shift()!() : json({ projects: [], characters: [] });
    }));
    renderIn(<GameAssetWorkView initialWork={saved} />);
    for (let i = 0; i < 3; i++) {
      await act(async () => fireEvent.click(screen.getByRole("button", { name: tr("cost.approve.action") })));
      await waitFor(() => expect(screen.getByText("Harcama sorusu değişti")).toBeTruthy());
      expect(screen.getByRole("heading", { name: tr("cost.approve.title", { amount: "$0,90" }) })).toBeTruthy();
    }
    expect(reads).toEqual([]);
  });

  it("onay görülen görsellerle gider; reddedilince güncel liste gösterilir", async () => {
    const item = { index: 0, status: "review" as const, paidImageCostMicroUsd: 0, outputKey: "eski.png", transparencyKey: "eski-temiz.png" };
    const saved = { ...baseWork, waitingFor: "review", items: [item] };
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ error: "Görseller değişti" }, 409);
      return url === "/api/projects/p1/works/w1" ? json({ work: { ...saved, items: [{ ...item, outputKey: "yeni.png" }] } }) : json({ projects: [], characters: [] });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetWorkView initialWork={saved} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Onayla" })));
    await waitFor(() => expect(screen.getByText("Görseller değişti")).toBeTruthy());
    const sent = api.mock.calls.find(([, init]) => init?.method === "POST")!;
    expect(JSON.parse(String(sent[1]!.body))).toEqual({ approve: "review", seen: gameReviewSeen([item]) });
    expect(screen.getByAltText(tr("gameAsset.original")).getAttribute("src")).toContain("yeni.png");
  });

  it("shows approval failures and saved work pages without item records", async () => {
    const saved = { ...baseWork, waitingFor: "review", items: undefined };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? json({ error: "approval rejected" }, 409) : json({ projects: [], characters: [] })));
    renderIn(<GameAssetWorkView initialWork={saved} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Onayla" })));
    await waitFor(() => expect(screen.getByText("approval rejected")).toBeTruthy());
  });

  it("PR 63 incelemesi: iş başlığı tek adı olduğu gibi, hiç ad yoksa varsayılan başlığı gösterir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ projects: [], characters: [] })));
    const one = renderIn(<GameAssetWorkView initialWork={{ ...baseWork, id: "w-one", input: { names: ["Tek"] } }} />);
    expect(screen.getByRole("heading", { level: 1, name: "Tek" })).toBeTruthy();
    one.unmount();
    renderIn(<GameAssetWorkView initialWork={{ ...baseWork, id: "w-none", input: { names: [] } }} />);
    expect(screen.getByRole("heading", { name: tr("gameAsset.workTitle") })).toBeTruthy();
  });

  it("onay kaydedilince kırmızı hata değil durum notu gösterir; onay düğmesi öğelerin üstünde; başlıkta ham kimlik yok", async () => {
    const items = Array.from({ length: 3 }, (_, index) => ({ index, status: "review" as const, paidImageCostMicroUsd: 0 }));
    const saved = { ...baseWork, id: "w-raw-id-123", waitingFor: "review", items, input: { names: ["Kılıç", "Kalkan"] } };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? json({ work: saved }) : json({ projects: [], characters: [] })));
    renderIn(<GameAssetWorkView initialWork={saved} />);
    expect(screen.getByRole("heading", { name: "Kılıç +1" }).getAttribute("title")).toBe("w-raw-id-123");
    expect(screen.queryByText("w-raw-id-123")).toBeNull();
    const approve = screen.getByRole("button", { name: "Onayla" });
    const firstItem = screen.getAllByRole("heading", { level: 2 })[0]!;
    expect(approve.compareDocumentPosition(firstItem) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await act(async () => fireEvent.click(approve));
    const note = await screen.findByText("Onay kaydedildi; iş sürdürülüyor.");
    expect(note.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("uses the localized approval fallback for non-Error failures", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw "offline";
      return json({ projects: [], characters: [] });
    }));
    renderIn(<GameAssetWorkView initialWork={{ ...baseWork, waitingFor: "review" }} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Onayla" })));
    await waitFor(() => expect(screen.getByText("İş tamamlanamadı.")).toBeTruthy());
  });

  it("shows the approved atlas preview and separate download links", async () => {
    const saved = { ...baseWork, done: { export: "now" }, input: { atlasId: "stable-atlas" } };
    vi.stubGlobal("fetch", vi.fn(async () => json({ projects: [], characters: [] })));
    renderIn(<GameAssetWorkView initialWork={saved} />);
    expect(screen.getByAltText("Sprite atlası önizlemesi").getAttribute("src")).toBe("/api/projects/p1/works/w1/atlas/preview");
    expect(screen.getByRole("link", { name: "Manifesti indir" }).getAttribute("href")).toBe("/api/projects/p1/works/w1/atlas/manifest");
    expect(screen.getByRole("link", { name: "Sprite sheet indir" }).getAttribute("href")).toBe("/api/projects/p1/works/w1/atlas/sheet");
    expect(screen.getByRole("link", { name: "Önizlemeyi indir" }).getAttribute("href")).toBe("/api/projects/p1/works/w1/atlas/preview");
  });

  it("polls in-progress initialWork until it reaches review and renders unclipped cleaned previews", async () => {
    let polls = 0;
    const running = { ...baseWork, done: {}, items: [], lastError: { stage: "generate", message: "old failure", at: "t" } };
    const ready = {
      ...baseWork,
      done: { brief: "now", prompt: "now", generate: "now", transparency: "now" },
      waitingFor: "review",
      items: [{ index: 0, status: "review" as const, outputKey: "a/orig.png", transparencyKey: "a/clean.png", paidImageCostMicroUsd: 100 }],
    };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (url === "/api/projects/p1/works/w1") {
        polls++;
        return json({ work: polls === 1 ? running : ready, job: polls === 1 ? { status: "running" } : null });
      }
      return json({}, 404);
    }));
    renderIn(<GameAssetWorkView initialWork={running} initialJob={{ status: "running", label: "job.gameAsset", log: [], startedAt: "2026-12-04T10:00:00.000Z" }} initialStatus={{ status: "error", stage: "generate" }} />);
    expect(screen.getByText("İş çalışıyor")).toBeTruthy();
    expect(screen.queryByText("Son hata: old failure")).toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "Onayla" })).toBeTruthy(), { timeout: 4000 });
    expect(polls).toBe(2);
    const white = screen.getByAltText("Beyaz zemin");
    const dark = screen.getByAltText("Koyu zemin");
    expect(white.className).toContain("h-28");
    expect(white.className).toContain("min-h-0");
    expect(white.className).toContain("object-contain");
    expect(dark.className).toContain("h-28");
    expect(dark.className).toContain("object-contain");
  });

  it("ignores a completed poll after the work page unmounts", async () => {
    vi.useFakeTimers();
    let resolveWork!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn((url: string) => url === "/api/projects/p1/works/w1"
      ? new Promise<Response>((resolve) => { resolveWork = resolve; })
      : Promise.resolve(json({ projects: [], characters: [] }))));
    const view = renderIn(<GameAssetWorkView initialWork={{ ...baseWork, done: {}, items: [] }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    view.unmount();
    await act(async () => { resolveWork(json({ work: { ...baseWork, done: { export: "now" } }, job: null })); await Promise.resolve(); });
  });

  it("ignores a rejected poll after the work page unmounts", async () => {
    vi.useFakeTimers();
    let rejectWork!: (error: unknown) => void;
    vi.stubGlobal("fetch", vi.fn((url: string) => url === "/api/projects/p1/works/w1"
      ? new Promise<Response>((_, reject) => { rejectWork = reject; })
      : Promise.resolve(json({ projects: [], characters: [] }))));
    const view = renderIn(<GameAssetWorkView initialWork={{ ...baseWork, done: {}, items: [] }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    view.unmount();
    await act(async () => { rejectWork("offline"); await Promise.resolve(); });
  });

  it("shows stalled status when heartbeat expired and triggers onStarted via WorkFailureSummary retry", async () => {
    const stalled = { ...baseWork, done: {}, activeStage: "generate", heartbeatAt: "2020-01-01T00:00:00.000Z", items: [] };
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/projects") return json({ projects: [] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (url.endsWith("/works") && init?.method === "POST") return json({ work: { ...stalled, heartbeatAt: new Date().toISOString() }, job: { status: "running" } }, 200);
      return json({ work: stalled });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetWorkView initialWork={stalled} />);
    expect(screen.getAllByText(/takılmış olabilir/).length).toBeGreaterThan(0);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Yeniden dene" })); });
    await waitFor(() => expect(api.mock.calls.some(([u, init]) => String(u).endsWith("/works") && init?.method === "POST")).toBe(true));
  });

  it("süren işi yoklar; yoklama başarısız olunca Türkçe nedeni yazar", async () => {
    let polls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => (++polls === 1 ? json({ work: baseWork, job: { status: "running" } }) : json({}, 500))));
    renderIn(<GameAssetWorkView initialWork={baseWork} />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(tr("gameAsset.loadFailed")), { timeout: 4000 });
    expect(polls).toBe(2);
  });

  it("Error olmayan yoklama hatasında da Türkçe nedeni yazar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw "status offline"; }));
    renderIn(<GameAssetWorkView initialWork={baseWork} />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(tr("gameAsset.loadFailed")), { timeout: 2000 });
  });

  it.each([
    ["ham ileti", { ...baseWork, lastError: { message: "provider stopped" } }, "provider stopped"],
    ["genel ileti", baseWork, "İş tamamlanamadı."],
  ])("iş hata verince yoklamayı bırakır: %s", async (_name, failed, message) => {
    const api = vi.fn(async () => json({ work: failed, job: { status: "error" } }));
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetWorkView initialWork={baseWork} initialJob={running} />);
    await waitFor(() => expect(screen.getAllByRole("alert")[0]!.textContent).toContain(message), { timeout: 2000 });
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("kabul edilen yanıt kayıtlı iş taşımıyorsa hata yazar", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 201)));
    renderIn(<GameAssetWorkView initialWork={{ ...baseWork, waitingFor: "review" }} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Onayla" })));
    await waitFor(() => expect(screen.getByText("İş tamamlanamadı.")).toBeTruthy());
  });

  it("durum gelmeden biten işi taslak sayar ve saydamlık denetiminin notunu yazar", async () => {
    const item = { index: 0, status: "done" as const, paidImageCostMicroUsd: 0, transparencyIssues: ["halo"] };
    vi.stubGlobal("fetch", vi.fn(async () => json({ work: { ...baseWork, items: [item] }, job: null })));
    renderIn(<GameAssetWorkView initialWork={baseWork} />);
    await waitFor(() => expect(screen.getByText(new RegExp(`${tr("gameAsset.qc")}: halo`))).toBeTruthy(), { timeout: 2000 });
    expect(screen.getByText("Taslak")).toBeTruthy();
  });
});
