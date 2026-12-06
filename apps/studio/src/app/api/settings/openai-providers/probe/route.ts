import { errorResponse, readJson } from "../../../../../lib/api";
import { probeStudioOpenAiModels } from "../../../../../lib/config-api";

/**
 * Kayıtlı bir OpenAI uyumlu sağlayıcıyı veya gönderilen taslağı `GET /v1/models` ile ücretsiz yoklar.
 * Tüm istekler bağlantı anı SSRF korumalı `safeOpenAiNodeFetch` üzerinden geçer.
 */
export async function POST(req: Request) {
  try {
    const body = await readJson<{ instanceId?: unknown; draft?: { id?: unknown; baseUrl?: unknown; apiKey?: unknown } }>(req);
    const models = await probeStudioOpenAiModels({
      instanceId: body.instanceId,
      draft: body.draft,
    });
    return Response.json({ models });
  } catch (e) {
    return errorResponse(req, e);
  }
}
