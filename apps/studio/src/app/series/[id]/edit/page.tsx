import { isLocalizedError } from "@ys/core/messages";
import { loadSeries } from "@ys/pipeline/light";
import { notFound } from "next/navigation";
import { loadCastCharacters, loadVoiceServices } from "../../../../lib/series-screen";
import { store } from "../../../../lib/server";
import { SeriesForm } from "../../series-form";

export const dynamic = "force-dynamic";

export default async function EditSeriesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await loadSeries(store(), id).catch((error: unknown) => {
    if (isLocalizedError(error) && error.text.key === "err.series.missing") notFound();
    throw error;
  });
  return <SeriesForm record={record} characters={await loadCastCharacters()} services={loadVoiceServices()} />;
}
