import type { AgentDeps, AgentEvent } from "@ys/agents";
import { MESSAGES, msg, sanitizeWorkText, trText, usd, type GateScores, type MessageId, type Msg, type Text } from "@ys/core";
import { AllProvidersFailedError, BudgetExceededError, NoProviderError, type GatewayEvent, type MediaGateway } from "@ys/media-gateway";
import { ACTIVITY_LIMIT, type WorkActivityEntry } from "./state.ts";
import type { WorkStageLogInput, WorkState } from "./works.ts";

const hasMessage = (key: string): key is MessageId => key in MESSAGES;

/** İş aşama adını çevrilebilir mesaja çevirir (tanınmıyorsa ham adı döner). */
export function stageMsg(stage: string): Msg | string {
  const key = `work.stage.${stage}`;
  return hasMessage(key) ? msg(key) : stage;
}

/** Kapı adını çevrilebilir mesaja çevirir (tanınmıyorsa ham adı döner). */
export function gateMsg(gate: string): Msg | string {
  const key = `work.gate.${gate}`;
  return hasMessage(key) ? msg(key) : gate;
}

/** Günlük parametresindeki ham yanıt gövdesi, sorgu dizesi, prompt yankısı ve gizli anahtarları temizler. */
export function sanitizeActivityText(text: Text, maxLen = 160): Text {
  return sanitizeWorkText(text, maxLen);
}

const safeActivityLabel = (value: string, maxLen = 120): string => {
  const safe = sanitizeActivityText(value, maxLen);
  return trText(safe);
};

/** WorkState üzerine son 400 girdiyle sınırlı, redakte edilmiş etkinlik satırı ekler ve heartbeat günceller. */
export function appendWorkActivity(
  state: WorkState,
  entry: Omit<WorkActivityEntry, "at" | "msg" | "text"> & { at?: string; stage: string; text: Text },
): void {
  const at = entry.at ?? new Date().toISOString();
  const safeText = sanitizeActivityText(entry.text);
  const message = trText(safeText).trim();
  const next: WorkActivityEntry = {
    at,
    level: entry.level,
    stage: entry.stage,
    msg: message,
    ...(typeof safeText === "string" ? {} : { text: safeText }),
    ...(entry.provider ? { provider: safeActivityLabel(entry.provider) } : {}),
    ...(entry.model ? { model: safeActivityLabel(entry.model) } : {}),
    ...(entry.durationMs !== undefined ? { durationMs: entry.durationMs } : {}),
    ...(entry.costMicros !== undefined ? { costMicros: entry.costMicros } : {}),
  };
  state.activity = [...(state.activity ?? []), next].slice(-ACTIVITY_LIMIT);
  state.heartbeatAt = at;
}

function logGatewayEvent(log: (entry: WorkStageLogInput) => void, stage: string, event: GatewayEvent): void {
  if (event.type === "cache_hit") {
    log({ stage, level: "info", provider: event.providerId, text: msg("log.work.gwCache", { provider: event.providerId, capability: event.capability }) });
  } else if (event.type === "budget_skip") {
    log({ stage, level: "warn", provider: event.providerId, costMicros: event.estimateMicros, text: msg("log.work.gwBudgetSkip", { provider: event.providerId }) });
  } else if (event.type === "attempt") {
    log({
      stage,
      level: "info",
      provider: event.providerId,
      ...(event.priceKnown === false ? {} : { costMicros: event.estimateMicros }),
      text: msg("log.work.gwAttempt", { provider: event.providerId, capability: event.capability, attempt: event.attempt, total: event.total }),
    });
  } else if (event.type === "success") {
    log({
      stage,
      level: "info",
      provider: event.providerId,
      durationMs: event.durationMs,
      ...(event.priceKnown === false ? {} : { costMicros: event.costMicros }),
      text: msg(event.priceKnown === false ? "log.work.gwSuccessUnpriced" : "log.work.gwSuccess", {
        provider: event.providerId,
        cost: (event.costMicros / 1_000_000).toFixed(4),
        sec: Math.max(0, Math.round(event.durationMs / 1000)),
      }),
    });
  } else {
    log({
      stage,
      level: event.fallback ? "warn" : "error",
      provider: event.providerId,
      durationMs: event.durationMs,
      text: msg(event.fallback ? "log.work.gwFallback" : "log.work.gwFailed", {
        provider: event.providerId,
        error: sanitizeActivityText(event.error, 160),
      }),
    });
  }
}

