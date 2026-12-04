import Link from "next/link";
import { listGallery } from "@ys/pipeline/light";
import { MediaReuseActions } from "./media-reuse-actions";
import { getI18n } from "../../lib/locale";
import { store } from "../../lib/server";

const KINDS = ["all", "photo", "character", "game-asset", "model3d"] as const;
type GalleryKind = (typeof KINDS)[number];
const ALL_KINDS = ["photo", "character", "game-asset", "model3d"] as const;

export default async function GalleryPage({ searchParams }: { searchParams: Promise<{ projectId?: string; kind?: string }> }) {
  const [{ t }, query] = await Promise.all([getI18n(), searchParams]);
  const kind: GalleryKind = KINDS.find((value) => value === query.kind) ?? "all";
  const kinds = kind === "all" ? ALL_KINDS : [kind];
  const items = await Promise.all(kinds.map((itemKind) => listGallery(store(), { kind: itemKind, projectId: query.projectId })))
    .then((groups) => groups.flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt))).catch(() => []);
  return <div className="mx-auto max-w-6xl space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-3"><div><Link href="/tools/photo" className="text-sm text-accent">← {t("photo.title")}</Link><h1 className="mt-2 text-2xl font-semibold">{t("gallery.title")}</h1><p className="mt-2 text-sm text-muted">{t("gallery.count", { n: items.length })}</p></div><Link href="/tools/photo" className="btn-primary px-4 py-2">{t("photo.generate")}</Link></header>
    <form action="/gallery" method="get" className="flex flex-wrap items-end gap-3">
      {query.projectId && <input type="hidden" name="projectId" value={query.projectId} />}
      <div><label className="label" htmlFor="galleryKind">{t("gallery.kind")}</label><select id="galleryKind" name="kind" defaultValue={kind} className="field"><option value="all">{t("gallery.kind.all")}</option><option value="photo">{t("gallery.kind.photo")}</option><option value="character">{t("gallery.kind.character")}</option><option value="game-asset">{t("gallery.kind.gameAsset")}</option><option value="model3d">{t("gallery.kind.model3d")}</option></select></div>
      <button type="submit" className="btn-secondary px-4 py-2">{t("gallery.filter")}</button>
    </form>
    {items.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map((item) => <article key={item.id} className="overflow-hidden rounded-xl border border-line bg-panel">{item.media === "model3d" ? <Link href={`/tools/model3d/${item.source.projectId}/${item.source.workId}`} className="flex aspect-square w-full flex-col items-center justify-center gap-2 bg-surface px-4 text-center text-sm font-medium text-accent hover:bg-surface/80"><span>3D · GLB</span><span className="text-xs text-muted">{t("gallery.kind.model3d")}</span></Link> : <img src={`/api/assets/${item.key}`} alt={item.title ?? t("gallery.imageAlt")} className="aspect-square w-full object-cover" loading="lazy" />}<div className="space-y-2 p-4"><h2 className="font-medium">{item.title ?? t("gallery.untitled")}</h2><p className="line-clamp-3 text-sm text-muted">{item.prompt}</p><div className="flex flex-wrap gap-2 text-xs text-muted"><span>{item.tags.find((x) => x.startsWith("size:"))?.slice(5)}</span><span>{item.providerId}</span></div><MediaReuseActions item={item} /></div></article>)}</div> : <div className="card py-14 text-center"><h2 className="font-semibold">{t("gallery.empty")}</h2><p className="mt-2 text-sm text-muted">{t("gallery.emptyHint")}</p></div>}
  </div>;
}
