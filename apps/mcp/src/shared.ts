import {
  formatText,
  isLocalizedError,
  redactSecrets,
  type MessageLocale,
  markUnpriced,
  UNPRICED_LABEL,
} from "@ys/core";
import type { CostEntry, ProviderAdapter } from "@ys/media-gateway";
import type { DialogueAssistResult, EpisodeRepo, EstimateContext } from "@ys/pipeline/light";
import type { AssetStore } from "@ys/storage";
import type { McpJobRunner } from "./jobs.ts";

/** `wait` parametresi için varsayılan en uzun bekleme süresi (saniye). */
export const DEFAULT_MAX_WAIT_SEC = 120;
export const DEFAULT_POLL_INTERVAL_MS = 1000;

export interface McpServerDeps {
  rootDir: string;
  dialogueAssist?: (input: unknown) => Promise<DialogueAssistResult>;
  store: AssetStore;
  repo: EpisodeRepo;
  ledgerSnapshot: () => Promise<{ entries: CostEntry[]; revision: string }>;
  estimateContext: (entries?: readonly CostEntry[]) => Promise<EstimateContext>;
  providers: readonly ProviderAdapter[];
  jobs: McpJobRunner;
  workDirOf: (episodeId: string) => string;
  locale?: MessageLocale;
  maxBudgetUsd?: number;
  allowedDirs?: readonly string[];
  pollIntervalMs?: number;
  maxWaitSec?: number;
  maxImageBytes?: number;
  baseEnv?: Readonly<Record<string, string | undefined>>;
  dotenv?: Readonly<Record<string, string>>;
  dotenvLoadedKeys?: ReadonlySet<string>;
}

export interface ProgressExtra {
  signal: AbortSignal;
  _meta?: { progressToken?: string | number };
  sendNotification: (notification: {
    method: "notifications/progress";
    params: { progressToken: string | number; progress: number; total?: number; message?: string };
  }) => Promise<void>;
}

/** Tüm iç metin alanlarından bilinen gizli anahtarları özyinelemeli olarak redakte eder. */
export function redactValue(value: unknown): unknown {
  if (typeof value === "string") return redactSecrets(value);
  if (Array.isArray(value)) return value.map(redactValue);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) out[key] = redactValue(item);
    }
    return out;
  }
  return value;
}

/** Yakalanan hatayı seçili MCP dilinde biçimlendirir ve gizli verileri redakte eder. */
export function formatErrorMessage(err: unknown, locale: MessageLocale): string {
  const raw = isLocalizedError(err)
    ? formatText(locale, err.text)
    : err instanceof Error
      ? err.message
      : String(err);
  return redactSecrets(raw);
}

/** MCP araç hata yanıtını `isError: true` ve `structuredContent.code` ile kurar. */
export function formatToolError(err: unknown, locale: MessageLocale) {
  const code = isLocalizedError(err) ? err.text.key : "err.unknown";
  const text = formatErrorMessage(err, locale);
  return {
    isError: true as const,
    content: [{ type: "text" as const, text }],
    structuredContent: { code, error: text },
  };
}

/** MCP JSON araç sonucunu redakte edilmiş metin ve yapısal içerik olarak kurar. */
export function formatToolResult<T extends Record<string, unknown>>(data: T) {
  const clean = redactValue(data) as Record<string, unknown>;
  return {
    content: [{ type: "text" as const, text: JSON.stringify(clean, null, 2) }],
    structuredContent: clean,
  };
}

/** Araç yürütücüsünü standart hata yakalama ve redaksiyonla sarar. */
export async function runTool<T extends Record<string, unknown>>(
  locale: MessageLocale,
  fn: () => Promise<T>,
) {
  try {
    // Fiyatı bilinmeyen harcama hiçbir araçta 0 görünmez.
    return formatToolResult(markUnpriced(await fn(), UNPRICED_LABEL[locale]));
  } catch (e) {
    return formatToolError(e, locale);
  }
}

/** İptal sinyaline duyarlı bekleme yardımcısı. */
export function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      done();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      done();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
