import { projectHref, resultHref, workDetailHref } from "../../../lib/routes";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GalleryItem, GALLERY_ITEM_ID } from "@ys/core";
import { INBOX_PROJECT_ID, itemHomes, ProjectRepo } from "@ys/pipeline/light";
import { getJson } from "@ys/storage";
import { getI18n } from "../../../lib/locale";
import { store } from "../../../lib/server";
import { WorkShell } from "../../../ui/work-shell";
import { UsagePanel } from "./usage-panel";
import { MediaReuseActions } from "../../../ui/media-reuse-actions";
import { LibraryModel3dPreview } from "./model3d-preview";

export const dynamic = "force-dynamic";

export default async function LibraryItemPage({ params }: { params: Promise<{ itemId: string }> }) {
  const [{ itemId }, { t, fmt }] = await Promise.all([params, getI18n()]);
  if (!GALLERY_ITEM_ID.test(itemId)) notFound();
  const storage = store();
  const value = await getJson<unknown>(storage, `gallery/items/${itemId}.json`);
  const parsed = GalleryItem.safeParse(value);
  const item = parsed.success && parsed.data.id === itemId ? parsed.data : null;
  if (!item) notFound();
  const projects = new ProjectRepo(storage);
  // Kaynak proje silinmiş olabilir: ad, geri bağlantısı ve yeniden kullanım çıktının durduğu projeyi gösterir.
  const home = (await itemHomes(storage, [item])).get(item.id)!;
  const inbox = home === INBOX_PROJECT_ID;
  const project = inbox ? null : await projects.get(home).catch(() => null);
  // İşi silinmiş çıktının "kaynak iş" bağlantısı olmaz (sayfa bulunamaz).
  const sourceWork = await projects.getWork(item.source.projectId, item.source.workId).catch(() => null);
  return <WorkShell>
    <nav className="text-sm text-muted"><Link className="text-accent" href={item.source.kind === "video" ? "/library" : projectHref(home, "library")}>{t("gallery.back")}</Link></nav>
    <header><h1 className="text-2xl font-semibold">{item.title ?? t("gallery.untitled")}</h1><p className="mt-2 text-sm text-muted">{t(`work.kind.${item.source.kind}.title`)} · {fmt.date(item.createdAt)}</p></header>
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
      <section className="space-y-4">
        <div className="overflow-hidden rounded-xl border border-line bg-panel">
          {item.media === "model3d" ? (
            <div className="p-4"><LibraryModel3dPreview url={`/api/assets/${item.key}`} title={item.title ?? t("gallery.untitled")} /></div>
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
          {sourceWork && <Link className="btn-ghost px-4 py-2" href={workDetailHref(item.source.projectId, item.source.workId)}>{t("gallery.sourceWork")}</Link>}
          {item.parentId && <Link className="btn-ghost px-4 py-2" href={resultHref(item.parentId)}>{t("gallery.parentOutput")}</Link>}
        </div>
        <MediaReuseActions item={item} project={home} />
      </section>
      <aside className="min-w-0 space-y-6"><dl className="card min-w-0 space-y-2 p-4 text-sm"><div><dt className="text-muted">{t("gallery.project")}</dt><dd className="break-words [overflow-wrap:anywhere]">{inbox ? t("projects.inbox") : project?.name ?? home}</dd></div><div><dt className="text-muted">{t("gallery.kind")}</dt><dd>{t(`work.kind.${item.source.kind}.title`)}</dd></div><div><dt className="text-muted">{t("gallery.created")}</dt><dd>{fmt.date(item.createdAt)}</dd></div>{item.stylePack && <div><dt className="text-muted">{t("gallery.style")}</dt><dd>{item.stylePack}</dd></div>}</dl><UsagePanel itemId={item.id} /></aside>
    </div>
  </WorkShell>;
}
