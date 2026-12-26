import { z } from "zod";
import { readRuntimeEnv } from "./runtime-env.ts";
import {
  OPENAI_INSTANCE_ID_RE,
  OPENAI_MODEL_ID_RE,
  openaiUsable,
  type OpenAiProviderConfig,
} from "./openai-providers.ts";

/**
 * Claude ajanlarının model seçimi. Her ajanın kodda bir varsayılan sınıfı var (creative/fast/cheap, plan §1.5);
 * kullanıcı Stüdyo'nun Modeller sayfasından ajan başına başka bir model seçebilir. Seçim depoda
 * (`settings/models.json`) durur ve bir sonraki çalıştırmada geçerli olur.
 */
// Yedek liste (Claude Code'a sorulamadığında): güncel modeller ve sınıf varsayılanları.
export const MODEL_CHOICES = ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-fable-5-2", "claude-opus-5-5", "claude-sonnet-5-5"] as const;
export type ModelChoice = (typeof MODEL_CHOICES)[number];

/**
 * Claude Code'un kabul ettiği model kimliği. `MODEL_CHOICES` yalnız yedek listedir: Claude Code'dan canlı çekilen yeni
 * sürümler (claude-…) de seçilebilir; yanlış bir kimliği Claude Code çağrıda reddeder.
 */
export const isClaudeModel = (m: string): boolean => (MODEL_CHOICES as readonly string[]).includes(m) || /^claude-[a-z0-9][a-z0-9.-]{2,60}$/.test(m);

export type ModelTier = "creative" | "fast" | "cheap";

export const DEFAULT_TIER_MODEL: Record<ModelTier, ModelChoice> = {
  creative: "claude-opus-5-5",
  fast: "claude-sonnet-5-5",
  cheap: "claude-haiku-5-5",
};

/** Sınıf modeli: `YS_MODEL_*` ortam değişkeni (çağrı anında okunur) yoksa koddaki varsayılan. Çalışma ve ekran aynı değeri kullanır. */
export function tierModel(tier: ModelTier): string {
  const key = { creative: "YS_MODEL_CREATIVE", fast: "YS_MODEL_FAST", cheap: "YS_MODEL_CHEAP" }[tier];
  return readRuntimeEnv(key)?.trim() || DEFAULT_TIER_MODEL[tier];
}

/** Ajan anahtarı → varsayılan sınıf. Anahtar ajan çağrısının adıdır (günlükte ve maliyet dökümünde görünen). */
export const AGENT_ROLES = {
  "style-picker": "cheap",
  "style-analyst": "fast",
  "art-director": "fast",
  "story-architect": "creative",
  screenwriter: "creative",
  "dialogue-writer": "fast",
  "script-doctor": "creative",
  "casting-director": "fast",
  director: "fast",
  "frame-inspector": "cheap",
  "identity-checker": "cheap",
  "vector-director": "fast",
  "asset-planner": "fast",
  "likeness-analyst": "fast",
  "vector-designer:character": "creative",
  "vector-designer:background": "fast",
  "vector-designer:prop": "fast",
  "vector-designer:redraw": "fast",
  "prop-physics": "cheap",
  "asset-guess": "cheap",
  "asset-gate": "cheap",
  "figure-designer": "cheap",
  "scene-critic": "cheap",
  "film-critic": "cheap",
  "lesson-curator": "cheap",
  packager: "fast",
  pronouncer: "cheap",
  "set-dresser": "fast",
  "footage-editor": "fast",
  "footage-inspector": "cheap",
  "youtube-analyst": "fast",
  "youtube-curator": "fast",
  "motion-director": "fast",
  "model3d-designer": "fast",
} as const satisfies Record<string, ModelTier>;
export type AgentRole = keyof typeof AGENT_ROLES;

/**
 * ACP (Agent Client Protocol) ajanı: stdio üzerinden JSON-RPC konuşan bir ajan CLI'ı (`agy acp`, claude-code-acp,
 * codex-acp…). Seçim `acp:<ajan>:<model>` biçiminde saklanır; modeller ajanın oturumundan keşfedilir (istem göndermeden).
 */
