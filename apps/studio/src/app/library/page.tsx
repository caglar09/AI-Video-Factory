import { redirect } from "next/navigation";
import { legacyJobsGroup, libraryQuery } from "../../lib/library-query";
import { loadLibrary } from "../../lib/library-data";
import { getLocale } from "../../lib/locale";
import { jobHref } from "../../lib/routes";
import { LibraryView } from "./library-view";

export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

/**
 * Kütüphane (15): videolar ve karakterler dahil bütün çıktılar tek listede. Eski videolar listesinin kuyruk ve bitmemiş
 * durum süzgeçli adresleri İşler'e gider (F25).
 */
export default async function LibraryPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const group = legacyJobsGroup(params);
  if (group !== undefined) redirect(jobHref(group ? { group } : {}));
  const query = libraryQuery(params);
  delete query.cursor;
  const data = await loadLibrary(await getLocale(), query);
  return <LibraryView data={data} query={query} />;
}
