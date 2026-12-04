function redactError(error: string): string {
  return error
    .replace(/\bBearer\s+\S+/gi, "Bearer [gizli]")
    .replace(/\bsk[-_][A-Za-z0-9._-]+/g, "[gizli]")
    .replace(/("(?:[^"]*(?:token|key|secret|password)[^"]*)"\s*:\s*)"[^"]*(?:"|$)/gi, '$1"[gizli]"')
    .replace(/\b([A-Za-z0-9_.-]*(?:token|key|secret|password))\s*=\s*([^\s,;]+)/gi, "$1=[gizli]");
}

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
  return redactError(error);
}

export function dashboardErrorSummary(error: string): string {
  return redactError(jsonErrorMessage(error) ?? error)
    .replace(/\bhttps?:\/\/[^\s]+/gi, "")
    .replace(/\s+\{[\s\S]*$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}
