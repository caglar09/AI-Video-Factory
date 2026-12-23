// @vitest-environment happy-dom
// Sonuç ekranı incelemesi ve model seçicinin seyrek yolları (yeni arayüz kapsam tamamlaması).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OpenAiProviderConfig } from "@ys/core/openai-providers";
import { GameReviewGrid } from "../../src/app/library/[itemId]/game-review.tsx";
import { ResultView } from "../../src/app/library/[itemId]/result-view.tsx";
import type { GameReview, ResultData } from "../../src/app/library/[itemId]/result-types.ts";
import { pickerOptions } from "../../src/app/models/model-picker.tsx";
import { useCatalog } from "../../src/app/models/use-catalog.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/library/x" }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); router.refresh.mockReset(); });

const work = { projectId: "p1", id: "w1" };
const review = (over: Partial<GameReview> = {}): GameReview => ({
  waiting: true,
  approvable: true,
  items: [{ index: 0, name: "Altın", issues: ["blurry"], unfinished: false }],
  ...over,
});
const redraw = () => screen.getByRole("button", { name: tr("result.game.redrawItem", { name: "Altın" }) });

describe("GameReviewGrid seyrek yolları", () => {
  it("bilinmeyen kusur genel sözle, resmi olmayan öğe boş kutuyla gösterilir; iş sürerken sayfa yenilenir", () => {
    vi.useFakeTimers();
    renderIn(<GameReviewGrid work={work} review={review()} running />);
    expect(screen.getByText(tr("result.game.issue.other"))).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
    fireEvent.click(screen.getByText(tr("result.game.bg.original")));
    expect(screen.queryByRole("img")).toBeNull();
    act(() => void vi.advanceTimersByTime(3000));
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("gövdesiz ret durum kodunu yazar; süren istek varken ikinci istek gitmez", async () => {
    let answer!: (response: Response) => void;
    const api = vi.fn(() => new Promise<Response>((resolve) => { answer = resolve; }));
    vi.stubGlobal("fetch", api);
    renderIn(<GameReviewGrid work={work} review={review()} running={false} />);
    const button = redraw() as HTMLButtonElement;
    act(() => { button.click(); button.click(); });
    expect(api).toHaveBeenCalledTimes(1);
    await act(async () => answer(new Response("html", { status: 502 })));
    expect(screen.getByRole("alert").textContent).toBe(tr("result.game.failed", { reason: "502" }));
  });

  it("maliyet onayı tutarı gönderir ve sayfayı yeniler", async () => {
    const api = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", api);
    renderIn(<GameReviewGrid work={work} review={review({ cost: { usd: 1_000_000, ceilingUsd: 1_250_000, spentUsd: 0, unknownProviders: [], providerId: "s", at: "2026-12-22T12:00:00.000Z" } })} running={false} />);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: tr("cost.approve.action") })));
    expect(api).toHaveBeenCalledWith("/api/projects/p1/works/w1", expect.objectContaining({ body: JSON.stringify({ action: "approve-cost", usd: 1_000_000 }) }));
    expect(router.refresh).toHaveBeenCalled();
  });

  it("sonuç ekranı inceleme varsa ızgarayı açar", () => {
    const data: ResultData = {
      id: "i1", kind: "game-asset", sourceKind: "game-asset", media: "image", key: "gallery/blobs/x.png", mimeType: "image/png",
      createdAt: "2026-12-23T09:00:00.000Z", upload: false, home: "p1", projects: [{ id: "p1", name: "P" }],
      cost: { kind: "known", micros: 0 }, prompt: { text: "x" },
      characters: [], thumbs: [], recent: false, work,
      game: { tiles: [], sheet: false, running: false, review: review() },
    } as ResultData;
    renderIn(<ResultView data={data} now={0} ask={false} />);
    expect(redraw()).toBeTruthy();
  });
});

describe("model seçici ve katalog", () => {
  it("yalnız kullanılabilir, sohbet modeli olan OpenAI uyumlu servisler listelenir", () => {
    const provider = (over: object) => ({ id: "p", label: "Yerel", enabled: true, billing: { kind: "local" }, capabilities: { chat: true }, models: { chat: ["m"] }, ...over }) as unknown as OpenAiProviderConfig;
    const list = [provider({}), provider({ id: "off", enabled: false }), provider({ id: "nochat", capabilities: {} }), provider({ id: "empty", models: {} }), provider({ id: "none", models: { chat: [] } })];
    expect(pickerOptions([], "Claude", list, [])).toEqual([{ value: "openai:p:m", label: "m", group: "Yerel" }]);
  });

  it("katalog okunamazsa hata verir; ilk değer verilmişse istemez", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    let seen: ReturnType<typeof useCatalog> | undefined;
    const Probe = ({ initial }: { initial?: Parameters<typeof useCatalog>[0] }) => { seen = useCatalog(initial); return null; };
    await act(async () => void render(<Probe />));
    expect(seen!.error).toBe(true);
    cleanup();
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    const initial = { claude: [] } as unknown as Parameters<typeof useCatalog>[0];
    await act(async () => void render(<Probe initial={initial} />));
    expect(seen!.catalog).toBe(initial);
    expect(spy).not.toHaveBeenCalled();
  });
});
