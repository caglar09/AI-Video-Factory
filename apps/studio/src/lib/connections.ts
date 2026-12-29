// Bağlantılar ekranının (17) saf yarısı: ayarlar, OpenAI uyumlu servisler, komut satırı programları ve ComfyUI tek satır biçimine
// çevrilir; bugünkü denemelerden durum ve tek düğmeli uyarılar çıkar. Ağ ve React yok; sunucu ve istemci ortak kullanır.
import type { ConfigFieldKey, ExecPathKey, SecretKey } from "@ys/core/config";
import type { Billing } from "@ys/core/model-tasks";
import type { AcpBackend } from "@ys/core/models";
import { openaiNeedsPrice, openaiUsable } from "@ys/core/openai-providers";
import type { OpenAiProviderView, StudioConfigSnapshot } from "./config-types";
import { legacyOmniRouteCovered, omnirouteMigration } from "./openai-draft";

/** Yerleşik servisler: ayarları `settings/config.json` ve anahtar dosyasında durur. */
export const BUILT_IN = ["claude", "omniroute", "codex", "gemini", "fal", "elevenlabs", "voyslity", "say", "whisper", "comfy"] as const;
export type BuiltIn = (typeof BUILT_IN)[number];
export type ServiceKind = BuiltIn | "openai" | "acp";

/** Bu bilgisayardaki programlar: hata anahtar ya da adres değiştirerek düzelmez. */
const LOCAL: readonly ServiceKind[] = ["claude", "codex", "say", "whisper", "acp"];
/** Adresi sabit servisler: bağlanamama adres değiştirerek düzelmez, yeniden denenir. */
const HOSTED: readonly ServiceKind[] = ["gemini", "fal", "elevenlabs", "voyslity"];

export interface ServiceHealth {
  /** Bugün en son başarılı çağrının zamanı (ISO). */
  ok?: string;
  /** Bugün en son servis hatası; cümle seçili dilde hazır gelir. */
  error?: { at: string; kind: "key" | "network" | "quota" | "other"; sentence: string };
  /** Birden çok örnek resim gönderilince reddedildi. */
  refs?: string;
}
export type HealthMap = Record<string, ServiceHealth>;

export type ServiceState = "works" | "error" | "ready" | "missing" | "off";
export type ServiceCap = "image" | "video" | "voice" | "text";
export type ServiceProbe = { type: "target"; target: string } | { type: "openai"; instanceId: string } | { type: "acp"; id: string };

export interface ServiceRow {
  /** `?service=` değeri ve satırın anahtarı: "claude", "fal", "openai:omni", "acp:agy". */
  id: string;
  kind: ServiceKind;
  /** OpenAI uyumlu servisin ya da komut satırı programının kimliği. */
  ref?: string;
  /** Kullanıcının verdiği ad; yerleşik servislerin adı sözlüktedir. */
  name?: string;
  /** Ne işe yarar: sabit cümlesi olmayan servislerde yapabildikleri. */
  caps?: ServiceCap[];
  billing: Billing;
  state: ServiceState;
}

const TARGETS: Record<BuiltIn, string> = {
  claude: "anthropic", omniroute: "omniroute", codex: "codex", gemini: "gemini", fal: "fal", elevenlabs: "elevenlabs", voyslity: "voyslity", say: "say", whisper: "whisper", comfy: "comfyui",
};
const HEADS: Record<string, BuiltIn> = {
  claude: "claude", omniroute: "omniroute", "omniroute-i2i": "omniroute", "cli-image": "codex", codex: "codex",
  gemini: "gemini", fal: "fal", elevenlabs: "elevenlabs", voyslity: "voyslity", comfy: "comfy", comfyui: "comfy", say: "say", whisper: "whisper",
};

/**
 * Bir denemenin ya da adresin servis kimliğini satır kimliğine çevirir: `fal:flux-dev` → `fal`, `openai-i2i:omni:seedream` → `openai:omni`,
 * `local:say` → `say`, `acp:codex` → `codex` (resim ve yazı tek satırdır). Tanınmayan kimlikte undefined.
 */
