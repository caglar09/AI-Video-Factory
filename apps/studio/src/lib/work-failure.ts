import { MODELS_HREF, toolHref } from "./routes";
import { failureCode, isMsg, redactFailureRaw, msg, redactMsg, sanitizeWorkText, type Msg, type Text } from "@ys/core";
import { formatText } from "@ys/core/messages";
import type { AttemptRecord, WorkError, WorkState, WorkStatusInfo } from "@ys/pipeline/light";
import { dashboardErrorDetails, dashboardErrorSummary } from "./dashboard-error";
import { money } from "./money";
import type { Failure, FailureAction } from "../ui/kit/failure-line";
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
  return toolHref(work.kind, params);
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
  const stopped = Boolean(work.stoppedAt) && status.status !== "running";
  if (!stopped && status.status !== "error" && status.status !== "stalled") return null;
  const t = translator(locale);
  // Elle durdurulan iş hata değildir ama sürdürülebilmelidir: aynı kutu, kendi sözü ve "Yeniden dene" ile çıkar.
  if (stopped) {
    return {
      stalled: true,
      stage: status.stage,
      title: t("job-failure.stopped.title", { step: resolveStageLabel(t, status.stage) }),
      reason: t("job-failure.stopped.reason"),
      nextStep: t("job-failure.stopped.next"),
      tryAnotherModelHref: tryAnotherModelHref(work),
    };
  }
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
    ...(next.agentRelated ? { agentSettingsHref: MODELS_HREF } : {}),
  };
}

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

/** §10.4'teki her cümlenin düğmesi; `button` ekranda yazan sözdür, `action` düğmenin ne yaptığıdır. */
const BUTTONS = {
  retry: "job-failure.button.retry", redraw: "job-failure.button.redraw", model: "job-failure.button.model", recipe: "job-failure.button.recipe",
  connections: "job-failure.button.connections", references: "job-failure.button.references", limit: "job-failure.button.limit",
  models: "job-failure.button.models", why: "job-failure.button.why",
} as const satisfies Record<string, MessageKey>;

/** Kart için teknik denemeyi bir cümleye ve bir eyleme dönüştürür. */
export function explainWorkFailure(input: FailureInput, locale: Locale): Required<Failure> {
  const t = translator(locale);
  const { httpStatus: status = 0, code = "", repeated, time, amount } = input;
  const service = input.service ? redactFailureRaw(input.service) : t("job-failure.service");
  const reason = input.reason ? redactFailureRaw(input.reason).replace(/\s+/g, " ").slice(0, 160) : "";
  const result = (key: MessageKey, action: FailureAction, button: keyof typeof BUTTONS, extra: Record<string, string> = {}) => ({
    sentence: t(key, { service, reason, ...extra }), action, button: t(BUTTONS[button]),
  });
  if (/^(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN)$/.test(code)) {
    const key = input.service ? "job-failure.connection" : "job-failure.connectionUnknown";
    return repeated ? result(key, "connections", "connections") : result(key, "retry", "retry");
  }
  if (status === 408 || /ETIMEDOUT|TIMEOUT/i.test(code) || /timed out|zaman aşımı/i.test(reason)) return result("job-failure.timeout", "retry", "retry");
  if (status === 401 || status === 403) return result("job-failure.key", "connections", "connections");
  if (code === "result_missing") return result("job-failure.incomplete", "retry", "retry");
  if (status === 404) return result("job-failure.model", "other-model", "model");
  if (status === 413 || code === "reference_limit") return result("job-failure.reference", "connections", "references");
  if (status === 429 || code === "quota") return time ? result("job-failure.quota", "other-model", "model", { time }) : result("job-failure.quotaUnknown", "other-model", "model");
  if (status >= 500 && status < 600) return result("job-failure.down", "retry", "retry");
  // Tarif formda değiştirilir: iş, girdileriyle yeniden açılır.
  if (code === "content_rejected") return result("job-failure.content", "other-model", "recipe");
  if (/^(invalid_json|empty_response)$/.test(code)) return result("job-failure.incomplete", "retry", "retry");
  if (code === "quality_gate") return result(reason ? "job-failure.quality" : "job-failure.qualityUnknown", "retry", "redraw");
  if (code === "budget") return amount ? result("job-failure.budget", "approve-cost", "limit", { amount }) : result("job-failure.budgetUnknown", "approve-cost", "limit");
  if (code === "no_provider") return result("job-failure.noProvider", "connections", "connections");
  if (code === "all_failed") return result(reason ? "job-failure.allFailed" : "job-failure.allFailedUnknown", "models", "models");
  if (code === "paid_fallback_off") return result("job-failure.noPaidFallback", "models", "models");
  if (/ffmpeg/i.test(reason)) return result("job-failure.local", "wait", "why", { tool: "FFmpeg" });
  if (/^(ENOSPC|EIO|EROFS)$/.test(code)) return result("job-failure.local", "wait", "why", { tool: t("job-failure.disk") });
  return result("job-failure.unknown", "retry", "retry", { step: resolveStageLabel(t, input.stage) });
}

