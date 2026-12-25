import { DRAFT_REVIEW, MISSING_MODEL_PREFIX, modelFor, msg, parseAcpChoice, SET_PIECES, type AgentRole, type Capability, type CostRequest, type ModelSettings, type Msg, type Text } from "@ys/core";
import { applyRoute, billing, noCandidateReason, noCandidateText, priceKnown, rankProviders, withJobFallbacks, type GenerationRequest, type MediaGateway, type ProviderAdapter, type RouteChoice, type RoutePolicy } from "@ys/media-gateway";
import { gateBefore, isApproved, motionModeOf, shotInsert, STAGES, type EpisodeState, type MotionMode, type Stage } from "./state.ts";
import { voiceFields, voicePolicy } from "./voice-choice.ts";
import { clipsNeedOwnApproval } from "./cost-approval.ts";
import { SHORT } from "./short.ts";
import { clipSeconds } from "./timing.ts";
import { REVERSE } from "./variety.ts";

/*
 * Bölüm maliyet ve süre tahmini. Para harcamaz, ağır bağımlılık yüklemez (stüdyo sunucusu çağırır).
 * - Maliyet: router'ın o adımda gerçekten seçeceği sağlayıcının fiyatı, fatura yuvarlaması dahil.
 * - Süre: defterden ölçülen sağlayıcı gecikmesi; ölçüm yoksa aşağıdaki varsayılanlar.
 * Bölüm ilerledikçe varsayımlar gerçek sayılarla değişir (karakter sayısı, çekim sayısı ve süreleri).
 */

/*
 * Satır metinleri (etiket, birim, dayanak, uyarı) çevrilebilir mesajdır: Stüdyo seçili dilde gösterir.
 */
export const STAGE_LABELS: Record<Stage, Msg> = Object.fromEntries(
  STAGES.map((s) => [s, msg(`cost.stage.${s}` as const)]),
) as Record<Stage, Msg>;

/** Dayanak parçalarını "a; b" olarak birleştirir (boş parçalar atlanır). */
const joinText = (first: Text, ...rest: (Text | false)[]): Text =>
  rest.reduce<Text>((a, b) => (b ? msg("cost.join", { a, b }) : a), first);

/** Ölçüm yokken çağrı başı süre (ms). 29 Eki çalıştırmalarından. Tahminde fiyatlanan her yetenek burada. */
const DEFAULT_LATENCY_MS = {
  t2i: 12_000,
  i2i_multiref: 15_000,
  i2v: 140_000,
  tts: 10_000,
  tts_timestamps: 8_000,
} satisfies Partial<Record<Capability, number>>;

/** Tahminin fiyatladığı istek: süresi bilinen yeteneklerden biri. */
type PricedRequest = GenerationRequest & { capability: keyof typeof DEFAULT_LATENCY_MS };

/** Ajan aşamaları: sabit + dakika başı (gerçek ölçümler: 3 dk senaryo $0.14/~50 sn, stil $0.014/12 sn). */
const AGENT_MODEL: Partial<Record<Stage, { usd: number; usdPerMin: number; sec: number; secPerMin: number }>> = {
  style: { usd: 0.015, usdPerMin: 0, sec: 12, secPerMin: 0 },
  story: { usd: 0.06, usdPerMin: 0.004, sec: 40, secPerMin: 3 },
  // Yazar + senaryo doktoru, iki Opus geçişi. 30 Eki ölçümü: 1 dk $0.36/140 sn, 10 dk $1.08/376 sn.
  script: { usd: 0.28, usdPerMin: 0.08, sec: 114, secPerMin: 26 },
  cast: { usd: 0.02, usdPerMin: 0.002, sec: 20, secPerMin: 2 },
  shots: { usd: 0.04, usdPerMin: 0.015, sec: 20, secPerMin: 8 },
};

/**
 * Kare denetimi (Haiku, 1 kare + en fazla 3 referans görsel). 30 Eki ölçümü (10 dk bölüm, 101 kare):
 * kontrol başı ~$0.001 ve ~3 sn; karelerin %49'u yeniden çizildi (çoğu "yazı" ve "konu eksik").
 */
const QA = { usd: 0.0012, ms: 3_000, redrawRate: 0.45 };

/**
 * Vektör modu (yalnız Claude). İlk ölçüm (30 Eki, 1 dk): nesne ~$0.017; render ~1,9× video süresi; sahne başı ~2 nesne.
 * Sahneleme kuralları + Opus karakterlerden sonra ikinci ölçüm (30 Eki, 1 dk, 3 sahne, 5 varlık): varlık ~$0.07 / 62 sn,
 * sahne yönetmeni ~$0.14/sahne (10 dk bölümde ~$0.04); ikisinin arası alındı. Üçüncü ölçüm (30 Eki, Pony Express, referans
 * görselli): karakter ilk çizimi (Opus) $0.10–0.21, ort. ~$0.15; mekân (Sonnet) ~$0.04; kapı denetimi çizim başı ~$0.002.
 */
// reviseRate/retryRate (8 barajı, 13 Kas ölçümü): tezgâhın 30 karesini kontrol listeli denetçi iki ölçümde %73 oranında
// 8 ve üstü puanladı (eski genel puanla 0). Sahne başına ortalama 4,7 kare: sahnelerin ~%80'i ilk denetimde en az bir
// geçemeyen kare taşır. Yeniden planın geçme oranı henüz ölçülmedi; çoğunun bir tur daha alacağı varsayılır.
const VECTOR = { characterUsd: 0.15, backgroundUsd: 0.04, assetSec: 30, sceneUsd: 0.1, sceneSec: 36, propUsd: 0.017, propSec: 12, propsPerScene: 2, renderX: 1.9, reviseRate: 0.8, retryRate: 0.8 };

