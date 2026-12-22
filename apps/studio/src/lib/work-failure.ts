import { isMsg, msg, redactMsg, sanitizeWorkText, type Msg, type Text } from "@ys/core";
import { formatText } from "@ys/core/messages";
import type { WorkError, WorkState, WorkStatusInfo } from "@ys/pipeline/light";
import { dashboardErrorDetails, dashboardErrorSummary } from "./dashboard-error";
import { translator, type Locale, type MessageKey, type Translate } from "./i18n";

/** Faz 10 `/create/[kind]` içinde `fromWork` desteğini açtığında true yapılabilir; kanca hazır tutulur. */
export const SUPPORTS_FROM_WORK = true;

export interface WorkFailureExplanation {
  stalled: boolean;
  stage?: string;
  title: string;
  reason: string;
  nextStep: string;
  provider?: string;
  model?: string;
  tryAnotherModelHref: string;
  agentSettingsHref?: string;
}

/** Hata nesnesini seçili dilde, ham gövde ve gizli değerlerden arındırılmış kısa özet metne dönüştürür. */
export function workErrorSummaryText(error: Pick<WorkError, "message" | "text"> | { message: string; text?: Msg }, locale: Locale): string {
  return dashboardErrorSummary(formattedWorkError(error, locale));
}

/** Hata nesnesini seçili dilde, ham gövde ve gizli değerlerden arındırılmış ayrıntı metnine dönüştürür. */
export function workErrorDetailText(error: Pick<WorkError, "message" | "text"> | { message: string; text?: Msg }, locale: Locale): string {
  return dashboardErrorDetails(formattedWorkError(error, locale));
}

function formattedWorkError(error: Pick<WorkError, "message" | "text"> | { message: string; text?: Msg }, locale: Locale): string {
  const safe = error.text ? redactMsg(error.text, 160) : sanitizeWorkText(error.message, 160);
  const formatted = formatText(locale, safe);
  return hasNoSafeDetails(safe) ? formatted.split(formatText(locale, msg("gw.noDetails"))).join(translator(locale)("work.fail.noSafeDetails")) : formatted;
}

function hasNoSafeDetails(text: Text): boolean {
  return isMsg(text) && (text.key === "gw.noDetails" || text.key === "gw.unreadableResponse" || Object.values(text.params ?? {}).some((value) => isMsg(value) && hasNoSafeDetails(value)));
}

/** İşi yeniden açmak için form bağlantısını üretir (`fromWork` destekli türlerde özgün girdiyi taşır). */
export function tryAnotherModelHref(
  work: Pick<WorkState, "id" | "projectId" | "kind">,
  options: { fromWork?: boolean } = {},
): string {
  const params = new URLSearchParams({ project: work.projectId });
  if (options.fromWork ?? SUPPORTS_FROM_WORK) params.set("fromWork", work.id);
  return `/create/${work.kind}?${params.toString()}`;
}

/** Hem episode (`stage.*`) hem work (`work.stage.*`) aşamaları için güvenli çeviri anahtarı seçer. */
export function resolveStageLabel(t: Translate, stage?: string): string {
  if (!stage) return t("work.fail.genericStage");
  const workKey = `work.stage.${stage}` as MessageKey;
  const workLabel = t(workKey);
  if (workLabel !== workKey) return workLabel;
  const epKey = `stage.${stage}` as MessageKey;
  const epLabel = t(epKey);
  return epLabel !== epKey ? epLabel : stage;
}

function pickNextStepKey(error: WorkError | undefined, work: WorkState): { key: MessageKey; agentRelated: boolean } {
  const msgKey = error?.text?.key ?? "";
  const raw = error?.message ?? "";
  if (msgKey === "gw.noProvider" || /uygun sağlayıcı yok|no suitable provider/i.test(raw)) {
    return { key: "work.fail.next.noProvider", agentRelated: false };
  }
  if (msgKey === "gw.budget" || msgKey === "gw.budget.failed" || msgKey === "err.photo.budgetRequired" || msgKey === "err.gameAsset.capRequired" || /bütçe|budget/i.test(raw)) {
    return { key: "work.fail.next.budget", agentRelated: false };
  }
  if (msgKey.startsWith("agent.") || msgKey.startsWith("err.model3d.recipe") || msgKey === "err.photo.improveUnavailable") {
    return { key: "work.fail.next.agent", agentRelated: true };
  }
  if (msgKey === "err.photo.qualityGate" || msgKey === "err.character.qualityGate" || msgKey === "err.character.gateUnscored") {
    return { key: "work.fail.next.quality", agentRelated: false };
  }
  if (msgKey === "err.gameAsset.unknown" || msgKey === "err.gameAsset.failed" || (work.kind === "game-asset" && (work.items ?? []).some((i) => i.status === "unknown" || i.status === "failed"))) {
    return { key: "work.fail.next.gameAssetItems", agentRelated: false };
  }
  return { key: "work.fail.next.retry", agentRelated: false };
}

/** Hatalı veya takılmış iş için üst özet bilgilerini (ne başarısız oldu, neden, sonraki adım) üretir. */
export function explainWorkFailure(work: WorkState, status: WorkStatusInfo, locale: Locale): WorkFailureExplanation | null {
  if (status.status !== "error" && status.status !== "stalled") return null;
  const t = translator(locale);
  const stage = status.status === "stalled" ? (status.stage ?? work.activeStage ?? work.lastError?.stage) : (work.lastError?.stage ?? status.stage);
  const stageLabel = resolveStageLabel(t, stage);
  const lastErrorEntry = [...(work.activity ?? [])].reverse().find((entry) => entry.level === "error");
  const provider = work.lastError?.provider ?? lastErrorEntry?.provider;
  const model = work.lastError?.model ?? lastErrorEntry?.model;

  if (status.status === "stalled") {
    return {
      stalled: true,
      stage,
      title: t("work.fail.stalledTitle", { stage: stageLabel }),
      reason: t("work.fail.stalledReason"),
      nextStep: t("work.fail.next.stalled"),
      provider,
      model,
      tryAnotherModelHref: tryAnotherModelHref(work),
    };
  }

  const next = pickNextStepKey(work.lastError, work);
  const reason = work.lastError ? workErrorSummaryText(work.lastError, locale) : t("dashboard.errorFallback");
  return {
    stalled: false,
    stage,
    title: t("work.fail.errorTitle", { stage: stageLabel }),
    reason: reason || t("dashboard.errorFallback"),
    nextStep: t(next.key),
    provider,
    model,
    tryAnotherModelHref: tryAnotherModelHref(work),
    ...(next.agentRelated ? { agentSettingsHref: "/settings/agents" } : {}),
  };
}
