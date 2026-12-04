import Link from "next/link";
import { notFound } from "next/navigation";
import { GalleryItem, GALLERY_ITEM_ID } from "@ys/core";
import { getJson } from "@ys/storage";
import { getI18n } from "../../../lib/locale";
import { store } from "../../../lib/server";
import { WorkShell } from "../../../ui/work-shell";
import { UsagePanel } from "./usage-panel";
import { MediaReuseActions } from "../../../ui/media-reuse-actions";

export const dynamic = "force-dynamic";

export default async function LibraryItemPage({ params }: { params: Promise<{ itemId: string }> }) {
  const [{ itemId }, { t, fmt }] = await Promise.all([params, getI18n()]);
  if (!GALLERY_ITEM_ID.test(itemId)) notFound();
  const value = await getJson<unknown>(store(), `gallery/items/${itemId}.json`);
  const parsed = GalleryItem.safeParse(value);
  const item = parsed.success && parsed.data.id === itemId ? parsed.data : null;
  if (!item) notFound();
  return <WorkShell>
    <nav className="text-sm text-muted"><Link className="text-accent" href={item.source.kind === "video" ? "/library" : `/projects/${item.source.projectId}/library`}>{t("gallery.back")}</Link></nav>
    <header><h1 className="text-2xl font-semibold">{item.title ?? t("gallery.untitled")}</h1><p className="mt-2 text-sm text-muted">{t(`work.kind.${item.source.kind}.title`)} · {fmt.date(item.createdAt)}</p></header>
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
      <section className="space-y-4">
        <div className="overflow-hidden rounded-xl border border-line bg-panel">
          {item.media === "model3d" ? (
            <a className="flex aspect-video items-center justify-center text-accent" href={`/api/assets/${item.key}`} download>{t("gallery.downloadModel")}</a>
          ) : item.media === "video" ? (
            <video className="max-h-[70vh] w-full" src={`/api/assets/${item.key}`} controls preload="metadata" aria-label={item.title ?? t("gallery.videoPreview")} />
          ) : item.media === "audio" ? (
            <audio className="w-full p-4" src={`/api/assets/${item.key}`} controls aria-label={item.title ?? t("gallery.audioPreview")} />
          ) : (
            <img className="max-h-[70vh] w-full object-contain" src={`/api/assets/${item.key}`} alt={item.title ?? t("gallery.imageAlt")} />
          )}
        </div>
        {item.prompt && <p className="whitespace-pre-wrap text-sm text-muted">{item.prompt}</p>}
        <div className="flex flex-wrap gap-3 text-sm">
          <a className="btn-secondary px-4 py-2" href={`/api/assets/${item.key}`} download>{t("gallery.download")}</a>
          <Link className="btn-ghost px-4 py-2" href={`/projects/${item.source.projectId}/works/${item.source.workId}`}>{t("gallery.sourceWork")}</Link>
          {item.parentId && <Link className="btn-ghost px-4 py-2" href={`/library/${encodeURIComponent(item.parentId)}`}>{t("gallery.parentOutput")}</Link>}
        </div>
        <MediaReuseActions item={item} />
      </section>
      <aside className="space-y-6"><dl className="card space-y-2 p-4 text-sm"><div><dt className="text-muted">{t("gallery.project")}</dt><dd>{item.source.projectId}</dd></div><div><dt className="text-muted">{t("gallery.kind")}</dt><dd>{t(`work.kind.${item.source.kind}.title`)}</dd></div><div><dt className="text-muted">{t("gallery.created")}</dt><dd>{fmt.date(item.createdAt)}</dd></div>{item.stylePack && <div><dt className="text-muted">{t("gallery.style")}</dt><dd>{item.stylePack}</dd></div>}</dl><UsagePanel itemId={item.id} /></aside>
    </div>
  </WorkShell>;
}
