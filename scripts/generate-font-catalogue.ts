import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

type Face = { id: string; family: string; category: string; license: string; type: string; subsets: string[]; styles: string[]; weights: number[] };
type Detail = Face & { npmVersion: string; variants: Record<string, { normal?: Record<string, unknown> }> };
export type CatalogueEntry = { id: string; family: string; category: string; license: string; version: string; weights: number[]; subsets: ["latin", "latin-ext"] };
const API = "https://api.fontsource.org/v1/fonts";
const LICENSES = new Set(["OFL-1.1", "OFL-1.0", "Apache-2.0", "UFL-1.0"]);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function generateCatalogue(fetcher: typeof fetch = fetch, delay = pause): Promise<CatalogueEntry[]> {
  async function get(url: string): Promise<unknown> {
    for (let attempt = 0; attempt < 3; attempt++) {
      await delay(150);
      try {
        const response = await fetcher(url, { headers: { "User-Agent": "AVF-Font-Catalogue/1.0" }, signal: AbortSignal.timeout(15_000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.json();
      } catch (error) {
        if (attempt === 2) throw error;
        await delay(500 * (attempt + 1));
      }
    }
    throw new Error("Unreachable");
  }
  const list = await get(API) as Face[];
  const eligible = list.filter((f) => f.type === "google" && LICENSES.has(f.license) && /^[a-z0-9-]+$/.test(f.id) && f.styles.includes("normal") && ["latin", "latin-ext"].every((s) => f.subsets.includes(s)));
  const result: CatalogueEntry[] = [];
  let cursor = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (;;) {
      const item = eligible[cursor++];
      if (!item) return;
      const detail = await get(`${API}/${item.id}`) as Detail;
      if (detail.id !== item.id || !/^\d+\.\d+\.\d+$/.test(detail.npmVersion)) continue;
      const weights = item.weights.filter((weight) => {
        const normal = detail.variants?.[String(weight)]?.normal;
        return Number.isInteger(weight) && weight >= 100 && weight <= 900 && normal?.latin && normal?.["latin-ext"];
      }).sort((a, b) => a - b);
      if (weights.length) result.push({ id: item.id, family: item.family, category: item.category, license: item.license, version: detail.npmVersion, weights, subsets: ["latin", "latin-ext"] });
    }
  }));
  return result.sort((a, b) => a.id.localeCompare(b.id, "en"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const catalogue = await generateCatalogue();
  if (!catalogue.length) throw new Error("Empty font catalogue");
  await writeFile(new URL("../packages/core/src/font-catalogue.json", import.meta.url), `${JSON.stringify(catalogue)}\n`);
  console.log(`Saved ${catalogue.length} font families.`);
}
