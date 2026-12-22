import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT } from "../../../lib/server";

/** Yalnız bilinen skill dosyaları: tek paket, dizin sayfası ve `<ad>/SKILL.md`. Başka yol 404 verir. */
const ALLOWED = /^(ALL-IN-ONE\.md|README\.md|[a-z0-9][a-z0-9-]*\/SKILL\.md)$/;

/** Depodaki `skills/` klasörünü okur: ajanlar Studio'dan, kurulu sürümle uyumlu skill metnini alır. */
export async function GET(_req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const rel = (await params).path.join("/");
  if (!ALLOWED.test(rel)) return new Response("not found", { status: 404 });
  try {
    const body = await readFile(join(ROOT, "skills", rel), "utf8");
    return new Response(body, { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "no-store" } });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return new Response("not found", { status: 404 });
    throw e;
  }
}
