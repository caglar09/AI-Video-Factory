import { describe, expect, it, vi } from "vitest";
import { trText, usd } from "@ys/core";
import { CostApprovalRequiredError, InMemoryLedger, MediaGateway, type PriceRule, type ProviderAdapter } from "@ys/media-gateway";
import { listenCost, listenWord } from "../src/listen.ts";
import { makeState, MemStore } from "./pipeline-harness.ts";

/** Sahte ses sağlayıcısı: ağa çıkmaz, para harcamaz. */
function voice(id: string, price: PriceRule, over: { local?: boolean; billing?: ProviderAdapter["billing"]; quota?: boolean; capability?: "tts" | "tts_timestamps" } = {}) {
  const generate = vi.fn(async () => ({ files: [{ bytes: new TextEncoder().encode(id), mimeType: "audio/mpeg" }] }));
  const adapter: ProviderAdapter = {
    id, local: over.local ?? false, ...(over.billing ? { billing: over.billing } : {}), capabilities: [over.capability ?? "tts"],
    limits: {}, qualityPrior: 0.5, price, generate, ...(over.quota ? { quota: async () => ({ used: 0, limit: 100 }) as never } : {}),
  };
  return { adapter, generate };
}
function setup(...providers: ProviderAdapter[]) {
  const ledger = new InMemoryLedger(), store = new MemStore();
  return { ledger, gateway: new MediaGateway({ providers, store, ledger }) };
}
const PAID: PriceRule = { unit: "per_1k_chars", usd: 100 };

describe("tek kelimeyi dinleme", () => {
  it("tutarı çağrı yapmadan söyler: yerel, abonelik, kota ve bildirilmeyen fiyat", async () => {
    const state = makeState();
    const local = voice("local:say", { unit: "free" }, { local: true });
    expect(await listenCost(state, setup(local.adapter).gateway, "hazreti")).toEqual({ usd: 0, priceKnown: true, unknownProviders: [], paidBy: "local" });
    const plan = voice("cli:tts", { unit: "free" }, { billing: "subscription" });
    expect(await listenCost(state, setup(plan.adapter).gateway, "hazreti")).toEqual({ usd: 0, priceKnown: true, unknownProviders: [], paidBy: "subscription" });
    const free = voice("free:tts", { unit: "free" });
    expect(await listenCost(state, setup(free.adapter).gateway, "hazreti")).toEqual({ usd: 0, priceKnown: true, unknownProviders: [] });
    const quota = voice("elevenlabs:tts", PAID, { quota: true });
    expect(await listenCost(state, setup(quota.adapter).gateway, "hazreti")).toEqual({ usd: 0.7, priceKnown: true, unknownProviders: [], chars: 7 });
    const unknown = voice("omniroute:tts", { unit: "unknown" });
    expect(await listenCost(state, setup(unknown.adapter).gateway, "hazreti")).toEqual({ usd: 0, priceKnown: false, unknownProviders: ["omniroute:tts"] });
    for (const provider of [local, plan, free, quota, unknown]) expect(provider.generate).not.toHaveBeenCalled();
  });

  it("ses aşamasının sağlayıcısını seçer: zamanlı okuyan önce, seçilmiş ses sağlayıcısı sabit", async () => {
    const plain = voice("a:tts", { unit: "free" }), timed = voice("b:tts", { unit: "free" }, { capability: "tts_timestamps" });
    const { gateway } = setup(plain.adapter, timed.adapter);
    await listenWord({ state: makeState(), gateway, ledger: new InMemoryLedger(), text: "bir" });
    expect(timed.generate).toHaveBeenCalledOnce();
    await listenWord({ state: makeState({}, { voiceProviderId: "a:tts" }), gateway, ledger: new InMemoryLedger(), text: "iki" });
    expect(plain.generate).toHaveBeenCalledOnce();
    await expect(listenCost(makeState(), setup().gateway, "bir")).rejects.toThrow();
  });

  it("aynı kelime ikinci kez önbellekten gelir", async () => {
    const free = voice("free:tts", { unit: "free" }), made = setup(free.adapter), state = makeState();
    const first = await listenWord({ state, ...made, text: "hazreti" });
    expect(first.key).toMatch(/^assets\//);
    expect(await listenWord({ state, ...made, text: "hazreti" })).toEqual(first);
    expect(free.generate).toHaveBeenCalledOnce();
  });

  it("ücretli sesi yalnız ekranda görülen tutarla çağırır", async () => {
    const paid = voice("paid:tts", PAID), made = setup(paid.adapter);
    const state = makeState({ budgetUsd: undefined });
    await expect(listenWord({ state, ...made, text: "hazreti" })).rejects.toThrow(CostApprovalRequiredError);
    await expect(listenWord({ state, ...made, text: "hazreti", approvedUsd: 0.1 })).rejects.toSatisfy((error: Error) => trText((error as never as { text: never }).text).length > 0);
    expect(paid.generate).not.toHaveBeenCalled();
    await listenWord({ state, ...made, text: "hazreti", approvedUsd: 0.7 });
    expect(paid.generate).toHaveBeenCalledOnce();
    expect(await made.ledger.spent(state.id)).toBe(usd(0.7));
  });

  it("videonun bütçesini aşmaz", async () => {
    const paid = voice("paid:tts", PAID), made = setup(paid.adapter);
    await expect(listenWord({ state: makeState({ budgetUsd: 0.5 }), ...made, text: "hazreti", approvedUsd: 0.7 })).rejects.toThrow();
    expect(paid.generate).not.toHaveBeenCalled();
    await listenWord({ state: makeState({ budgetUsd: 3 }), ...made, text: "hazreti", approvedUsd: 0.7 });
    expect(paid.generate).toHaveBeenCalledOnce();
  });
});