export type AcpChoice = `acp:${string}:${string}`;
export type OpenAiChoice = `openai:${string}:${string}`;
export type ModelSetting = ModelChoice | AcpChoice | OpenAiChoice;

const ACP_ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
// OpenCode kimlikleri "sağlayıcı/model" ve bazen ":" ya da "@" taşır (openrouter/x:free, bedrock sürümleri).
const ACP_MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,99}$/;
/** Komut ve argümanlar kabuk karakteri taşımaz (.cmd/.bat Windows'ta kabukla açılır; enjeksiyon olmasın). */
const SAFE_ARG = /^[\w .:\\/@=+,~-]{1,300}$/;

export const AcpModel = z.object({ id: z.string().regex(ACP_MODEL_ID), name: z.string().max(120), unverified: z.boolean().optional() });
export type AcpModel = z.infer<typeof AcpModel>;

export const AcpBackend = z.object({
  id: z.string().regex(ACP_ID),
  label: z.string().min(1).max(80),
  command: z.string().regex(SAFE_ARG),
  args: z.array(z.string().regex(SAFE_ARG)).max(20),
  /** Keşfedilen modeller (boşsa seçilemez). */
  models: z.array(AcpModel).max(300).default([]),
  /** Ajanın düşünme seviyeleri (thought_level), sırayla. */
  efforts: z.array(z.string().max(40)).max(12).default([]),
  /**
   * Elle eklenen model kimlikleri (ajanın keşfettiği listede olmayanlar; ör. Codex uygulamasında görünen ama köprünün
   * listesine girmeyen yeni modeller). "Modelleri bul" bunları silmez; ajan modeli kabul etmezse çağrı hata verir.
   */
  custom: z.array(AcpModel).max(50).default([]),
  /** Modellerin son başarılı keşif zamanı (ISO); hiç keşfedilmediyse yok. */
  refreshedAt: z.string().max(40).optional(),
  /** Son keşif başarısızsa nedeni: liste son bilinen (önbellekteki) olarak kalır. */
  refreshError: z.string().max(300).optional(),
  /** İstem görsel kabul ediyor mu (initialize → promptCapabilities.image). */
  images: z.boolean().default(false),
});
export type AcpBackend = z.infer<typeof AcpBackend>;

export interface AcpSettings {
  backends: AcpBackend[];
}

/** Antigravity CLI'ının hazır tanımı (Modeller sayfasında tek tıkla eklenir; modeller keşifle gelir). */
export const AGY_BACKEND: AcpBackend = { id: "agy", label: "Antigravity (agy)", command: "agy", args: ["acp"], models: [], custom: [], efforts: [], images: false };

/**
 * Codex CLI'ının ACP köprüsü (Zed'in `@zed-industries/codex-acp` paketi; Codex girişi/aboneliğiyle çalışır). Sürüm sabit:
 * `npx` her çağrıda en yeni paketi çalıştırmasın. Modeller keşifle gelir.
 */
export const CODEX_BACKEND: AcpBackend = {
  id: "codex",
  label: "Codex (codex-acp)",
  command: "npx",
  args: ["-y", "@zed-industries/codex-acp@0.16.0"],
  models: [],
  custom: [],
  efforts: [],
  images: false,
};

/**
 * OpenCode'un kendi ACP desteği (`opencode acp`; köprü gerekmez). Modeller `sağlayıcı/model` kimliğiyle, OpenCode'a
 * bağlı (`opencode auth login`) bütün sağlayıcılardan gelir; keşif bunları oturumdan okur.
 */
export const OPENCODE_BACKEND: AcpBackend = { id: "opencode", label: "OpenCode", command: "opencode", args: ["acp"], models: [], custom: [], efforts: [], images: false };

