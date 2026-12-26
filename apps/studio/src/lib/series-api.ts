import { isLocalizedError } from "@ys/core/messages";
import { errorResponse } from "./api";

/** Seri uçlarının hata yanıtı: bulunamadı 404, sürüm ya da ad çakışması 409, geçersiz istek 400. */
export function seriesError(req: Request, error: unknown): Response {
  const status = (error as { ysHttpStatus?: unknown })?.ysHttpStatus;
  return errorResponse(req, error, typeof status === "number" ? status : isLocalizedError(error) ? 400 : 500);
}
