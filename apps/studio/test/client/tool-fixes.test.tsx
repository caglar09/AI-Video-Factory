// @vitest-environment happy-dom
// Fiyatlar yalnız güncel girdi için gösterilir; hakkı dolan fotoğraf ücretli yeni çizimi açıkça sorar.
import { act, cleanup, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useQuote } from "../../src/app/studio/use-quote.ts";
import { refsSentence } from "../../src/app/studio/panel-common.tsx";
import { PhotoRetryButton } from "../../src/app/projects/[id]/photo-retry-button.tsx";
import { cardOf } from "../../src/app/studio/feed.tsx";
import type { FeedItem } from "../../src/lib/studio-feed-types.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useQuote", () => {
  it("girdi değişince eski tutar kalmaz; cevap alınamazsa failed olur", async () => {
    let fail: "no" | "status" | "throw" = "no";
    vi.stubGlobal("fetch", vi.fn(async () => {
      if (fail === "throw") throw new Error("kapalı");
      return json({ totalUsd: 1 }, fail === "status" ? 500 : 200);
    }));
    const hook = renderHook(({ body }: { body?: string }) => useQuote<{ totalUsd: number }>(body), { initialProps: { body: "a" } as { body?: string } });
    await waitFor(() => expect(hook.result.current.value).toEqual({ totalUsd: 1 }));
    for (const [body, mode] of [["b", "status"], ["c", "throw"]] as const) {
      fail = mode;
      hook.rerender({ body });
      expect(hook.result.current).toEqual({ value: undefined, failed: false });
      await waitFor(() => expect(hook.result.current.failed).toBe(true));
      expect(hook.result.current.value).toBeUndefined();
    }
    hook.rerender({});
    expect(hook.result.current).toEqual({ value: undefined, failed: false });
  });

  it("eskiyen isteğin sonucu yazılmaz", async () => {
    let reject: (error: Error) => void = () => {};
    let resolve: (value: Response) => void = () => {};
    const api = vi.fn().mockImplementationOnce(() => new Promise<Response>((_, r) => { reject = r; }))
      .mockImplementationOnce(() => new Promise<Response>((r) => { resolve = r; }))
      .mockImplementation(async () => json({ totalUsd: 2 }));
    vi.stubGlobal("fetch", api);
    const hook = renderHook(({ body }) => useQuote<{ totalUsd: number }>(body), { initialProps: { body: "a" } });
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    hook.rerender({ body: "b" });
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    hook.rerender({ body: "c" });
    await waitFor(() => expect(hook.result.current.value).toEqual({ totalUsd: 2 }));
    await act(async () => { reject(new Error("geç")); resolve(json({ totalUsd: 1 })); });
    expect(hook.result.current).toEqual({ value: { totalUsd: 2 }, failed: false });
  });

  it("referans cümlesi sınır biliniyorsa onu yazar", () => {
    expect(refsSentence({ needed: 3, max: 1 }, tr)).toContain("en çok 1");
    expect(refsSentence({ needed: 3 }, tr)).toContain("bağlı resim servisleri");
  });
});

describe("hakkı dolan fotoğraf işi", () => {
  const input = { photoOutputs: [{ index: 0, passed: false, draws: 3 }], resolvedPrompts: ["a", "b"], aspectRatio: "1:1", budgetUsd: 1 };

  it("tutar gelmeden düğme kapalıdır; gelince açık seçim gönderilir", async () => {
    const api = vi.fn(async (url: string, _init?: RequestInit) => json(url === "/api/estimate" ? { providerId: "fal:flux", totalUsd: 0.08, priceKnown: true } : { work: { id: "w" } }));
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoRetryButton projectId="p" workId="w" initialBudgetUsd={1} input={input} />);
    const button = screen.getByRole("button", { name: "Yeni çizim yaptır" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(screen.getByText(/Yeni çizim: .*\$0[.,]08/)).toBeTruthy();
    // Hakkı dolan kare ile henüz çizilmemiş kare sayılır.
    expect(JSON.parse(String(api.mock.calls[0]![1]!.body))).toMatchObject({ kind: "photo", mode: "batch", batchPrompts: ["-", "-"] });
    await act(async () => fireEvent.click(button));
    expect(JSON.parse(String(api.mock.calls.at(-1)![1]!.body))).toEqual({ workId: "w", budgetUsd: 1, newAttempt: true });
  });

  it.each([
    [{ providerId: null, totalUsd: null }, "Resim çizebilen bağlı servis yok."],
    [{ providerId: null, totalUsd: null, tooManyRefs: { needed: 3, max: 1 } }, "en çok 1"],
    [undefined, "Tutar hesaplanamadı."],
  ])("tutar yoksa nedeni yazılır ve düğme kapalı kalır (%#)", async (answer, sentence) => {
    vi.stubGlobal("fetch", vi.fn(async () => json(answer ?? {}, answer ? 200 : 500)));
    renderIn(<PhotoRetryButton projectId="p" workId="w" initialBudgetUsd={1} input={{ photoOutputs: input.photoOutputs }} />);
    await waitFor(() => expect(screen.getByText(new RegExp(sentence))).toBeTruthy());
    expect((screen.getByRole("button", { name: "Yeni çizim yaptır" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("işler akışındaki kart sürdürmek yerine iş sayfasını açar", () => {
    const item = { id: "w", projectId: "p", kind: "photo", card: "error", href: "/x", title: "t", outputs: [], choiceHref: "/projects/p/works/w?detail=1" } as unknown as FeedItem;
    const card = cardOf(item, tr, "tr", Date.now(), { retry: vi.fn() } as never);
    expect(card.primary).toMatchObject({ id: "open", href: "/projects/p/works/w?detail=1" });
  });
});
