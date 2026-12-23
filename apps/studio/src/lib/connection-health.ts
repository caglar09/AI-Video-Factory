import "server-only";
import { jobLog, type AttemptRecord } from "@ys/pipeline/light";
import type { StudioConfigSnapshot } from "./config-types";
import { BUILT_IN, serviceRowId, type HealthMap, type ServiceHealth } from "./connections";
import { translator, type Locale } from "./i18n";
import { scanJobsCached } from "./jobs-hub";
import { store } from "./server";
import { explainWorkFailure } from "./work-failure";

/** Bugünün en yeni bu kadar işine bakılır: durum satırı için yeter, sayfa çok işli günde de çabuk açılır. */
const JOBS = 40;
const NETWORK = /^(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT)$/;
/** Servis çalışıyor ama bu istek olmadı: tarif reddi, bizim sınırımız, bizim denetimimiz. */
const NOT_SERVICE = new Set(["content_rejected", "budget", "quality_gate", "paid_fallback_off", "no_provider", "all_failed"]);
/** "En çok 1 resim" diyen servis sözleri; yalnız örnek resimli istekte sayılır. */
const TOO_MANY = /(too many|at most|only (one|1|a single)|maximum|exceeds?|limit)[^.]{0,60}(image|reference)|(image|reference)s?[^.]{0,60}(too many|at most|only (one|1)|maximum|exceeds?|limit)/i;

export function isReferenceLimit(entry: AttemptRecord): boolean {
  if (entry.code === "reference_limit") return true;
  if (entry.capability !== "i2i_multiref") return false;
  return entry.httpStatus === 413 || ((entry.httpStatus === 400 || entry.httpStatus === 422) && TOO_MANY.test(`${entry.message ?? ""} ${entry.raw ?? ""}`));
}

const kindOf = (entry: AttemptRecord): NonNullable<ServiceHealth["error"]>["kind"] =>
  entry.httpStatus === 401 || entry.httpStatus === 403 ? "key"
    : NETWORK.test(entry.code ?? "") ? "network"
      : entry.httpStatus === 429 || entry.code === "quota" ? "quota" : "other";

/** Denemelerden servis başına bugünkü son başarı, son hata ve örnek resim reddi. */
export function healthOf(attempts: readonly AttemptRecord[], config: Pick<StudioConfigSnapshot, "openaiProviders">, locale: Locale): HealthMap {
  const t = translator(locale);
  const out: HealthMap = {};
  const nameOf = (id: string) => (BUILT_IN as readonly string[]).includes(id)
    ? t(`connections.name.${id as (typeof BUILT_IN)[number]}`)
    : config.openaiProviders.items.find((p) => `openai:${p.id}` === id)?.label || id.split(":")[1]!;
  for (const entry of [...attempts].sort((a, b) => (a.at < b.at ? -1 : 1))) {
    const id = entry.providerId && serviceRowId(entry.providerId);
    if (!id) continue;
    const own = (out[id] ??= {});
    if (entry.outcome === "ok") own.ok = entry.at;
    if (entry.outcome !== "failed" || NOT_SERVICE.has(entry.code ?? "")) continue;
    if (isReferenceLimit(entry)) { own.refs = entry.at; continue; }
    const { sentence } = explainWorkFailure({ httpStatus: entry.httpStatus, code: entry.code, stage: entry.stage, service: nameOf(id), reason: entry.message }, locale);
    own.error = { at: entry.at, kind: kindOf(entry), sentence };
  }
  return out;
}

/** Bugünkü işlerin denemeleri. Teknik kayıt okunamazsa ekran yine açılır; durum yalnız kuruluma göre yazılır. */
export async function todaysHealth(config: StudioConfigSnapshot, locale: Locale, now = new Date()): Promise<HealthMap> {
  try {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const { items } = await scanJobsCached(locale);
    const jobs = items.filter((item) => item.at >= today).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, JOBS);
    const logs = await Promise.all(jobs.map((item) => jobLog(store(), item.id, item.projectId).catch(() => null)));
    return healthOf(logs.flatMap((log) => log?.attempts ?? []).filter((entry) => entry.at >= today), config, locale);
  } catch {
    return {};
  }
}