/**
 * Kalite kapısı (30 Eki): her SVG kullanılmadan önce iki ucuz görsel çağrıyla (kör tahmin + kapı, Haiku) denetlenir;
 * geçemeyen kusurlarla yeniden çizilir (en çok 3 çizim). 30 Eki ölçümü (Pony Express, 11 varlık): denetim çizim başı
 * ~$0.002; 11 varlıkta 18 çizim (~0,6 ek çizim/varlık, kapı ayarı öncesi; sonra düşmesi beklenir).
 */
// planUsd: çizimden önce plan (Sonnet, referans görselleriyle). Henüz ölçülmedi: kapı çağrısının görsel girdisinden tahmin.
// readyMadeUsd: nesne için Commons'taki hazır SVG adaylarının denetimi (en çok 2 × kapı + boy ajanı). Bulunursa çizim
// parası hiç harcanmaz; bulunma oranı ölçülmediği için tasarruf düşülmez (tahmin üstten).
const GATE = { checkUsd: 0.002, extraDraws: 0.6, planUsd: 0.015, readyMadeUsd: 0.005 };
/**
 * Yan görünüş (input.sideViews): yürüyen karakter başına bir tasarımcı çizimi + kapı, kapıdan dönerse düzeltme.
 * 31 Eki defter ölçümü: vector-designer:character ~$0.128, redraw ~$0.183, kör tahmin + kapı ~$0.028.
 */
const SIDE_VIEW = { drawUsd: 0.13, redrawUsd: 0.18, checkUsd: 0.028, sec: 40 };
/** Ters açı (input.reverseViews): çok kullanılan oda başına bir arka plan çizimi (Sonnet, VECTOR.backgroundUsd) + kapı. */
const REVERSE_VIEW = { drawUsd: 0.04, checkUsd: 0.028, sec: 40 };
/**
 * Set eşyası (input.setDressing): bölüm başına bir set düzenleyici çağrısı (Sonnet, kısa JSON; henüz ölçülmedi) ve mekân
 * başına en çok SET_PIECES nesne çizimi (nesne gibi: plan + çizim + kapı).
 */
const SET_DRESSING = { agentUsd: 0.02, agentSec: 20 };

const withReality = (drawUsd: number) => GATE.planUsd + drawUsd * (1 + GATE.extraDraws) + GATE.checkUsd * (1 + GATE.extraDraws);

/**
 * Kare denetimi. 13 Kas ölçümü: kontrol listeli denetçi (Haiku 5.5) kare başına ~$0.0015 (30 kare $0.044–0.046; her kare
 * için 13 madde kanıtıyla), grup en çok 4 kare (DRAFT_REVIEW.batch). 25 Ara: grup başına iki çağrı (görüntü soruları ve
 * anlatım soruları); aynı karelerde 4'er koşuda grup başına $0.0038 → $0.0065 ölçüldü.
 */
const REVIEW = { perBatch: DRAFT_REVIEW.batch, batchUsd: 0.01, batchSec: 14, stillSec: 0.8 };
/** Yayın paketi: tek yazım çağrısı (başlık, açıklama, bölümler, etiketler) + yerel küçük resim karesi. */
const PACKAGE = { usd: 0.03, sec: 25 };

/** Aynı anda kaç görsel/klip üretiliyor (pipeline concurrency). */
const PARALLEL = 3;
/** "Hepsi"nde ortalama çekim süresi: her klip 5 saniyelik fatura adımına sığsın (yönetmenin kuralı 3–5 sn). */
const ANIMATED_SHOT_SEC = 4.5;
const CHARS_PER_WORD = 6.5;
const WPM_DEFAULT: Record<string, number> = { tr: 115, de: 125, fi: 110, en: 150, es: 155, pt: 150, fr: 150 };

export interface EstimateRow {
  stage: Stage;
  label: Text;
  providerId?: string;
  /** Model sütununda sağlayıcının yanında gösterilen açıklama ("SVG", "taslak denetimi"); sağlayıcı yoksa tek başına. */
  via?: Text;
  quantity: number;
  /** Birim; mesajsa `.one` eki tekil biçimdir (Stüdyo miktar 1 iken onu kullanır). */
  unit: Text;
  costUsd: number;
  /** false: servis fiyat bildirmiyor ya da aday yok; `costUsd` sayı olarak gösterilmez. */
  priceKnown?: false;
  /** Aday kalmadıysa nedeni (sayı yerine bu yazılır). */
  reason?: Text;
  /** Satırın ücretli medya payı (harcama onayı yalnız bunu sorar; ajan çağrıları sayılmaz). */
  mediaUsd?: number;
  seconds: number;
  done: boolean;
  /** Tahminin dayanağı: "ölçüm (n=12)" veya "varsayılan". */
  basis: Text;
}

export interface EpisodeEstimate {
  mode: MotionMode;
  videoSec: number;
  shots: number;
  rows: EstimateRow[];
  totalUsd: number;
  totalSeconds: number;
  remainingUsd: number;
  remainingSeconds: number;
  /** Bilinen toplam; bilinen hiçbir tutar yoksa ve fiyatı bilinmeyen servis varsa null. */
  usd: number | null;
  /** false: en az bir adımın tutarı bilinmiyor. */
  priceKnown: boolean;
  /** Sırada olup fiyat bildirmeyen servisler: tavan ve harcama sınırı bunları durduramaz. */
  unknownProviders: string[];
  /** Kalan ücretli medya tutarı (bilinen kısım). */
  remainingMediaUsd: number;
  /**
   * Hareket notu var ve çekim planı henüz yok: hangi çekimlerin hareketli olacağı bilinmez, tutarlar "en çok"tur. Bu,
   * bütün çekimler hareketli olursa kliplerin tutarıdır ("Hepsi" ile aynı sayı). Klip fiyatı bilinmiyorsa yoktur.
   */
  clipUpperUsd?: number;
  /** Uyarılar: sağlayıcı yok, bütçe yetmiyor… */
  warnings: Text[];
}

