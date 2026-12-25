// Ayar formlarının sürüm denetimi: okunan sürüm yazımda geri gönderilir; uyuşmazlık 409'dur.
import { isLocalizedError } from "@ys/core/messages";
import { errorResponse } from "./api";

/** Ayar uçlarının hata yanıtı: sürüm uyuşmazlığı 409, diğerleri 400. */
export const settingsError = (req: Request, e: unknown): Response =>
  errorResponse(req, e, isLocalizedError(e) && e.text.key === "err.settings.changed" ? 409 : 400);