export function serviceRowId(providerId: string): string | undefined {
  const [head = "", second = ""] = providerId.split(":");
  if (head === "openai" || head === "openai-i2i") return second ? `openai:${second}` : undefined;
  if (head === "acp") return second === "codex" ? "codex" : second ? `acp:${second}` : undefined;
  if (head === "local") return second === "say" || second === "whisper" ? second : undefined;
  return Object.hasOwn(HEADS, head) ? HEADS[head] : undefined;
}

/** Yerleşik servis kurulmuş mu: anahtarı, adresi ya da açık anahtarı var. Kurulmamış olan listede değil, "Servis ekle"dedir. */
export function isConfigured(kind: BuiltIn, config: StudioConfigSnapshot, acp: readonly AcpBackend[]): boolean {
  const { effectiveValues: values, secrets } = config;
  switch (kind) {
    case "claude": return true;
    case "omniroute": return Boolean(values.OMNIROUTE_URL?.trim() || values.OMNIROUTE_IMAGE_MODEL?.trim() || secrets.OMNIROUTE_KEY?.configured) && !legacyOmniRouteCovered(config);
    case "codex": return values.YS_IMAGE_CLI === "codex" || acp.some((b) => b.id === "codex");
    case "gemini": return Boolean(secrets.GEMINI_API_KEY?.configured);
    case "fal": return Boolean(secrets.FAL_KEY?.configured);
    case "elevenlabs": return Boolean(secrets.ELEVENLABS_API_KEY?.configured);
    case "voyslity": return Boolean(secrets.VOYSLITY_API_KEY?.configured);
    case "say": return values.YS_TTS_LOCAL === "say";
    case "whisper": return Boolean(values.YS_WHISPER?.trim() || values.YS_WHISPER_MODEL?.trim());
    case "comfy": return Boolean(values.COMFYUI_URL?.trim());
  }
}

/** Satır kimliğinden tür: "openai:omni" → "openai". */
export const kindOfRow = (id: string): ServiceKind => id.split(":")[0] as ServiceKind;

/** Satırın ücretsiz denemesi, yalnız kimlikten: yeni eklenen servis liste yenilenmeden denenir. */
export function probeOf(id: string): ServiceProbe {
  const [head = "", ref = ""] = id.split(":");
  if (head === "openai") return { type: "openai", instanceId: ref };
  if (head === "acp") return { type: "acp", id: ref };
  // Codex yalnız yazı için eklenmişse de sürüm denemesi aynı programa bakar.
  return { type: "target", target: TARGETS[head as BuiltIn] };
}

const PREFIX: Partial<Record<BuiltIn, string>> = { gemini: "gemini", fal: "fal", elevenlabs: "elevenlabs", voyslity: "voyslity", say: "local:say", whisper: "local:whisper", comfy: "comfy", omniroute: "omniroute" };

function builtInReady(kind: BuiltIn, config: StudioConfigSnapshot, acp: readonly AcpBackend[]): boolean {
  const has = (prefix: string) => config.catalog.providers.some((p) => p.id === prefix || p.id.startsWith(`${prefix}:`));
  if (kind === "claude") return true;
  if (kind === "codex") return has("cli-image:codex") || acp.some((b) => b.id === "codex" && b.models.length > 0);
  return has(PREFIX[kind]!);
}

function billingOf(kind: BuiltIn, config: StudioConfigSnapshot): Billing {
  if (kind === "claude") return config.secrets.ANTHROPIC_API_KEY?.configured ? "paid" : "subscription";
  if (kind === "codex") return "subscription";
  if (kind === "omniroute") return "unknown";
  return kind === "say" || kind === "whisper" || kind === "comfy" ? "free" : "paid";
}

/** Son servis hatası son başarıdan yeniyse o servis bugün hatalıdır. */
export const failing = (health: ServiceHealth | undefined): boolean => Boolean(health?.error && !(health.ok && health.ok > health.error.at));

