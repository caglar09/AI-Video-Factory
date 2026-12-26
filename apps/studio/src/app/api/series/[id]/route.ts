import { deleteSeries, loadSeries, updateSeries } from "@ys/pipeline/light";
import { LocalizedError, msg } from "@ys/core/messages";
import { readJson } from "../../../../lib/api";
import { seriesError } from "../../../../lib/series-api";
import { catalog, store } from "../../../../lib/server";

/*
 * Tek seri. Değiştirme ve silme ekranda görülen sürümle yapılır; arada başka yerde değiştiyse 409. Silmek yalnız
 * kaydı kaldırır, bölümler kalır.
 */

type Ctx = { params: Promise<{ id: string }> };

/** Sürüm zorunludur: ekran neyi gördüğünü söylemeden üstüne yazamaz. */
function versionOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) throw new LocalizedError(msg("err.series.invalid", { what: "version" }));
  return value;
}

export async function GET(req: Request, ctx: Ctx) {
  try {
    return Response.json({ series: await loadSeries(store(), (await ctx.params).id) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return seriesError(req, error);
  }
}

export async function PUT(req: Request, ctx: Ctx) {
  try {
    const { version, ...setup } = await readJson<{ version?: unknown }>(req);
    const series = await updateSeries((await ctx.params).id, setup, { store: store(), providers: catalog().providers }, versionOf(version));
    return Response.json({ series });
  } catch (error) {
    return seriesError(req, error);
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const { version } = await readJson<{ version?: unknown }>(req);
    await deleteSeries(store(), (await ctx.params).id, versionOf(version));
    return Response.json({ ok: true });
  } catch (error) {
    return seriesError(req, error);
  }
}
