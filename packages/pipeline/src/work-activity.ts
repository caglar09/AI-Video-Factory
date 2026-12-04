import type { AgentDeps, AgentEvent } from "@ys/agents";
import { MESSAGES, msg, redactMsg, summarizeError, trText, usd, type GateScores, type MessageId, type Msg, type Text } from "@ys/core";
import type { GatewayEvent, MediaGateway } from "@ys/media-gateway";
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

/** Günlük parametresindeki ham metin veya mesajdaki gizli anahtarları redakte eder. */
export function sanitizeActivityText(text: Text, maxLen = 240): Text {
  return typeof text === "string" ? summarizeError(text, maxLen) : redactMsg(text, maxLen);
}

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
    ...(entry.provider ? { provider: entry.provider } : {}),
    ...(entry.model ? { model: entry.model } : {}),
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
      costMicros: event.estimateMicros,
      text: msg("log.work.gwAttempt", { provider: event.providerId, capability: event.capability, attempt: event.attempt, total: event.total }),
    });
  } else if (event.type === "success") {
    log({
      stage,
      level: "info",
      provider: event.providerId,
      durationMs: event.durationMs,
      costMicros: event.costMicros,
      text: msg("log.work.gwSuccess", {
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
        error: sanitizeActivityText(event.error, 180),
      }),
    });
  }
}

/** Medya gateway çağrılarını olay kancasıyla work etkinlik günlüğüne bağlar. */
export function workGatewayWithActivity(
  gateway: Pick<MediaGateway, "generate">,
  log: ((entry: WorkStageLogInput) => void) | undefined,
  stage: string,
): Pick<MediaGateway, "generate"> {
  if (!log) return gateway;
  return {
    generate: (req, run) => gateway.generate(req, {
      ...run,
      onEvent: (event) => {
        run.onEvent?.(event);
        logGatewayEvent(log, run.stage ?? stage, event);
      },
    }),
  };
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
        error: sanitizeActivityText(event.error, 180),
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
        error: sanitizeActivityText(event.error, 180),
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
  const wrapped: AgentDeps = agentDeps ? { ...agentDeps } : {};
  const previous = agentDeps?.onEvent;
  Object.defineProperty(wrapped, "onEvent", {
    value: (event: AgentEvent) => {
      previous?.(event);
      logAgentEvent(log, stage, event);
    },
    enumerable: false,
    configurable: true,
  });
  return wrapped;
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
