// İşler'in satır ve ayrıntı sözleri: işin hangi grupta durduğu ve tek satırda ne durumda olduğu.
import type { WorkStatusId } from "@ys/pipeline/light";
import { cardState, type CardState } from "../../lib/card-state";
import type { Locale, MessageKey, Translate } from "../../lib/i18n";
import type { HubItem } from "../../lib/jobs-hub-types";
import { resolveStageLabel } from "../../lib/work-failure";

export type JobGroup = "needs" | "running" | "done";
export const JOB_GROUPS: JobGroup[] = ["needs", "running", "done"];

/** Üst menü sayaçlarının ve eski Videolar süzgeçlerinin `?group=` adları. */
const GROUP_STATUSES: Record<string, WorkStatusId[]> = {
  running: ["running"], waiting: ["waiting"], error: ["error", "stalled"], failed: ["error", "stalled"], draft: ["draft"], done: ["done"],
};

export const cardOf = (item: HubItem): CardState => item.cardState ?? cardState({}, item.status);

export function groupOf(item: HubItem): JobGroup {
  const card = cardOf(item);
  return card === "running" || card === "done" ? card : "needs";
}

/** Açılışta seçilecek iş: adresteki grubun ilki, yoksa ekrandaki ilk iş. */
export function firstJob(items: readonly HubItem[], group?: string): HubItem | undefined {
  const wanted = group ? GROUP_STATUSES[group] : undefined;
  return (wanted && items.find((item) => wanted.includes(item.status)))
    ?? JOB_GROUPS.flatMap((name) => items.filter((item) => groupOf(item) === name))[0];
}

/** Aşama adı: İşler'de ne yapıldığını anlatan ad; yoksa genel aşama adı. */
export function stageText(t: Translate, stage?: string): string {
  if (!stage) return "";
  const plain = `jobs.hub.stage.${stage}` as MessageKey;
  const label = t(plain);
  return label !== plain ? label : resolveStageLabel(t, stage);
}

const WAITING: Record<string, MessageKey> = {
  script: "jobs.view.waiting.script", concept: "jobs.view.waiting.concept", preview: "jobs.view.waiting.preview",
  cost: "jobs.view.waiting.cost", review: "jobs.view.waiting.review",
};

/** Bitmiş işin zamanı: bugünse saat, değilse gün ve ay. */
export function whenText(at: string, locale: Locale, now = new Date()): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  const today = date.toDateString() === now.toDateString();
  return new Intl.DateTimeFormat(locale, today ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "long" }).format(date);
}

/** Listedeki satırın alt yazısı. Hata cümlesi Stüdyo kartındakiyle aynı alandan gelir. */
export function rowLine(item: HubItem, t: Translate, locale: Locale): string {
  const card = cardOf(item);
  if (card === "error") return item.failureByLocale?.[locale]?.error ?? item.error ?? t("jobs.hub.failed");
  if (card === "waiting") return t((item.gate && WAITING[item.gate]) || "jobs.view.waiting.other");
  if (card === "done") return t("jobs.view.done", { kind: t(`work.kind.${item.kind}.title` as MessageKey), when: whenText(item.at, locale) });
  const stage = stageText(t, item.stage);
  if (card === "running") return stage ? t("jobs.hub.now", { stage }) : t("jobs.hub.nowPlain");
  if (item.status === "stalled") return t("jobs.hub.stalled", { stage: stage || "—" });
  if (item.status !== "draft") return t("jobs.view.stoppedByUser");
  return t(`jobs.hub.draft.${item.draftReason ?? "notStarted"}` as MessageKey);
}

/** Ayrıntıdaki başlığın altındaki durum satırı. */
export function statusText(item: HubItem, t: Translate, locale: Locale): string {
  const card = cardOf(item);
  if (card !== "error" && card !== "stopped") return rowLine(item, t, locale);
  const step = stageText(t, item.stage);
  if (card === "error") return step ? t("jobs.view.status.error", { step }) : t("jobs.view.status.errorPlain");
  if (item.draftReason === "notStarted" || item.draftReason === "videoMissing") return rowLine(item, t, locale);
  return step ? t("jobs.view.status.stopped", { step }) : t("jobs.view.status.stoppedPlain");
}
