import { describe, expect, it, vi } from "vitest";
import { approvalCapUsd, formatUsd, markUnpriced, spendLabel, UNPRICED_LABEL, usd, type Capability } from "@ys/core";
import { MemStore } from "../../pipeline/test/pipeline-harness.ts";
import { AllProvidersFailedError, MediaGateway, type GatewayEvent } from "../src/gateway.ts";
import { groupCosts, InMemoryLedger, unpricedCalls } from "../src/ledger.ts";
import { buildOpenAiCompatProviders } from "../src/registry.ts";
import { billingOfAdapter, routingFromSettings } from "../src/router.ts";
import type { GenerationRequest, PriceRule, ProviderAdapter } from "../src/types.ts";

/* Sahte sağlayıcılar: ağa çıkılmaz, para harcanmaz. */
const calls: string[] = [];
function provider(id: string, price: PriceRule, o: { billing?: ProviderAdapter["billing"]; fail?: boolean; quality?: number } = {}): ProviderAdapter {
  return {
    id, local: false, capabilities: ["t2i"] as Capability[], limits: {}, qualityPrior: o.quality ?? 0.8, price,
    ...(o.billing ? { billing: o.billing } : {}),
    async generate() {
      calls.push(id);
      if (o.fail) throw new Error("çöktü");
      return { files: [{ bytes: new TextEncoder().encode(`${id}${calls.length}`), mimeType: "image/png" }] };
    },
  };
}
const req: GenerationRequest = { capability: "t2i", quality: "draft", prompt: "p" };
const run = { policy: { tier: "economy" as const }, episodeId: "e1" };

describe("otomatik sırada ücretli yedek", () => {
  it("sınır yeterli olsa bile ayar kapalıyken ağ geçidi ücretli yedeği çağırmaz", async () => {
    calls.length = 0;
    const providers = [provider("p:free", { unit: "free" }, { fail: true }), provider("p:paid", { unit: "per_output", usd: 0.2 })];
    const gateway = new MediaGateway({ providers, store: new MemStore(), ledger: new InMemoryLedger(), routing: () => undefined });
    await expect(gateway.generate(req, { ...run, budgetCapMicros: usd(5) })).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(calls).toEqual(["p:free"]);
  });

  it("işe özel ücretli yedek ayar kapalıyken denenmez", async () => {
    calls.length = 0;
    const providers = [provider("p:free", { unit: "free" }, { fail: true }), provider("p:paid", { unit: "per_output", usd: 0.2 })];
    const gateway = new MediaGateway({ providers, store: new MemStore(), ledger: new InMemoryLedger(), routing: () => undefined });
    const chosen = { ...run, fallbackProviderIds: ["p:paid"] };
    await expect(gateway.generate({ ...req, providerId: "p:free" }, chosen)).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(calls).toEqual(["p:free"]);
    await expect(gateway.generate({ ...req, providerId: "p:free" }, { ...chosen, approvalCapMicros: usd(approvalCapUsd({ usd: 0.2, at: "x" })) })).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(calls).toEqual(["p:free", "p:free"]);
  });

  it("sabit ana servis bağlı değilse ücretli yedek yükseltilmez; izin açılırsa denenir", async () => {
    calls.length = 0;
    const providers = [provider("p:paid", { unit: "per_output", usd: 0.2 })];
    const store = new MemStore();
    const off = new MediaGateway({ providers, store, ledger: new InMemoryLedger(), routing: () => undefined });
    const chosen = { ...run, fallbackProviderIds: ["p:paid"], budgetCapMicros: usd(5) };
    await expect(off.generate({ ...req, providerId: "missing" }, chosen)).rejects.toThrow();
    expect(calls).toEqual([]);
    const on = new MediaGateway({ providers, store, ledger: new InMemoryLedger(), routing: () => ({ allowPaidFallback: true }) });
    await expect(on.generate({ ...req, providerId: "missing" }, chosen)).resolves.toMatchObject({ providerId: "p:paid" });
  });

  it("fiyatı yazılmamış ücretli servis ücretli kalır: yedek süzgecine takılır", () => {
    const priceless = provider("p:priceless", { unit: "unknown" }, { billing: "paid" });
    expect(billingOfAdapter(priceless)).toBe("paid");
    expect(billingOfAdapter(provider("p:x", { unit: "unknown" }))).toBe("unknown");
    const route = routingFromSettings({ tasks: { image: { models: ["p:free", "p:priceless"], allowPaidFallback: false } } }, [provider("p:free", { unit: "free" }), priceless]);
    expect(route("t2i")).toEqual({ order: ["p:free"], paidBlocked: true });
  });
});

