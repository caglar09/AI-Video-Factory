import { errorResponse, readJson, requestLocale } from "../../../../lib/api";
import {
  getStudioConfigSnapshot,
  updateStudioOpenAiProviders,
  type OpenAiProvidersUpdateBody,
} from "../../../../lib/config-api";

/** OpenAI uyumlu sağlayıcı görünümünü döndürür (gizli anahtar değerleri asla dönmez). */
export async function GET(req: Request) {
  try {
    return Response.json(getStudioConfigSnapshot(requestLocale(req)).openaiProviders);
  } catch (e) {
    return errorResponse(req, e);
  }
}

/** OpenAI uyumlu sağlayıcı listesini ve/veya dinamik API anahtarlarını doğrulayıp günceller. */
export async function PUT(req: Request) {
  try {
    const body = await readJson<OpenAiProvidersUpdateBody>(req);
    return Response.json(await updateStudioOpenAiProviders(body, requestLocale(req)));
  } catch (e) {
    const status = (e as { text?: { key?: string } })?.text?.key === "api.config.secretsDisabled" ? 403 : 400;
    return errorResponse(req, e, status);
  }
}
