import catalogue from "../../core/src/font-catalogue.json" with { type: "json" };
import { TURKISH_FONT_SAMPLE, type ResolvedFont } from "@ys/core/typography";
import { missingWoffGlyphs, woffMetrics } from "@ys/core/woff-glyphs";
import type { AssetStore } from "@ys/storage";
import { isLocalizedError } from "@ys/core/messages";
import { acquireLockForKey } from "./lock.ts";

export type CatalogueFont = (typeof catalogue)[number];
export const FONT_CATALOGUE: readonly CatalogueFont[] = catalogue;
const MAX_FONT_BYTES = 2 * 1024 * 1024;
const pending = new WeakMap<AssetStore, Map<string, Promise<ResolvedFont>>>();

/** Yalnız sabitlenmiş katalog kimliği ve ağırlığı için ağ ve depo erişimi. */
async function resolveFace(store: AssetStore, face: CatalogueFont, weight: number, fetcher: typeof fetch): Promise<ResolvedFont> {
  const lockKey = `library/fonts/${face.id}/${face.version}/${weight}/download.lock.json`;
  let release: (() => Promise<void>) | undefined;
  for (let attempt = 0; attempt < 80; attempt++) {
    try { release = await acquireLockForKey(store, face.id, lockKey); break; }
    catch (error) {
      if (!isLocalizedError(error) || error.text.key !== "err.lock.busy") throw error;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  if (!release) throw new Error("Font download lock timed out");
  try {
    const keys = Object.fromEntries((["latin", "latin-ext"] as const).map((subset) => [subset, `library/fonts/${face.id}/${face.version}/${weight}/${subset}.woff`])) as ResolvedFont["files"];
    const parts = await Promise.all((["latin", "latin-ext"] as const).map(async (subset) => {
      const cached = await store.get(keys[subset]);
      if (cached) return cached;
      const url = `https://cdn.jsdelivr.net/fontsource/fonts/${face.id}@${face.version}/${subset}-${weight}-normal.woff`;
      const response = await fetcher(url, { headers: { "User-Agent": "AVF-Fonts/1.0" }, redirect: "error", signal: AbortSignal.timeout(15_000) });
      if (!response.ok || !response.body || Number(response.headers.get("content-length") ?? 0) > MAX_FONT_BYTES) throw new Error("Font download failed");
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      try {
        for (;;) {
          const next = await reader.read();
          if (next.done) break;
          length += next.value.length;
          if (length > MAX_FONT_BYTES) throw new Error("Font too large");
          chunks.push(next.value);
        }
      } finally { reader.releaseLock(); }
      const bytes = Buffer.concat(chunks);
      const metrics = woffMetrics(bytes);
      if (metrics.weight !== weight) throw new Error("Font weight mismatch");
      await store.put(keys[subset], bytes, "font/woff");
      return bytes;
    }));
    const metrics = parts.map(woffMetrics);
    if (metrics.some((m) => m.weight !== weight)) throw new Error("Font weight mismatch");
    const generic = face.category === "serif" ? "serif" : face.category === "monospace" ? "monospace" : "sans-serif";
    return { id: face.id, family: face.family, version: face.version, weight, generic, em: metrics[0]!.em, files: keys };
  } finally { await release(); }
}

/** Katalog dışı ad reddedilir; başarısız seçimden sonra alternatif denenir. */
export async function resolveFont(store: AssetStore, choices: readonly string[], weight: number, language: string, sample: string, fetcher: typeof fetch = fetch): Promise<ResolvedFont | undefined> {
  for (const choice of choices) {
    const face = catalogue.find((f) => f.id === choice || f.family.toLocaleLowerCase("en") === choice.toLocaleLowerCase("en"));
    if (!face || !face.weights.includes(weight)) continue;
    let tasks = pending.get(store);
    if (!tasks) { tasks = new Map(); pending.set(store, tasks); }
    const key = `${face.id}/${face.version}/${weight}`;
    let task = tasks.get(key);
    if (!task) {
      task = resolveFace(store, face, weight, fetcher);
      tasks.set(key, task);
      void task.finally(() => tasks!.delete(key)).catch(() => {});
    }
    try {
      const result = await task;
      const bytes = await Promise.all([store.get(result.files.latin), store.get(result.files["latin-ext"])]);
      if (bytes.some((b) => !b)) continue;
      const required = /^(tr)(-|$)/i.test(language) ? `${TURKISH_FONT_SAMPLE}${sample}` : sample;
      if (!missingWoffGlyphs(bytes as Uint8Array[], required).length) return result;
    } catch { /* Ağ ve font hataları sonraki seçeneğe düşer. */ }
  }
  return undefined;
}
