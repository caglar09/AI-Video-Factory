import { libraryQuery, wantsLegacyVideoList } from "../../lib/library-query";
import { loadLibrary } from "../../lib/library-data";
import { getLocale } from "../../lib/locale";
import { VideosScreen } from "../videos/videos-screen";
import { LibraryView } from "./library-view";

export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

/**
 * Kütüphane (15): videolar ve karakterler dahil bütün çıktılar tek listede. Eski videolar listesinin kuyruk ve durum
 * süzgeçleri bitmemiş videoları gösterir; onlar İşler'e taşınana kadar (F25) eski liste ekranı açılır.
 */
export default async function LibraryPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  if (wantsLegacyVideoList(params)) {
    const legacy = Object.fromEntries(Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    return VideosScreen({ searchParams: Promise.resolve({ ...legacy, q: legacy.find ?? legacy.q, style: legacy.style ?? legacy.stylePack }), inLibrary: true });
  }
  const query = libraryQuery(params);
  delete query.cursor;
  const data = await loadLibrary(await getLocale(), query);
  return <LibraryView data={data} query={query} />;
}
