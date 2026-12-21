import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FsAssetStore } from "@ys/storage";
import {
  billingOfAdapter,
  InMemoryLedger,
  MediaGateway,
  rankProviders,
  routingFromSettings,
  type GenerationRequest,
  type PriceRule,
  type ProviderAdapter,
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
    expect(fn("t2i")).toEqual(["b:pro", "c:free"]);
    expect(fn("music")).toBeUndefined();
    expect(routingFromSettings({ tasks: { image: { models: ["yok:x"], allowPaidFallback: false } } }, [pro])("t2i")).toBeUndefined();
    expect(routingFromSettings({ tasks: { image: { models: ["b:pro", "a:cheap"], allowPaidFallback: true } } }, [pro, cheap])("t2i")).toEqual(["b:pro", "a:cheap"]);
  });
});

describe("MediaGateway routing", () => {
  const make = (providers: ProviderAdapter[], routing: (c: never) => string[] | undefined | Promise<string[] | undefined>) =>
    new MediaGateway({ providers, store: new FsAssetStore(mkdtempSync(join(tmpdir(), "gw-route-"))), ledger: new InMemoryLedger(), routing: routing as never });

  it("yönlendirme sırasını izler, birincil çökünce yedeğe düşer", async () => {
    const calls: string[] = [];
    const p1 = provider("p1", { quality: 0.3, price: { unit: "free" }, local: true, fail: true, calls });
    const p2 = provider("p2", { quality: 0.9, price: { unit: "free" }, local: true, calls });
    const gw = make([p2, p1], async () => ["p1", "p2"]);
    const res = await gw.generate(req, { policy: { tier: "premium" } });
    expect(res.providerId).toBe("p2");
    expect(calls).toEqual(["p1", "p2"]);
  });

  it("iş bazlı sağlayıcı sabitlenmişse yönlendirme uygulanmaz; boş sıra otomatik seçimdir", async () => {
    const calls: string[] = [];
    const p1 = provider("p1", { quality: 0.9, price: { unit: "free" }, local: true, calls });
    const p2 = provider("p2", { quality: 0.9, price: { unit: "free" }, local: true, calls });
    const pinned = await make([p1, p2], () => ["p1"]).generate({ ...req, prompt: "x", providerId: "p2" }, { policy: { tier: "economy" } });
    expect(pinned.providerId).toBe("p2");
    const auto = await make([p1], () => undefined).generate({ ...req, prompt: "y" }, { policy: { tier: "economy" } });
    expect(auto.providerId).toBe("p1");
    const empty = await make([p1], () => []).generate({ ...req, prompt: "z" }, { policy: { tier: "economy" } });
    expect(empty.providerId).toBe("p1");
  });
});

describe("MediaGateway.refLimit: yönlendirmenin ilk seçeceği sağlayıcının referans sınırı", () => {
  const adapter = (id: string, maxRefs: number | undefined, prior = 0.8): ProviderAdapter => ({
    id, local: false, capabilities: ["i2i_multiref"], limits: maxRefs === undefined ? {} : { maxRefs }, qualityPrior: prior,
    price: { unit: "free" }, generate: async () => ({ files: [] }),
  });
  const req = { capability: "i2i_multiref", quality: "standard", prompt: "" } as const;
  const make = (providers: ProviderAdapter[], routing?: (c: never) => string[] | undefined) =>
    new MediaGateway({ providers, store: new FsAssetStore(mkdtempSync(join(tmpdir(), "gw-lim-"))), ledger: new InMemoryLedger(), ...(routing ? { routing: routing as never } : {}) });

  it("görev sırasındaki ilk sağlayıcının sınırı döner; sıra değişince sınır da değişir", async () => {
    const providers = [adapter("one", 1), adapter("three", 3)];
    expect(await make(providers, () => ["one", "three"]).refLimit(req, { tier: "economy" })).toBe(1);
    expect(await make(providers, () => ["three", "one"]).refLimit(req, { tier: "economy" })).toBe(3);
  });
  it("yönlendirme yoksa politika sırası; sınırsız sağlayıcı undefined, sağlayıcı yoksa undefined", async () => {
    expect(await make([adapter("a", 2, 0.9), adapter("b", 5, 0.5)]).refLimit(req, { tier: "premium" })).toBe(2);
    expect(await make([adapter("free", undefined)]).refLimit(req, { tier: "economy" })).toBeUndefined();
    expect(await make([]).refLimit(req, { tier: "economy" })).toBeUndefined();
  });
  it("sağlayıcı iş için sabitlendiyse (providerId) onun sınırı", async () => {
    const providers = [adapter("one", 1), adapter("three", 3)];
    expect(await make(providers, () => ["one"]).refLimit({ ...req, providerId: "three" }, { tier: "economy" })).toBe(3);
  });
});
