import { acceptDrawing } from "@ys/pipeline/light";
import { startBankDrawingFix } from "@ys/pipeline/service";
import { isLocalizedError, msg } from "@ys/core/messages";
import { apiError, errorResponse, readJson } from "../../../../../lib/api";
import { drawingBusy } from "../../../../../lib/drawing-screen";
import { startJob, store } from "../../../../../lib/server";

const statusOf = (e: unknown): number => {
  const status = (e as { ysHttpStatus?: unknown }).ysHttpStatus;
  if (typeof status === "number") return status;
  return isLocalizedError(e) && e.text.key === "err.bank.drawingNotFound" ? 404 : 409;
};

/** Reddedilmiş karakter çizimi: `accept` ("Yine de kullan") ya da `fix` ("Notla düzelt"; CLI işi, Claude ~$0.15–0.35). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: { action?: unknown; note?: unknown };
  try {
    body = await readJson<typeof body>(req);
  } catch (e) {
    return errorResponse(req, e);
  }
  try {
    if (body.action === "accept") {
      if (drawingBusy(id)) return apiError(req, msg("api.busy"), 409);
      await acceptDrawing(store(), id);
      return Response.json({ ok: true });
    }
    if (body.action === "fix") return Response.json({ job: await startBankDrawingFix({ store: store(), startJob }, { id, note: body.note }) });
    return apiError(req, msg("api.badJson"));
  } catch (e) {
    return errorResponse(req, e, statusOf(e));
  }
}
