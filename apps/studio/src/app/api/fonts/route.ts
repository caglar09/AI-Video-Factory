import { msg } from "@ys/core/messages";
import { FONT_CATALOGUE, fontLanguageSample, fontWeightFor, resolveFont } from "@ys/pipeline/fonts";
import { apiError, errorResponse, readJson } from "../../../lib/api";
import { store } from "../../../lib/server";

/** Yazı tipi seçicisinin listesi: kodla üretilmiş katalog; dışarıya istek gitmez. */
export async function GET() {
  return Response.json({ fonts: FONT_CATALOGUE.map(({ id, family, category, weights }) => ({ id, family, category, bold: weights.some((w) => w >= 700) })) });
}

/**
 * Önizleme dosyası. Tarayıcı üçüncü tarafa hiç gitmez: sunucu, üretimdeki indiriciyle (sabit adres ve sürüm, boyut,
 * süre, imza ve harf denetimi) dosyayı depoya alır; tarayıcı `/api/assets` yolundan okur.
 */
export async function POST(req: Request) {
  try {
    const { id, role, look, lang } = await readJson<{ id?: unknown; role?: unknown; look?: unknown; lang?: unknown }>(req);
    const font = FONT_CATALOGUE.find((f) => f.id === id);
    const sample = typeof lang === "string" ? fontLanguageSample(lang) : "";
    const weight = font && fontWeightFor(font, role === "heading" ? "heading" : "body", look === "bold" ? "bold" : "plain");
    const face = font && weight && sample ? await resolveFont(store(), [font.id], weight, lang as string, sample) : undefined;
    if (!face) return apiError(req, msg("api.fonts.unavailable"), 404);
    return Response.json({ weight: face.weight, files: face.files });
  } catch (e) {
    return errorResponse(req, e);
  }
}