describe("fiyatı bilinmeyen harcama", () => {
  it("sınır yazılsa da fiyatı bilinmeyen sağlayıcı onaysız çağrılmaz", async () => {
    calls.length = 0;
    const gateway = new MediaGateway({ providers: [provider("p:unknown", { unit: "unknown" })], store: new MemStore(), ledger: new InMemoryLedger() });
    await expect(gateway.generate(req, { ...run, budgetCapMicros: usd(5) })).rejects.toMatchObject({ providerId: "p:unknown", unknownProviders: ["p:unknown"] });
    expect(calls).toEqual([]);
  });
  it("bölümsüz çağrıda da onay istenir; adıyla onaylanan çağrılır", async () => {
    const gateway = new MediaGateway({ providers: [provider("p:unknown", { unit: "unknown" })], store: new MemStore(), ledger: new InMemoryLedger() });
    await expect(gateway.generate(req, { policy: run.policy, approvedUnpriced: ["p:başka"] })).rejects.toMatchObject({ providerId: "p:unknown", estimateMicros: 0 });
    await expect(gateway.generate(req, { policy: run.policy, approvedUnpriced: ["p:unknown"] })).resolves.toMatchObject({ providerId: "p:unknown", priceKnown: false });
  });
  it("defter, sonuç ve olaylar işaretlenir; özet sayar", async () => {
    calls.length = 0;
    const ledger = new InMemoryLedger();
    const events: GatewayEvent[] = [];
    const log = vi.fn();
    const gateway = new MediaGateway({ providers: [provider("p:unknown", { unit: "unknown" })], store: new MemStore(), ledger, log });
    const result = await gateway.generate(req, { ...run, approvedUnpriced: ["p:unknown"], onEvent: (e) => void events.push(e) });
    expect(result.priceKnown).toBe(false);
    expect(events.filter((e) => "priceKnown" in e).map((e) => e.type)).toEqual(["attempt", "success"]);
    expect(log.mock.calls.flat().join(" ")).not.toContain("$0");
    expect(unpricedCalls(ledger.entries)).toBe(1);
    expect(unpricedCalls(ledger.entries, "baska")).toBe(0);
    expect(groupCosts(ledger.entries, () => "t")[0]).toMatchObject({ micros: 0, unpriced: 1 });
  });

  it("yazı: yalnız bilinmeyen varsa tutar yok; karışıksa bilinen ayrı", () => {
    expect(spendLabel(0, 0)).toBe(formatUsd(0));
    expect(spendLabel(0, 2)).toBe(UNPRICED_LABEL.tr);
    expect(spendLabel(usd(1), true, UNPRICED_LABEL.en)).toBe(`${formatUsd(usd(1))} + ${UNPRICED_LABEL.en}`);
  });

  it("ham çıktılarda sıfır tutar null olur, bilinen tutar kalır", () => {
    const at = new Date(0);
    expect(markUnpriced({ outputs: [{ costMicros: 0, priceKnown: false }, { costMicros: 5 }], groups: [{ micros: 7, unpriced: 1 }], at, n: null })).toEqual({
      outputs: [{ costMicros: null, priceKnown: false, price: UNPRICED_LABEL.tr }, { costMicros: 5 }],
      groups: [{ micros: 7, unpriced: 1, price: UNPRICED_LABEL.tr }],
      at,
      n: null,
    });
  });
});

describe("fiyatsız yazılmış ücretli servis", () => {
  const env = (billing: unknown) => ({
    YS_OPENAI_PROVIDERS: JSON.stringify([{ id: "elle", label: "Elle", baseUrl: "http://localhost:20128", capabilities: { t2i: true, i2i: true }, models: { t2i: "m" }, billing }]),
  });

  it("hiç bağdaştırıcı kurulmaz; 'bildirmiyor' seçilince kurulur", () => {
    const off = buildOpenAiCompatProviders(env({ kind: "paid" }));
    expect(off.providers).toEqual([]);
    expect(off.skipped).toMatchObject([{ key: "api.config.openaiNeedsPrice" }]);
    expect(buildOpenAiCompatProviders(env({ kind: "unknown" })).providers).toHaveLength(2);
  });
});
