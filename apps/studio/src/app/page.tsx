import { WORK_KINDS } from "@ys/core";
import { ProjectRepo } from "@ys/pipeline/light";
import { getI18n } from "../lib/locale";
import { STUDIO_TOOLS } from "../lib/routes";
import { store } from "../lib/server";
import { loadStudioData } from "../lib/studio-data";
import { loadStudioFeed } from "../lib/studio-feed";
import CreateKindPage from "./create/[kind]/page";
import { StudioView } from "./studio/studio-view";
import { photoValuesOf } from "./studio/prefill";
import type { PhotoPrefill, PhotoValues } from "./studio/types";

export const dynamic = "force-dynamic";

type Query = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
const all = (value: string | string[] | undefined): string[] => (Array.isArray(value) ? value : value ? [value] : []).filter(Boolean);
/**
 * `/` Stüdyo'dur (01, 02). `?tool=photo` fotoğraf panelini açar; paneli henüz Stüdyo'da olmayan araçlar (`?tool=video` …)
 * eski formlarını açar (F12, F13 taşır). Bir kerelik sorgular: `example`, `characterId`, `ref`, `fromWork` ya da `again`.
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
      feed={feed}
      now={Date.now()}
      {...(prefill ? { prefill } : {})}
    />
  );
}
