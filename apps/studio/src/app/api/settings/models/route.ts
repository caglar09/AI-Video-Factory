import { loadModelSettings } from "@ys/pipeline/light";
import { updateModelSettingsForService } from "@ys/pipeline/service";
import { errorResponse, readJson } from "../../../../lib/api";
import { store } from "../../../../lib/server";

/** Ajan başına model seçimi (Modeller sayfası). Değişiklik bir sonraki çalıştırmada geçerli olur. */
export async function GET() {
  return Response.json(await loadModelSettings(store()));
}

export async function PUT(req: Request) {
  try {
    const { models } = await updateModelSettingsForService(store(), await readJson(req), { keepUnavailable: true });
    return Response.json(models);
  } catch (e) {
    return errorResponse(req, e);
  }
}
