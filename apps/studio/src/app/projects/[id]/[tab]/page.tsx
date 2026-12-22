import { projectHref, toolHref, workDetailHref } from "../../../../lib/routes";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { WorkKindId } from "@ys/core";
import { INBOX_PROJECT_ID, queryGallery, ProjectRepo } from "@ys/pipeline/light";
import type { MessageKey } from "../../../../lib/i18n";
import { getI18n } from "../../../../lib/locale";
import { loadProjectDetail } from "../../../../lib/projects";
import { store } from "../../../../lib/server";
import { workErrorSummaryText } from "../../../../lib/work-failure";
import { PhotoRetryButton } from "../photo-retry-button";
import { EmptyState, OutputCard, WorkShell } from "../../../../ui/work-shell";
import { DeleteWorkButton } from "../../../../ui/delete-work-button";
import { StatusChip } from "../../../../ui/status-chip";
import { LibraryGrid, type LibraryFilters } from "../../../../ui/library-grid";

export const dynamic = "force-dynamic";

const TABS: Record<string, { kind?: WorkKindId; create: string }> = {
  videos: { kind: "video", create: "video" },
  photos: { kind: "photo", create: "photo" },
  characters: { kind: "character", create: "character" },
  "game-assets": { kind: "game-asset", create: "game-asset" },
  models: { kind: "model3d", create: "model3d" },
  library: { create: "photo" },
};