/** Denemesi anahtarı gerçekten sınayan servisler; ötekilerin denemesi yalnız programın ya da adresin yerinde olduğunu gösterir. */
const CHECKS_KEY: readonly ServiceKind[] = ["gemini", "elevenlabs", "voyslity", "acp"];

/**
 * Başarılı denemeden sonra satırın durumu. Deneme ücretli üretim yapmadığı için yalnız gösterdiği şeyi düzeltir: bağlantı hatası silinir,
 * anahtar hatası ancak deneme anahtarı sınıyorsa silinir; dolan kota ve üretim hatası durur.
 */
export function afterProbe(kind: ServiceKind, health: ServiceHealth | undefined, at: string): ServiceHealth {
  const error = health?.error?.kind;
  if (failing(health) && error !== "network" && !(error === "key" && CHECKS_KEY.includes(kind))) return health!;
  return { ...health, ok: at };
}

/** Anahtar değişti ya da kullanıcı yeniden giriş yaptı: eski anahtar hatası artık bu ayarı anlatmaz. */
export function forgetError(health: ServiceHealth | undefined): ServiceHealth {
  const { error: _error, ...rest } = health ?? {};
  return rest;
}

const stateOf = (ready: boolean, health: ServiceHealth | undefined, off = false): ServiceState =>
  off ? "off" : !ready ? "missing" : failing(health) ? "error" : health?.ok ? "works" : "ready";

const capsOf = (p: OpenAiProviderView): ServiceCap[] =>
  ([["image", p.capabilities.t2i], ["video", p.capabilities.video], ["voice", p.capabilities.tts], ["text", p.capabilities.chat]] as const).flatMap(([cap, on]) => (on ? [cap] : []));

export function builtInRow(kind: BuiltIn, config: StudioConfigSnapshot, acp: readonly AcpBackend[], health: HealthMap): ServiceRow {
  const codex = kind === "codex"
    ? { caps: [...(acp.some((b) => b.id === "codex") ? ["text" as const] : []), ...(config.effectiveValues.YS_IMAGE_CLI === "codex" ? ["image" as const] : [])] }
    : {};
  return { id: kind, kind, ...codex, billing: billingOf(kind, config), state: stateOf(builtInReady(kind, config, acp), health[kind]) };
}

export function openAiRow(p: OpenAiProviderView, health: HealthMap): ServiceRow {
  const id = `openai:${p.id}`;
  return {
    id, kind: "openai", ref: p.id, name: p.label || p.id, caps: capsOf(p), billing: p.billing.kind,
    state: stateOf(!openaiNeedsPrice(p) && capsOf(p).length > 0, health[id], !p.enabled),
  };
}

export function acpRow(b: AcpBackend, health: HealthMap): ServiceRow {
  const id = `acp:${b.id}`;
  return { id, kind: "acp", ref: b.id, name: b.label, caps: ["text"], billing: "subscription", state: stateOf(b.models.length > 0, health[id]) };
}

/**
 * Listenin satırları (17). Kurulu servisler: Claude, OpenAI uyumlu servisler, öteki yerleşikler, komut satırı programları. `focus` adresten
 * gelen yerleşik servisi kurulu olmasa da listeye alır: "Bağlantılarda düzelt" boş yere düşmesin.
 */
export function serviceRows(config: StudioConfigSnapshot, acp: readonly AcpBackend[], health: HealthMap = {}, focus?: string): ServiceRow[] {
  const shown = (kind: BuiltIn) => isConfigured(kind, config, acp) || focus === kind;
  const [claude, ...others] = BUILT_IN.filter(shown).map((kind) => builtInRow(kind, config, acp, health));
  return [
    claude!,
    ...config.openaiProviders.items.map((p) => openAiRow(p, health)),
    ...others,
    ...acp.filter((b) => b.id !== "codex").map((b) => acpRow(b, health)),
  ];
}