export interface EstimateContext {
  providers: readonly ProviderAdapter[];
  /** measuredLatency() çıktısı. */
  latency: Record<string, { avgMs: number; n: number }>;
  /** Kullanıcı model seçimleri (`acp:<ajan>:<model>` rolleri $0 sayılır). */
  models?: ModelSettings;
  /** Karakter → kartındaki yön görünümü sayısı (`characterViewCounts`); yoksa karakter başına bir referans sayılır. */
  characterViews?: Record<string, number>;
  /** Görev yönlendirmesi (yetenek → sağlayıcı sırası): tahmin gerçek üretimin seçeceği sağlayıcıyla yapılır. */
  routing?: (capability: Capability) => RouteChoice | undefined;
}

/** Yönlendirme sırasını politikaya işler (istekte sağlayıcı sabitliyse dokunmaz). */
export function withRouting(ctx: Pick<EstimateContext, "routing">, req: Pick<GenerationRequest, "capability" | "providerId">, policy: RoutePolicy): RoutePolicy {
  return applyRoute(req, policy, req.providerId ? undefined : ctx.routing?.(req.capability));
}

/** Tek bir isteğin adayları: ağ geçidinin deneyeceği sıra, fiyatı bilinmeyenler ve aday yoksa nedeni. */
export function quoteRequest(
  ctx: Pick<EstimateContext, "providers" | "routing">,
  request: GenerationRequest,
  policy: RoutePolicy,
  fallbackProviderIds?: readonly string[],
) {
  const route = request.providerId && !fallbackProviderIds?.length ? undefined : ctx.routing?.(request.capability);
  const { req, policy: routed } = withJobFallbacks(ctx.providers, request, policy, route, fallbackProviderIds);
  const ranked = rankProviders(ctx.providers, req, routed);
  const top = ranked[0];
  const reason = top ? undefined : noCandidateReason(ctx.providers, req, routed, route);
  return {
    ranked,
    top,
    unknownProviders: ranked.filter((r) => !priceKnown(r.adapter.price)).map((r) => r.adapter.id),
    reason:
      reason === undefined
        ? undefined
        : reason === "noProvider"
          ? msg("cost.noProvider", { capability: req.capability })
          : noCandidateText(reason, req.capability),
  };
}

const STAGE_ROLES: Record<"style" | "story" | "script" | "cast" | "shots", readonly AgentRole[]> = {
  style: ["style-picker"],
  story: ["story-architect"],
  script: ["screenwriter", "script-doctor"],
  cast: ["casting-director"],
  shots: ["director"],
};

/** Verilen ajan rolü ACP (`acp:<ajan>:<model>`) seçimiyle çalışıyorsa arka uç adını döndürür. */
const acpBackend = (models: ModelSettings | undefined, role: AgentRole): string | undefined =>
  models ? parseAcpChoice(modelFor(role, "", models))?.backend : undefined;

/** Tüm roller ACP ise maliyeti $0 ve sağlayıcıyı `acp:<ajan>` olarak döndürür; değilse Claude tahmini kalır. */
function agentPrice(
  models: ModelSettings | undefined,
  roles: readonly AgentRole[],
  claudeUsd: number,
): { providerId?: string; costUsd: number; priceKnown?: false; reason?: Msg } {
  const missing = roles.find((role) => modelFor(role, "", models).startsWith(MISSING_MODEL_PREFIX));
  if (missing) {
    const task = modelFor(missing, "", models).slice(MISSING_MODEL_PREFIX.length);
    return { costUsd: 0, priceKnown: false, reason: msg("agent.routingMissing", { agent: missing, task }) };
  }
  const selected = roles.map((role) => modelFor(role, "", models)).filter((m) => m && !m.startsWith(MISSING_MODEL_PREFIX));
  const backends = roles.map((r) => acpBackend(models, r));
  if (backends.every(Boolean)) {
    const uniq = [...new Set(backends)];
    return { providerId: uniq.length === 1 ? `acp:${uniq[0]}` : "acp", costUsd: 0 };
  }
  return { providerId: selected.length === roles.length ? `claude:${[...new Set(selected)].join("+")}` : "claude", costUsd: claudeUsd };
}

