import { mediaOrder, type Billing, type BudgetTier, type Capability, type Micros, type Quality, type RoutingSettings } from "@ys/core";
import { estimateCost, supports } from "./pricing.ts";
import type { GenerationRequest, ProviderAdapter } from "./types.ts";

export interface RoutePolicy {
  tier: BudgetTier;
  /** Yerel (ComfyUI) sağlayıcılar kullanılsın mı. Varsayılan: evet. */
  useLocal?: boolean;
  maxCostMicros?: Micros;
  allow?: string[];
  deny?: string[];
  /**
   * Görev yönlendirmesinden gelen sağlayıcı sırası (ilki birincil, gerisi yedek). Verilince yalnız bunlar aday olur,
   * bu sırayla denenir; kullanıcı bilerek seçtiği için seviye/kalite tabanları ve yerel-kapalı süzgeci uygulanmaz.
   */
  order?: string[];
}

export interface RankedProvider {
  adapter: ProviderAdapter;
  estimateMicros: Micros;
  score: number;
}

/**
 * Seviye yükseldikçe kalite, maliyete göre daha ağır basar.
 * ultra: neredeyse sadece fiyat; premium: neredeyse sadece kalite.
 */
const QUALITY_EXPONENT: Record<BudgetTier, number> = {
  ultra: 0.5,
  economy: 1,
  standard: 2,
  premium: 4,
};

/** Çekim kalitesine göre kabul edilen en düşük sağlayıcı kalitesi. */
const MIN_QUALITY: Record<Quality, number> = {
  draft: 0,
  standard: 0.5,
  hero: 0.75,
};

/** Seviyenin kendi kalite tabanı; premium bölümde ucuz model hiç aday olmaz. */
const TIER_MIN_QUALITY: Record<BudgetTier, number> = {
  ultra: 0,
  economy: 0,
  standard: 0.6,
  premium: 0.8,
};

/** Bedava (yerel) sağlayıcıların skoru sonsuza gitmesin diye. */
const COST_FLOOR_USD = 0.001;

/** Art arda hata veren sağlayıcıyı bir süre devre dışı bırakır. */
export class HealthTracker {
  private readonly failures = new Map<string, { count: number; lastAt: number }>();

  constructor(
    private readonly threshold = 3,
    private readonly cooldownMs = 10 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  recordSuccess(id: string): void {
    this.failures.delete(id);
  }

  recordFailure(id: string): void {
    const f = this.failures.get(id);
    this.failures.set(id, { count: (f?.count ?? 0) + 1, lastAt: this.now() });
  }

  isAvailable(id: string): boolean {
    const f = this.failures.get(id);
    if (!f || f.count < this.threshold) return true;
    if (this.now() - f.lastAt > this.cooldownMs) {
      this.failures.delete(id);
      return true;
    }
    return false;
  }
}

export function rankProviders(
  adapters: readonly ProviderAdapter[],
  req: GenerationRequest,
  policy: RoutePolicy,
  health?: HealthTracker,
): RankedProvider[] {
  const exponent = QUALITY_EXPONENT[policy.tier];
  const minQuality = Math.max(MIN_QUALITY[req.quality], TIER_MIN_QUALITY[policy.tier]);

  return adapters
    .filter((a) => supports(a, req))
    .filter((a) => !req.providerId || a.id === req.providerId)
    .filter((a) => policy.order || policy.useLocal !== false || !a.local)
    .filter((a) => !policy.allow || policy.allow.includes(a.id))
    .filter((a) => !policy.deny?.includes(a.id))
    .filter((a) => !policy.order || policy.order.includes(a.id))
    .filter((a) => policy.order || a.qualityPrior >= minQuality)
    .filter((a) => health?.isAvailable(a.id) ?? true)
    .map((adapter) => {
      const estimateMicros = estimateCost(adapter.price, req);
      const costUsd = Math.max(estimateMicros / 1_000_000, COST_FLOOR_USD);
      return { adapter, estimateMicros, score: adapter.qualityPrior ** exponent / costUsd };
    })
    .filter((r) => policy.maxCostMicros === undefined || r.estimateMicros <= policy.maxCostMicros)
    .sort((a, b) => (policy.order ? policy.order.indexOf(a.adapter.id) - policy.order.indexOf(b.adapter.id) : b.score - a.score));
}

/** Sağlayıcının ücret türü: açıkça belirtilmediyse yerel ücretsiz, diğerleri ücretli sayılır. */
export const billingOfAdapter = (a: Pick<ProviderAdapter, "billing" | "local">): Billing => a.billing ?? (a.local ? "free" : "paid");

/**
 * Görev yönlendirmesinden yetenek → sağlayıcı sırası üretir (`GatewayOptions.routing`). Kayıtlı olmayan sağlayıcılar
 * sıradan düşer; yedekteki ücretli sağlayıcılar `allowPaidFallback` kapalıyken çıkar. Sıra boş kalırsa otomatik seçim.
 */
export function routingFromSettings(
  routing: RoutingSettings,
  providers: readonly Pick<ProviderAdapter, "id" | "billing" | "local">[],
): (capability: Capability) => string[] | undefined {
  const byId = new Map(providers.map((p) => [p.id, p]));
  return (capability) => {
    const order = mediaOrder(routing, capability, (id) => (byId.has(id) ? billingOfAdapter(byId.get(id)!) : "paid"));
    const known = order?.filter((id) => byId.has(id));
    return known?.length ? known : undefined;
  };
}
