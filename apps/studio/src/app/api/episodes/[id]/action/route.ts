import { dispatchEpisodeAction, type EpisodeAction } from "@ys/pipeline/service";
import { errorResponse, readJson } from "../../../../../lib/api";
import { cancelJob, catalog, episodeBusy, repo, startJob, store } from "../../../../../lib/server";

export type StudioAction = EpisodeAction;

/** Stüdyodaki her insan kararı ve iş başlatma buradan geçer. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const action = await readJson<StudioAction>(req);
    const result = await dispatchEpisodeAction(
      { store: store(), repo: repo(), isBusy: episodeBusy, startJob, cancelJob, providers: () => catalog().providers },
      id,
      action,
    );
    return Response.json(result);
  } catch (e) {
    // Eskimiş ekrandan gelen onay 409 döner.
    const status = (e as { ysHttpStatus?: unknown }).ysHttpStatus;
    return errorResponse(req, e, typeof status === "number" ? status : 400);
  }
}
