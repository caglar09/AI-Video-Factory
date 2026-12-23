import { notFound, redirect } from "next/navigation";
import { getI18n } from "../../../lib/locale";
import { loadResult } from "../../../lib/result-data";
import { ResultView } from "./result-view";

export const dynamic = "force-dynamic";

/**
 * Sonuç ekranı (03, §6.17): her çıktının tek sayfası. Video çıktısı videonun sayfasına gider. `?ask=video` "Videoda
 * kullan"dan gelir; odak soruya taşınır.
 */
export default async function LibraryItemPage({ params, searchParams }: { params: Promise<{ itemId: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ itemId }, { t, locale }, query] = await Promise.all([params, getI18n(), searchParams ?? Promise.resolve({} as Record<string, string | string[] | undefined>)]);
  const result = await loadResult(itemId, t("result.untitled"), locale);
  if (!result) notFound();
  if ("redirect" in result) redirect(result.redirect);
  return <ResultView data={result.data} now={Date.now()} ask={query.ask === "video"} />;
}
