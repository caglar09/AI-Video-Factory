import { z } from "zod";
import { LocalizedError, msg } from "./messages/index.ts";
import {
  cleanOpenAiProvidersWithWarnings,
  isOpenAiSecretKey,
  readOpenAiProvidersFromEnvWithWarnings,
  type OpenAiProviderConfig,
  type OpenAiProviderWarning,
} from "./openai-providers.ts";

/** Panelden yönetilebilen gizli API anahtarları (asla config.json'a veya AssetStore/S3'e yazılmaz). */
export const SECRET_KEYS = [
  "FAL_KEY",
  "GEMINI_API_KEY",
  "ELEVENLABS_API_KEY",
  "VOYSLITY_API_KEY",
  "ANTHROPIC_API_KEY",
  "OMNIROUTE_KEY",
] as const;
export type SecretKey = (typeof SECRET_KEYS)[number];

/** Yalnızca sunucu ortamı / bootstrap tarafından yönetilen ve panelden değiştirilemeyen anahtarlar. */
export const BOOTSTRAP_KEYS = [
  "YS_ACP_COMMANDS",
  "YS_STUDIO_HOSTS",
  "YS_ROOT",
  "YS_WORK_DIR",
  "STORE",
  "S3_ENDPOINT",
  "S3_REGION",
  "S3_BUCKET",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "LEDGER",
  "DATABASE_URL",
  "REDIS_URL",
  "TRIGGER_PROJECT_REF",
  "YS_RENDER_LOCK",
  "YS_STUDIO_ALLOW_SECRETS",
  "YS_ALLOW_EXEC_PATHS",
  "YS_ALLOW_REMOTE_URLS",
  "YS_ALLOWED_REMOTE_HOSTS",
  "YS_COMFY_WORKFLOWS_DIR",
  "CODEX_HOME",
] as const;
export type BootstrapKey = (typeof BOOTSTRAP_KEYS)[number];

export const RENDER_GL_VALUES = ["angle", "swangle", "egl", "swiftshader", "vulkan", "angle-egl"] as const;

export type ConfigGroup = "image" | "video" | "audio" | "agents" | "tools";

export type ConfigFieldMeta =
  | { group: ConfigGroup; kind: "toggle"; on: string; off: string; defaultValue?: string }
  | { group: ConfigGroup; kind: "string"; maxLen: number; pattern?: RegExp; defaultValue?: string }
  | { group: ConfigGroup; kind: "int"; min: number; max: number; defaultValue?: string }
  | { group: ConfigGroup; kind: "decimal"; min: number; max: number; defaultValue?: string }
  | { group: ConfigGroup; kind: "url"; defaultValue?: string }
  | { group: ConfigGroup; kind: "execPath" }
  | { group: ConfigGroup; kind: "enum"; options: readonly string[]; defaultValue?: string };

