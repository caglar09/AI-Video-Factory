import { loadAcpSettings, loadModelSettings } from "@ys/pipeline/light";
import { loadClaudeModels, refreshAllModels } from "@ys/pipeline/refresh";
import { errorResponse } from "../../../../../lib/api";
import { store } from "../../../../../lib/server";

export const maxDuration = 180;

/**
 * Her CLI'ın (Claude Code, Codex, Antigravity…) güncel modellerini yeniden çeker (istem gönderilmez, kota harcanmaz).
 * Çekilemeyen CLI'ın son bilinen listesi korunur; sonuç her CLI için ayrı bildirilir.
 */
export async function POST(req: Request) {
  try {
    const report = await refreshAllModels(store());
    const [acp, models, claude] = await Promise.all([loadAcpSettings(store()), loadModelSettings(store()), loadClaudeModels(store())]);
    return Response.json({ report, acp, models, claude });
  } catch (e) {
    return errorResponse(req, e);
  }
}
