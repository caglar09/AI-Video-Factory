import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FsAssetStore } from "@ys/storage";
import {
  AllProvidersFailedError,
  billingOfAdapter,
  CostApprovalRequiredError,
  describePrice,
  InMemoryLedger,
  MediaGateway,
  noCandidateReason,
  paidFallbackBlocked,
  rankProviders,
  routingFromSettings,
  taskNameOf,
  withJobFallbacks,
  type GenerationRequest,
  type PriceRule,
  type ProviderAdapter,
  type RouteChoice,
} from "../src/index.ts";

function provider(id: string, o: { local?: boolean; quality: number; price: PriceRule; billing?: "free" | "subscription" | "paid"; fail?: boolean; calls?: string[] }): ProviderAdapter {
  return {
    id,
    local: o.local ?? false,
    billing: o.billing,
    capabilities: ["t2i"],
    limits: {},
    qualityPrior: o.quality,
    price: o.price,
    async generate() {
      o.calls?.push(id);
      if (o.fail) throw new Error(`${id} çöktü`);
      return { files: [{ bytes: new TextEncoder().encode(id), mimeType: "image/png" }] };
    },
  };
}

const req: GenerationRequest = { capability: "t2i", quality: "standard", prompt: "kedi" };
const cheap = provider("a:cheap", { quality: 0.55, price: { unit: "per_output", usd: 0.01 } });
const pro = provider("b:pro", { quality: 0.9, price: { unit: "per_output", usd: 0.13 } });
const free = provider("c:free", { local: true, quality: 0.6, price: { unit: "free" } });

describe("rankProviders order", () => {
  it("verilen sırayı kullanır, listede olmayanı ve kalite tabanını yok sayar", () => {
    const ids = rankProviders([free, pro, cheap], req, { tier: "premium", order: ["a:cheap", "b:pro"] }).map((r) => r.adapter.id);
    expect(ids).toEqual(["a:cheap", "b:pro"]);
    // Sıra yokken premium ucuz modeli eler.
    expect(rankProviders([free, pro, cheap], req, { tier: "premium" }).map((r) => r.adapter.id)).toEqual(["b:pro"]);
  });

  it("yerel kapalıyken bile seçilen yerel sağlayıcı kalır", () => {
    expect(rankProviders([free], req, { tier: "economy", useLocal: false, order: ["c:free"] })).toHaveLength(1);
  });
});

describe("routingFromSettings", () => {
  const routing = { tasks: { image: { models: ["b:pro", "a:cheap", "c:free", "yok:x"], allowPaidFallback: false } } };

  it("ücret türünü bulur", () => {
    expect(billingOfAdapter(free)).toBe("free");
    expect(billingOfAdapter(cheap)).toBe("paid");
    expect(billingOfAdapter(provider("s", { quality: 1, price: { unit: "free" }, billing: "subscription" }))).toBe("subscription");
  });

  it("birincil kalır, ücretli yedek ve kayıtsız sağlayıcı çıkar", () => {
    const fn = routingFromSettings(routing, [pro, cheap, free]);
    expect(fn("t2i")).toEqual({ order: ["b:pro", "c:free"], paidBlocked: true });
    expect(fn("music")).toBeUndefined();
    // Sıra yazılı ama hiçbiri bağlı değil: boş sıra, otomatik seçime düşülmez.
    expect(routingFromSettings({ tasks: { image: { models: ["yok:x"], allowPaidFallback: false } } }, [pro])("t2i")).toEqual({ order: [] });
    expect(routingFromSettings({ tasks: { image: { models: ["b:pro", "a:cheap"], allowPaidFallback: true } } }, [pro, cheap])("t2i")).toEqual({ order: ["b:pro", "a:cheap"], allowPaidFallback: true });
  });

  it("sıra ayarlı değilse ücretli yedek ayarı ayrı taşınır", () => {
    const fn = routingFromSettings({ tasks: { image: { models: [], allowPaidFallback: false, autoPaidFallback: true } } }, [pro]);
    expect(fn("t2i")).toEqual({ autoPaidFallback: true });
  });
});