export type WarningKind = "refs" | "key" | "session" | "address" | "network" | "price" | "migrate" | "hosts";
export interface ServiceWarning { id: string; kind: WarningKind; row?: ServiceRow }

/** Örnek resim sınırı yazılmamış serviste kapı bu kadarını gönderir (`OpenAiProviderCapabilities.i2iMaxRefs`). */
const DEFAULT_REFS = 3;

/**
 * Tek düğmeyle düzelen uyarılar (§6.20, F26): örnek resim sınırı, anahtar reddi, düşen oturum, bağlanamama, yazılmamış fiyat, eski
 * OmniRoute ayarı ve dışarı açık Stüdyo adresi. Aynı satır en çok bir hata uyarısı verir.
 */
export function serviceWarnings(config: StudioConfigSnapshot, rows: readonly ServiceRow[], health: HealthMap = {}): ServiceWarning[] {
  const out: ServiceWarning[] = [];
  const add = (kind: WarningKind, row?: ServiceRow) => out.push({ id: `${kind}:${row?.id ?? ""}`, kind, ...(row ? { row } : {}) });
  if (config.flags.studioHostsConfigured) add("hosts");
  for (const row of rows) {
    const own = health[row.id];
    const item = row.kind === "openai" ? config.openaiProviders.items.find((p) => p.id === row.ref) : undefined;
    if (item && own?.refs && item.capabilities.i2i && (item.capabilities.i2iMaxRefs ?? DEFAULT_REFS) > 1) add("refs", row);
    if (item && item.enabled && !openaiUsable(item)) add("price", row);
    if (row.kind === "omniroute" && omnirouteMigration(config)) add("migrate", row);
    if (!failing(own)) continue;
    // Claude ve komut satırı programları anahtarla değil kendi oturumuyla çalışır.
    const session = LOCAL.includes(row.kind) && !(row.kind === "claude" && config.secrets.ANTHROPIC_API_KEY?.configured);
    if (own!.error!.kind === "key") add(session ? "session" : "key", row);
    if (own!.error!.kind === "network") add(LOCAL.includes(row.kind) || HOSTED.includes(row.kind) ? "network" : "address", row);
  }
  return out;
}

export type FieldSpec =
  | { key: SecretKey; type: "secret" }
  | { key: ConfigFieldKey; type: "text" | "address" | "number"; example?: string }
  | { key: ConfigFieldKey; type: "switch"; on: string; off: string }
  | { key: ConfigFieldKey; type: "choice" }
  | { key: ExecPathKey; type: "program" };

