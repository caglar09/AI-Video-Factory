import { formatText, msg } from "@ys/core";
import { PROBE_TARGETS, probeProvider, type ProbeTarget } from "@ys/media-gateway";
import { apiError, errorResponse, readJson, requestLocale } from "../../../../lib/api";
import { reloadCatalog, ROOT } from "../../../../lib/server";

/** Sağlayıcı veya yerel araç bağlantısını ücretli/kota harcayan çağrı yapmadan yoklar. */
export async function POST(req: Request) {
  try {
    const body = await readJson<{ target?: unknown }>(req);
    const target = typeof body.target === "string" ? body.target : "";
    if (!PROBE_TARGETS.includes(target as ProbeTarget)) {
      return apiError(req, msg("probe.unknown", { target }));
    }
    const { effectiveEnv } = await reloadCatalog();
    const res = await probeProvider(target as ProbeTarget, effectiveEnv, { rootDir: ROOT });
    return Response.json({
      target: res.target,
      ok: res.ok,
      status: res.status,
      detail: formatText(requestLocale(req), res.message),
    });
  } catch (e) {
    return errorResponse(req, e);
  }
}
