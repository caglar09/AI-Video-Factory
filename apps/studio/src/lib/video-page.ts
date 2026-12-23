import "server-only";
import { runStatusOf, type EpisodeState } from "@ys/pipeline/light";
import { getLocale } from "./locale";
import { scanJobsCached } from "./jobs-hub";
import { repo } from "./server";

/**
 * Video sayfalarının sunucu tarafı: bölümü okur (yoksa undefined), durak kararları için kayıttaki durumu ve başlıktaki
 * proje adını verir. Proje adı İşler taramasından gelir (2 sn bellek); tarama düşerse başlık proje adı olmadan çizilir.
 */
export async function loadVideoPage(id: string): Promise<{ state: EpisodeState; status: ReturnType<typeof runStatusOf>; projectName?: string; projectId?: string } | undefined> {
  let state: EpisodeState;
  try {
    state = await repo().load(id);
  } catch {
    return undefined;
  }
  const scan = await scanJobsCached(await getLocale()).catch(() => undefined);
  const linked = scan?.items.find((item) => item.episodeId === id && item.projectName);
  return { state, status: runStatusOf(state), ...(linked ? { projectName: linked.projectName, projectId: linked.projectId } : {}) };
}
