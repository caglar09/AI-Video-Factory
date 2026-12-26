import { isLocalizedError } from "@ys/core/messages";
import { listSeries, loadSeries } from "@ys/pipeline/light";
import { notFound } from "next/navigation";
import { getI18n } from "../../../lib/locale";
import { loadCastCharacters, loadSeriesEpisodes, loadVoiceServices } from "../../../lib/series-screen";
import { store } from "../../../lib/server";
import { SeriesView } from "./series-view";

export const dynamic = "force-dynamic";

export default async function SeriesDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await loadSeries(store(), id).catch((error: unknown) => {
    if (isLocalizedError(error) && error.text.key === "err.series.missing") notFound();
    throw error;
  });
  const { locale } = await getI18n();
  const [episodes, characters, all] = await Promise.all([loadSeriesEpisodes(record, locale), loadCastCharacters(), listSeries(store())]);
  return (
    <SeriesView
      record={record}
      episodes={episodes}
      characters={characters}
      services={loadVoiceServices()}
      others={all.filter((one) => one.id !== record.id).map(({ id: other, name }) => ({ id: other, name }))}
    />
  );
}
