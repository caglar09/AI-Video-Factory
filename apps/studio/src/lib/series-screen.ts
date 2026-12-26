import "server-only";
import { stylePackOf } from "@ys/core/styles";
import type { SeriesRecord } from "@ys/core/series";
import { episodesOfSeries, listLibraryCharacters, listSeries, nameOnlySeries, summarizeSeries, voiceServices } from "@ys/pipeline/light";
import type { CastCharacter, SeriesEpisodeRow } from "../app/series/types";
import type { Locale } from "./i18n";
import { scanJobsCached } from "./jobs-hub";
import { catalog, repo, store } from "./server";

/* Seri ekranlarının ve video aracının diyalog kaynağının sunucu verisi. */

/** Stili hâlâ kurulabilen kütüphane çizimleri (paketi kalkmış çizim oynatılamaz). */
export async function loadCastCharacters(): Promise<CastCharacter[]> {
  const library = await listLibraryCharacters(store()).catch(() => []);
  return library
    .flatMap(({ id, name, key, pack, lineStyle, figurePreview, voices }) =>
      pack && stylePackOf(pack) ? [{ id, name, image: `/api/assets/${figurePreview ?? key}`, pack, lineStyle, voices: voices ?? {} }] : [])
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

export const loadVoiceServices = () => voiceServices(catalog().providers);

/** Kayıtlı seriler, bölüm sayıları ve yalnız adı olan eski seriler. */
export async function loadSeriesList() {
  const [records, summaries] = await Promise.all([listSeries(store()), repo().summaries()]);
  const episodes = summaries.episodes.filter((episode) => episode.input.topic !== "render demo");
  return {
    series: records.map((record) => ({ record, episodes: episodesOfSeries(record, episodes).length })),
    nameOnly: nameOnlySeries(records, summarizeSeries(episodes)).map(({ name, episodes: count }) => ({ name, episodes: count })),
  };
}

/** Serinin bölümleri, en yenisi önce; durum İşler ekranıyla aynı taramadan gelir. */
export async function loadSeriesEpisodes(record: SeriesRecord, locale: Locale): Promise<SeriesEpisodeRow[]> {
  const [summaries, scan] = await Promise.all([repo().summaries(), scanJobsCached(locale)]);
  // Projedeki video işinin kartı iş kimliğiyle gelir; bölüme `episodeId` bağlar.
  const states = new Map(scan.items.map((item) => [item.episodeId ?? item.id, item.cardState]));
  return episodesOfSeries(record, summaries.episodes)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((episode, i): SeriesEpisodeRow => ({
      id: episode.id,
      number: i + 1,
      title: episode.title ?? episode.input.topic,
      status: states.get(episode.id) ?? "stopped",
      ...(episode.input.seriesSetup?.id === record.id ? { version: episode.input.seriesSetup.version } : {}),
    }))
    .reverse();
}
