// Teknik logun düz metni (16). Ekran, "Kopyala" ve "Dosya indir" aynı işlevi kullanır; bu yüzden üçü birebir aynıdır.
import { formatText } from "@ys/core/messages";
import type { AttemptRecord, WorkActivityEntry } from "@ys/pipeline/light";
import type { Locale, Translate } from "./i18n";
import { resolveStageLabel } from "./work-failure";

export interface LogContent {
  attempts: AttemptRecord[] | null;
  activity?: WorkActivityEntry[];
}

export interface LogOptions {
  /** Yalnız başarısız ve sınıra takılan satırlar. */
  errors?: boolean;
  /** Saatlerin yazılacağı saat dilimi; verilmezse bu makineninki. */
  timeZone?: string;
}

export const errorAttempts = (attempts: AttemptRecord[], errors?: boolean): AttemptRecord[] =>
  errors ? attempts.filter(({ outcome }) => outcome === "failed" || outcome === "budget") : attempts;

/** "5 sn", "9 dk 6 sn"; bir saniyenin altı milisaniye olarak yazılır. */
export function durationText(ms: number, locale: Locale): string {
  const part = (value: number, unit: "millisecond" | "second" | "minute") =>
    new Intl.NumberFormat(locale, { style: "unit", unit, maximumFractionDigits: 0 }).format(value);
  if (ms < 1000) return part(ms, "millisecond");
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? part(seconds, "second") : `${part(Math.floor(seconds / 60), "minute")} ${part(seconds % 60, "second")}`;
}

/** Tanınmayan saat dilimi (adresten gelir) yok sayılır. */
export function safeTimeZone(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return value;
  } catch {
    return undefined;
  }
}

/** Bir işin log satırları. Satırlar birden çok güne yayılıyorsa her günün başına tarih satırı girer. */
export function jobLogLines(t: Translate, locale: Locale, { attempts, activity = [] }: LogContent, { errors, timeZone }: LogOptions = {}): string[] {
  const entries: { at: string; head: string; more: string[] }[] = attempts
    ? errorAttempts(attempts, errors).map((entry) => ({
      at: entry.at,
      head: [
        resolveStageLabel(t, entry.stage), entry.item, [entry.providerId, entry.model].filter(Boolean).join(" · "),
        entry.httpStatus && `HTTP ${entry.httpStatus}`, entry.code, t(`job-failure.attempts.outcome.${entry.outcome}`),
        durationText(entry.durationMs, locale),
      ].filter(Boolean).join("  "),
      more: [...new Set([entry.message, entry.raw].filter((text): text is string => Boolean(text)))],
    }))
    : activity.filter(({ level }) => !errors || level === "error").map((entry) => ({ at: entry.at, head: formatText(locale, entry.text ?? entry.msg), more: [] }));
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone });
  const date = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric", timeZone });
  const valid = (at: string) => !Number.isNaN(Date.parse(at));
  const dayOf = (at: string) => (valid(at) ? date.format(new Date(at)) : "");
  const dated = new Set(entries.map(({ at }) => dayOf(at))).size > 1;
  let day = "";
  return entries.flatMap(({ at, head, more }) => {
    const next = dayOf(at);
    const heading = dated && next !== day ? [next] : [];
    day = next;
    return [
      ...heading,
      `${valid(at) ? time.format(new Date(at)) : at}  ${head}`,
      ...more.flatMap((text) => text.split(/\r?\n/)).map((line) => `          ${line}`),
    ];
  });
}

/** Bütün loglar: kaydı olan her iş kendi adının altında; gösterilecek satırı olmayan iş yazılmaz. */
export function allLogsText(t: Translate, locale: Locale, items: readonly (LogContent & { title: string })[], options: LogOptions = {}): string {
  return items.flatMap((item) => {
    const lines = jobLogLines(t, locale, item, options);
    return lines.length ? [[`== ${item.title} ==`, ...lines].join("\n")] : [];
  }).join("\n\n");
}

/** İndirme adresine ekranda seçili süzgeci ve bu makinenin saat dilimini ekler. */
export function logDownloadHref(href: string, errors?: boolean, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
  const extra = new URLSearchParams({ ...(errors ? { errors: "1" } : {}), ...(timeZone ? { tz: timeZone } : {}) });
  return extra.size ? `${href}&${extra}` : href;
}
