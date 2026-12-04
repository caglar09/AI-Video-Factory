export function dashboardErrorSummary(error: string): string {
  return error
    .replace(/\bBearer\s+\S+/gi, "Bearer [gizli]")
    .replace(/\bsk[-_][A-Za-z0-9._-]+/g, "[gizli]")
    .replace(/("(?:[^"]*(?:token|key|secret|password)[^"]*)"\s*:\s*)"[^"]*(?:"|$)/gi, '$1"[gizli]"')
    .replace(/\b([A-Za-z0-9_.-]*(?:token|key|secret|password))\s*=\s*([^\s,;]+)/gi, "$1=[gizli]")
    .replace(/\bhttps?:\/\/[^\s]+/gi, "")
    .replace(/\s+\{[\s\S]*$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}