/** Hazır, doğrulanmış ajan tanımları: komut ve argümanlarıyla birebir bunlar API'den kabul edilir. */
export const ACP_PRESETS: readonly AcpBackend[] = [AGY_BACKEND, CODEX_BACKEND, OPENCODE_BACKEND];

/**
 * Ajanın izin sormasını kapatan bayraklar (--dangerously-skip-permissions, --yolo, --auto-approve…): ajana giden metnin
 * bir kısmı güvenilmez (video başlığı, döküm) ve izin soran ajan geri çevrilir; bu bayrakla araçlarını sormadan çalıştırırdı.
 */
const BYPASS = /danger|skip-?perm|yolo|bypass|allow-?all|auto-?approve|no-?sandbox|trust/i;

/**
 * Ajan çalıştırılabilir mi (22 Kas güvenlik incelemesi: Modeller API'si çalıştırılacak komutu kaydediyor): izin atlatan
 * bayrak hiçbir zaman; komut ve argümanları birlikte ya hazır bir tanımla ya da sunucu ortamında (`YS_ACP_COMMANDS`)
 * izinli bir komut satırıyla birebir aynıysa. Yalnız komut adına izin verilmez: `npx`, `node` gibi bir başlatıcı API'den
 * gelen argümanlarla her şeyi çalıştırırdı.
 */
export function acpAllowed(b: Pick<AcpBackend, "command" | "args">, allowed: readonly string[] = []): boolean {
  if (b.args.some((a) => BYPASS.test(a))) return false;
  const line = acpCommandLine(b);
  return ACP_PRESETS.some((p) => acpCommandLine(p) === line) || allowed.some((a) => acpCommandLine({ command: a, args: [] }) === line);
}

/** Karşılaştırma için tek boşluklu komut satırı. */
export const acpCommandLine = (b: Pick<AcpBackend, "command" | "args">) => [b.command, ...b.args].join(" ").trim().replace(/\s+/g, " ");

/** Geçersiz, yinelenen ya da izinsiz komutlu ajanlar sessizce atılır (bozuk dosya çalışmayı bozmaz). */
export function cleanAcpSettings(raw: unknown, allowed: readonly string[] = []): AcpSettings {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { backends?: unknown }).backends) ? (raw as { backends: unknown[] }).backends : [];
  const backends: AcpBackend[] = [];
  for (const item of list.slice(0, 10)) {
    const parsed = AcpBackend.safeParse(item);
    if (parsed.success && acpAllowed(parsed.data, allowed) && !backends.some((b) => b.id === parsed.data.id)) backends.push(parsed.data);
  }
  return { backends };
}

export const acpChoice = (backend: string, model: string): AcpChoice => `acp:${backend}:${model}`;

/** `acp:<ajan>:<model>` seçimini çözer; ACP seçimi değilse undefined. */
export function parseAcpChoice(model: string): { backend: string; model: string } | undefined {
  const m = /^acp:([^:]+):(.+)$/.exec(model);
  return m && ACP_ID.test(m[1]!) && ACP_MODEL_ID.test(m[2]!) ? { backend: m[1]!, model: m[2]! } : undefined;
}

export const openaiChoice = (instanceId: string, model: string): OpenAiChoice => `openai:${instanceId}:${model}`;

/** `openai:<örnek>:<model>` seçimini çözer (ilk iki iki noktadan böler); OpenAI uyumlu seçim değilse undefined. */
export function parseOpenAiChoice(model: string): { instanceId: string; model: string } | undefined {
  const m = /^openai:([^:]+):(.+)$/.exec(model);
  return m && OPENAI_INSTANCE_ID_RE.test(m[1]!) && OPENAI_MODEL_ID_RE.test(m[2]!)
    ? { instanceId: m[1]!, model: m[2]! }
    : undefined;
}

/**
 * "cx/gpt-6.1-terra" gibi yalın bir model adı Claude kataloğunda yoksa ve tam bir etkin OpenAI uyumlu örneğin sohbet
 * listesinde yer alıyorsa `openai:<örnek>:<model>` olur (yanlışlıkla Claude Code alt sürecine gidip bağlantı hatası
 * vermesin). Birden çok örnekte ya da hiçbirinde varsa olduğu gibi döner.
 */