/** Yerleşik servislerin pencere alanları: `main` ilk bakışta, `more` "Ayrıntı" altında. Her ayar alanı bir yerdedir (connections.test.ts). */
export const SERVICE_FIELDS: Record<BuiltIn, { main: FieldSpec[]; more: FieldSpec[] }> = {
  claude: {
    main: [{ key: "ANTHROPIC_API_KEY", type: "secret" }],
    more: [
      { key: "YS_MODEL_CREATIVE", type: "text" }, { key: "YS_MODEL_FAST", type: "text" }, { key: "YS_MODEL_CHEAP", type: "text" },
      { key: "YS_AGENT_TIMEOUT_MS", type: "number" }, { key: "YS_CLAUDE_CONCURRENCY", type: "number" },
    ],
  },
  omniroute: {
    main: [{ key: "OMNIROUTE_URL", type: "address", example: "http://localhost:20128" }, { key: "OMNIROUTE_KEY", type: "secret" }],
    more: [{ key: "OMNIROUTE_IMAGE_MODEL", type: "text", example: "provider/model" }, { key: "OMNIROUTE_I2I_ENABLED", type: "switch", on: "1", off: "0" }],
  },
  codex: { main: [{ key: "YS_IMAGE_CLI", type: "switch", on: "codex", off: "" }], more: [] },
  gemini: {
    main: [{ key: "GEMINI_API_KEY", type: "secret" }],
    more: [
      { key: "GEMINI_IMAGE_MODEL", type: "text" }, { key: "GEMINI_IMAGE_FAST_MODEL", type: "text" }, { key: "GEMINI_IMAGE_CHEAP_MODEL", type: "text" },
      { key: "GEMINI_OMNI_VIDEO", type: "switch", on: "1", off: "0" }, { key: "GEMINI_OMNI_MODEL", type: "text" }, { key: "GEMINI_VEO_MODEL", type: "text" },
      { key: "GEMINI_TTS_MODEL", type: "text" },
    ],
  },
  fal: { main: [{ key: "FAL_KEY", type: "secret" }], more: [{ key: "FAL_ENABLE_UNVERIFIED", type: "switch", on: "1", off: "0" }] },
  elevenlabs: {
    main: [{ key: "ELEVENLABS_API_KEY", type: "secret" }],
    more: [{ key: "ELEVENLABS_TTS_MODEL", type: "text" }, { key: "ELEVENLABS_MUSIC_MODEL", type: "text" }, { key: "ELEVENLABS_STT_MODEL", type: "text" }],
  },
  voyslity: {
    main: [{ key: "VOYSLITY_API_KEY", type: "secret" }],
    more: [{ key: "VOYSLITY_USD_PER_1K_CHARS", type: "number", example: "0.068" }],
  },
  say: {
    main: [{ key: "YS_TTS_LOCAL", type: "switch", on: "say", off: "" }],
    more: [{ key: "YS_SAY_VOICE", type: "text", example: "Yelda" }, { key: "YS_SAY_RATE", type: "number", example: "80-400" }],
  },
  whisper: { main: [{ key: "YS_WHISPER", type: "program" }, { key: "YS_WHISPER_MODEL", type: "program" }], more: [] },
  comfy: { main: [{ key: "COMFYUI_URL", type: "address", example: "http://127.0.0.1:8188" }], more: [] },
};

/** "Bu bilgisayar" bölümünün alanları (§5.5): video çizimi, yerel araçlar, sınırlar. */
export const COMPUTER_FIELDS: FieldSpec[] = [
  { key: "YS_RENDER_GL", type: "choice" },
  { key: "YS_BROWSER_EXECUTABLE", type: "program" },
  { key: "YS_MANIM", type: "program" },
  { key: "YS_LATEX_BIN", type: "program" },
  { key: "YS_YTDLP", type: "program" },
  { key: "YS_YOUTUBE_MAX_MIN", type: "number" },
  { key: "YS_FOOTAGE_MAX_MB", type: "number" },
  { key: "YS_UPDATE_CHECK", type: "switch", on: "1", off: "0" },
];

/** "Bu bilgisayar"daki denenebilen araçlar. */
export const COMPUTER_PROBES = ["browser", "manim", "latex", "ytdlp"] as const;

/** Pencerenin kaydedilmemiş değişiklikleri. `null` "eski değere dön" ya da "anahtarı kaldır" demektir. */
export interface FieldDraft { values: Record<string, string | null>; programs: Record<string, string | null>; secrets: Record<string, string | null> }
export const EMPTY_DRAFT: FieldDraft = { values: {}, programs: {}, secrets: {} };

/** Tek kayıtta gidecek istek; değişiklik yoksa undefined. Boş anahtar kutusu "değişmedi" demektir, kayıtlı anahtar silinmez. */
export function configUpdate(draft: FieldDraft): { values?: FieldDraft["values"]; execCandidateIds?: FieldDraft["programs"]; secrets?: FieldDraft["secrets"] } | undefined {
  const secrets = Object.fromEntries(Object.entries(draft.secrets).filter(([, value]) => value === null || value.trim()));
  const body = {
    ...(Object.keys(draft.values).length ? { values: draft.values } : {}),
    ...(Object.keys(draft.programs).length ? { execCandidateIds: draft.programs } : {}),
    ...(Object.keys(secrets).length ? { secrets } : {}),
  };
  return Object.keys(body).length ? body : undefined;
}