export function estimateEpisode(state: EpisodeState, ctx: EstimateContext, modeOverride?: MotionMode): EpisodeEstimate {
  const input = { ...state.input, motionMode: modeOverride ?? motionModeOf(state.input) };
  const models = ctx.models || input.agentModels ? { ...ctx.models, ...input.agentModels } : undefined;
  const mode = input.motionMode;
  const policy = { tier: input.tier };
  const warnings: Text[] = [];
  // Aynı uyarı birden çok satırdan gelebilir (ör. her klip için "sağlayıcı yok"): anahtar + parametreyle tekilleştirilir.
  const warned = new Set<string>();
  const warn = (w: Msg) => {
    const id = JSON.stringify(w);
    if (!warned.has(id)) warnings.push(w);
    warned.add(id);
  };
  const quality = input.tier === "premium" ? "hero" : "standard";
  const aspectRatio = input.width === input.height ? "1:1" : input.width > input.height ? "16:9" : "9:16";

  const voiceMs = state.voice ? Object.values(state.voice).reduce((n, v) => n + v.durationMs, 0) : 0;
  const videoSec = voiceMs > 0 ? voiceMs / 1000 : input.targetSec;
  const minutes = videoSec / 60;
  const avgShotSec = mode === "animated" ? ANIMATED_SHOT_SEC : 5.5;
  const shotList = state.shots;
  const shotCount = shotList?.length ?? Math.max(1, Math.round(videoSec / avgShotSec));

  const unknownProviders = new Set<string>();
  /** Bir isteği router'dan geçirip tek çağrının maliyet ve süresini verir. */
  const price = (req: PricedRequest, using: RoutePolicy = policy) => {
    const clip = req.capability === "i2v";
    const pinned = clip && input.providerId ? { ...req, providerId: input.providerId } : req;
    const quote = quoteRequest(ctx, pinned, using, clip ? input.fallbackProviderIds : undefined);
    for (const id of quote.unknownProviders) unknownProviders.add(id);
    const top = quote.top;
    if (!top) {
      warn(quote.reason!);
      return {
        providerId: undefined,
        usd: 0,
        ms: DEFAULT_LATENCY_MS[req.capability],
        basis: msg("cost.basis.noProvider"),
        units: 0,
        open: { priceKnown: false as const, reason: quote.reason! },
      };
    }
    const bill = billing(top.adapter.price, req);
    const measured = ctx.latency[top.adapter.id];
    return {
      providerId: top.adapter.id,
      usd: bill.micros / 1_000_000,
      ms: measured?.avgMs ?? DEFAULT_LATENCY_MS[req.capability],
      basis: measured ? msg("cost.basis.measured", { n: measured.n }) : msg("cost.basis.default"),
      units: bill.units,
      open: priceKnown(top.adapter.price) ? {} : { priceKnown: false as const },
    };
  };

  const rows: EstimateRow[] = [];
  const add = (row: Omit<EstimateRow, "label" | "done">) =>
    rows.push({ ...row, label: STAGE_LABELS[row.stage], done: Boolean(state.done[row.stage]) });

  // --- ajanlar
  const vector = mode === "vector";
  for (const stage of vector ? (["style", "story", "script", "cast"] as const) : (["style", "story", "script", "cast", "shots"] as const)) {
    // Diyalogda hikâye ve senaryo koddan kurulur.
    if (input.dialogue && (stage === "story" || stage === "script")) continue;
    const m = AGENT_MODEL[stage]!;
    const agent = agentPrice(models, STAGE_ROLES[stage], m.usd + m.usdPerMin * minutes);
    add({
      stage,
      ...agent,
      quantity: 1,
      unit: msg("unit.call"),
      seconds: m.sec + m.secPerMin * minutes,
      basis: msg("cost.basis.agents"),
    });
  }

  // --- konsept: karakter başı 3, mekân başı 2 aday + 3 deneme karesi
  const chars = state.cast?.characters.length ?? 2;
  const locs = state.cast?.locations.length ?? 3;
  // Kadro durağında tek üye yeniden çizdiriliyorsa yalnız onun adayları üretilir.
  const only = state.castDraw?.only ? state.castDraw.id : undefined;
  const conceptImages = only ? (state.cast?.locations.some((l) => l.id === only) ? 2 : 3) : chars * 3 + locs * 2 + 3;
  const ci = price({ capability: "t2i", quality, aspectRatio });
  const castNote = !state.cast && msg("cost.basis.castGuess", { characters: chars, locations: locs });
  if (vector) {
    const assets = chars + locs;
    const charAgent = agentPrice(
      models,
      ["vector-designer:character"],
      chars * (GATE.planUsd + VECTOR.characterUsd + GATE.extraDraws * VECTOR.backgroundUsd * 2 + GATE.checkUsd * (1 + GATE.extraDraws)),
    );
    const locAgent = agentPrice(models, ["vector-designer:background"], locs * withReality(VECTOR.backgroundUsd));
    const conceptAgent =
      charAgent.priceKnown === false ? charAgent : locAgent.priceKnown === false ? locAgent : charAgent.costUsd === 0 && locAgent.costUsd === 0
        ? agentPrice(models, ["vector-designer:character", "vector-designer:background"], 0)
        : { providerId: "claude", costUsd: charAgent.costUsd + locAgent.costUsd };
    add({
      stage: "concept",
      ...conceptAgent,
      via: msg("cost.via.svg"),
      quantity: assets,
      unit: msg("unit.asset"),
      // Karakterin ilk çizimi Opus, düzeltmeleri Sonnet; mekânlar Sonnet.
      seconds: (Math.ceil(assets / PARALLEL) * VECTOR.assetSec),
      basis: joinText(
        msg("cost.basis.vectorConcept", { character: VECTOR.characterUsd, location: VECTOR.backgroundUsd }),
        castNote,
        msg("cost.basis.gate", { pct: Math.round(GATE.extraDraws * 100) }),
      ),
    });
  } else {
    add({
      stage: "concept",
      providerId: ci.providerId,
      quantity: conceptImages,
      unit: msg("unit.image"),
      costUsd: ci.usd * conceptImages,
      mediaUsd: ci.usd * conceptImages,
      ...ci.open,
      seconds: (Math.ceil(conceptImages / PARALLEL) * ci.ms) / 1000,
      basis: joinText(ci.basis, castNote),
    });
  }

  // --- ses
  const scenes = state.script?.scenes.length ?? Math.max(1, Math.round(videoSec / 30));
  if (input.dialogue) addDialogueVoice();
  else addNarration();

  /** Diyalog: her konuşanın replikleri kendi servisiyle fiyatlanır; aşama tek satırdır. */
  function addDialogueVoice() {
    const lines: { speaker: string; text: string }[] = state.script?.scenes.flatMap((s) => s.lines ?? []) ?? input.dialogue!.scenes.flatMap((s) => s.lines);
    const parts = input.dialogue!.speakers.flatMap((speaker) => {
      const own = lines.filter((l) => l.speaker === speaker.id);
      if (!own.length) return [];
      const chars = own.reduce((n, l) => n + l.text.length, 0);
      const req: PricedRequest = { capability: "tts_timestamps", quality: "standard", text: "x".repeat(chars), ...voiceFields({ voiceChoice: speaker.voice }), language: input.lang };
      const speech = voicePolicy({ voiceChoice: speaker.voice }, policy);
      const v = price(quoteRequest(ctx, req, speech).top ? req : { ...req, capability: "tts" as const }, speech);
      // Replikler sırayla seslendirilir.
      return [{ v, chars, seconds: (own.length * v.ms) / 1000 }];
    });
    const sum = (of: (part: (typeof parts)[number]) => number) => parts.reduce((n, part) => n + of(part), 0);
    // Fiyatı bilinmeyen bir servis varsa toplam da bilinmiyor görünür.
    const shown = parts.find((part) => part.v.open.priceKnown === false) ?? parts[0]!;
    const providers = [...new Set(parts.map((part) => part.v.providerId))];
    add({
      stage: "voice",
      providerId: providers.length === 1 ? providers[0] : providers.filter(Boolean).join(" + "),
      quantity: sum((part) => part.chars),
      unit: msg("unit.chars"),
      costUsd: sum((part) => part.v.usd),
      mediaUsd: sum((part) => part.v.usd),
      ...shown.v.open,
      seconds: sum((part) => part.seconds),
      basis: shown.v.basis,
    });
  }

  function addNarration() {
    const lang = input.lang.split("-")[0]!;
    const narrationChars =
      state.script?.scenes.reduce((n, s) => n + s.narration.length, 0) ??
      Math.round(minutes * (WPM_DEFAULT[lang] ?? 140) * CHARS_PER_WORD);
    const vReq: PricedRequest = {
      capability: "tts_timestamps",
      quality: "standard",
      text: "x".repeat(narrationChars),
      ...voiceFields(input),
      language: input.lang,
    };
    // Videoya seçilmiş ses varsa tahmin de yalnız o servisten yapılır.
    const speech = voicePolicy(input, policy);
    const ttsReq = quoteRequest(ctx, vReq, speech).top ? vReq : { ...vReq, capability: "tts" as const };
    const v = price(ttsReq, speech);
    add({
      stage: "voice",
      providerId: v.providerId,
      quantity: narrationChars,
      unit: msg("unit.chars"),
      costUsd: v.usd,
      mediaUsd: v.usd,
      ...v.open,
      // Sahneler sırayla seslendirilir; ölçüm sahne başına.
      seconds: (scenes * v.ms) / 1000,
      basis: state.script ? v.basis : joinText(v.basis, msg("cost.basis.textGuess")),
    });
  }

  if (vector) {
    add({
      stage: "shots",
      ...agentPrice(models, ["vector-director"], scenes * VECTOR.sceneUsd),
      quantity: scenes,
      unit: msg("unit.scene"),
      seconds: Math.ceil(scenes / PARALLEL) * VECTOR.sceneSec,
      basis: msg("cost.basis.scenes", { usd: VECTOR.sceneUsd }),
    });
    const props = Math.round(scenes * VECTOR.propsPerScene);
    add({
      stage: "keyframes",
      ...agentPrice(models, ["vector-designer:prop"], props * (withReality(VECTOR.propUsd) + GATE.readyMadeUsd)),
      via: msg("cost.via.svg"),
      quantity: props,
      unit: msg("unit.object"),
      seconds: Math.ceil(props / PARALLEL) * VECTOR.propSec,
      basis: msg("cost.basis.props"),
    });
    if (input.setDressing !== false) {
      // Kaç eşya seçileceği önceden bilinmez: üst sınır, mekân başına SET_PIECES (seçildiyse kayıttaki sayı).
      const pieces = state.sets ? Object.values(state.sets).reduce((n, ids) => n + ids.length, 0) : locs * SET_PIECES;
      add({
        stage: "keyframes",
        ...agentPrice(models, ["set-dresser", "vector-designer:prop"], SET_DRESSING.agentUsd + pieces * (withReality(VECTOR.propUsd) + GATE.readyMadeUsd)),
        via: msg("cost.via.svg"),
        quantity: pieces,
        unit: msg("unit.object"),
        seconds: SET_DRESSING.agentSec + Math.ceil(pieces / PARALLEL) * VECTOR.propSec,
        basis: msg("cost.basis.setDressing", { max: SET_PIECES }),
      });
    }
    if (input.sideViews) {
      // Kaç karakterin yürüyeceği çekim planından önce bilinmez: üst sınır olarak bütün karakterler.
      const walkers = state.sideViews ? Object.keys(state.sideViews).length : chars;
      add({
        stage: "keyframes",
        ...agentPrice(models, ["vector-designer:character", "vector-designer:redraw"], walkers * (SIDE_VIEW.drawUsd + SIDE_VIEW.checkUsd + GATE.extraDraws * (SIDE_VIEW.redrawUsd + SIDE_VIEW.checkUsd))),
        via: msg("cost.via.svg"),
        quantity: walkers,
        unit: msg("unit.asset"),
        seconds: Math.ceil(walkers / PARALLEL) * SIDE_VIEW.sec,
        basis: msg("cost.basis.sideViews", { usd: SIDE_VIEW.drawUsd }),
      });
    }
    if (input.reverseViews !== false) {
      // Kaç odanın ters açı isteyeceği çekim planından önce bilinmez: üst sınır, en çok REVERSE.max mekân.
      const rooms = state.backgroundViews ? Object.keys(state.backgroundViews).length : Math.min(REVERSE.max, locs);
      add({
        stage: "keyframes",
        ...agentPrice(models, ["vector-designer:background"], rooms * (REVERSE_VIEW.drawUsd + REVERSE_VIEW.checkUsd) * (1 + GATE.extraDraws)),
        via: msg("cost.via.svg"),
        quantity: rooms,
        unit: msg("unit.asset"),
        seconds: Math.ceil(rooms / PARALLEL) * REVERSE_VIEW.sec,
        basis: msg("cost.basis.reverseViews", { max: REVERSE.max, usd: REVERSE_VIEW.drawUsd }),
      });
    }
    // Render öncesi taslak denetimi: her çekime bir kare + ucuz eleştiri, sorunlu sahneler yeniden planlanır; her turdan
    // sonra yeniden planlanan sahnelerin kareleri yeniden denetlenir (son kontrol). İkinci tura kötü kalanların retryRate'i.
    const draftBatches = Math.ceil(shotCount / REVIEW.perBatch);
    const replans = Math.ceil(scenes * VECTOR.reviseRate) * (1 + (DRAFT_REVIEW.rounds - 1) * VECTOR.retryRate);
    const rechecked = Math.ceil((replans * shotCount) / Math.max(1, scenes));
    const rechecks = Math.ceil(rechecked / REVIEW.perBatch);
    add({
      stage: "keyframes",
      ...agentPrice(models, ["scene-critic", "vector-director"], (draftBatches + rechecks) * REVIEW.batchUsd + replans * VECTOR.sceneUsd),
      via: msg("cost.via.draftReview"),
      quantity: shotCount,
      unit: msg("unit.frame"),
      seconds:
        (shotCount + rechecked) * REVIEW.stillSec +
        (Math.ceil(draftBatches / PARALLEL) + Math.ceil(rechecks / PARALLEL)) * REVIEW.batchSec +
        Math.ceil(replans / PARALLEL) * VECTOR.sceneSec,
      basis: msg("cost.basis.draft", { pct: Math.round(VECTOR.reviseRate * 100), rounds: DRAFT_REVIEW.rounds }),
    });
  }

  // --- kareler (referanslı)
  const kf = price({
    capability: "i2i_multiref",
    quality,
    aspectRatio,
    refs: [{ role: "character", bytes: new Uint8Array(), mimeType: "image/png" }],
  });
  // Kare denetimi: her kareye bir görsel model çağrısı, reddedilenler bir kez yeniden çizilir.
  const qaOn = state.input.qa !== false;
  // Hazır resimle dolan çekim çizilmez ve klibe çevrilmez.
  const pictures = shotList ? shotList.filter((s) => shotInsert(state, s.id)).length : Math.min(shotCount, input.sceneImages?.length ?? 0);
  const draws = (shotCount - pictures) * (qaOn ? 1 + QA.redrawRate : 1);
  const checks = qaOn ? draws : 0;
  const qaUsd = qaOn && !acpBackend(models, "frame-inspector") ? QA.usd : 0;
  if (!vector) add({
    stage: "keyframes",
    providerId: kf.providerId,
    quantity: Math.round(draws),
    unit: msg("unit.image"),
    costUsd: kf.usd * draws + qaUsd * checks,
    mediaUsd: kf.usd * draws,
    ...kf.open,
    seconds: (Math.ceil(shotCount / PARALLEL) * (kf.ms * (draws / Math.max(1, shotCount)) + (qaOn ? QA.ms : 0))) / 1000,
    basis: joinText(
      kf.basis,
      !shotList && msg("cost.basis.shotGuess"),
      qaOn && msg("cost.basis.qa", { pct: Math.round(QA.redrawRate * 100), usd: QA.usd }),
    ),
  });

  // --- animasyon: çekim süresine göre 5/10 sn klip, sağlayıcının fatura adımıyla
  // Plan varken seçim ne olursa olsun yalnız hareketli çekimler sayılır (`applyShotMotion` sonucu).
  const upper = !shotList && Boolean(input.motionBrief) && (mode === "animated" || mode === "mixed");
  const allCount = Math.max(1, Math.round(videoSec / ANIMATED_SHOT_SEC));
  const guess = upper
    ? { n: allCount, sec: ANIMATED_SHOT_SEC }
    : { n: mode === "animated" ? shotCount - pictures : mode === "mixed" ? Math.round(shotCount * input.aiClipRatio) : 0, sec: avgShotSec };
  const clips = shotList
    ? shotList.filter((s) => s.kind === "ai_clip").map((s) => ({ sec: (s.endMs - s.startMs) / 1000, made: Boolean(state.clips?.[s.id] || shotInsert(state, s.id)) }))
    : Array.from({ length: guess.n }, () => ({ sec: guess.sec, made: false }));
  const clipCount = clips.length;
  let clipUsd = 0;
  /** Henüz üretilmemiş kliplerin payı: onayda sorulan. */
  let clipDueUsd = 0;
  let clipMs = 0;
  let billedSec = 0;
  let clipProvider: string | undefined;
  let clipBasis: Text = "—";
  let clipOpen: { priceKnown?: false; reason?: Text } = {};
  for (const { sec, made } of clips) {
    const c = price({ capability: "i2v", quality: "standard", aspectRatio, durationSec: clipSeconds(sec) });
    clipUsd += c.usd;
    if (!made) clipDueUsd += c.usd;
    clipMs = c.ms;
    billedSec += c.units;
    clipProvider = c.providerId;
    clipBasis = c.basis;
    clipOpen = c.open;
  }
  add({
    stage: "clips",
    providerId: clipProvider,
    quantity: billedSec,
    unit: msg("unit.billedSec"),
    costUsd: clipUsd,
    mediaUsd: clipDueUsd,
    ...clipOpen,
    seconds: (Math.ceil(clipCount / PARALLEL) * clipMs) / 1000,
    basis: clipCount === 0 ? msg("cost.basis.noClips") : joinText(clipBasis, msg(upper ? "cost.basis.clipsUpTo" : "cost.basis.clips", { n: clipCount })),
  });

  // --- kurgu ve render (yerel, ücretsiz): 29 Eki ölçümü 4 dk video ≈ 258 sn render + ses normalizasyonu
  add({ stage: "timeline", via: msg("cost.via.local"), quantity: 1, unit: msg("unit.none"), costUsd: 0, seconds: 1, basis: msg("cost.basis.local") });
  add({
    stage: "render",
    via: msg("cost.via.remotion"),
    quantity: Math.round(videoSec),
    unit: msg("unit.videoSec"),
    costUsd: 0,
    seconds: 30 + videoSec * (vector ? VECTOR.renderX : 1.1),
    basis: vector ? msg("cost.basis.renderVector", { x: VECTOR.renderX }) : msg("cost.basis.render"),
  });

  // --- yayın paketi: tek yazım çağrısı ve yerel küçük resim
  add({
    stage: "package",
    ...agentPrice(models, ["packager"], PACKAGE.usd),
    quantity: 1,
    unit: msg("unit.call"),
    seconds: PACKAGE.sec,
    basis: msg("cost.basis.package", { usd: PACKAGE.usd }),
  });

  // --- dikey Short: seçilen aralığın yerel render'ı (yatay bölümde, kapatılmadıysa)
  if (input.short !== false && input.width >= input.height) {
    const shortSec = Math.min(videoSec, SHORT.maxSec);
    add({
      stage: "short",
      via: msg("cost.via.remotion"),
      quantity: Math.round(shortSec),
      unit: msg("unit.videoSec"),
      costUsd: 0,
      seconds: 30 + shortSec * (vector ? VECTOR.renderX : 1.1),
      basis: msg("cost.basis.short", { sec: SHORT.maxSec }),
    });
  }

  // --- inceleme: çekim başına bir kare (yerel), 6 karelik gruplar halinde ucuz görsel model
  const batches = Math.ceil(shotCount / REVIEW.perBatch);
  add({
    stage: "review",
    ...agentPrice(models, ["scene-critic"], batches * REVIEW.batchUsd),
    via: msg("cost.via.vision"),
    quantity: shotCount,
    unit: msg("unit.frame"),
    seconds: shotCount * REVIEW.stillSec + Math.ceil(batches / PARALLEL) * REVIEW.batchSec,
    basis: msg("cost.basis.review", { n: REVIEW.perBatch, usd: REVIEW.batchUsd }),
  });

  rows.sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage));
  const sum = (rs: EstimateRow[], f: (r: EstimateRow) => number) => rs.reduce((n, r) => n + f(r), 0);
  const remaining = rows.filter((r) => !r.done);
  const totalUsd = sum(rows, (r) => r.costUsd);
  if (input.budgetUsd !== undefined && totalUsd > input.budgetUsd) warn(msg("cost.overBudget", { total: totalUsd.toFixed(2), cap: input.budgetUsd }));
  const known = rows.every((r) => r.priceKnown !== false);

  return {
    mode,
    videoSec,
    shots: shotCount,
    rows,
    totalUsd,
    totalSeconds: sum(rows, (r) => r.seconds),
    remainingUsd: sum(remaining, (r) => r.costUsd),
    remainingSeconds: sum(remaining, (r) => r.seconds),
    usd: !known && totalUsd === 0 ? null : totalUsd,
    priceKnown: known,
    unknownProviders: [...unknownProviders],
    remainingMediaUsd: sum(remaining, (r) => r.mediaUsd ?? 0),
    ...(upper && clipOpen.priceKnown !== false ? { clipUpperUsd: clipUsd } : {}),
    warnings,
  };
}

