import { loadModelSettings, modelSettingsRevision, writtenRevision } from "@ys/pipeline/light";
import { updateModelSettingsForService } from "@ys/pipeline/service";
import { readJson } from "../../../../lib/api";
import { store } from "../../../../lib/server";
import { SETTINGS_REVISION_HEADER } from "../../../../lib/routing-draft";
import { settingsError } from "../../../../lib/settings-revision";

/** Ajan başına model seçimi (Modeller sayfası). Değişiklik bir sonraki çalıştırmada geçerli olur. */
export async function GET() {
  const revision = await modelSettingsRevision(store());
  return Response.json(await loadModelSettings(store()), { headers: { [SETTINGS_REVISION_HEADER]: revision } });
}

/** Yazım, formun okuduğu sürümü ister; o arada seçimler değiştiyse (başka sekme, MCP) 409 döner, hiçbir şey yazılmaz. */
export async function PUT(req: Request) {
  try {
    const { models } = await updateModelSettingsForService(store(), await readJson(req), { keepUnavailable: true, revision: req.headers.get(SETTINGS_REVISION_HEADER) ?? "" });
    return Response.json(models, { headers: { [SETTINGS_REVISION_HEADER]: await writtenRevision(models) } });
  } catch (e) {
    return settingsError(req, e);
  }
}
