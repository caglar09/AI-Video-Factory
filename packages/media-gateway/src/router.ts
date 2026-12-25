import { freeToFallback, mediaOrder, routeOfCapability, taskOfCapability, msg, type Msg, type Billing, type BudgetTier, type Capability, type Micros, type Quality, type RoutingSettings } from "@ys/core";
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
  /**
   * false: otomatik seçimde ilk servisten sonrakiler yedektir; ücretli ve fiyatı bilinmeyenler elenir (`applyRoute` koyar).
   * Sıra verilmişse ya da istek bir sağlayıcıya sabitlenmişse uygulanmaz.
   */
  paidFallback?: boolean;
}

/** Görev yönlendirmesinin bir yetenek için söylediği. */
export interface RouteChoice {
  /** Elle yazılmış sıra. Boş liste "sıra var ama aday yok" demektir, "Otomatik" değil. */
  order?: string[];
  /** Otomatik seçimde ücretli ve fiyatı bilinmeyen yedekler de denensin. */
  autoPaidFallback?: boolean;
  /** Elle seçilmiş görev sırasındaki ücretli yedeklere izin. */
  allowPaidFallback?: boolean;
  /** Sıradaki bağlı bir servis, ücretli yedek kapalı olduğu için elendi (hata cümlesi bunu söyler). */
  paidBlocked?: boolean;
}

/**
 * Yönlendirmeyi politikaya işler. İş bazlı seçim (`req.providerId`) ya da bu üretime özel sıra (`policy.order`) varsa
 * dokunmaz. Ağ geçidi ve tahmin bu işlevi birlikte kullanır: ekranda yazan servis ile denenen servis ayrışmaz.
 */
export function applyRoute(req: Pick<GenerationRequest, "providerId">, policy: RoutePolicy, route: RouteChoice | undefined): RoutePolicy {
  if (req.providerId || policy.order) return policy;
  if (route?.order) return { ...policy, order: route.order };
  return { ...policy, paidFallback: route?.autoPaidFallback === true };
}

/**
 * "Olmazsa denenecek" doluysa bu üretimin sırası asıl servis + yazılan yedeklerdir; görevin sırası ve otomatik seçim
 * karışmaz, başka servis eklenmez (plan §7.10). Yedek yoksa olağan yönlendirme.
 */
export function withJobFallbacks<T extends GenerationRequest>(
  adapters: readonly ProviderAdapter[],
  req: T,
  policy: RoutePolicy,
  route: RouteChoice | undefined,
  fallbackProviderIds?: readonly string[],
): { req: T; policy: RoutePolicy } {
  const routed = applyRoute(req, policy, route);
  if (!fallbackProviderIds?.length) return { req, policy: routed };
  const { providerId, ...rest } = req;
  const primary = providerId ?? rankProviders(adapters, req, routed)[0]?.adapter.id;
  const allowed = fallbackProviderIds.filter((id) => {
    const adapter = adapters.find((a) => a.id === id);
    return route?.allowPaidFallback === true || route?.autoPaidFallback === true || (adapter && freeToFallback(billingOfAdapter(adapter)));
  });
  const order = [...new Set([...(primary ? [primary] : []), ...allowed])];
  // Sabit servis `allow` ile de kısıtlanmışsa yazılan yedekler listeye girer; başka servis eklenmez.
  return { req: rest as T, policy: { ...policy, order, ...(policy.allow ? { allow: [...policy.allow, ...allowed] } : {}) } };
}

/** Aday kalmadığında ya da hepsi düştüğünde hangi nedenin söyleneceği. */
export type NoCandidateReason = "noSelected" | "paidFallbackOff" | "noProvider";

export function noCandidateReason(
  adapters: readonly ProviderAdapter[],
  req: GenerationRequest,
  policy: RoutePolicy,
  route: RouteChoice | undefined,
): NoCandidateReason {
  if (policy.order?.length === 0) return route?.paidBlocked ? "paidFallbackOff" : "noSelected";
  if (policy.order && !adapters.some((a) => policy.order!.includes(a.id))) return "noSelected";
  if (paidFallbackBlocked(adapters, req, policy, route)) return "paidFallbackOff";
  return "noProvider";
}

/** Hata cümlelerinde yazan görev adı; görevi olmayan yetenek kendi adıyla yazılır. */
export const taskNameOf = (capability: Capability): string => taskOfCapability(capability)?.id ?? capability;

/** Aday kalmamasının kullanıcıya söylenecek cümlesi: hangi görevde kaldığını da yazar. */
export function noCandidateText(reason: Exclude<NoCandidateReason, "noProvider">, capability: Capability): Msg {
  return msg(`gw.${reason}`, { task: taskNameOf(capability) });
}

/** Ayar kapalı olduğu için bu istekten elenen (ücretli ya da fiyatı bilinmeyen) yedek var mı. */
export function paidFallbackBlocked(
  adapters: readonly ProviderAdapter[],
  req: GenerationRequest,
  policy: RoutePolicy,
  route: RouteChoice | undefined,
): boolean {
  if (route?.paidBlocked) return true;
  if (policy.order || req.providerId || policy.paidFallback !== false) return false;
  return rankProviders(adapters, req, { ...policy, paidFallback: undefined }).length > rankProviders(adapters, req, policy).length;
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

  const ranked = adapters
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
  if (policy.order || req.providerId || policy.paidFallback !== false) return ranked;
  // "İlk servis" sağlık durumuna bakmadan belirlenir: birincil soğumadayken sıradaki de yedektir.
  const primary = rankProviders(adapters, req, { ...policy, paidFallback: undefined })[0]?.adapter.id;
  return ranked.filter((r) => r.adapter.id === primary || freeToFallback(billingOfAdapter(r.adapter)));
}

/**
 * Sağlayıcının ücret türü: açıkça belirtilen geçerlidir (fiyatsız "ücretli" servis ücretli kalır); belirtilmemişse fiyat
 * bildirmeyen bilinmiyor, yerel ücretsiz, diğerleri ücretli sayılır.
 */
export const billingOfAdapter = (a: Pick<ProviderAdapter, "billing" | "local"> & { price?: ProviderAdapter["price"] }): Billing =>
  a.billing ?? (a.price?.unit === "unknown" ? "unknown" : a.local ? "free" : "paid");

/**
 * Görev yönlendirmesinden yetenek → sağlayıcı sırası üretir (`GatewayOptions.routing`). Sıra elle yazılmışsa yalnız
 * onun bağlı servisleri döner (hiçbiri yoksa boş liste: otomatik seçime düşülmez); yedekteki ücretli ve fiyatı bilinmeyen
 * sağlayıcılar `allowPaidFallback` kapalıyken çıkar. Sıra yoksa otomatik seçim.
 */
export function routingFromSettings(
  routing: RoutingSettings,
  providers: readonly (Pick<ProviderAdapter, "id" | "billing" | "local"> & { price?: ProviderAdapter["price"] })[],
): (capability: Capability) => RouteChoice | undefined {
  const byId = new Map(providers.map((p) => [p.id, p]));
  return (capability) => {
    const route = routeOfCapability(routing, capability);
    if (!route?.models.length) return route?.autoPaidFallback ? { autoPaidFallback: true } : undefined;
    const order = mediaOrder(routing, capability, (id) => (byId.has(id) ? billingOfAdapter(byId.get(id)!) : "paid"))!;
    const paidBlocked = route.models.some((id) => byId.has(id) && !order.includes(id));
    return { order: order.filter((id) => byId.has(id)), ...(paidBlocked ? { paidBlocked } : {}), ...(route.allowPaidFallback ? { allowPaidFallback: true } : {}) };
  };
}
