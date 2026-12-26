import { WORK_KINDS } from "@ys/core";
import { VideoWorkInput } from "@ys/core/video-presets";
import { CharacterRepository, ProjectRepo } from "@ys/pipeline/light";
import { getI18n } from "../lib/locale";
import { readReturn } from "../lib/return-to";
import { repo, store } from "../lib/server";
import { loadStudioData } from "../lib/studio-data";
import { loadStudioFeed } from "../lib/studio-feed";
import { StudioView } from "./studio/studio-view";
import { characterValuesOf, gameAssetValuesOf, gameExample, model3dValuesOf, modelExample, photoValuesOf } from "./studio/prefill";
import type { CharacterPrefill, CharacterValues, GameAssetPrefill, GameAssetValues, Model3dPrefill, Model3dValues, PhotoPrefill, PhotoValues, VideoPrefill, VideoValues } from "./studio/types";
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
  const seriesId = one(query.seriesId);
  const series = name ? video.series.find((entry) => sameName(entry.name, name)) : undefined;
  const values: Partial<VideoValues> = {
    ...(episode ? videoValuesOf(episode.input, { again: Boolean(record), style: episode.style?.pack, preset: record?.preset, characters, refOf }) : record ? videoValuesOfWork(record, characters) : {}),
    ...(series ? seriesValues(series, characters) : name ? { series: name } : {}),
    // Bitmiş videodan yeni videoya gelindiğinde (§6.9) konu boştur; taslaktaki eski konu kalmaz.
    ...(episode && !record ? { topic: "" } : {}),
    ...(one(query.example) ? { topic: example } : {}),
    ...(source ? { source } : {}),
  };
  const picks = ids(query.characterId, query.characters, query.pick);
  const refs = ids(query.ref, query.refs, query.referenceItemId, query.galleryItemId).flatMap((id) => refOf(id) ?? []);
  if (!Object.keys(values).length && !picks.length && !refs.length && !seriesId) return undefined;
  return { ...(Object.keys(values).length ? { values } : {}), ...(picks.length ? { picks } : {}), ...(refs.length ? { refs } : {}), ...(seriesId ? { seriesId } : {}) };
}

/**
 * Karakter panelinin dolgusu: örnek fotoğraf ("Bundan karakter kur"), başarısız çizgi çiziminin alanları (`kind=video`),
 * önceki karakter işi (`fromWork`) ve dönüş isteği (§7.8).
 */
async function characterPrefillOf(query: Query, { refOf }: StudioData, work: Work): Promise<CharacterPrefill | undefined> {
  const characterId = typeof work?.input.characterId === "string" ? work.input.characterId : undefined;
  const record = characterId ? await new CharacterRepository(store()).get(characterId).catch(() => null) : null;
  if (work && record) {
    const returnTo = readReturn(query);
    return { values: characterValuesOf(work.input, record, refOf), characterId: record.id, ...(returnTo ? { returnTo } : {}) };
  }
  const refs = ids(query.photo, query.ref).flatMap((id) => refOf(id) ?? []);
  const drawn = one(query.kind) === "video";
  const values: Partial<CharacterValues> = {
    ...(refs.length ? { refs } : {}),
    ...(one(query.name) ? { name: one(query.name)! } : {}),
    ...(one(query.description) ? { description: one(query.description)! } : {}),
    ...(drawn ? { drawn: true, photo: false } : {}),
    ...(one(query.role) ? { role: one(query.role)! } : {}),
    ...(one(query.pack) ? { style: one(query.pack)! } : {}),
    ...(one(query.lineStyle) ? { lineStyle: one(query.lineStyle)! } : {}),
    ...(one(query.reference) ? { reference: one(query.reference)! } : {}),
  };
  const returnTo = readReturn(query);
  if (!Object.keys(values).length && !returnTo) return undefined;
  return { ...(Object.keys(values).length ? { values } : {}), ...(returnTo ? { returnTo } : {}) };
}

