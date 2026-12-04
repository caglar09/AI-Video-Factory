import { redactSecrets, stripUrlQuery } from "@ys/core";

function jsonErrorMessage(error: string): string | undefined {
  const body = error.slice(error.indexOf("{"));
  if (!body.startsWith("{")) return undefined;
  try {
    const record = JSON.parse(body) as { error?: unknown; message?: unknown; detail?: unknown };
    const nested = typeof record.error === "object" && record.error !== null
      ? record.error as { message?: unknown; detail?: unknown }
      : undefined;
    const message = nested?.message ?? nested?.detail ?? record.message ?? record.detail;
    return typeof message === "string" && message.trim() ? message : undefined;
  } catch {
    return undefined;
  }
}

export function dashboardErrorDetails(error: string): string {
  return redactSecrets(stripUrlQuery(error));
}

export function dashboardErrorSummary(error: string): string {
  return redactSecrets(jsonErrorMessage(error) ?? error)
    .replace(/\bhttps?:\/\/[^\s]+/gi, "")
    .replace(/\s+\{[\s\S]*$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}