/**
 * Bölümde kalan, fiyatı bilinen ücretli medyanın tahmini: `stage` durduğunda harcama onayında sorulan tutar. Sağlayıcı
 * çağrılmaz. Hareket notlu videoda klipler ayrı sorulur (K17): önceki aşamalarda dışarıda kalır ve "en çok" yazılır, klip
 * aşamasında yalnız onlar sorulur.
 */
export async function remainingPaid(
  state: EpisodeState,
  gateway: Pick<MediaGateway, "providers" | "routeOf">,
  stage?: Stage,
): Promise<{ usd: number; unknownProviders: string[] } & Pick<CostRequest, "clips" | "clipUpperUsd" | "shots">> {
  const capabilities = ["t2i", "i2i_multiref", "i2v", "tts_timestamps", "tts", "stt"] as const;
  const routes = new Map(await Promise.all(capabilities.map(async (c) => [c, await gateway.routeOf(c)] as const)));
  const ctx: EstimateContext = { providers: gateway.providers, latency: {}, routing: (c) => routes.get(c as (typeof capabilities)[number]) };
  const input = state.input;
  if (!input.youtube && !input.footage && !input.motion) {
    const estimate = estimateEpisode(state, ctx);
    const { unknownProviders } = estimate;
    if (!input.motionBrief) return { usd: estimate.remainingMediaUsd, unknownProviders };
    const clips = state.done.clips ? 0 : estimate.rows.find((r) => r.stage === "clips")!.mediaUsd!;
    if (stage === "clips") {
      const moving = state.shots!.filter((s) => s.kind === "ai_clip").map((s) => s.id);
      return { usd: clips, unknownProviders, clips: { shots: state.shots!.length, moving: moving.length }, shots: moving };
    }
    if (!clipsNeedOwnApproval(state)) return { usd: estimate.remainingMediaUsd, unknownProviders };
    return { usd: estimate.remainingMediaUsd - clips, unknownProviders, clipUpperUsd: clips };
  }

  // Footage, motion ve YouTube bölümlerinde ücretli iş yalnız döküm ve anlatım sesidir.
  const policy = { tier: input.tier };
  const unknown = new Set<string>();
  let micros = 0;
  const count = (request: GenerationRequest, using: RoutePolicy = policy) => {
    const quote = quoteRequest(ctx, request, using);
    for (const id of quote.unknownProviders) unknown.add(id);
    micros += quote.top?.estimateMicros ?? 0;
  };
  const stt = (durationMs: number) => count({ capability: "stt", quality: "standard", language: input.lang, durationSec: durationMs / 1000 });
  if (input.youtube) {
    const video = state.youtube?.video;
    if (input.youtube.transcribe !== false && !state.youtube?.transcript && video?.audio) stt(video.durationMs);
  } else if (input.footage?.transcribe) {
    for (const source of input.footage.sources) if (source.audio && !state.footageScan?.[source.id]) stt(source.durationMs);
  }
  const narrated = input.footage?.narration || input.motion?.narration;
  if (narrated && !state.done.voice) {
    const lang = input.lang.split("-")[0]!;
    const chars =
      state.script?.scenes.reduce((n, s) => n + s.narration.length, 0) ??
      Math.round((input.targetSec / 60) * (WPM_DEFAULT[lang] ?? 140) * CHARS_PER_WORD);
    const request: GenerationRequest = { capability: "tts_timestamps", quality: "standard", text: "x".repeat(chars), ...voiceFields(input), language: input.lang };
    const speech = voicePolicy(input, policy);
    count(quoteRequest(ctx, request, speech).top ? request : { ...request, capability: "tts" }, speech);
  }
  return { usd: micros / 1_000_000, unknownProviders: [...unknown] };
}