/** Medya gateway çağrılarını olay kancasıyla work etkinlik günlüğüne bağlar. */
export function workGatewayWithActivity(
  gateway: Pick<MediaGateway, "generate">,
  log: ((entry: WorkStageLogInput) => void) | undefined,
  stage: string,
  logPinnedFailure = true,
): Pick<MediaGateway, "generate"> {
  if (!log) return gateway;
  return {
    generate: async (req, run) => {
      let pinnedFailureLogged = false;
      try {
        return await gateway.generate(req, {
          ...run,
          onEvent: (event) => {
            try { run.onEvent?.(event); } catch { console.warn("[work-activity] Gateway observer failed"); }
            try {
              logGatewayEvent(log, run.stage ?? stage, event);
              if (req.providerId && event.type === "failure") {
                pinnedFailureLogged = true;
                if (logPinnedFailure) logPinnedProviderFailure(log, run.stage ?? stage, req.providerId, event.error);
              }
            } catch {
              console.warn("[work-activity] Gateway activity logger failed");
            }
          },
        });
      } catch (error) {
        if (req.providerId && !pinnedFailureLogged && !(error instanceof BudgetExceededError) && (error instanceof NoProviderError || error instanceof AllProvidersFailedError)) {
          if (logPinnedFailure) try { logPinnedProviderFailure(log, run.stage ?? stage, req.providerId, error.message); } catch { console.warn("[work-activity] Gateway activity logger failed"); }
        }
        throw error;
      }
    },
  };
}

function logPinnedProviderFailure(log: (entry: WorkStageLogInput) => void, stage: string, provider: string, error: Text): void {
  const safeProvider = safeActivityLabel(provider);
  log({ stage, level: "error", provider: safeProvider, text: msg("log.work.pinnedProviderFailed", { provider: safeProvider, error: sanitizeActivityText(error, 160) }) });
}

/** İş veya aşama başında sabit medya sağlayıcısını ve ajan rolü seçimlerini günlüğe yazar. */
export function logWorkModelChoices(
  log: ((entry: WorkStageLogInput) => void) | undefined,
  stage: string,
  providerId?: string,
  agentModels?: Readonly<Record<string, string>>,
): void {
  if (providerId) {
    const provider = safeActivityLabel(providerId);
    log?.({ stage, level: "info", provider, text: msg("log.work.providerPinned", { provider }) });
  }
  for (const [agent, model] of Object.entries(agentModels ?? {})) {
    const safeAgent = safeActivityLabel(agent, 60);
    const safeModel = safeActivityLabel(model);
    log?.({ stage, level: "info", model: safeModel, text: msg("log.work.agentOverride", { agent: safeAgent, model: safeModel }) });
  }
}

function logAgentEvent(log: (entry: WorkStageLogInput) => void, stage: string, event: AgentEvent): void {
  if (event.type === "start") {
    log({ stage, level: "info", model: event.model, text: msg("log.work.agentStart", { agent: event.agent, model: event.model }) });
  } else if (event.type === "retry") {
    log({
      stage,
      level: "warn",
      model: event.model,
      text: msg("log.work.agentRetry", {
        agent: event.agent,
        model: event.model,
        attempt: event.attempt,
        error: sanitizeActivityText(event.error, 160),
      }),
    });
  } else if (event.type === "done") {
    log({
      stage,
      level: "info",
      model: event.model,
      durationMs: event.durationMs,
      costMicros: usd(event.costUsd),
      text: msg("log.work.agentDone", {
        agent: event.agent,
        model: event.model,
        cost: event.costUsd.toFixed(4),
        sec: Math.max(0, Math.round(event.durationMs / 1000)),
      }),
    });
  } else {
    log({
      stage,
      level: "error",
      model: event.model,
      durationMs: event.durationMs,
      costMicros: usd(event.costUsd),
      text: msg("log.work.agentFailed", {
        agent: event.agent,
        model: event.model,
        cost: event.costUsd.toFixed(4),
        error: sanitizeActivityText(event.error, 160),
      }),
    });
  }
}

/** Ajan bağımlılıklarını olay kancasıyla work etkinlik günlüğüne bağlar. */
export function workAgentDepsWithActivity(
  agentDeps: AgentDeps | undefined,
  log: ((entry: WorkStageLogInput) => void) | undefined,
  stage: string,
): AgentDeps | undefined {
  if (!log) return agentDeps;
  const previous = agentDeps?.onEvent;
  return {
    ...agentDeps,
    onEvent: (event: AgentEvent) => {
      try { previous?.(event); } catch { console.warn("[work-activity] Agent observer failed"); }
      try { logAgentEvent(log, stage, event); } catch { console.warn("[work-activity] Agent activity logger failed"); }
    },
  };
}

/** Kalite kapısı değerlendirme sonucunu etkinlik günlüğüne yazar. */
export function logQualityGate(
  log: ((entry: WorkStageLogInput) => void) | undefined,
  stage: string,
  item: string,
  scores: GateScores,
  passed: boolean,
): void {
  log?.({
    stage,
    level: passed ? "info" : "warn",
    text: msg(passed ? "log.work.qcPass" : "log.work.qcFail", {
      item,
      recognizable: scores.recognizable,
      fidelity: scores.fidelity ?? "-",
    }),
  });
}
