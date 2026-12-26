import { createSeries, listSeries } from "@ys/pipeline/light";
import { readJson } from "../../../lib/api";
import { seriesError } from "../../../lib/series-api";
import { catalog, store } from "../../../lib/server";

/** Kayıtlı seriler ve yeni seri. */

export async function GET(req: Request) {
  try {
    return Response.json({ series: await listSeries(store()) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return seriesError(req, error);
  }
}

export async function POST(req: Request) {
  try {
    const body = await readJson(req);
    return Response.json({ series: await createSeries(body, { store: store(), providers: catalog().providers }) }, { status: 201 });
  } catch (error) {
    return seriesError(req, error);
  }
}
