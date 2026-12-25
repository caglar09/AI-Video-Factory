// @vitest-environment happy-dom
// Oyun varlığının öğe öğe incelemesi (F13, §6.13): kusurlu öğe işaretsiz gelir, seçilenler onaylanır.
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameReviewGrid } from "../../src/app/library/[itemId]/game-review.tsx";
import type { GameReview } from "../../src/app/library/[itemId]/result-types.ts";
import { json, renderIn } from "./fixtures.tsx";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const KEY = `gallery/blobs/${"a".repeat(64)}.png`;
const review: GameReview = {
  waiting: true,
  approvable: true,
  seen: "gorulen",
  items: [
    { index: 0, name: "Altın", issues: [], unfinished: false, key: KEY, original: KEY },
    { index: 1, name: "Anahtar", issues: ["background"], unfinished: false, key: KEY },
    { index: 2, name: "İksir", issues: [], unfinished: true },
  ],
};
const work = { projectId: "p1", id: "w1" };

let fail: boolean;
let api: ReturnType<typeof vi.fn>;
const posts = () => api.mock.calls.map(([url, init]) => [url, JSON.parse(String(init.body))]);

beforeEach(() => {
  fail = false;
  api = vi.fn(async () => (fail ? json({ error: "Sınır yetmez" }, 400) : json({})));
  vi.stubGlobal("fetch", api);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.refresh.mockReset();
});

const box = (name: string) => screen.getByRole("checkbox", { name: `${name} öğesini seç` }) as HTMLInputElement;

describe("GameReviewGrid", () => {
  it("kusursuz öğe işaretli gelir; seçilenler onaylanıp iş sürdürülür", async () => {
    renderIn(<GameReviewGrid work={work} review={review} running={false} />);
    expect([box("Altın").checked, box("Anahtar").checked, box("İksir").checked, box("İksir").disabled]).toEqual([true, false, false, true]);
    expect(screen.getByText("Zemini kalmış")).toBeTruthy();
    expect(screen.getByText("Çizilemedi")).toBeTruthy();
    fireEvent.click(box("Anahtar"));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Seçtiklerimi onayla, 2" })); });
    expect(posts()).toEqual([
      ["/api/projects/p1/works/w1", { action: "approve-items", indices: [0, 1], seen: "gorulen" }],
      ["/api/projects/p1/works", { workId: "w1" }],
    ]);
    expect(router.refresh).toHaveBeenCalled();
  });

  it("yeni gelen resim eski işareti taşımaz; reddedilen onay işi başlatmaz ve sayfayı yeniler", async () => {
    const view = renderIn(<GameReviewGrid work={work} review={review} running={false} />);
    fireEvent.click(box("Anahtar"));
    const redrawn = { ...review, seen: "yeni", items: review.items.map((item) => (item.index === 1 ? { ...item, key: `gallery/blobs/${"b".repeat(64)}.png` } : item)) };
    view.rerender(<GameReviewGrid work={work} review={redrawn} running={false} />);
    expect(box("Anahtar").checked).toBe(false);
    fail = true;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Seçtiklerimi onayla, 1" })); });
    expect(posts()).toEqual([["/api/projects/p1/works/w1", { action: "approve-items", indices: [0], seen: "yeni" }]]);
    expect(router.refresh).toHaveBeenCalled();
  });

  it("tek öğeyi yeniden çizdirir; hata nedenini söyler", async () => {
    renderIn(<GameReviewGrid work={work} review={review} running={false} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "İksir öğesini yeniden çiz" })); });
    expect(posts()).toEqual([["/api/projects/p1/works", { workId: "w1", retryItems: [2] }]]);
    fail = true;
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Altın öğesini yeniden çiz" })); });
    expect(screen.getByRole("alert").textContent).toContain("Sınır yetmez");
  });

  it("sürerken işaretler ve düğmeler kilitli", () => {
    renderIn(<GameReviewGrid work={work} review={{ ...review, waiting: false, approvable: false }} running />);
    expect(box("Altın").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Seçtiklerimi onayla/ })).toBeNull();
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("yeniden çizim olmadıysa nedeni gösterir, hazır öğeler yine onaylanır", () => {
    renderIn(<GameReviewGrid work={work} review={{ ...review, waiting: false, error: { message: "Sınır yetmez" } }} running={false} />);
    expect(screen.getByRole("alert").textContent).toContain("Sınır yetmez");
    expect(box("Altın").disabled).toBe(false);
    expect((screen.getByRole("button", { name: "Seçtiklerimi onayla, 1" }) as HTMLButtonElement).disabled).toBe(false);
  });
});