export function resolveBareChatModel(model: string, providers: readonly OpenAiProviderConfig[] = []): string {
  if ((MODEL_CHOICES as readonly string[]).includes(model) || parseAcpChoice(model) || parseOpenAiChoice(model)) return model;
  if (/^claude-/.test(model)) return model;
  const hits = providers.filter((p) => openaiUsable(p) && p.capabilities.chat && p.models.chat?.includes(model));
  return hits.length === 1 ? openaiChoice(hits[0]!.id, model) : model;
}

/** OpenAI uyumlu seçimin verilen sağlayıcı listesinde etkin, chat yetenekli ve model listesinde olup olmadığını denetler. */
export function isOpenAiModelAllowed(
  choice: { instanceId: string; model: string },
  providers: readonly OpenAiProviderConfig[],
): boolean {
  return providers.some(
    (p) => p.id === choice.instanceId && openaiUsable(p) && Boolean(p.capabilities.chat) && Boolean(p.models.chat?.includes(choice.model)),
  );
}

export const ModelSettings = z.record(z.string(), z.string());
export type ModelSettings = Partial<Record<AgentRole, ModelSetting>>;

/** İş girdisinde saklanan ajan başına model seçimleri (Claude kataloğu, `acp:<ajan>:<model>` veya `openai:<örnek>:<model>`). */
export const AgentModelOverrides = z.record(z.string(), z.string()).superRefine((value, ctx) => {
  for (const [role, model] of Object.entries(value)) {
    if (!Object.hasOwn(AGENT_ROLES, role)) {
      ctx.addIssue({ code: "custom", path: [role], message: "Unknown agent role" });
      continue;
    }
    if (!isClaudeModel(model) && !parseAcpChoice(model) && !parseOpenAiChoice(model)) {
      ctx.addIssue({ code: "custom", path: [role], message: "Unknown agent model" });
    }
  }
});
export type AgentModelOverrides = z.infer<typeof AgentModelOverrides>;

/**
 * Geçerli seçimleri süzer: bilinmeyen ajan ya da model sessizce atılır (eski ayar dosyası çalışmayı bozmaz).
 * ACP ve OpenAI seçimleri ilgili liste verilmişse yalnızca etkin/tanımlı bir modelse kalır.
 */
export function cleanModelSettings(
  raw: unknown,
  backends?: readonly AcpBackend[],
  openaiProviders?: readonly OpenAiProviderConfig[],
): ModelSettings {
  const parsed = ModelSettings.safeParse(raw);
  if (!parsed.success) return {};
  const out: ModelSettings = {};
  for (const [role, model] of Object.entries(parsed.data)) {
    if (!Object.hasOwn(AGENT_ROLES, role)) continue;
    if (isClaudeModel(model)) out[role as AgentRole] = model as ModelChoice;
    const acp = parseAcpChoice(model);
    if (acp && (!backends || backends.some((b) => b.id === acp.backend && b.models.some((m) => m.id === acp.model)))) {
      out[role as AgentRole] = model as AcpChoice;
    }
    const openai = parseOpenAiChoice(model);
    if (openai && (!openaiProviders || isOpenAiModelAllowed(openai, openaiProviders))) {
      out[role as AgentRole] = model as OpenAiChoice;
    }
  }
  return out;
}

/**
 * Çağrının modeli: önce tam ad ("vector-designer:prop"), sonra ön ek ("asset-planner:character" → "asset-planner")
 * için kullanıcı seçimi; yoksa ajanın kendi varsayılanı.
 */
export function modelFor(name: string, fallback: string, settings: ModelSettings | undefined): string {
  if (!settings) return fallback;
  const own = (key: string) => (Object.hasOwn(settings, key) ? settings[key as AgentRole] : undefined);
  return own(name) ?? own(name.split(":")[0]!) ?? fallback;
}
