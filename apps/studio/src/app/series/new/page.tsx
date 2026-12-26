import { loadCastCharacters, loadVoiceServices } from "../../../lib/series-screen";
import { SeriesForm } from "../series-form";

export const dynamic = "force-dynamic";

/** Yeni seri. `?name=` yalnız adı olan eski seriden gelir. */
export default async function NewSeriesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { name } = await searchParams;
  return <SeriesForm characters={await loadCastCharacters()} services={loadVoiceServices()} {...(typeof name === "string" && name ? { name } : {})} />;
}
