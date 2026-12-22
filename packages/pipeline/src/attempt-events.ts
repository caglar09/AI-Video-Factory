import { agentAttemptObserver } from "@ys/agents/attempt-events";
import { AGENT_ROLES, redactFailureRaw, sanitizeWorkText, trText, usd, type AgentRole, type ModelTaskId } from "@ys/core";
import { taskOfCapability, taskOfRole } from "@ys/core/model-tasks";
import { gatewayAttemptObserver } from "@ys/media-gateway";
import type { openAttempts } from "./attempts.ts";

export function observeAttempts<T>(writer: Awaited<ReturnType<typeof openAttempts>>, stage: string, run: () => T): T {
  return gatewayAttemptObserver.run((event) => {
    if (event.type === "attempt") return;
    const failure = event.type === "failure" ? event : undefined;
    writer.add({
      stage: event.stage ?? stage,
      item: event.refId,
      capability: event.capability,
      task: taskOfCapability(event.capability)?.id as ModelTaskId | undefined,
      providerId: event.providerId,
      model: event.model,
      billing: event.billing,
      priceKnown: event.priceKnown,
      durationMs: "durationMs" in event ? event.durationMs : 0,
      outcome: failure ? "failed" : event.type === "success" ? "ok" : event.type === "cache_hit" ? "cached" : "budget",
      httpStatus: failure?.httpStatus,
      code: failure?.code,
      message: failure && trText(sanitizeWorkText(failure.error, 300)).slice(0, 300),
      raw: failure?.raw && redactFailureRaw(failure.raw),
      fallbackTo: failure?.fallbackTo,
      costMicros: event.type === "budget_skip" ? event.estimateMicros : event.costMicros,
    });
  }, () => agentAttemptObserver.run((event) => {
    if (event.type === "start") return;
    const failure = event.type === "done" ? undefined : event;
    const [role, item] = event.agent.split(":", 2);
    const agent = Object.hasOwn(AGENT_ROLES, role!) ? role as AgentRole : undefined;
    const [engine, name] = event.model.split(":", 2);
    writer.add({
      stage, item, agent,
      task: agent && taskOfRole(agent).id as ModelTaskId,
      capability: "llm",
      providerId: engine === "openai" || engine === "acp" ? `${engine}:${name}` : "claude",
      model: event.model,
      billing: engine === "openai" ? "unknown" : "subscription",
      durationMs: event.durationMs ?? 0,
      outcome: event.type === "done" ? "ok" : event.type === "failed" && event.stopped ? "stopped" : "failed",
      httpStatus: failure?.httpStatus,
      code: failure?.code,
      message: failure && trText(sanitizeWorkText(failure.error, 300)).slice(0, 300),
      raw: failure?.raw && redactFailureRaw(failure.raw),
      fallbackTo: failure?.fallbackTo,
      costMicros: usd(event.costUsd ?? 0),
    });
  }, run));
}
