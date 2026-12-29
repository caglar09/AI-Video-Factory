import { AsyncLocalStorage } from "node:async_hooks";
import { failurePrompts, safeFailureMessage, safeFailureRaw } from "@ys/core/failure-context";
import { createHash, randomBytes } from "node:crypto";
import {
  errorText,
  failureDiagnostic,
  safeErrorText,
  sanitizeWorkText,
  trText,
  type FailureDiagnostic,
  formatUsd,
  spendLabel,
  LocalizedError,
  msg,
  type Capability,
  type Micros,
  type Msg,
  type Text,
  type WordTiming,
} from "@ys/core";
import { getJson, type AssetStore } from "@ys/storage";
import type { CostLedger } from "./ledger.ts";
import { billing, priceKnown } from "./pricing.ts";
import { billingOfAdapter, HealthTracker, noCandidateReason, noCandidateText, paidFallbackBlocked, rankProviders, taskNameOf, withJobFallbacks, type RankedProvider, type RouteChoice, type RoutePolicy } from "./router.ts";
import { readUnknown, unknownKey, UnknownResultError, writeUnknown } from "./unknown.ts";
import { ContentRejectedError, SubmittedJobError, type GenerationRequest, type ProviderAdapter, type Quota } from "./types.ts";

const retryUnknown = new AsyncLocalStorage<boolean>();
export const withUnknownRetry = <T>(enabled: boolean, run: () => T): T => retryUnknown.run(enabled, run);

export class NoProviderError extends LocalizedError {}
export class BudgetExceededError extends LocalizedError {}

/**
 * Fiyatı bilinen ücretli bir çağrı sırada ama harcama sınırı ya da onayı yok (ya da onaylanan tavan aşılacak), ya da
 * servis fiyat bildirmiyor ve adıyla onaylanmadı.
 * Sağlayıcı ÇAĞRILMADI; iş kullanıcıya sorup bekler. Bu hata yakalanıp yutulmamalı.
 */
export class CostApprovalRequiredError extends LocalizedError {
  constructor(
    readonly providerId: string,
    readonly capability: Capability,
    readonly estimateMicros: Micros,
    /** Bu işte şimdiye kadar harcanan (süren çağrılar dahil). */
    readonly spentMicros: Micros,
    /** Aşılacak onay tavanı; hiç onay yoksa undefined. */
    readonly capMicros?: Micros,
    /** Bu isteğin adayları arasında fiyat bildirmeyenler: onay tavanı onları durduramaz. */
    readonly unknownProviders: readonly string[] = [],
  ) {
    super(
      capMicros === undefined && !estimateMicros && unknownProviders.includes(providerId)
        ? msg("gw.costApprovalUnpriced", { provider: providerId })
        : capMicros === undefined
        ? msg("gw.costApproval", { provider: providerId, usd: formatUsd(estimateMicros) })
        : msg("gw.costCeiling", { provider: providerId, usd: formatUsd(estimateMicros), cap: formatUsd(capMicros) }),
    );
  }
}

type Failure = { providerId: string; error: unknown };

/** Sağlayıcı hatalarını "id: hata" listesi olarak birleştirir; her hata kendi dilinde biçimlenir. */
function failureList(failures: Failure[], join: "gw.join.pipe" | "gw.join.semi"): Msg | string {
  const items = failures.map((f): Msg => msg("gw.failure", { provider: f.providerId, error: errorText(f.error) }));
  return items.length ? items.reduce((a, b) => msg(join, { a, b })) : "";
}

export class AllProvidersFailedError extends LocalizedError {
  constructor(readonly failures: Failure[], paidFallbackOffTask?: string) {
    const list = failureList(failures, "gw.join.pipe");
    super(paidFallbackOffTask ? msg("gw.allFailed.paidOff", { task: paidFallbackOffTask, list }) : msg("gw.allFailed", { list }));
  }
}

export interface StoredFile {
  key: string;
  uri: string;
  mimeType: string;
}

export interface GeneratedAsset {
  requestHash: string;
  providerId: string;
  files: StoredFile[];
  words?: WordTiming[];
  costMicros: Micros;
  cacheHit: boolean;
  /** Servis fiyat bildirmiyor: `costMicros` 0'dır ama "ücretsiz" demek değildir. */
  priceKnown?: false;
}

type AttemptMetadata = {
  model?: string;
  billing?: "free" | "subscription" | "paid" | "unknown";
  fallbackTo?: string;
  priceKnown?: boolean;
  costMicros?: Micros;
};