describe("MediaGateway routing", () => {
  const make = (providers: ProviderAdapter[], routing: (c: never) => RouteChoice | undefined | Promise<RouteChoice | undefined>) =>
    new MediaGateway({ providers, store: new FsAssetStore(mkdtempSync(join(tmpdir(), "gw-route-"))), ledger: new InMemoryLedger(), routing: routing as never });

  it("yönlendirme sırasını izler, birincil çökünce yedeğe düşer", async () => {
    const calls: string[] = [];
    const p1 = provider("p1", { quality: 0.3, price: { unit: "free" }, local: true, fail: true, calls });
    const p2 = provider("p2", { quality: 0.9, price: { unit: "free" }, local: true, calls });
    const gw = make([p2, p1], async () => ({ order: ["p1", "p2"] }));
    const res = await gw.generate(req, { policy: { tier: "premium" } });
    expect(res.providerId).toBe("p2");
    expect(calls).toEqual(["p1", "p2"]);
  });

  it("iş bazlı sağlayıcı sabitlenmişse yönlendirme uygulanmaz; boş sıra hata verir, başka servis denenmez", async () => {
    const calls: string[] = [];
    const p1 = provider("p1", { quality: 0.9, price: { unit: "free" }, local: true, calls });
    const p2 = provider("p2", { quality: 0.9, price: { unit: "free" }, local: true, calls });
    const pinned = await make([p1, p2], () => ({ order: ["p1"] })).generate({ ...req, prompt: "x", providerId: "p2" }, { policy: { tier: "economy" } });
    expect(pinned.providerId).toBe("p2");
    const auto = await make([p1], () => undefined).generate({ ...req, prompt: "y" }, { policy: { tier: "economy" } });
    expect(auto.providerId).toBe("p1");
    calls.length = 0;
    await expect(make([p1], () => ({ order: [] })).generate({ ...req, prompt: "z" }, { policy: { tier: "economy" } })).rejects.toThrow("bağlı değil");
    expect(calls).toEqual([]);
  });
});

describe("MediaGateway.refLimit: yönlendirmenin ilk seçeceği sağlayıcının referans sınırı", () => {
  const adapter = (id: string, maxRefs: number | undefined, prior = 0.8): ProviderAdapter => ({
    id, local: false, capabilities: ["i2i_multiref"], limits: maxRefs === undefined ? {} : { maxRefs }, qualityPrior: prior,
    price: { unit: "free" }, generate: async () => ({ files: [] }),
  });
  const req = { capability: "i2i_multiref", quality: "standard", prompt: "" } as const;
  const make = (providers: ProviderAdapter[], routing?: (c: never) => RouteChoice | undefined) =>
    new MediaGateway({ providers, store: new FsAssetStore(mkdtempSync(join(tmpdir(), "gw-lim-"))), ledger: new InMemoryLedger(), ...(routing ? { routing: routing as never } : {}) });

  it("görev sırasındaki ilk sağlayıcının sınırı döner; sıra değişince sınır da değişir", async () => {
    const providers = [adapter("one", 1), adapter("three", 3)];
    expect(await make(providers, () => ({ order: ["one", "three"] })).refLimit(req, { tier: "economy" })).toBe(1);
    expect(await make(providers, () => ({ order: ["three", "one"] })).refLimit(req, { tier: "economy" })).toBe(3);
  });
  it("yönlendirme yoksa politika sırası; sınırsız sağlayıcı undefined, sağlayıcı yoksa undefined", async () => {
    expect(await make([adapter("a", 2, 0.9), adapter("b", 5, 0.5)]).refLimit(req, { tier: "premium" })).toBe(2);
    expect(await make([adapter("free", undefined)]).refLimit(req, { tier: "economy" })).toBeUndefined();
    expect(await make([]).refLimit(req, { tier: "economy" })).toBeUndefined();
  });
  it("sağlayıcı iş için sabitlendiyse (providerId) onun sınırı", async () => {
    const providers = [adapter("one", 1), adapter("three", 3)];
    expect(await make(providers, () => ({ order: ["one"] })).refLimit({ ...req, providerId: "three" }, { tier: "economy" })).toBe(3);
  });
});

