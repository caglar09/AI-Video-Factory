import { msg } from "@ys/core/messages";
import { model3dThumbnail } from "@ys/pipeline/model3d-thumb";
import { textResponse } from "../../../../lib/api";
import { store } from "../../../../lib/server";

export const dynamic = "force-dynamic";

/**
 * 3D modelin kart resmi: `?key=gallery/blobs/<özet>.glb`. İlk istekte çizilip depoya yazılır; anahtar içerik özetli
 * olduğu için yanıt kalıcı önbelleklenir. Model çağrısı ve ücret yoktur.
 */
export async function GET(req: Request) {
  const key = new URL(req.url).searchParams.get("key") ?? "";
  const png = await model3dThumbnail(store(), key).catch(() => undefined);
  if (!png) return textResponse(req, msg("api.notFound"), 404);
  return new Response(new Uint8Array(png), { headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
}
