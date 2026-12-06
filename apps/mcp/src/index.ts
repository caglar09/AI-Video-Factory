import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createDefaultMcpDeps, createMcpServer } from "./server.ts";

/** Stdio aktarımı üzerinden MCP sunucusunu başlatır (stdout JSON-RPC için ayrılmıştır). */
export async function startStdioMcp(): Promise<void> {
  const deps = createDefaultMcpDeps();
  const server = createMcpServer(deps);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

startStdioMcp().catch((err: unknown) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
