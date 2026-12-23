import { mcpStatus } from "@ys/pipeline/service";
import { ROOT } from "../../../lib/server";
import { McpView } from "./mcp-view";

export const dynamic = "force-dynamic";

/** Ayarlar → MCP (plan §6.21): durum, kurulum, skill'ler ve araç listesi. */
export default async function McpPage() {
  return <McpView initial={await mcpStatus(ROOT)} />;
}
