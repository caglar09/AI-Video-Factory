import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { formatText, isLocalizedError, redactSecrets } from "@ys/core";
import { startHttpMcp } from "./http.ts";
import { createDefaultMcpDeps, createMcpServer, resolveMcpLocale } from "./server.ts";

/** Streamable HTTP modunun `--http` argümanı veya `YS_MCP_HTTP=1` ile istenip istenmediğini belirler. */
export function shouldStartHttp(
  argv: readonly string[] = process.argv.slice(2),
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return argv.includes("--http") || env.YS_MCP_HTTP?.trim() === "1";
}

/** Stdio aktarımı üzerinden MCP sunucusunu başlatır (stdout JSON-RPC için ayrılmıştır). */
export async function startStdioMcp(): Promise<void> {
  const deps = createDefaultMcpDeps();
  const server = createMcpServer(deps);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

/** Seçilen aktarım moduna göre (varsayılan stdio, istenirse Streamable HTTP) MCP sunucusunu başlatır. */
export async function startMcpFromCli(
  argv: readonly string[] = process.argv.slice(2),
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  if (shouldStartHttp(argv, env)) {
    const running = await startHttpMcp();
    process.stderr.write(`MCP Streamable HTTP listening on ${running.url}\n`);
    return;
  }
  await startStdioMcp();
}

startMcpFromCli().catch((err: unknown) => {
  const locale = resolveMcpLocale();
  const raw = isLocalizedError(err) ? formatText(locale, err.text) : err instanceof Error ? err.message : String(err);
  process.stderr.write(`${redactSecrets(raw)}\n`);
  process.exit(1);
});