export const gatewayAttemptObserver = new AsyncLocalStorage<(event: GatewayEvent) => void>();

export type GatewayEvent = AttemptMetadata & (
  | { type: "cache_hit"; providerId: string; capability: Capability; stage?: string; refId?: string }
  | { type: "attempt"; providerId: string; capability: Capability; estimateMicros: Micros; stage?: string; refId?: string; attempt: number; total: number; priceKnown?: boolean }
  | { type: "success"; providerId: string; capability: Capability; costMicros: Micros; durationMs: number; stage?: string; refId?: string; priceKnown?: boolean }
  | ({ type: "failure"; providerId: string; capability: Capability; durationMs: number; error: Text; billed: boolean; fallback: boolean; stage?: string; refId?: string } & FailureDiagnostic)
  | { type: "budget_skip"; providerId: string; capability: Capability; estimateMicros: Micros; stage?: string; refId?: string });

export interface RunOptions {
  policy: RoutePolicy;
  episodeId?: string;
  stage?: string;
  /** Kullanıcının yazdığı harcama sınırı (onay sayılır); aşılacaksa daha ucuz adaya geçilir, kalmazsa hata. */
  budgetCapMicros?: Micros;
  /**
   * Sınır yazılmamışsa: onaylanan tutarın tavanı. Aşılacaksa daha ucuz adaya geçilmez, yeniden onay istenir.
   * İkisi de yoksa fiyatı bilinen ücretli hiçbir sağlayıcı çağrılmaz.
   */
  approvalCapMicros?: Micros;
  /** Kullanıcının bu iş için onayladığı, fiyat bildirmeyen servisler. Listede olmayan böyle bir servis çağrılmaz. */
  approvedUnpriced?: readonly string[];
  /** Bu üretime özel yedek sırası ("Olmazsa denenecek"); doluysa görevin sırası yerine geçer. */
  fallbackProviderIds?: readonly string[];
  /** true: önbelleği atla (ör. reddedilen bir üretimi yeniden denemek için). */
  noCache?: boolean;
  /** Sonucu bilinmeyen ücretli istek kaydedilir; kayıt durdukça bu öğe için yeniden gönderilmez (unknown.ts). */
  holdUnknown?: boolean;
  /** Hata sonrası ikinci sağlayıcıyı deneme; belirsiz sonuçta tahmini ücreti deftere yaz. */
  noFallback?: boolean;
  /** Maliyet kaydında çağrının ait olduğu çekim/sahne/varlık. */
  refId?: string;
  signal?: AbortSignal;
  /** Çalışma sırasında oluşan sağlayıcı olaylarını dinleyen isteğe bağlı kanca. */
  onEvent?: (event: GatewayEvent) => void;
}

export interface GatewayOptions {
  providers: ProviderAdapter[];
  store: AssetStore;
  ledger: CostLedger;
  fetch?: typeof fetch;
  health?: HealthTracker;
  log?: (message: string) => void;
  /** Tüm çağrılarda sağlayıcı olaylarını dinleyen isteğe bağlı kanca. */
  onEvent?: (event: GatewayEvent) => void;
  /**
   * Görev yönlendirmesi: yeteneğin sağlayıcı sırası (Stüdyo → Modeller → Görev yönlendirme); yoksa otomatik seçim.
   * İstekte `providerId` sabitlenmişse (iş bazlı seçim) yönlendirme uygulanmaz.
   */
  routing?: (capability: Capability) => RouteChoice | undefined | Promise<RouteChoice | undefined>;
}

interface CacheEntry {
  providerId: string;
  files: StoredFile[];
  words?: WordTiming[];
}

/** Aynı istek farklı sağlayıcılarla üretilmiş olabilir; her biri ayrı saklanır. */
interface CacheManifest {
  entries: Record<string, CacheEntry>;
}

/** Eski (tek sağlayıcılı) önbellek kayıtlarını yeni biçime çevirir. */
function normalizeManifest(raw: CacheManifest | CacheEntry | null): CacheManifest {
  if (!raw) return { entries: {} };
  if ("entries" in raw) return raw;
  return { entries: { [raw.providerId]: raw } };
}

/** İndeks başka yazarlarla çakışırsa en çok bu kadar yeniden okunur. */
const CACHE_WRITE_TRIES = 10;

