import { msg } from "@ys/core";
import { runMcpTest } from "@ys/pipeline/service";
import { apiError } from "../../../../lib/api";
import { ROOT, studioDotenvKeys } from "../../../../lib/server";

/**
 * Sunucuyu bir kez açar, araç listesini alır, kapatır (araç çağrılmaz, para harcanmaz). Gövde okunmaz: komut ve
 * argümanlar sabittir. Aynı anda tek deneme.
 */
export async function POST(req: Request) {
  const result = await runMcpTest(ROOT, { dotenvLoadedKeys: studioDotenvKeys() });
  return result ? Response.json(result) : apiError(req, msg("mcp.test.running"), 409);
}
