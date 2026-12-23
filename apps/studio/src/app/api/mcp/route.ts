import { mcpStatus } from "@ys/pipeline/service";
import { ROOT } from "../../../lib/server";

export const dynamic = "force-dynamic";

/** MCP sayfasının durumu (plan §7.19). Hiçbir süreç başlatmaz; başka programın ayar dosyasından yalnız durum döner. */
export async function GET() {
  return Response.json(await mcpStatus(ROOT));
}
