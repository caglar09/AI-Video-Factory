import { store } from "../../../../../lib/server";
import { VOICE_NAMES_MAX } from "../../../../../lib/voyslity-types";
import { voiceNames } from "../../../../../lib/voyslity-voices";

/* Kayıtlı ses kimliklerinin bilinen adları. Yalnız bu bilgisayardaki kayıttan okur; servise istek gitmez. */
export async function GET(req: Request) {
  const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").filter(Boolean).slice(0, VOICE_NAMES_MAX);
  return Response.json({ names: await voiceNames(ids, store()) }, { headers: { "cache-control": "no-store" } });
}
