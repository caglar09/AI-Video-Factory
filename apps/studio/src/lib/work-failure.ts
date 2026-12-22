import { isMsg, redactFailureRaw, msg, redactMsg, sanitizeWorkText, type Msg, type Text } from "@ys/core";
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
export function describeWorkFailure(work: WorkState, status: WorkStatusInfo, locale: Locale): WorkFailureExplanation | null {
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

export type FailureAction = "retry" | "other-model" | "connections" | "approve-cost" | "wait";

export interface FailureInput {
  httpStatus?: number;
  code?: string;
  stage?: string;
  service?: string;
  reason?: string;
  repeated?: boolean;
  time?: string;
  amount?: string;
}

/** Kart için teknik denemeyi bir cümleye ve bir eyleme dönüştürür. */
export function explainWorkFailure(input: FailureInput, locale: Locale): { sentence: string; action: FailureAction } {
  const t = translator(locale);
  const { httpStatus: status = 0, code = "", repeated, time, amount } = input;
  const service = input.service ? redactFailureRaw(input.service) : t("job-failure.service");
  const reason = input.reason ? redactFailureRaw(input.reason).replace(/\s+/g, " ").slice(0, 160) : "";
  const result = (key: MessageKey, action: FailureAction, extra: Record<string, string> = {}) => ({
    sentence: t(key, { service, reason, ...extra }), action,
  });
  if (/^(ECONNREFUSED|ENOTFOUND|EAI_AGAIN)$/.test(code)) return result("job-failure.connection", repeated ? "connections" : "retry");
  if (status === 408 || /ETIMEDOUT|TIMEOUT/i.test(code) || /timed out|zaman aşımı/i.test(reason)) return result("job-failure.timeout", "retry");
  if (status === 401 || status === 403) return result("job-failure.key", "connections");
  if (status === 404) return result("job-failure.model", "other-model");
  if (status === 413 || code === "reference_limit") return result("job-failure.reference", "connections");
  if (status === 429 || code === "quota") return time ? result("job-failure.quota", "other-model", { time }) : result("job-failure.quotaUnknown", "other-model");
  if (status >= 500 && status < 600) return result("job-failure.down", "retry");
  if (code === "content_rejected") return result("job-failure.content", "retry");
  if (/^(invalid_json|empty_response)$/.test(code)) return result("job-failure.incomplete", "retry");
  if (code === "quality_gate") return result(reason ? "job-failure.quality" : "job-failure.qualityUnknown", "retry");
  if (code === "budget") return amount ? result("job-failure.budget", "approve-cost", { amount }) : result("job-failure.budgetUnknown", "approve-cost");
  if (code === "no_provider") return result("job-failure.noProvider", "connections");
  if (code === "all_failed") return result(reason ? "job-failure.allFailed" : "job-failure.allFailedUnknown", "other-model");
  if (code === "paid_fallback_off") return result("job-failure.noPaidFallback", "other-model");
  if (/ffmpeg/i.test(reason)) return result("job-failure.local", "wait", { tool: "FFmpeg" });
  if (/^(ENOSPC|EIO|EROFS)$/.test(code)) return result("job-failure.local", "wait", { tool: t("job-failure.disk") });
  return result("job-failure.unknown", "retry", { step: resolveStageLabel(t, input.stage) });
}