const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,119}$/;
const SAY_VOICE_RE = /^[A-Za-z0-9][A-Za-z0-9 ()_.-]{0,63}$/;
const SAFE_EXEC_PATH_RE = /^[^\0\r\n;&|$`><]{1,500}$/;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Panel üzerinden `settings/config.json` ile yönetilebilen tüm ortam değişkeni alanları. */
export const CONFIG_FIELDS = {
  YS_IMAGE_CLI: { group: "image", kind: "toggle", on: "codex", off: "", defaultValue: "" },
  OMNIROUTE_IMAGE_MODEL: { group: "image", kind: "string", maxLen: 120, pattern: MODEL_ID_RE },
  OMNIROUTE_URL: { group: "image", kind: "url", defaultValue: "http://localhost:20128" },
  OMNIROUTE_I2I_ENABLED: { group: "image", kind: "toggle", on: "1", off: "0", defaultValue: "0" },
  COMFYUI_URL: { group: "image", kind: "url" },
  GEMINI_IMAGE_MODEL: { group: "image", kind: "string", maxLen: 120, pattern: MODEL_ID_RE, defaultValue: "gemini-3-pro-image" },
  GEMINI_IMAGE_FAST_MODEL: { group: "image", kind: "string", maxLen: 120, pattern: MODEL_ID_RE, defaultValue: "gemini-3.1-flash-image" },
  GEMINI_IMAGE_CHEAP_MODEL: { group: "image", kind: "string", maxLen: 120, pattern: MODEL_ID_RE, defaultValue: "gemini-nano-banana-2.1" },

  FAL_ENABLE_UNVERIFIED: { group: "video", kind: "toggle", on: "1", off: "0", defaultValue: "0" },
  GEMINI_OMNI_VIDEO: { group: "video", kind: "toggle", on: "1", off: "0", defaultValue: "0" },
  GEMINI_OMNI_MODEL: { group: "video", kind: "string", maxLen: 120, pattern: MODEL_ID_RE, defaultValue: "gemini-omni-1.1-flash" },
  GEMINI_VEO_MODEL: { group: "video", kind: "string", maxLen: 120, pattern: MODEL_ID_RE },

  GEMINI_TTS_MODEL: { group: "audio", kind: "string", maxLen: 120, pattern: MODEL_ID_RE, defaultValue: "gemini-3.8-flash-tts" },
  ELEVENLABS_TTS_MODEL: { group: "audio", kind: "string", maxLen: 120, pattern: MODEL_ID_RE, defaultValue: "eleven_v3" },
  ELEVENLABS_MUSIC_MODEL: { group: "audio", kind: "string", maxLen: 120, pattern: MODEL_ID_RE, defaultValue: "music_v1" },
  ELEVENLABS_STT_MODEL: { group: "audio", kind: "string", maxLen: 120, pattern: MODEL_ID_RE, defaultValue: "scribe_v1" },
  VOYSLITY_USD_PER_1K_CHARS: { group: "audio", kind: "decimal", min: 0.001, max: 10, defaultValue: "0.068" },
  YS_TTS_LOCAL: { group: "audio", kind: "toggle", on: "say", off: "", defaultValue: "" },
  YS_SAY_VOICE: { group: "audio", kind: "string", maxLen: 64, pattern: SAY_VOICE_RE },
  YS_SAY_RATE: { group: "audio", kind: "int", min: 80, max: 400 },
  YS_WHISPER: { group: "audio", kind: "execPath" },
  YS_WHISPER_MODEL: { group: "audio", kind: "execPath" },

  YS_MODEL_CREATIVE: { group: "agents", kind: "string", maxLen: 120, pattern: MODEL_ID_RE, defaultValue: "claude-opus-5-5" },
  YS_MODEL_FAST: { group: "agents", kind: "string", maxLen: 120, pattern: MODEL_ID_RE, defaultValue: "claude-sonnet-5-5" },
  YS_MODEL_CHEAP: { group: "agents", kind: "string", maxLen: 120, pattern: MODEL_ID_RE, defaultValue: "claude-haiku-5-5" },
  YS_AGENT_TIMEOUT_MS: { group: "agents", kind: "int", min: 10_000, max: 3_600_000, defaultValue: "600000" },
  YS_CLAUDE_CONCURRENCY: { group: "agents", kind: "int", min: 1, max: 32, defaultValue: "4" },

  YS_RENDER_GL: { group: "tools", kind: "enum", options: RENDER_GL_VALUES, defaultValue: "angle" },
  YS_BROWSER_EXECUTABLE: { group: "tools", kind: "execPath" },
  YS_MANIM: { group: "tools", kind: "execPath" },
  YS_LATEX_BIN: { group: "tools", kind: "execPath" },
  YS_YTDLP: { group: "tools", kind: "execPath" },
  YS_YOUTUBE_MAX_MIN: { group: "tools", kind: "int", min: 1, max: 720, defaultValue: "60" },
  YS_FOOTAGE_MAX_MB: { group: "tools", kind: "int", min: 1, max: 20_480, defaultValue: "1024" },
  YS_UPDATE_CHECK: { group: "tools", kind: "toggle", on: "1", off: "0", defaultValue: "1" },
} as const satisfies Record<string, ConfigFieldMeta>;

export type ConfigFieldKey = keyof typeof CONFIG_FIELDS;
export const CONFIG_KEYS = Object.keys(CONFIG_FIELDS) as ConfigFieldKey[];

export const EXEC_PATH_KEYS = [
  "YS_WHISPER",
  "YS_WHISPER_MODEL",
  "YS_BROWSER_EXECUTABLE",
  "YS_MANIM",
  "YS_LATEX_BIN",
  "YS_YTDLP",
] as const;
export type ExecPathKey = (typeof EXEC_PATH_KEYS)[number];

export type ConfigSource = "shell" | "panel" | "dotenv" | "default" | "none";

export interface ConfigSettings {
  values: Partial<Record<ConfigFieldKey, string>>;
  openaiProviders?: OpenAiProviderConfig[];
}

export const ConfigSettingsSchema = z.object({
  values: z.record(z.string(), z.string()).default({}),
  openaiProviders: z.array(z.unknown()).optional(),
});

export interface ConfigValidationOptions {
  /** Uzak HTTP/HTTPS servis adreslerine (ComfyUI, OmniRoute) izin verir. Varsayılan false (yalnızca loopback). */
  allowRemoteUrls?: boolean;
  /** OpenAI uyumlu uzak servisler için sunucu başlangıç ortamından izin verilen ek alan adları. */
  allowedRemoteHosts?: readonly string[];
  /** Çalıştırılabilir/model dosya yollarında serbest metne izin verir. Varsayılan false. */
  allowExecPaths?: boolean;
  /** `allowExecPaths` kapalıyken izin verilen sunucu-tespitli yollar kümesi. */
  allowedExecPaths?: Partial<Record<ConfigFieldKey, ReadonlySet<string>>>;
}

const SECRET_SET = new Set<string>(SECRET_KEYS);
const BOOTSTRAP_SET = new Set<string>(BOOTSTRAP_KEYS);
const SHELL_ONLY_SET = new Set<string>(["YS_ALLOWED_REMOTE_HOSTS"]);

/** Anahtarın sabit veya dinamik OpenAI uyumlu gizli anahtar olup olmadığını denetler. */
export function isManagedSecretKey(key: string): boolean {
  return SECRET_SET.has(key) || isOpenAiSecretKey(key);
}

/** Verilen URL'nin geçerli http/https servis adresi olup olmadığını ve loopback kısıtını denetler. */
export function validateServiceUrl(raw: string, allowRemote = false): { ok: true; value: string } | { ok: false; reason: "invalidUrl" | "remoteUrlDisabled" } {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "invalidUrl" };
  }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    return { ok: false, reason: "invalidUrl" };
  }
  if (!allowRemote && !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return { ok: false, reason: "remoteUrlDisabled" };
  }
  return { ok: true, value: trimmed.replace(/\/+$/, "") };
}

/** Dosya yolunun kabuk meta-karakteri veya kontrol karakteri içermediğini doğrular. */
export function isSafeExecPath(raw: string): boolean {
  const trimmed = raw.trim();
  return SAFE_EXEC_PATH_RE.test(trimmed);
}

/** Tek bir yapılandırma değerini doğrular ve normalleştirir; geçersizse yerelleştirilmiş hata fırlatır. */
export function validateConfigEntry(key: string, raw: string, options: ConfigValidationOptions = {}): string {
  if (SECRET_SET.has(key)) throw new LocalizedError(msg("api.config.secretInConfig", { key }));
  if (BOOTSTRAP_SET.has(key)) throw new LocalizedError(msg("api.config.forbiddenKey", { key }));
  if (!Object.hasOwn(CONFIG_FIELDS, key)) throw new LocalizedError(msg("api.config.unknownKey", { key }));

  const meta = CONFIG_FIELDS[key as ConfigFieldKey];
  const trimmed = raw.trim();

  if (meta.kind === "toggle") {
    if (trimmed === meta.on || trimmed === meta.off) return trimmed;
    throw new LocalizedError(msg("api.config.invalidValue", { key }));
  }
  if (meta.kind === "enum") {
    if ((meta.options as readonly string[]).includes(trimmed)) return trimmed;
    throw new LocalizedError(msg("api.config.invalidValue", { key }));
  }
  if (meta.kind === "int") {
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < meta.min || n > meta.max) {
      throw new LocalizedError(msg("api.config.invalidValue", { key }));
    }
    return String(n);
  }
  if (meta.kind === "decimal") {
    if (trimmed === "") return "";
    // Virgüllü yazım da kabul edilir ("0,05").
    const n = Number(trimmed.replace(",", "."));
    if (!Number.isFinite(n) || n < meta.min || n > meta.max) throw new LocalizedError(msg("api.config.invalidValue", { key }));
    return String(n);
  }
  if (meta.kind === "url") {
    if (trimmed === "") return "";
    const check = validateServiceUrl(trimmed, options.allowRemoteUrls);
    if (!check.ok) throw new LocalizedError(msg(`api.config.${check.reason}`, { key }));
    return check.value;
  }
  if (meta.kind === "execPath") {
    if (trimmed === "") return "";
    if (!isSafeExecPath(trimmed)) throw new LocalizedError(msg("api.config.invalidExecPath", { key }));
    const allowed = options.allowedExecPaths?.[key as ConfigFieldKey];
    if (!options.allowExecPaths && !allowed?.has(trimmed)) {
      throw new LocalizedError(msg("api.config.execPathLocked", { key }));
    }
    return trimmed;
  }
  // meta.kind === "string"
  if (trimmed === "") return "";
  if (trimmed.length > meta.maxLen || (meta.pattern && !meta.pattern.test(trimmed))) {
    throw new LocalizedError(msg("api.config.invalidValue", { key }));
  }
  return trimmed;
}

/**
 * Kaydedilmiş `settings/config.json` verisini süzer: bilinmeyen, yasaklı veya geçersiz değerler sessizce atılır
 * (bozuk veya elle düzenlenmiş dosya çalışmayı durdurmasın).
 */
/**
 * Kaydedilmiş `settings/config.json` verisini süzer ve düşen OpenAI örnekleri için uyarı üretir:
 * bilinmeyen, yasaklı veya geçersiz değerler sessizce atılır.
 */
export function cleanConfigSettingsWithWarnings(
  raw: unknown,
  options: ConfigValidationOptions = {},
): { config: ConfigSettings; openaiProviderWarnings: OpenAiProviderWarning[] } {
  const parsed = ConfigSettingsSchema.safeParse(raw);
  if (!parsed.success) return { config: { values: {} }, openaiProviderWarnings: [] };
  const out: Partial<Record<ConfigFieldKey, string>> = {};
  for (const [key, value] of Object.entries(parsed.data.values)) {
    try {
      const cleaned = validateConfigEntry(key, value, options);
      if (cleaned === "" && CONFIG_FIELDS[key as ConfigFieldKey].kind !== "toggle") continue;
      out[key as ConfigFieldKey] = cleaned;
    } catch {
      // Geçersiz ya da yasaklı alan sessizce atılır.
    }
  }
  if (parsed.data.openaiProviders !== undefined) {
    const cleaned = cleanOpenAiProvidersWithWarnings(parsed.data.openaiProviders, options);
    return {
      config: {
        values: out,
        openaiProviders: cleaned.providers,
      },
      openaiProviderWarnings: cleaned.warnings,
    };
  }
  return { config: { values: out }, openaiProviderWarnings: [] };
}

/** Kaydedilmiş `settings/config.json` verisini süzer (yalnızca temizlenmiş ayar nesnesi). */
export function cleanConfigSettings(raw: unknown, options: ConfigValidationOptions = {}): ConfigSettings {
  return cleanConfigSettingsWithWarnings(raw, options).config;
}

export interface MergeEnvInput {
  /** Süreçteki mevcut ortam (kabuk + varsa başlangıçta yüklenmiş `.env`). */
  baseEnv: Readonly<Record<string, string | undefined>>;
  /** `.env` dosyasından okunan ham anahtar/değerler. */
  dotenv: Readonly<Record<string, string | undefined>>;
  /** `.env` yüklenirken `baseEnv`'ye eklenmiş anahtarlar (kabuktan gelmeyenler). */
  dotenvLoadedKeys: ReadonlySet<string>;
  /** Studio panelinden kaydedilmiş ayarlar (`settings/config.json`). */
  configValues: Partial<Record<ConfigFieldKey, string>>;
  /** Yerel `secrets.json` içinden okunan gizli anahtarlar (sabit + dinamik OpenAI anahtarları). */
  secrets?: Readonly<Record<string, string | undefined>>;
  /** Panelden kaydedilmiş OpenAI uyumlu sağlayıcı listesi (tanımlıysa `.env` üzerindeki `YS_OPENAI_PROVIDERS`'ı ezer). */
  openaiProviders?: readonly OpenAiProviderConfig[];
  /** Panel dışındaki (`shell`/`.env`) OpenAI örneklerini doğrulamak için güvenlik kuralları. */
  validation?: ConfigValidationOptions;
}

export interface EffectiveEnvResult {
  env: Record<string, string | undefined>;
  sources: Record<string, ConfigSource>;
  openaiProviders: OpenAiProviderConfig[];
  openaiProviderWarnings: OpenAiProviderWarning[];
}

/**
 * 4 katmanlı ortam değişkeni birleştirme:
 * 1. Kabuk (shell) env  >  2. Studio Paneli (config/secrets)  >  3. .env dosyası  >  4. Kod varsayılanları
 */
export function mergeEffectiveEnv({
  baseEnv,
  dotenv,
  dotenvLoadedKeys,
  configValues,
  secrets = {},
  openaiProviders,
  validation = {},
}: MergeEnvInput): EffectiveEnvResult {
  const env: Record<string, string | undefined> = { ...baseEnv };
  const sources: Record<string, ConfigSource> = {};

  const panelMap: Record<string, string | undefined> = {
    ...configValues,
    ...secrets,
    // Panelde boş dizi [] bile açıkça kaydedildiyse ("[]") .env katmanını geçersiz kılar; yalnızca undefined ise .env kullanılır.
    ...(openaiProviders !== undefined ? { YS_OPENAI_PROVIDERS: JSON.stringify(openaiProviders) } : {}),
  };
  const allManaged = new Set<string>([...CONFIG_KEYS, ...SECRET_KEYS, ...BOOTSTRAP_KEYS, "YS_OPENAI_PROVIDERS"]);
  for (const map of [baseEnv, dotenv, secrets]) {
    for (const key of Object.keys(map)) {
      if (isOpenAiSecretKey(key)) allManaged.add(key);
    }
  }

  for (const key of allManaged) {
    const inBase = baseEnv[key] !== undefined;
    const fromDotenv = dotenvLoadedKeys.has(key) && baseEnv[key] === dotenv[key];
    if (inBase && !fromDotenv) {
      sources[key] = "shell";
      continue;
    }
    if (SHELL_ONLY_SET.has(key)) {
      delete env[key];
      sources[key] = "none";
      continue;
    }
    if (Object.hasOwn(panelMap, key) && panelMap[key] !== undefined && !BOOTSTRAP_SET.has(key)) {
      const val = panelMap[key]!;
      const isToggle = Object.hasOwn(CONFIG_FIELDS, key) && CONFIG_FIELDS[key as ConfigFieldKey].kind === "toggle";
      if (val !== "" || isToggle) {
        env[key] = val;
        sources[key] = "panel";
        continue;
      }
    }
    if (dotenv[key] !== undefined) {
      env[key] = dotenv[key];
      sources[key] = "dotenv";
      continue;
    }
    const hasDefault = Object.hasOwn(CONFIG_FIELDS, key) && "defaultValue" in CONFIG_FIELDS[key as ConfigFieldKey];
    sources[key] = hasDefault ? "default" : "none";
  }

  const providerSource = sources.YS_OPENAI_PROVIDERS;
  let resolvedProviders: OpenAiProviderConfig[];
  let openaiProviderWarnings: OpenAiProviderWarning[];
  if (providerSource === "shell" || providerSource === "dotenv") {
    const parsed = readOpenAiProvidersFromEnvWithWarnings(env, validation);
    resolvedProviders = parsed.providers;
    openaiProviderWarnings = parsed.warnings;
  } else if (providerSource === "panel") {
    resolvedProviders = [...openaiProviders!];
    openaiProviderWarnings = [];
  } else {
    resolvedProviders = [];
    openaiProviderWarnings = [];
  }

  return { env, sources, openaiProviders: resolvedProviders, openaiProviderWarnings };
}