export default async function ProjectTabPage({ params, searchParams }: { params: Promise<{ id: string; tab: string }>; searchParams?: Promise<Record<string, string | undefined>> }) {
  const { id, tab } = await params;
  const config = TABS[tab];
  if (!config) notFound();
  if (tab === "library") {
    const [record, { t, fmt }] = await Promise.all([new ProjectRepo(store()).get(id).catch(() => null), getI18n()]);
    const query = searchParams ? await searchParams : {};
    const inbox = id === INBOX_PROJECT_ID;
    // Sistem projesinin kaydı ilk projesiz işte açılır; sayfası ondan önce de vardır.
    if (!inbox && (!record || record.deletedAt)) notFound();
    const project = inbox ? { id, name: t("projects.inbox"), createdAt: record?.createdAt ?? new Date(0).toISOString() } : record!;
    const offset = Math.max(0, Number.parseInt(query.offset ?? "0", 10) || 0);
    const filters: LibraryFilters = { projectId: id, kind: ["photo", "character", "game-asset", "model3d", "video"].includes(query.kind ?? "") ? query.kind : undefined, characterId: query.characterId, stylePack: query.stylePack, status: query.status === "completed" ? "completed" : undefined, from: query.from, to: query.to, q: query.q?.trim().slice(0, 200) || undefined, offset };
    const page = await queryGallery(store(), { projectId: id, kind: filters.kind as WorkKindId | undefined, characterId: filters.characterId, stylePack: filters.stylePack, status: filters.status as "completed" | undefined, from: filters.from, to: filters.to, q: filters.q, offset, limit: 24 }).catch(() => ({ items: [], total: 0, offset, limit: 24, characterIds: [], styles: [] }));
    return <WorkShell>
      <nav aria-label={t("projects.tabs.label")} className="text-sm text-muted"><Link href="/projects" className="text-accent">{t("projects.title")}</Link> › <Link href={`/projects/${id}`} className="text-accent">{project.name}</Link> › <span aria-current="page">{t("projects.tabs.library")}</span></nav>
      <header className="flex items-end justify-between gap-3"><div><h1 className="text-2xl font-semibold">{t("projects.tabs.library")}</h1><p className="mt-1 text-sm text-muted">{t("gallery.outputCount", { n: page.total })}</p></div><Link className="btn-primary px-4 py-2 text-sm" href={inbox ? toolHref("photo") : toolHref("photo", { project: id })}>{t("projects.tabs.new", { kind: t("work.kind.photo.title") })}</Link></header>
      <nav aria-label={t("projects.tabs.label")} className="flex flex-wrap gap-2 border-b border-line pb-3">{Object.keys(TABS).map((key) => <Link key={key} href={projectHref(id, key)} className={`btn-ghost px-3 py-1.5 text-xs ${key === tab ? "border-accent text-accent" : ""}`}>{t(key === "game-assets" ? "projects.tabs.gameAssets" : key === "models" ? "projects.tabs.models" : key === "library" ? "projects.tabs.library" : `projects.tabs.${key}` as MessageKey)}</Link>)}</nav>
      <LibraryGrid items={page.items} total={page.total} filters={filters} projects={[project]} characterOptions={page.characterIds} styleOptions={page.styles} t={t} fmt={fmt} basePath={projectHref(id)} fixedQuery={{ view: "library" }} projectLocked />
    </WorkShell>;
  }
  const kind = config.kind as WorkKindId;
  const [detail, { t, locale }] = await Promise.all([loadProjectDetail(id).catch(() => null), getI18n()]);
  if (!detail) notFound();
  const project = id === INBOX_PROJECT_ID ? { ...detail.summary.project, name: t("projects.inbox") } : detail.summary.project;
  const works = detail.works.filter(({ work }) => work.kind === kind);
  const outputs = detail.gallery.filter((item) => item.source.kind === kind).slice(0, 12);
  const title = t(tab === "game-assets" ? "projects.tabs.gameAssets" : tab === "models" ? "projects.tabs.models" : `projects.tabs.${tab}` as MessageKey);
  const count = t("projects.detail.worksCount", { n: works.length });
  const createHref = toolHref(config.create, { project: id === INBOX_PROJECT_ID ? undefined : project.id });

  return <WorkShell>
    <nav aria-label={t("projects.tabs.label")} className="text-sm text-muted"><Link href="/projects" className="text-accent">{t("projects.title")}</Link> › <Link href={`/projects/${id}`} className="text-accent">{project.name}</Link> › <span aria-current="page">{title}</span></nav>
    <header className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-semibold">{title}</h1><p className="mt-1 text-sm text-muted">{count}</p></div><Link className="btn-primary px-4 py-2 text-sm" href={createHref}>{t("projects.tabs.new", { kind: t(`work.kind.${config.create}.title` as MessageKey) })}</Link></header>
    <nav aria-label={t("projects.tabs.label")} className="flex flex-wrap gap-2 border-b border-line pb-3">{Object.keys(TABS).map((key) => <Link key={key} href={projectHref(id, key)} className={`btn-ghost px-3 py-1.5 text-xs ${key === tab ? "border-accent text-accent" : ""}`}>{t(key === "game-assets" ? "projects.tabs.gameAssets" : key === "models" ? "projects.tabs.models" : key === "library" ? "projects.tabs.library" : `projects.tabs.${key}` as MessageKey)}</Link>)}</nav>
    <section className="space-y-3"><h2 className="text-lg font-semibold">{t("projects.detail.outputsSection")}</h2>{outputs.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{outputs.map((item) => <OutputCard key={item.id} className="overflow-hidden p-0">{item.media === "model3d" ? (works.some(({ work }) => work.id === item.source.workId) ? <Link className="flex aspect-square items-center justify-center text-sm text-accent" href={workDetailHref(item.source.projectId, item.source.workId)}>{t("projects.output3d")}</Link> : <span className="flex aspect-square items-center justify-center text-sm text-muted">{t("projects.output3d")}</span>) : <img className="aspect-square w-full object-cover" src={`/api/assets/${item.key}`} alt={item.title ?? t("gallery.imageAlt")} />}<p className="truncate px-3 py-2 text-xs text-muted">{item.title ?? t("gallery.untitled")}</p></OutputCard>)}</div> : <EmptyState>{t("projects.detail.outputsEmpty")}</EmptyState>}</section>
    {config.kind && <section className="space-y-3"><h2 className="text-lg font-semibold">{t("projects.detail.worksSection")}</h2>{works.length ? <ul className="grid gap-2">{works.map(({ work, status, title: workTitle, outputs: workOutputs }) => <li key={work.id} className="card flex flex-wrap items-center justify-between gap-3 p-3"><div className="min-w-0"><Link href={workDetailHref(work.projectId, work.id)} className="font-medium hover:text-accent">{workTitle}</Link><p className="mt-1 text-xs text-muted">{workOutputs.length} · {work.lastError ? workErrorSummaryText(work.lastError, locale) : status.stage ?? ""}</p>{work.kind === "character" && typeof work.input.characterId === "string" && <Link href={`/characters/${encodeURIComponent(work.input.characterId)}`} className="text-xs text-accent hover:underline">{t("projects.detail.openCharacter")} →</Link>}</div><div className="flex flex-wrap items-center gap-2"><StatusChip status={status.status} stopped={Boolean(work.stoppedAt)} /><DeleteWorkButton projectId={work.projectId} workId={work.id} title={workTitle} running={status.status === "running"} kind={work.kind} />{work.kind === "photo" && (status.status === "error" || (work.stoppedAt && status.status !== "running")) && <PhotoRetryButton projectId={work.projectId} workId={work.id} initialBudgetUsd={typeof work.input.budgetUsd === "number" ? work.input.budgetUsd : undefined} />}</div></li>)}</ul> : <EmptyState>{t("projects.detail.worksEmpty")}</EmptyState>}</section>}
  </WorkShell>;
}
