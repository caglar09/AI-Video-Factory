import type { WorkKindId } from "@ys/core";
import { listGallery, ProjectRepo } from "@ys/pipeline/light";
import { getI18n } from "../../lib/locale";
import { store } from "../../lib/server";
import { LibraryGrid, type LibraryFilters } from "../../ui/library-grid";

export const dynamic = "force-dynamic";
const KINDS = ["photo", "character", "game-asset", "model3d", "video"] as const;

export default async function LibraryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [query, { t, fmt }] = await Promise.all([searchParams, getI18n()]);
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
  const [allItems, projects] = await Promise.all([
    listGallery(storage, {
      kind: filters.kind as WorkKindId | undefined,
      projectId: filters.projectId,
      characterId: filters.characterId,
      stylePack: filters.stylePack,
      q: filters.q,
      from: filters.from,
      to: filters.to,
    }).catch(() => []),
    new ProjectRepo(storage).list(),
  ]);
  const items = allItems.slice(offset, offset + 24);
  return <div className="mx-auto max-w-6xl space-y-6">
    <header><h1 className="text-2xl font-semibold">{t("gallery.libraryTitle")}</h1><p className="mt-2 text-sm text-muted">{t("gallery.outputCount", { n: allItems.length })}</p></header>
    <LibraryGrid items={items} total={allItems.length} filters={filters} projects={projects} t={t} fmt={fmt} basePath="/library" />
  </div>;
}
