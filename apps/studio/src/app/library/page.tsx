import type { WorkKindId } from "@ys/core";
import { isListedProject, itemHomes, queryGallery, ProjectRepo } from "@ys/pipeline/light";
import { getI18n } from "../../lib/locale";
import { store } from "../../lib/server";
import { LibraryGrid, type LibraryFilters } from "../../ui/library-grid";

import { VideosScreen } from "../videos/videos-screen";

export const dynamic = "force-dynamic";
const KINDS = ["photo", "character", "game-asset", "model3d", "video"] as const;

export default async function LibraryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [query, { t, fmt }] = await Promise.all([searchParams, getI18n()]);
  if (query.kind === "video" && query.view === "productions") {
    return VideosScreen({ searchParams: Promise.resolve({ ...query, q: query.find ?? query.q, style: query.style ?? query.stylePack }), inLibrary: true });
  }
  const offset = Math.max(0, Number.parseInt(query.offset ?? "0", 10) || 0);
  const filters: LibraryFilters = {
    kind: KINDS.includes(query.kind as (typeof KINDS)[number]) ? query.kind : undefined,
    projectId: query.projectId || undefined,
    characterId: query.characterId || undefined,
    stylePack: query.stylePack || undefined,
    status: query.status === "completed" ? "completed" : undefined,
    from: query.from,
    to: query.to,
    q: query.q?.trim().slice(0, 200) || undefined,
    offset,
  };
  const storage = store();
  const [page, projects] = await Promise.all([
    queryGallery(storage, {
      kind: filters.kind as WorkKindId | undefined,
      projectId: filters.projectId,
      characterId: filters.characterId,
      stylePack: filters.stylePack,
      status: filters.status as "completed" | undefined,
      q: filters.q,
      from: filters.from,
      to: filters.to,
      offset,
      limit: 24,
    }).catch(() => ({ items: [], total: 0, offset, limit: 24, characterIds: [], styles: [] })),
    new ProjectRepo(storage).list(),
  ]);
  const homes = await itemHomes(storage, page.items);
  return <div className="mx-auto max-w-6xl space-y-6">
    <header><h1 className="text-2xl font-semibold">{t("gallery.libraryTitle")}</h1><p className="mt-2 text-sm text-muted">{t("gallery.outputCount", { n: page.total })}</p></header>
    <LibraryGrid items={page.items} total={page.total} filters={filters} projects={projects.filter(isListedProject)} characterOptions={page.characterIds} styleOptions={page.styles} t={t} fmt={fmt} basePath="/library" homes={homes} />
  </div>;
}