// ---------------- canlı ilerleme ----------------

export interface Progress {
  stage: Stage;
  label: Text;
  done: number;
  total: number;
  /** Kalan süre tahmini (sn); aşama içindeki gerçek hızdan. */
  etaSec?: number;
}

/** Çalışan aşamanın ilerlemesi: kaç parça bitti, gerçek hıza göre ne kadar kaldı. */
export function progressOf(state: EpisodeState, now = Date.now()): Progress | undefined {
  const running = STAGES.find((s) => !state.done[s] && state.stats?.[s] && !state.stats[s]!.endedAt);
  if (!running) return undefined;
  const counts: Partial<Record<Stage, [number, number]>> = {
    // Vektör modunda varlık başına tek çizim (seçilince bitmiş sayılır); görsel modda karakter 3, mekân 2 aday.
    concept:
      motionModeOf(state.input) === "vector"
        ? [Object.keys(state.concept?.selected ?? {}).length, (state.cast?.characters.length ?? 0) + (state.cast?.locations.length ?? 0)]
        : [
            Object.values(state.concept?.candidates ?? {}).reduce((n, l) => n + l.length, 0),
            (state.cast?.characters.length ?? 0) * 3 + (state.cast?.locations.length ?? 0) * 2,
          ],
    voice: [Object.keys(state.voice ?? {}).length, state.script?.scenes.length ?? 0],
    keyframes: motionModeOf(state.input) === "vector"
      ? [
          Object.values(state.vectorProps ?? {}).filter((p) => p.key).length,
          Object.keys(state.vectorProps ?? {}).length,
        ]
      : [Object.keys(state.keyframes ?? {}).length, state.shots?.length ?? 0],
    review: [Object.keys(state.stills ?? {}).length, state.shots?.length ?? 0],
    render: [state.renderPct ?? 0, 100],
    clips: [
      Object.keys(state.clips ?? {}).length,
      (state.shots ?? []).filter((s) => s.kind === "ai_clip").length,
    ],
  };
  const [done, total] = counts[running] ?? [0, 0];
  const startedAt = Date.parse(state.stats![running]!.startedAt);
  const elapsed = (now - startedAt) / 1000;
  const etaSec = done > 0 && total > done ? (elapsed / done) * (total - done) : undefined;
  return { stage: running, label: STAGE_LABELS[running], done, total, etaSec };
}