describe("harcama kuralları ve §7.10 satırları", () => {
  const gateway = (providers: ProviderAdapter[], routing?: RouteChoice) => {
    const ledger = new InMemoryLedger();
    const gw = new MediaGateway({ providers, store: new FsAssetStore(mkdtempSync(join(tmpdir(), "gw-cost-"))), ledger, ...(routing ? { routing: () => routing } : {}) });
    return { gw, ledger };
  };
  const run = { policy: { tier: "economy" as const } };
  const omni = (calls: string[], o: { fail?: boolean } = {}) => provider("omni", { quality: 0.5, price: { unit: "unknown" }, calls, ...o });
  const paid = (calls: string[], id = "paid") => provider(id, { quality: 0.9, price: { unit: "per_output", usd: 0.2 }, calls });
  const codex = (calls: string[]) => provider("codex", { quality: 0.8, price: { unit: "free" }, billing: "subscription", fail: true, calls });

  it("fiyat bildirmeyen servisin ücret türü bilinmez ve fiyatı ücretsiz diye yazılmaz", () => {
    expect(billingOfAdapter(omni([]))).toBe("unknown");
    expect(JSON.stringify(describePrice({ unit: "unknown" }))).toContain("price.unknown");
  });

  it("fiyat bildirmeyen yedek anahtar kapalıyken denenmez; hata görevi söyler", async () => {
    const calls: string[] = [];
    const providers = [codex(calls), omni(calls)];
    const route = routingFromSettings({ tasks: { image: { models: ["codex", "omni"], allowPaidFallback: false } } }, providers)("t2i")!;
    expect(route).toEqual({ order: ["codex"], paidBlocked: true });
    const { gw } = gateway(providers, route);
    await expect(gw.generate(req, run)).rejects.toMatchObject({ text: { key: "gw.allFailed.paidOff", params: { task: "image" } } });
    expect(calls).toEqual(["codex"]);
  });

  it("bağlı olmayan ana servis fiyat bildirmeyen yedeği yükseltmez", async () => {
    const calls: string[] = [];
    const providers = [omni(calls)];
    const route = routingFromSettings({ tasks: { image: { models: ["yok:x", "omni"], allowPaidFallback: false } } }, providers)("t2i")!;
    const { gw } = gateway(providers, route);
    await expect(gw.generate(req, run)).rejects.toMatchObject({ text: { key: "gw.paidFallbackOff", params: { task: "image" } } });
    expect(calls).toEqual([]);
  });

  it("fiyat bildirmeyen servis ana servisse, işe özel seçilmişse ya da anahtar açıksa çalışır", async () => {
    const calls: string[] = [];
    const ok = { ...run, approvedUnpriced: ["omni"] };
    const providers = [codex(calls), omni(calls)];
    const main = routingFromSettings({ tasks: { image: { models: ["omni", "codex"], allowPaidFallback: false } } }, providers)("t2i")!;
    await expect(gateway(providers, main).gw.generate(req, ok)).resolves.toMatchObject({ providerId: "omni" });
    const off: RouteChoice = { order: ["codex"], paidBlocked: true };
    await expect(gateway(providers, off).gw.generate({ ...req, providerId: "omni" }, ok)).resolves.toMatchObject({ providerId: "omni" });
    await expect(gateway(providers, off).gw.generate({ ...req, prompt: "iş yedeği" }, { ...ok, fallbackProviderIds: ["omni"] })).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(routingFromSettings({ tasks: { image: { models: ["codex", "omni"], allowPaidFallback: true } } }, providers)("t2i")).toEqual({ order: ["codex", "omni"], allowPaidFallback: true });
  });

  it("otomatik seçimde yalnız ilk servis fiyatsız kalabilir; sonrakiler yedek olmaz", async () => {
    const calls: string[] = [];
    const first = provider("omni:a", { quality: 0.9, price: { unit: "unknown" }, calls, fail: true });
    const second = provider("omni:b", { quality: 0.5, price: { unit: "unknown" }, calls });
    await expect(gateway([first, second]).gw.generate(req, { ...run, approvedUnpriced: ["omni:a", "omni:b"] })).rejects.toMatchObject({ text: { key: "gw.allFailed.paidOff" } });
    expect(calls).toEqual(["omni:a"]);
    await expect(gateway([first, second], { autoPaidFallback: true }).gw.generate(req, { ...run, approvedUnpriced: ["omni:a", "omni:b"] })).resolves.toMatchObject({ providerId: "omni:b" });
  });

  it("seçilen sıra: fiyatı bildirmeyen yedek anahtar açıkken onaylıysa denenir; deftere fiyatsız yazılır", async () => {
    const calls: string[] = [];
    const providers = [codex(calls), omni(calls)];
    const route = routingFromSettings({ tasks: { image: { models: ["codex", "omni"], allowPaidFallback: true } } }, providers)("t2i")!;
    const { gw, ledger } = gateway(providers, route);
    const result = await gw.generate(req, { ...run, approvedUnpriced: ["omni"] });
    expect(result.providerId).toBe("omni");
    expect(calls).toEqual(["codex", "omni"]);
    expect(ledger.entries.at(-1)).toMatchObject({ providerId: "omni", priceKnown: false });
  });

  it("yazılı sınır fiyat bildirmeyen servisi onaylamaz; adıyla onaylanınca sınır onu durdurmaz", async () => {
    const calls: string[] = [];
    const { gw } = gateway([omni(calls)]);
    await expect(gw.generate(req, { ...run, budgetCapMicros: 0 })).rejects.toMatchObject({ unknownProviders: ["omni"] });
    expect(calls).toEqual([]);
    await gw.generate(req, { ...run, budgetCapMicros: 0, approvedUnpriced: ["omni"] });
    expect(calls).toEqual(["omni"]);
  });

  it("Görev modelleri ekranındaki sıra: bağlı olmayan ve kapalı ücretli yedek atlanır, kalanlar aynı sırayla denenir", async () => {
    const calls: string[] = [];
    const last = provider("yerel", { quality: 0.4, price: { unit: "free" }, local: true, calls });
    const providers = [last, paid(calls), codex(calls), omni(calls, { fail: true })];
    const saved = { models: ["omni", "bağlı:değil", "paid", "codex", "yerel"], allowPaidFallback: false };
    const route = routingFromSettings({ tasks: { image: saved } }, providers)("t2i")!;
    const { gw } = gateway(providers, route);
    await expect(gw.generate(req, { ...run, approvedUnpriced: ["omni"] })).resolves.toMatchObject({ providerId: "yerel" });
    expect(calls).toEqual(["omni", "codex", "yerel"]);
  });

  it("elle yazılmış sırada listede olmayan servis denenmez", async () => {
    const calls: string[] = [];
    const { gw } = gateway([codex(calls), paid(calls)], { order: ["codex"] });
    await expect(gw.generate(req, { ...run, budgetCapMicros: 10_000_000 })).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(calls).toEqual(["codex"]);
  });

  it("süzülen ücretli yedek varsa hata bunu söyler", async () => {
    const calls: string[] = [];
    const providers = [codex(calls), paid(calls)];
    const route = routingFromSettings({ tasks: { image: { models: ["codex", "paid"], allowPaidFallback: false } } }, providers)("t2i")!;
    const { gw } = gateway(providers, route);
    await expect(gw.generate(req, run)).rejects.toMatchObject({ text: { key: "gw.allFailed.paidOff" } });
    expect(calls).toEqual(["codex"]);
  });

  it("onay sorusu fiyat bildirmeyen adayları adıyla taşır", async () => {
    const calls: string[] = [];
    const { gw } = gateway([paid(calls), omni(calls)], { order: ["paid", "omni"] });
    const error = await gw.generate(req, run).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CostApprovalRequiredError);
    expect(error).toMatchObject({ providerId: "paid", unknownProviders: ["omni"] });
    expect(calls).toEqual([]);
  });

  it("sabit servis listesine ('allow') yazılan yedekler eklenir, başka servis eklenmez", () => {
    const providers = [paid([], "a"), paid([], "b"), paid([], "c")];
    const { policy } = withJobFallbacks(providers, req, { tier: "economy", allow: ["a"] }, { allowPaidFallback: true }, ["b"]);
    expect(policy.allow).toEqual(["a", "b"]);
    expect(rankProviders(providers, req, policy).map((r) => r.adapter.id)).toEqual(["a", "b"]);
  });

  it("aday kalmadığında neden: sıra bağlı değil, ücretli yedek kapalı ya da sağlayıcı yok", () => {
    const policy = { tier: "economy" as const };
    const providers = [paid([])];
    expect(noCandidateReason(providers, req, { ...policy, order: [] }, { order: [] })).toBe("noSelected");
    expect(noCandidateReason(providers, req, { ...policy, order: [] }, { order: [], paidBlocked: true })).toBe("paidFallbackOff");
    expect(noCandidateReason(providers, req, { ...policy, order: ["yok"] }, undefined)).toBe("noSelected");
    expect(noCandidateReason(providers, req, { ...policy, order: ["paid"] }, { order: ["paid"], paidBlocked: true })).toBe("paidFallbackOff");
    expect(noCandidateReason(providers, req, policy, undefined)).toBe("noProvider");
    expect(paidFallbackBlocked(providers, req, { ...policy, order: ["paid"] }, undefined)).toBe(false);
    expect(paidFallbackBlocked(providers, req, { ...policy, paidFallback: false }, undefined)).toBe(false);
    expect(paidFallbackBlocked([...providers, paid([], "paid2")], req, { ...policy, paidFallback: false }, undefined)).toBe(true);
  });
});

describe("taskNameOf", () => {
  it("yeteneğin görevini, görevi yoksa yeteneğin adını yazar", () => {
    expect(taskNameOf("i2v")).toBe("clip");
    expect(taskNameOf("llm" as never)).toBe("llm");
  });
});
