import { addGalleryItem } from "../src/works.ts";
import type { AssetStore } from "@ys/storage";

/** Aynı projede başka bir işin kaydı; dönen liste o kaydın kaç kez açıldığını tutar. */
export async function watchForeignRecord(store: AssetStore, projectId: string, kind: "photo" | "game-asset"): Promise<string[]> {
  const foreign = await addGalleryItem(store, new Uint8Array([250]), { media: "image", mimeType: "image/png", source: { kind, projectId, workId: "baska-is", stage: "generate" }, characterIds: [], tags: [] });
  const opened: string[] = [];
  const get = store.get.bind(store);
  store.get = async (key: string) => {
    if (key === `gallery/items/${foreign.id}.json`) opened.push(key);
    return get(key);
  };
  return opened;
}
