import { WORK_KINDS } from "@ys/core";
import { VideoWorkInput } from "@ys/core/video-presets";
import { ProjectRepo } from "@ys/pipeline/light";
import { getI18n } from "../lib/locale";
import { STUDIO_TOOLS } from "../lib/routes";
import { repo, store } from "../lib/server";
import { loadStudioData } from "../lib/studio-data";
import { loadStudioFeed } from "../lib/studio-feed";
import CreateKindPage from "./create/[kind]/page";
import { StudioView } from "./studio/studio-view";
import { photoValuesOf } from "./studio/prefill";
import type { PhotoPrefill, PhotoValues, VideoPrefill, VideoValues } from "./studio/types";
import { sameName, seriesValues, VIDEO_SOURCES, videoValuesOf, videoValuesOfWork } from "./studio/video-values";

export const dynamic = "force-dynamic";

type Query = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
const all = (value: string | string[] | undefined): string[] => (Array.isArray(value) ? value : value ? [value] : []).filter(Boolean);
/** Virgülle ya da tekrarlanarak gelen kimlikler (`refs=a,b`, `ref=a`). */
const ids = (...values: (string | string[] | undefined)[]): string[] => [...new Set(values.flatMap(all).flatMap((value) => value.split(",")).map((id) => id.trim()).filter(Boolean))];

type StudioData = Awaited<ReturnType<typeof loadStudioData>>;
type Work = Awaited<ReturnType<ProjectRepo["getWork"]>>;

/**
 * Video panelinin dolgusu. Öncelik (§7.14): adresle gelen karakter ve resim, sonra `series`, sonra önceki video. `from`
 * bir videodur ("Aynı karakterle yeni video": konu ve not gelmez), `again` ya da `fromWork` bir iştir ("Buna benzer
 * üret": hepsi gelir). `source` (eskiden `kind`) başlangıcı seçer.
 */
async function videoPrefillOf(query: Query, { characters, refOf, video }: StudioData, work: Work, example: string): Promise<VideoPrefill | undefined> {
  const source = VIDEO_SOURCES.find((id) => id === (one(query.source) ?? one(query.kind)));
  const record = work ? VideoWorkInput.safeParse(work.input).data : undefined;
  const from = one(query.from);
  const videoId = record?.episodeId ?? from;
  const episode = videoId ? await repo().load(videoId).catch(() => null) : null;
  const name = one(query.series);
  const series = name ? video.series.find((entry) => sameName(entry.name, name)) : undefined;
  const values: Partial<VideoValues> = {
    ...(episode ? videoValuesOf(episode.input, { again: Boolean(record), style: episode.style?.pack, preset: record?.preset, characters, refOf }) : record ? videoValuesOfWork(record, characters) : {}),
    ...(series ? seriesValues(series, characters) : name ? { series: name } : {}),
    ...(one(query.example) ? { topic: example } : {}),
    ...(source ? { source } : {}),
  };
  const picks = ids(query.characterId, query.characters, query.pick);
  const refs = ids(query.ref, query.refs, query.referenceItemId, query.galleryItemId).flatMap((id) => refOf(id) ?? []);
  if (!Object.keys(values).length && !picks.length && !refs.length) return undefined;
  return { ...(Object.keys(values).length ? { values } : {}), ...(picks.length ? { picks } : {}), ...(refs.length ? { refs } : {}) };
}

/**
 * `/` Stüdyo'dur (01, 02). `?tool=photo` fotoğraf, `?tool=video` video panelini açar; paneli henüz Stüdyo'da olmayan
 * araçlar eski formlarını açar (F13 taşır). Bir kerelik sorgular: `example`, `characterId`, `ref`, `fromWork` ya da
 * `again`; videoda ayrıca `source`, `from`, `series`, `characters`, `refs`.
 */
export default async function Home({ searchParams }: { searchParams?: Promise<Query> } = {}) {
  const query = (await searchParams) ?? {};
  const tool = one(query.tool);
  if (tool && !STUDIO_TOOLS.includes(tool) && WORK_KINDS.some((kind) => kind === tool)) {
    return (
      <div className="mx-auto max-w-screen-2xl px-4 py-8 pb-24 xl:pb-8">
        {await CreateKindPage({
          params: Promise.resolve({ kind: tool }),
          searchParams: Promise.resolve({ ...(query as Record<string, string | undefined>), kind: one(query.source) ?? one(query.kind) }),
        })}
      </div>
    );
  }
  const { t, locale } = await getI18n();
  const data = await loadStudioData(locale);
  const wanted = one(query.project);
  // Silinmiş ya da listede olmayan proje (ve sistemin "projesiz" kaydı) panele taşınmaz: Stüdyo projesiz açılır.
  const project = wanted && data.projects.some((p) => p.id === wanted) ? wanted : undefined;
  const feed = await loadStudioFeed(locale, { project });

  const fromWork = one(query.again) ?? one(query.fromWork);
  const source = wanted && fromWork ? await new ProjectRepo(store()).getWork(wanted, fromWork).catch(() => null) : null;
  if (tool === "video") {
    const videoPrefill = await videoPrefillOf(query, data, source?.kind === "video" ? source : null, t("video-panel.example"));
    return (
      <StudioView
        tool="video"
        project={project}
        projects={data.projects}
        characters={data.characters}
        samples={data.samples}
        video={data.video}
        feed={feed}
        now={Date.now()}
        {...(videoPrefill ? { videoPrefill } : {})}
      />
    );
  }
  const values: Partial<PhotoValues> = source?.kind === "photo" ? photoValuesOf(source.input, data.refOf) : {};
  if (one(query.example)) values.prompts = [t("studio.example.photo.prompt")];
  const ref = data.refOf(one(query.ref) ?? one(query.referenceItemId) ?? "");
  if (ref) values.refs = [...(values.refs ?? []).filter((item) => item.id !== ref.id), ref];
  const picks = [...all(query.characterId), ...all(query.pick)];
  const prefill: PhotoPrefill | undefined = Object.keys(values).length || picks.length ? { ...(Object.keys(values).length ? { values } : {}), ...(picks.length ? { picks } : {}) } : undefined;

  return (
    <StudioView
      tool={tool === "photo" || prefill ? "photo" : undefined}
      project={project}
      projects={data.projects}
      characters={data.characters}
      samples={data.samples}
      video={data.video}
      feed={feed}
      now={Date.now()}
      {...(prefill ? { prefill } : {})}
    />
  );
}
