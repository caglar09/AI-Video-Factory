import { assistDialogue } from "@ys/pipeline/service";
import { readJson } from "../../../../lib/api";
import { seriesError } from "../../../../lib/series-api";
import { ledger, store } from "../../../../lib/server";

export async function POST(req: Request) {
  try {
    const body = await readJson<Record<string, unknown>>(req);
    return Response.json(await assistDialogue(body, { store: store(), ledger: ledger() }), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return seriesError(req, error);
  }
}