// ---------------- bölüm durumu ----------------

/** Çalışan aşama bu kadar süre durum kaydı yapmazsa süreç düşmüş (kapatılmış/çökmüş) sayılır. */
export const STALL_AFTER_MS = 15 * 60_000;

export type RunStatus = "running" | "stalled" | "waiting" | "error" | "done" | "idle";

/**
 * Bölümün tek bakışta durumu. CLI'dan başlatılmış işler de görünsün diye iş kaydına değil, pipeline'ın
 * durum dosyasına (aşama zamanları, son kayıt zamanı) bakar.
 */
/** `cost`: bekleme bir kapı değil, ücretli adımdan önceki harcama onayıdır. */
export function runStatusOf(state: EpisodeState, now = Date.now()): { status: RunStatus; stage?: Stage; cost?: true } {
  const running = STAGES.find((s) => !state.done[s] && state.stats?.[s] && !state.stats[s]!.endedAt);
  if (running) {
    const last = Date.parse(state.heartbeatAt ?? state.stats![running]!.startedAt);
    return { status: now - last > STALL_AFTER_MS ? "stalled" : "running", stage: running };
  }
  if (state.lastError) return { status: "error", stage: state.lastError.stage };
  if (state.waitingFor === "cost") return { status: "waiting", stage: STAGES.find((s) => !state.done[s]), cost: true };
  // İnceleme aşaması sonradan eklendi; videosu olan eski bölümler de bitmiş sayılır.
  // Sonradan geçersizleştirilmiş (render'ı yeniden açılmış) bölüm bitmiş sayılmaz.
  if ((state.render && state.done.render) || STAGES.every((s) => state.done[s])) return { status: "done" };
  const next = STAGES.find((s) => !state.done[s])!;
  // "--until script" gibi kısmi çalıştırmalar kapıya varmadan durur; bekleme yine de sıradaki aşamanın kapısından anlaşılır.
  const gate = gateBefore(next);
  if (gate && !isApproved(state, gate)) return { status: "waiting", stage: next };
  return { status: "idle", stage: next };
}