/**
 * Girdiyi kayıt anındaki güncel indekse ekler: aynı isteği eşzamanlı başka sağlayıcıyla üreten sürecin girdisi silinmez.
 * Koşullu yazması olmayan depoda güncel kayıt okunup yazılır.
 */
async function addCacheEntry(store: AssetStore, key: string, id: string, entry: CacheEntry): Promise<void> {
  for (let attempt = 0; attempt < CACHE_WRITE_TRIES; attempt++) {
    const current = await store.get(key);
    const manifest = normalizeManifest(current ? (JSON.parse(new TextDecoder().decode(current)) as CacheManifest | CacheEntry) : null);
    manifest.entries[id] = entry;
    const next = new TextEncoder().encode(JSON.stringify(manifest));
    if (!store.compareAndSwap) return void (await store.put(key, next, "application/json"));
    if (await store.compareAndSwap(key, current, next, "application/json")) return;
  }
  throw new Error("önbellek indeksi sürekli değişiyor");
}

/** Sağlayıcı kimliğini dosya yoluna güvenli parçaya çevirir ("fal:flux-dev" → "fal_flux-dev"). */
const providerSlug = (id: string) => id.replace(/[^a-zA-Z0-9._-]/g, "_");

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/ogg": "ogg",
};

/** Önbellek girdisinin anahtarı: sağlayıcı kimliği, varsa çıktıyı etkileyen ayarla birlikte.
 * Boş dize de bir ayardır (ses boş bırakıldı); yalın kimlik yalnız ayarı olmayan sağlayıcıya aittir. */
export function cacheEntryKey(adapter: { id: string; cacheSalt?: string; saltIsDefaultVoice?: boolean }, voicePinned?: boolean): string {
  return adapter.cacheSalt === undefined || (voicePinned && adapter.saltIsDefaultVoice) ? adapter.id : `${adapter.id}#${adapter.cacheSalt}`;
}

