"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { WORK_KINDS, type WorkKindId } from "@ys/core";
import type { ProjectDetail } from "../../../lib/projects";
import type { NextStep } from "../../../lib/next-step";
import type { ProjectCharacter } from "../../../lib/project-screen";
import type { MessageKey } from "../../../lib/i18n";
import { characterHref, projectHref, resultHref, studioHref, toolHref, videoStopHref, workDetailHref } from "../../../lib/routes";
import { workErrorSummaryText } from "../../../lib/work-failure";
import { withReturn } from "../../../lib/return-to";
import { Menu } from "../../../ui/kit/menu";
import type { CustomStyleOption, StyleSamples } from "../../../ui/kit/style-picker";
import { useI18n } from "../../locale-provider";
import { ProjectCoverDialog, ProjectDeleteDialog } from "../project-actions";
import { ProjectDefaults } from "./project-defaults";

export function ProjectView({ detail, initialKind, next, characters = [], picked, samples, customs }: { detail: ProjectDetail; initialKind?: WorkKindId; next?: NextStep; characters?: ProjectCharacter[]; picked?: string; samples?: StyleSamples; customs?: readonly CustomStyleOption[] }) {
  const { t, locale, fmt } = useI18n();
  const router = useRouter();
  const { summary, works, gallery } = detail;
  const { project } = summary;
  const inbox = project.kind === "inbox";
  const [kind, setKind] = useState<WorkKindId | undefined>(initialKind);
  const [name, setName] = useState(project.name);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"cover" | "delete">();
  const pending = works.filter(({ work, status }) => status.status === "waiting" || status.status === "error" || status.status === "stalled" || Boolean(work.stoppedAt));
  const shownWorks = works.filter(({ work }) => work.kind === "video" && (!kind || kind === "video"));
  // Karakterin görünüm resimleri tek tek değil, karakter kartı olarak görünür.
  const outputs = gallery.filter((item) => item.source.kind !== "character");
  const shownGallery = outputs.filter((item) => !kind || item.source.kind === kind);
  const cast = characters.filter((character) => character.member);
  const shownCharacters = !kind || kind === "character" ? cast : [];
  const videoCount = works.filter(({ work }) => work.kind === "video").length;
  const count = (selected: WorkKindId) => selected === "character" ? cast.length : outputs.filter((item) => item.source.kind === selected).length + (selected === "video" ? videoCount : 0);
  const selectedTool = kind ?? "video";
  async function rename(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(project.id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, ...(summary.autoVideo ? { promote: true } : {}) }) });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? t("common.actionFailed"));
      setEditing(false); router.refresh();
    } catch (reason) { setError(reason instanceof Error ? reason.message : t("common.actionFailed")); }
    finally { setBusy(false); }
  }
  const label = (value: WorkKindId) => t(`work.kind.${value}.title` as MessageKey);
  return <div className="mx-auto max-w-[1272px] space-y-7 pb-4 text-kit" data-part="proje-detayi">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><Link href="/projects" className="text-kit-small text-kit-soft">{t("projects.title")}</Link>
        {editing ? <form onSubmit={(event) => void rename(event)}><input autoFocus aria-label={t("projects.renamePlaceholder")} className="field" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { setName(project.name); setEditing(false); } }} disabled={busy} /></form>
          : <div className="flex items-center gap-2"><h1 data-part="baslik" className="text-[28px] font-semibold">{inbox ? t("projects.inbox") : name}</h1>{!inbox && <button type="button" className="kit-focus p-2 text-kit-soft" aria-label={t("projects.rename")} onClick={() => setEditing(true)}>✎</button>}</div>}
        {error && <p role="alert" className="text-kit-red">{error}</p>}</div>
      <div className="flex items-center gap-3">{!inbox && <Menu label={t("projects.card.more", { name })} items={[
        { label: t("projects.menu.cover"), onSelect: () => setDialog("cover") },
        { label: t("projects.detail.openGallery"), href: `/library?project=${encodeURIComponent(project.id)}` },
        { label: t("projects.detail.costs"), href: "/settings/costs" },
        { label: t("projects.menu.delete"), danger: true, onSelect: () => setDialog("delete") },
      ]} />}<Link className="btn-primary px-4 py-3" href={studioHref(inbox ? {} : { project: project.id })}>{t("projects.hero.openStudio")}</Link></div>
    </header>
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-7 min-[1101px]:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-8">
        {pending.length > 0 && <section data-part="bekleyenler"><h2 className="mb-3 font-semibold">{t("projects.detail.pending")}</h2><ul className="grid gap-2">{pending.map(({ work, status, title, href }) => {
          const destination = status.gate === "script" && typeof work.input.episodeId === "string" ? videoStopHref(work.input.episodeId, "script") : work.kind === "photo" ? workDetailHref(work.projectId, work.id) : href ?? workDetailHref(work.projectId, work.id);
          return <li key={work.id} className="flex items-center gap-3 rounded-2xl bg-kit-field p-4"><span className={status.status === "waiting" ? "text-kit-accent" : "text-kit-red"}>●</span><div className="min-w-0 flex-1"><span className="font-medium">{title}</span>{work.stoppedAt && status.status !== "running" && <span className="ml-2 text-kit-small text-kit-red">{t("job-failure.hub.cardStopped")}</span>}{work.lastError && <p className="text-kit-small text-kit-soft">{workErrorSummaryText(work.lastError, locale)}</p>}</div><Link className="btn-ghost px-3 py-2" href={destination}>{t(status.gate === "script" ? "projects.pending.read" : status.status === "waiting" ? "projects.pending.look" : "projects.pending.fix")}</Link></li>;
        })}</ul></section>}
        <section><nav aria-label={t("projects.tabs.label")} data-part="tur-sekmeleri" className="flex gap-5 overflow-x-auto border-b border-kit-line">{([undefined, ...WORK_KINDS] as const).map((tab) => <button key={tab ?? "all"} type="button" aria-current={kind === tab ? "page" : undefined} onClick={() => { setKind(tab); window.history.replaceState(null, "", tab ? projectHref(project.id, ({ video: "videos", photo: "photos", character: "characters", "game-asset": "game-assets", model3d: "models" } as const)[tab]) : projectHref(project.id)); }} className={`min-h-11 whitespace-nowrap border-b-2 ${kind === tab ? "border-kit-accent text-kit-text" : "border-transparent text-kit-soft"}`}>{tab ? label(tab) : t("projects.detail.all")} {tab ? count(tab) : outputs.length + cast.length + videoCount}</button>)}</nav>
          <div data-part="uretim-izgarasi" className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-3">
            {shownWorks.map(({ work, status, title, href, episodeDeleted }) => <Link key={work.id} href={href ?? workDetailHref(work.projectId, work.id)} className="overflow-hidden rounded-2xl border border-kit-line bg-kit-field"><span className="flex aspect-[4/3] items-center justify-center p-4 text-kit-soft">{label("video")}</span><span className="block truncate p-3 font-medium">{title}{episodeDeleted ? <span className="block text-kit-small text-kit-soft">{t("projects.detail.episodeDeleted")}</span> : status.status === "waiting" && <span className="block text-kit-small text-kit-accent">{t(`projects.pending.${status.gate === "script" || status.gate === "concept" || status.gate === "preview" || status.gate === "cost" ? status.gate : "other"}`)}</span>}</span></Link>)}
            {shownCharacters.map((character) => <Link key={character.id} href={characterHref(character.id)} data-part="karakter-karti" className="overflow-hidden rounded-2xl border border-kit-line bg-kit-field">{character.looks.length > 1 ? <span className="grid aspect-[4/3] grid-cols-4 content-center gap-1.5 p-4">{Array.from({ length: 8 }, (_, index) => character.looks[index] ? <img key={index} className="aspect-[3/4] w-full rounded-md object-cover" src={`/api/assets/${character.looks[index]}`} alt="" /> : <span key={index} className="aspect-[3/4] rounded-md bg-kit-card" />)}</span> : character.image ? <img className="aspect-[4/3] w-full object-contain" src={`/api/assets/${character.image}`} alt="" /> : <span className="block aspect-[4/3]" />}<span className="block truncate p-3 font-medium">{character.name}<span className="block text-kit-small text-kit-soft">{t(`projects.detail.character.${character.status}`)}</span></span></Link>)}
            {shownGallery.map((item) => item.media === "model3d" && !works.some(({ work }) => work.id === item.source.workId) ? <div key={item.id} className="overflow-hidden rounded-2xl border border-kit-line bg-kit-field"><span className="flex aspect-[4/3] items-center justify-center">{t("projects.output3d")}</span><span className="block truncate p-3 font-medium">{item.title ?? t("gallery.untitled")}</span></div> : <Link key={item.id} href={item.media === "model3d" ? workDetailHref(item.source.projectId, item.source.workId) : resultHref(item.id)} className="overflow-hidden rounded-2xl border border-kit-line bg-kit-field">{item.media === "model3d" ? <span className="flex aspect-[4/3] items-center justify-center">{t("projects.output3d")}</span> : <img className="aspect-[4/3] w-full object-cover" src={`/api/assets/${item.key}`} alt={item.title ?? t("gallery.imageAlt")} />}<span className="block truncate p-3 font-medium">{item.title ?? t("gallery.untitled")}<span className="block text-kit-small text-kit-soft">{fmt.day(item.createdAt)}</span></span></Link>)}
            {!kind && next && <Link href={next.href} className="flex min-h-48 flex-col justify-center gap-2 rounded-2xl border border-dashed border-kit-line p-5"><span className="text-kit-small text-kit-soft">{t("projects.detail.next.label")}</span><span className="font-semibold text-kit-accent">{t(`projects.detail.next.${next.kind}` as MessageKey, { name: next.name ?? "" })}</span></Link>}
          </div>
          {!shownWorks.length && !shownGallery.length && !shownCharacters.length && (!next || kind) && <div className="py-8 text-kit-soft"><p>{t("projects.detail.noKind")}</p><Link className="mt-2 inline-block text-kit-accent" href={toolHref(selectedTool, inbox ? {} : { project: project.id })}>{t("projects.detail.create")}</Link></div>}
        </section>
      </div>
      {!inbox && <aside data-part="yan-panel" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3"><ProjectDefaults projectId={project.id} stylePackId={project.defaultStylePackId} characterIds={project.defaultCharacterIds} defaults={project.defaults} characters={characters} picked={picked} samples={samples} customs={customs} /><Link className="px-3 text-kit-soft" href={withReturn(toolHref("character"), { target: { kind: "project", id: project.id }, project: project.id })}>{t("projects.detail.newCharacter")}</Link></aside>}
    </div>
    <ProjectCoverDialog open={dialog === "cover"} projectId={project.id} current={project.cover} onClose={() => setDialog(undefined)} onSaved={() => { setDialog(undefined); router.refresh(); }} />
    <ProjectDeleteDialog open={dialog === "delete"} projectId={project.id} projectName={name} initialImpact={detail.impact} onClose={() => setDialog(undefined)} onDeleted={() => { router.push("/projects"); router.refresh(); }} />
  </div>;
}