function gameAssetPrefillOf(query: Query, work: Work, example: string): GameAssetPrefill | undefined {
  const values: Partial<GameAssetValues> | undefined = work ? gameAssetValuesOf(work.input) : one(query.example) ? gameExample(example) : undefined;
  const picks = ids(query.characterId, query.pick);
  return values || picks.length ? { ...(values ? { values } : {}), ...(picks.length ? { picks } : {}) } : undefined;
}

function model3dPrefillOf(query: Query, { refOf }: StudioData, work: Work, example: string): Model3dPrefill | undefined {
  const values: Partial<Model3dValues> = work ? model3dValuesOf(work.input, refOf) : one(query.example) ? modelExample(example) : {};
  const ref = refOf(one(query.ref) ?? one(query.referenceItemId) ?? "");
  if (ref) values.refs = [ref];
  if (one(query.characterId)) values.characterId = one(query.characterId)!;
  return Object.keys(values).length ? { values } : undefined;
}

/**
 * `/` Stüdyo'dur (01, 02). `?tool=` araç panelini açar (photo, video, character, game-asset, model3d). Bir kerelik
 * sorgular: `example`, `characterId`, `ref`, `fromWork` ya da `again`; `type=` akışın içerik türü süzgecidir; videoda ayrıca `source`, `from`, `series`,
 * `seriesId` (kayıtlı serinin yeni bölümü), `characters`, `refs`; karakterde `photo`, dönüş (`return`, `pick`) ve çizgi çizimi alanları.
 */
export default async function Home({ searchParams }: { searchParams?: Promise<Query> } = {}) {
  const query = (await searchParams) ?? {};
  const tool = one(query.tool);
  const { t, locale } = await getI18n();
  const data = await loadStudioData(locale);
  const wanted = one(query.project);
  // Silinmiş ya da listede olmayan proje (ve sistemin "projesiz" kaydı) panele taşınmaz: Stüdyo projesiz açılır.
  const project = wanted && data.projects.some((p) => p.id === wanted) ? wanted : undefined;
  const type = WORK_KINDS.find((kind) => kind === one(query.type));
  const feed = await loadStudioFeed(locale, { project, type });

  const fromWork = one(query.again) ?? one(query.fromWork);
  const source = wanted && fromWork ? await new ProjectRepo(store()).getWork(wanted, fromWork).catch(() => null) : null;
  if (tool === "video") {
    const videoPrefill = await videoPrefillOf(query, data, source?.kind === "video" ? source : null, t("video-panel.example"));
    return (
      <StudioView
        tool="video"
        project={project}
        type={type}
        projects={data.projects}
        characters={data.characters}
        video={data.video}
        feed={feed}
        now={Date.now()}
        {...(videoPrefill ? { videoPrefill } : {})}
      />
    );
  }
  if (tool === "character" || tool === "game-asset" || tool === "model3d") {
    const characterPrefill = tool === "character" ? await characterPrefillOf(query, data, source?.kind === "character" ? source : null) : undefined;
    const gameAssetPrefill = tool === "game-asset" ? gameAssetPrefillOf(query, source?.kind === "game-asset" ? source : null, t("studio.example.game.items")) : undefined;
    const model3dPrefill = tool === "model3d" ? model3dPrefillOf(query, data, source?.kind === "model3d" ? source : null, t("studio.example.model.prompt")) : undefined;
    return (
      <StudioView
        tool={tool}
        project={project}
        type={type}
        projects={data.projects}
        characters={data.characters}
        video={data.video}
        feed={feed}
        now={Date.now()}
        {...(characterPrefill ? { characterPrefill } : {})}
        {...(gameAssetPrefill ? { gameAssetPrefill } : {})}
        {...(model3dPrefill ? { model3dPrefill } : {})}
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
      type={type}
      projects={data.projects}
      characters={data.characters}
      video={data.video}
      feed={feed}
      now={Date.now()}
      {...(prefill ? { prefill } : {})}
    />
  );
}
