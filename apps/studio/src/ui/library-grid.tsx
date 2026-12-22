import { resultHref } from "../lib/routes";
import Link from "next/link";
import type { GalleryItem, WorkKindId } from "@ys/core";
import { getI18n } from "../lib/locale";
import { OutputCard, EmptyState } from "./work-shell";
import { StatusChip } from "./status-chip";
import { MediaReuseActions } from "./media-reuse-actions";

type StudioI18n = Awaited<ReturnType<typeof getI18n>>;

export interface LibraryFilters {
  kind?: string;
  projectId?: string;
  characterId?: string;
  stylePack?: string;
  status?: string;
  from?: string;
  to?: string;
  q?: string;
  offset?: number;
}

export function LibraryGrid({ items, total, filters, projects, characterOptions, styleOptions, t, fmt, basePath, projectLocked = false, homes, fixedQuery = {} }: {
  items: GalleryItem[];
  total: number;
  filters: LibraryFilters;
  projects: { id: string; name: string }[];
  characterOptions: string[];
  styleOptions: string[];
  t: StudioI18n["t"];
  fmt: StudioI18n["fmt"];
  basePath: string;
  projectLocked?: boolean;
  fixedQuery?: Record<string, string>;
  /** Proje süzgeci yokken her çıktının yeni üretim projesi (`itemHomes`). */
  homes?: ReadonlyMap<string, string>;
}) {
  const params = new URLSearchParams(fixedQuery);
  for (const [key, value] of Object.entries(filters)) if (value && key !== "offset") params.set(key, String(value));
  const offset = filters.offset ?? 0;
  const next = offset + 24;
  const previous = Math.max(0, offset - 24);
  return <>
    <form action={basePath} method="get" className="grid gap-3 sm:flex sm:flex-wrap sm:items-end">
      {Object.entries(fixedQuery).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {projectLocked && filters.projectId && <input type="hidden" name="projectId" value={filters.projectId} />}
      <div><label className="label" htmlFor="libraryKind">{t("gallery.kind")}</label><select id="libraryKind" name="kind" defaultValue={filters.kind ?? "all"} className="field"><option value="all">{t("gallery.kind.all")}</option>{(["photo", "character", "game-asset", "model3d", "video"] as WorkKindId[]).map((kind) => <option key={kind} value={kind}>{t(`work.kind.${kind}.title`)}</option>)}</select></div>
      {!projectLocked && <div><label className="label" htmlFor="libraryProject">{t("gallery.project")}</label><select id="libraryProject" name="projectId" defaultValue={filters.projectId ?? ""} className="field"><option value="">{t("gallery.project.all")}</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></div>}
      <div><label className="label" htmlFor="libraryStatus">{t("gallery.status")}</label><select id="libraryStatus" name="status" defaultValue={filters.status ?? "all"} className="field"><option value="all">{t("gallery.status.all")}</option><option value="completed">{t("gallery.status.completed")}</option></select></div>
      <div><label className="label" htmlFor="libraryCharacter">{t("gallery.character")}</label><select id="libraryCharacter" name="characterId" defaultValue={filters.characterId ?? ""} className="field"><option value="">{t("gallery.character.all")}</option>{[...new Set([...characterOptions, ...(filters.characterId ? [filters.characterId] : [])])].map((id) => <option key={id} value={id}>{id}</option>)}</select></div>
      <div><label className="label" htmlFor="libraryStyle">{t("gallery.style")}</label><select id="libraryStyle" name="stylePack" defaultValue={filters.stylePack ?? ""} className="field"><option value="">{t("gallery.style.all")}</option>{[...new Set([...styleOptions, ...(filters.stylePack ? [filters.stylePack] : [])])].map((style) => <option key={style} value={style}>{style}</option>)}</select></div>
      <div><label className="label" htmlFor="libraryFrom">{t("gallery.from")}</label><input id="libraryFrom" className="field" type="date" name="from" defaultValue={filters.from} /></div>
      <div><label className="label" htmlFor="libraryTo">{t("gallery.to")}</label><input id="libraryTo" className="field" type="date" name="to" defaultValue={filters.to} /></div>
      <div><label className="label" htmlFor="librarySearch">{t("gallery.search")}</label><input id="librarySearch" className="field" type="search" name="q" defaultValue={filters.q} /></div>
      <button type="submit" className="btn-secondary px-4 py-2">{t("gallery.filter")}</button>
    </form>
    {items.length ? <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map((item) => <OutputCard key={item.id} className="min-w-0 overflow-hidden p-0"><Link href={resultHref(item.id)} className="block min-w-0 hover:text-accent">{item.media === "model3d" ? <span className="flex aspect-square w-full items-center justify-center bg-surface text-sm text-accent">{t("gallery.kind.model3d")}</span> : item.media === "video" ? <video className="aspect-square w-full object-cover" src={`/api/assets/${item.key}`} preload="metadata" /> : item.media === "audio" ? <span className="flex aspect-square w-full items-center justify-center bg-surface text-sm text-accent">{t("gallery.audio")}</span> : item.source.kind === "game-asset" ? <span className="flex aspect-square w-full items-center justify-center bg-surface p-2"><img src={`/api/assets/${item.key}`} alt={item.title ?? t("gallery.imageAlt")} className="h-full w-full object-contain" loading="lazy" /></span> : <img src={`/api/assets/${item.key}`} alt={item.title ?? t("gallery.imageAlt")} className="aspect-square w-full object-cover" loading="lazy" />}<div className="min-w-0 space-y-2 p-4"><h2 className="truncate font-medium" title={item.title ?? t("gallery.untitled")}>{item.title ?? t("gallery.untitled")}</h2><p className="line-clamp-2 break-words text-sm text-muted [overflow-wrap:anywhere]">{item.prompt}</p><div className="flex min-w-0 items-center justify-between gap-2 text-xs text-muted"><span className="min-w-0 truncate">{t(`work.kind.${item.source.kind}.title`)} · {fmt.date(item.createdAt)}</span><span className="shrink-0"><StatusChip status="done" /></span></div></div></Link><div className="px-4 pb-4"><MediaReuseActions item={item} project={filters.projectId ?? homes!.get(item.id)!} /></div></OutputCard>)}</div> : <EmptyState>{t("gallery.empty")}</EmptyState>}
    <nav aria-label={t("gallery.pagination")} className="flex justify-between">
      {offset > 0 && <Link className="btn-ghost px-3 py-2" href={`${basePath}?${new URLSearchParams({ ...Object.fromEntries(params), offset: String(previous) })}`}>{t("gallery.previous")}</Link>}
      {offset + items.length < total && <Link className="btn-ghost px-3 py-2" href={`${basePath}?${new URLSearchParams({ ...Object.fromEntries(params), offset: String(next) })}`}>{t("gallery.next")}</Link>}
    </nav>
  </>;
}