/** İsteğin içerik hash'i; referans görseller kendi hash'leriyle temsil edilir. */
export function hashRequest(req: GenerationRequest): string {
  const canonical = {
    ...req,
    refs: req.refs?.map((r) => ({
      role: r.role,
      mimeType: r.mimeType,
      sha256: createHash("sha256").update(r.bytes).digest("hex"),
    })),
  };
  return createHash("sha256").update(stableStringify(canonical)).digest("hex");
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export class MediaGateway {
  /** Bölüm başına süren (henüz deftere yazılmamış) üretimlerin tahmini. */
  private readonly reserved = new Map<string, number>();
  /** Bölüm başına bütçe sırası (bkz. budgetTurn). */
  private readonly budgetQueue = new Map<string, Promise<unknown>>();

  /**
   * Bütçe kontrolü + rezervasyon ile defter kaydı + rezervasyonu bırakma birbirinin arasına girmesin: yoksa kontrol
   * defteri okurken biten bir çağrı hem deftere yazıp hem rezervasyonunu bırakabilir ve o tutar hiç sayılmaz.
   */
  private async budgetTurn<T>(episode: string | undefined, fn: () => Promise<T>): Promise<T> {
    if (!episode) return fn();
    const turn = (this.budgetQueue.get(episode) ?? Promise.resolve()).then(fn);
    const tail = turn.catch(() => {});
    this.budgetQueue.set(episode, tail);
    try {
      return await turn;
    } finally {
      if (this.budgetQueue.get(episode) === tail) this.budgetQueue.delete(episode);
    }
  }

  private readonly fetchFn: typeof fetch;
  private readonly health: HealthTracker;
  private readonly log: (message: string) => void;

  constructor(private readonly opts: GatewayOptions) {
    this.fetchFn = opts.fetch ?? fetch;
    this.health = opts.health ?? new HealthTracker();
    this.log = opts.log ?? (() => {});
  }

  get providers(): readonly ProviderAdapter[] {
    return this.opts.providers;
  }

  /** Yeteneğin görev yönlendirmesi; çağrı yapmadan yapılan tahmin ağ geçidiyle aynı sırayı kullanır. */
  async routeOf(capability: Capability): Promise<RouteChoice | undefined> {
    return this.opts.routing?.(capability);
  }

  /** Sağlayıcının kalan hesap kotası; desteklemiyorsa veya sorgu başarısızsa undefined. */
  async quota(providerId: string): Promise<Quota | undefined> {
    const adapter = this.opts.providers.find((p) => p.id === providerId);
    if (!adapter?.quota) return undefined;
    try {
      return await adapter.quota({ fetch: this.fetchFn });
    } catch (e) {
      this.log(`kota sorgulanamadı: ${providerId}: ${trText(safeErrorText(e))}`);
      return undefined;
    }
  }

  /** Para harcamadan hangi sağlayıcıların hangi sırayla deneneceğini gösterir. */
  plan(req: GenerationRequest, policy: RoutePolicy): RankedProvider[] {
    return rankProviders(this.opts.providers, req, policy, this.health);
  }

  /**
   * Yönlendirmenin bu istek için ilk seçeceği sağlayıcının referans sınırı (`maxRefs`); sağlayıcı yoksa ya da sınırsızsa
   * undefined. İstek referanssız sıralanır: çağıran, sınıra göre kaç görsel göndereceğini önceden planlayabilir
   * (sınırı aşan istek o sağlayıcıyı eler).
   */
  async refLimit(req: Omit<GenerationRequest, "refs">, policy: RoutePolicy): Promise<number | undefined> {
    const routed = await this.routedPolicy(req, policy);
    return this.plan(req, routed.policy)[0]?.adapter.limits.maxRefs;
  }

  /** Yönlendirmeyi ve bu üretimin yedeklerini politikaya işler (iş bazlı sağlayıcı seçimi varsa görev sırası karışmaz). */
  private async routedPolicy(req: GenerationRequest, policy: RoutePolicy, fallbacks?: readonly string[]) {
    const route = (req.providerId || policy.order) && !fallbacks?.length ? undefined : await this.opts.routing?.(req.capability);
    return { ...withJobFallbacks(this.opts.providers, req, policy, route, fallbacks), route };
  }

  async generate(req: GenerationRequest, run: RunOptions): Promise<GeneratedAsset> {
    return failurePrompts.run([req.prompt, req.negativePrompt, req.text], () => this.generateScoped(req, run));
  }

  /** Üretim sonucunu dosyaya ve önbellek indeksine yazar. */
  private async keep(
    requestHash: string,
    adapter: ProviderAdapter,
    voicePinned: true | undefined,
    result: Awaited<ReturnType<ProviderAdapter["generate"]>>,
  ): Promise<CacheEntry> {
    const { store } = this.opts;
    // Her üretim kendi klasörüne yazılır: başka sağlayıcının veya önceki üretimin
    // (başka bir bölümün referans verdiği) dosyası asla ezilmez.
    const generationDir = `assets/${requestHash}/${providerSlug(adapter.id)}-${randomBytes(4).toString("hex")}`;
    const files: StoredFile[] = [];
    for (const [i, file] of result.files.entries()) {
      const key = `${generationDir}/${i}.${EXTENSIONS[file.mimeType] ?? "bin"}`;
      files.push({ key, uri: await store.put(key, file.bytes, file.mimeType), mimeType: file.mimeType });
    }
    const entry: CacheEntry = { providerId: adapter.id, files, words: result.words };
    try {
      await addCacheEntry(store, `cache/${requestHash}.json`, cacheEntryKey(adapter, voicePinned), entry);
    } catch (e) {
      // Üretim ödendi ve dosyaları yazıldı: indeks hatası sonucu düşürüp yeniden istek göndertmesin.
      this.log(`önbellek indeksi yazılamadı: ${requestHash.slice(0, 12)} (${adapter.id}): ${trText(safeErrorText(e))}`);
    }
    return entry;
  }

  /**
   * Açık "Devam et": bu isteğin kabul edilmiş işi sorulabiliyorsa (`resume`) önce sonucu alınır; para yeniden
   * harcanmaz (ücret ilk denemede deftere yazıldı). İş sürüyorsa ya da sorulamıyorsa kayıt durur ve hata döner.
   * Servis "hata" ya da "iş yok" derse kayıt silinir ve undefined döner: olağan yol yeni istek gönderir. Metni, sesi
   * ya da servisi değişmiş istek başka bir istektir.
   */
  private async resumeHeld(
    req: GenerationRequest,
    policy: RoutePolicy,
    run: RunOptions,
    requestHash: string,
    emit: (event: GatewayEvent) => void,
  ): Promise<GeneratedAsset | undefined> {
    if (!run.holdUnknown || !run.episodeId || !retryUnknown.getStore()) return undefined;
    const { store, ledger } = this.opts;
    const key = unknownKey(run.episodeId, run.stage ?? "", run.refId ?? "");
    const held = await readUnknown(store, key);
    if (!held?.jobId || held.requestHash !== requestHash) return undefined;
    // Bu isteğin artık kullanamayacağı servisin işi sorulmaz (kullanıcı başka servis seçti).
    const usable = rankProviders(this.opts.providers, req, { ...policy, paidFallback: undefined });
    const adapter = usable.find((r) => r.adapter.id === held.providerId)?.adapter;
    if (!adapter?.resume) return undefined;
    const startedAt = Date.now();
    const event = { providerId: adapter.id, capability: req.capability, stage: run.stage, refId: run.refId };
    let result: Awaited<ReturnType<ProviderAdapter["generate"]>> | undefined;
    try {
      run.signal?.throwIfAborted();
      this.log(`yarım kalan iş soruluyor: ${adapter.id}: ${held.jobId}`);
      result = await adapter.resume(held.jobId, {
        fetch: this.fetchFn,
        signal: run.signal,
        onProgress: (m) => this.log(`${adapter.id}: ${safeFailureRaw(m)}`),
      });
    } catch (error) {
      if (run.signal?.aborted) throw error;
      const reason = errorText(error);
      emit({ type: "failure", ...event, durationMs: Date.now() - startedAt, error: reason, ...failureDiagnostic(error), billed: false, fallback: false, costMicros: 0 });
      throw new UnknownResultError(held, reason);
    }
    if (!result) {
      this.log(`önceki iş sonuçsuz (hata ya da bulunamadı), yeniden gönderilecek: ${adapter.id}: ${held.jobId}`);
      await store.delete(key);
      return undefined;
    }
    const durationMs = Date.now() - startedAt;
    await ledger.record({
      at: new Date().toISOString(),
      episodeId: run.episodeId,
      stage: run.stage,
      refId: run.refId,
      providerId: adapter.id,
      capability: req.capability,
      estimateMicros: 0,
      cacheHit: false,
      requestHash,
      durationMs,
    });
    const entry = await this.keep(requestHash, adapter, req.voicePinned, result);
    await store.delete(key);
    emit({ type: "success", ...event, costMicros: 0, durationMs });
    return { requestHash, ...entry, costMicros: 0, cacheHit: false };
  }

  private async generateScoped(input: GenerationRequest, run: RunOptions): Promise<GeneratedAsset> {
    const { req, policy, route } = await this.routedPolicy(input, run.policy, run.fallbackProviderIds);
    const emit = (event: GatewayEvent) => {
      const observer = gatewayAttemptObserver.getStore();
      if (observer) {
        // Olaylar yalnız bu listedeki sağlayıcılardan gelir (önbellek de listeyle süzülür).
        const adapter = this.opts.providers.find((candidate) => candidate.id === event.providerId)!;
        const model = (adapter as { model?: unknown }).model;
        try {
          observer({ ...event,
            model: typeof model === "string" ? model : adapter.id.split(":").at(-1),
            billing: billingOfAdapter(adapter),
            priceKnown: priceKnown(adapter.price),
          });
        } catch { /* Gözlemci hatası sağlayıcı denemesini bozmaz */ }
      }
      try { run.onEvent?.(event); } catch { /* Gözlemci hatası sağlayıcı denemesini bozmaz */ }
      try { this.opts.onEvent?.(event); } catch { /* Gözlemci hatası sağlayıcı denemesini bozmaz */ }
    };
    // Önbellek anahtarı çağıranın isteğinden: yedek eklemek hazır sonucu geçersiz kılıp yeniden ödetmesin.
    const requestHash = hashRequest(input);
    const manifestKey = `cache/${requestHash}.json`;
    const { store, ledger } = this.opts;

    const manifest = normalizeManifest(await getJson<CacheManifest | CacheEntry>(store, manifestKey));

    if (!run.noCache) {
      // Önbellekteki sonuç ancak bu politikanın seçebileceği bir sağlayıcıdan geliyorsa kullanılır
      // (ör. --provider ile başka model istendiyse veya premium bölümde ucuz model sonucu varsa kullanılmaz).
      // Sağlık durumu dikkate alınmaz: soğumadaki sağlayıcının eski sonucu hâlâ geçerlidir.
      // Ücretli yedek süzgeci de uygulanmaz: hazır sonuç para harcatmaz, atlamak yeniden ödetir.
      const acceptable = rankProviders(this.opts.providers, req, { ...policy, paidFallback: undefined }).map((r) => cacheEntryKey(r.adapter, req.voicePinned));
      const cachedId = acceptable.find((id) => manifest.entries[id]);
      const cached = cachedId ? manifest.entries[cachedId] : undefined;
      if (cached) {
        this.log(`önbellek: ${requestHash.slice(0, 12)} (${cached.providerId})`);
        emit({ type: "cache_hit", providerId: cached.providerId, capability: req.capability, stage: run.stage, refId: run.refId });
        await ledger.record({
          at: new Date().toISOString(),
          episodeId: run.episodeId,
          stage: run.stage,
          refId: run.refId,
          providerId: cached.providerId,
          capability: req.capability,
          estimateMicros: 0,
          cacheHit: true,
          requestHash,
        });
        return { requestHash, ...cached, costMicros: 0, cacheHit: true };
      }
    }

    const resumed = await this.resumeHeld(req, policy, run, requestHash, emit);
    if (resumed) return resumed;

    const candidates = this.plan(req, policy);
    if (candidates.length === 0) {
      const reason = noCandidateReason(this.opts.providers, req, policy, route);
      throw new NoProviderError(
        reason === "noProvider"
          ? msg("gw.noProvider", { capability: req.capability, quality: req.quality, tier: policy.tier })
          : noCandidateText(reason, req.capability),
      );
    }

    const failures: { providerId: string; error: unknown }[] = [];
    let skippedForBudget = 0;

    for (const [index, { adapter, estimateMicros }] of candidates.entries()) {
      const bill = billing(adapter.price, req);
      // Paralel çağrılar aynı anda "tavanın altında" görmesin: süren çağrıların tahmini de sayılır (rezervasyon).
      const episode = run.episodeId;
      // Fiyatı bilinmiyorsa deftere "ücretsiz" sanılmasın diye işaretlenir.
      const unpriced = priceKnown(adapter.price) ? {} : ({ priceKnown: false } as const);
      // Fiyatı bilinmeyen servis de ücretli sayılır; ücretsiz ve yerel servis eskisi gibi yeniden dener.
      const paid = !priceKnown(adapter.price) || estimateMicros > 0;
      const heldKey = run.holdUnknown && episode && paid ? unknownKey(episode, run.stage ?? "", run.refId ?? "") : undefined;
      const pending = heldKey ? await readUnknown(store, heldKey) : undefined;
      if (pending && !retryUnknown.getStore()) {
        const resumable = this.opts.providers.some((p) => p.id === pending.providerId && p.resume);
        throw new UnknownResultError(pending, resumable ? msg("gw.notAsked") : undefined);
      }
      const fits = await this.budgetTurn(episode, async () => {
        // Fiyat bildirmeyen servisi ne sınır ne onay tavanı durdurur: adıyla onaylanmadıysa hiç çağrılmaz.
        if (!priceKnown(adapter.price) && !run.approvedUnpriced?.includes(adapter.id)) {
          const spent = episode ? (await ledger.spent(episode)) + (this.reserved.get(episode) ?? 0) : 0;
          throw new CostApprovalRequiredError(adapter.id, req.capability, estimateMicros, spent, undefined, [adapter.id]);
        }
        // Para denetimi her çağıranın (Stüdyo, CLI, MCP, devam, yedek) geçtiği bu tek yerde: fiyatı bilinen ücretli
        // çağrı sınır ya da onay olmadan yapılmaz. Bölümsüz çağrıda tek çağrının tutarı tavanla karşılaştırılır.
        if (estimateMicros > 0) {
          const cap = run.budgetCapMicros ?? run.approvalCapMicros;
          const spent = episode ? (await ledger.spent(episode)) + (this.reserved.get(episode) ?? 0) : 0;
          const unknown = candidates.filter((c) => !priceKnown(c.adapter.price)).map((c) => c.adapter.id);
          if (cap === undefined) throw new CostApprovalRequiredError(adapter.id, req.capability, estimateMicros, spent, undefined, unknown);
          if (spent + estimateMicros > cap) {
            if (run.budgetCapMicros === undefined) throw new CostApprovalRequiredError(adapter.id, req.capability, estimateMicros, spent, cap, unknown);
            this.log(`bütçe: ${adapter.id} atlandı (${formatUsd(spent)} + ${formatUsd(estimateMicros)})`);
            return false;
          }
        }
        if (episode) this.reserved.set(episode, (this.reserved.get(episode) ?? 0) + estimateMicros);
        return true;
      });
      if (!fits) {
        emit({ type: "budget_skip", providerId: adapter.id, capability: req.capability, estimateMicros, stage: run.stage, refId: run.refId });
        skippedForBudget++;
        continue;
      }
      let held = true;
      const release = () => {
        if (!episode || !held) return;
        held = false;
        const left = (this.reserved.get(episode) ?? 0) - estimateMicros;
        if (left > 0) this.reserved.set(episode, left);
        else this.reserved.delete(episode);
      };

      const startedAt = Date.now();
      let result: Awaited<ReturnType<typeof adapter.generate>>;
      try {
        this.log(`üretiliyor: ${adapter.id} ~${spendLabel(estimateMicros, unpriced.priceKnown === false)}`);
        emit({
          type: "attempt",
          providerId: adapter.id,
          capability: req.capability,
          estimateMicros,
          stage: run.stage,
          refId: run.refId,
          attempt: index + 1,
          total: candidates.length,
          ...unpriced,
        });
        run.signal?.throwIfAborted();
        if (pending) await store.delete(heldKey!);
        result = await adapter.generate(req, {
          fetch: this.fetchFn,
          signal: run.signal,
          onProgress: (m) => this.log(`${adapter.id}: ${safeFailureRaw(m)}`),
        });
        if (result.files.length === 0) throw new LocalizedError(msg("gw.noFiles"));
        this.health.recordSuccess(adapter.id);
      } catch (error) {
        if (run.noFallback && run.signal?.aborted) {
          release();
          throw error;
        }
        const original = errorText(error);
        const safe = typeof original === "string" ? sanitizeWorkText(safeFailureRaw(original), 300) : safeFailureMessage(original);
        const message = safeFailureRaw(trText(safe)) || trText(msg("gw.unreadableResponse"));
        const diagnostic = failureDiagnostic(error);
        if (error instanceof ContentRejectedError) diagnostic.code ??= "content_rejected";
        // Kabul edilmiş işin sonucu bulunamadı: bu 404 "böyle bir model yok" demek değildir.
        if (error instanceof SubmittedJobError && diagnostic.httpStatus === 404) diagnostic.code = "result_missing";
        const raw = diagnostic.raw && safeFailureRaw(diagnostic.raw);
        // İş kabul edildikten sonra düştü: sağlayıcı büyük olasılıkla ücretlendirdi. Tahmin deftere yazılır (tavan doğru
        // kalsın) ve başka sağlayıcıya geçilmez (aynı varlık ikinci kez ödenmesin); hata yukarı çıkar. Rezervasyon
        // ancak defter kaydından sonra bırakılır.
        if (error instanceof SubmittedJobError || (run.noFallback && !(error instanceof ContentRejectedError))) {
          this.health.recordFailure(adapter.id);
          // Kayıt defterden önce yazılır: sonraki bir hata yeniden göndermeye yol açmasın.
          // İşi sonradan sorulabilen serviste "Devam et" önce bunu kullanır (resumeHeld): kimin, hangi isteğin işi.
          const later = adapter.resume && error instanceof SubmittedJobError && error.jobId ? { providerId: adapter.id, requestHash } : undefined;
          const unknown = heldKey && error instanceof SubmittedJobError
            ? { stage: run.stage ?? "", refId: run.refId ?? "", ...(error.jobId ? { jobId: error.jobId } : {}), at: new Date().toISOString(), ...later }
            : undefined;
          if (unknown) await writeUnknown(store, heldKey!, unknown);
          const durationMs = Date.now() - startedAt;
          this.log(`hata (ücretlendirilmiş olabilir): ${adapter.id}: ${message}`);
          emit({
            type: "failure",
            providerId: adapter.id,
            capability: req.capability,
            durationMs,
            error: safe,
            ...diagnostic,
            raw,
            billed: error instanceof SubmittedJobError,
            fallback: false,
            costMicros: estimateMicros,
            stage: run.stage,
            refId: run.refId,
          });
          try {
            await this.budgetTurn(episode, async () => {
              await ledger.record({
                at: new Date().toISOString(),
                episodeId: run.episodeId,
                stage: run.stage,
                refId: run.refId,
                providerId: adapter.id,
                capability: req.capability,
                estimateMicros,
                cacheHit: false,
                requestHash,
                durationMs,
                error: message.slice(0, 300),
                ...unpriced,
              });
              release();
            });
          } finally {
            release();
          }
          throw unknown ? new UnknownResultError(unknown, later ? errorText((error as SubmittedJobError).cause ?? error) : undefined) : error;
        }
        // Çıktı filtreye takıldı ama üretim ücretlendi (ör. fal NSFW → siyah görsel): tahmin deftere yazılır, rezervasyon
        // kayıtla aynı sırada bırakılır; yine de başka sağlayıcı denenir (içerik reddi sağlayıcı arızası değil).
        if (run.signal?.aborted) {
          release();
          throw error;
        }
        const billed = error instanceof ContentRejectedError && error.billed;
        if (!billed) release();
        // İçerik reddi sağlayıcı arızası değildir; sayılırsa birkaç ret tüm sağlayıcıyı kapatır (30 Eki).
        if (!(error instanceof ContentRejectedError)) this.health.recordFailure(adapter.id);
        const durationMs = Date.now() - startedAt;
        this.log(`hata${billed ? " (ücretlendi)" : ""}: ${adapter.id}: ${message}`);
        emit({
          type: "failure",
          providerId: adapter.id,
          capability: req.capability,
          durationMs,
          error: safe,
          ...diagnostic,
          raw,
          billed,
          fallback: !run.noFallback && index < candidates.length - 1,
          fallbackTo: !run.noFallback ? candidates[index + 1]?.adapter.id : undefined,
          costMicros: billed ? estimateMicros : 0,
          stage: run.stage,
          refId: run.refId,
        });
        failures.push({ providerId: adapter.id, error: new LocalizedError(typeof safe === "string" ? msg("gw.text", { text: safe }) : safe) });
        // Başarısız deneme de kayda geçer: hangi sağlayıcı ne kadar süre sonra neden düştü görünsün.
        const record = () =>
          ledger.record({
            at: new Date().toISOString(),
            episodeId: run.episodeId,
            stage: run.stage,
            refId: run.refId,
            providerId: adapter.id,
            capability: req.capability,
            estimateMicros: billed ? estimateMicros : 0,
            cacheHit: false,
            requestHash,
            durationMs,
            error: message.slice(0, 300),
            ...unpriced,
          });
        if (billed) {
          try {
            await this.budgetTurn(episode, async () => {
              await record();
              release();
            });
          } finally {
            release();
          }
        } else {
          await record();
        }
        if (run.noFallback) throw error;
        continue;
      }

      // Üretim ödendi: buradan sonraki depo/defter hataları sağlayıcı arızası sayılmaz ve başka sağlayıcıya
      // yeniden ödetilmez; hata yukarı çıkar (aynı istek tekrar çalışınca önbellek ya da yeni üretim karar verir).
      try {
        const durationMs = Date.now() - startedAt;
        // Önce defter: dosya yazımı başarısız olsa da ödenen üretim tavana sayılır. Kayıt ve rezervasyonun bırakılması
        // aynı sırada: arada bir bütçe kontrolü tutarı iki yerde de göremez.
        await this.budgetTurn(episode, async () => {
          await ledger.record({
            at: new Date().toISOString(),
            episodeId: run.episodeId,
            stage: run.stage,
            refId: run.refId,
            providerId: adapter.id,
            capability: req.capability,
            estimateMicros,
            cacheHit: false,
            requestHash,
            durationMs,
            units: bill.units,
            unitLabel: bill.unitLabel,
            ...unpriced,
          });
          release();
        });
        const entry = await this.keep(requestHash, adapter, req.voicePinned, result);
        emit({ type: "success", providerId: adapter.id, capability: req.capability, costMicros: estimateMicros, durationMs, stage: run.stage, refId: run.refId, ...unpriced });
        return { requestHash, ...entry, costMicros: estimateMicros, cacheHit: false, ...unpriced };
      } finally {
        release();
      }
    }

    // Bir sağlayıcı düştü, kalanlar bütçe yüzünden atlandıysa da kullanıcıya bütçe onayı sorulmalı.
    if (skippedForBudget > 0) {
      const episode = run.episodeId ?? "-";
      throw new BudgetExceededError(
        failures.length
          ? msg("gw.budget.failed", { episode, list: failureList(failures, "gw.join.semi") })
          : msg("gw.budget", { episode }),
      );
    }
    // Ücretsiz seçenekler düştü ve ücretli yedek ayar yüzünden hiç denenmediyse kullanıcı bunu bilsin.
    throw new AllProvidersFailedError(
      failures,
      paidFallbackBlocked(this.opts.providers, req, policy, route) ? taskNameOf(req.capability) : undefined,
    );
  }
}