type StoredFailure = Pick<WorkError, "at" | "stage" | "message" | "text"> & { provider?: string };

/** Bu kodlar tek denemenin değil işin tamamının sonucudur; son denemenin cümlesi onların yerine geçmez. */
const WHOLE_JOB = new Set(["no_provider", "paid_fallback_off", "budget", "quality_gate"]);

/**
 * Kaydedilmiş hatayı ve o adımın denemelerini tek cümle ve tek eyleme çevirir. Hata servis kaynaklı değilse
 * (ör. ffmpeg) önceki bir denemenin hatası suçlanmaz. Tanınmayan hatada
 * yalnız yarıda kalan adım söylenir; kayıttaki neden iş sayfasında ve logda durur.
 */
export function explainStoredFailure(failure: StoredFailure, attempts: readonly AttemptRecord[] | null, locale: Locale): Required<Failure> {
  // Sonucu bilinmeyen ücretli çizimde ne olduğunu ve yeni isteğin ücretli olduğunu hatanın kendisi söyler.
  if (failure.text?.key === "err.character.drawUnknown" || failure.text?.key === "gw.unknownResult" || failure.text?.key === "gw.jobPending") {
    return { sentence: formatText(locale, failure.text), action: "retry", button: translator(locale)("job-failure.button.retry") };
  }
  const steps = (attempts ?? []).filter((entry) => entry.stage === failure.stage && entry.at <= failure.at);
  const failed = steps.filter((entry) => entry.outcome === "failed");
  const fromService = /^(gw|agent)\./.test(failure.text?.key ?? "") || steps.at(-1)?.outcome === "failed";
  const last = fromService ? failed.at(-1) : undefined;
  const code = failureCode(failure.text);
  const attempt = last && explainWorkFailure({
    httpStatus: last.httpStatus,
    code: last.code,
    stage: last.stage,
    service: last.providerId ?? failure.provider,
    reason: last.message,
    repeated: failed.some((entry) => entry.id !== last.id && entry.providerId === last.providerId && entry.code === last.code),
  }, locale);
  if (code && WHOLE_JOB.has(code)) {
    const asked = steps.findLast((entry) => entry.outcome === "budget")?.costMicros;
    return explainWorkFailure({ code, reason: workErrorSummaryText(failure, locale), amount: asked ? money(asked / 1_000_000, locale) : undefined }, locale);
  }
  // Tek servis denendiyse onun cümlesi yeter; birden çoğu düştüyse sıra bitmiştir ve neden, sonuncunun cümlesidir.
  const list = failure.text?.params?.list;
  if (code === "all_failed" && !(attempt && isMsg(list) && list.key !== "gw.join.pipe")) return explainWorkFailure({ code, reason: attempt?.sentence }, locale);
  if (attempt) return attempt;
  const local = /\b(?:ENOSPC|EIO|EROFS)\b/.exec(failure.message)?.[0];
  if (code || local || /ffmpeg/i.test(failure.message)) return explainWorkFailure({ code: code ?? local, stage: failure.stage, service: failure.provider, reason: failure.message }, locale);
  return explainWorkFailure({ stage: failure.stage }, locale);
}
