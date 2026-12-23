"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { WORK_KINDS, type WorkKindId } from "@ys/core";
import type { ProjectDetail } from "../../../lib/projects";
import type { NextStep } from "../../../lib/next-step";
import type { ProjectCharacter, VideoPreview } from "../../../lib/project-screen";
import type { MessageKey } from "../../../lib/i18n";
import { characterHref, projectHref, resultHref, studioHref, toolHref, videoStopHref, workDetailHref } from "../../../lib/routes";
import { workErrorSummaryText } from "../../../lib/work-failure";
import { withReturn } from "../../../lib/return-to";
import { Dugme } from "../../../ui/kit/button";
import { Pencere } from "../../../ui/kit/dialog";
import { Menu } from "../../../ui/kit/menu";
import type { CustomStyleOption, StyleSamples } from "../../../ui/kit/style-picker";
import { useI18n } from "../../locale-provider";
import { ProjectCoverDialog, ProjectDeleteDialog } from "../project-actions";
import { ProjectDefaults } from "./project-defaults";

const CARD = "flex flex-col overflow-hidden rounded-2xl border border-kit-line bg-kit-card";

/** Kartın alt yazısı: ad ve altında tür ya da durum satırı. */
function Alt({ title, sub, tone = "text-kit-soft" }: { title: string; sub: string; tone?: string }) {
  return <span className="block px-3.5 pb-3.5 pt-3"><span className="block truncate font-medium">{title}</span><span className={`block truncate text-kit-small ${tone}`}>{sub}</span></span>;
}

export function ProjectView({ detail, initialKind, next, characters = [], videos = {}, picked, samples, customs }: { detail: ProjectDetail; initialKind?: WorkKindId; next?: NextStep; characters?: ProjectCharacter[]; videos?: Record<string, VideoPreview>; picked?: string; samples?: StyleSamples; customs?: readonly CustomStyleOption[] }) {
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
  const [removing, setRemoving] = useState<{ id: string; projectId: string; title: string }>();
  const [removeError, setRemoveError] = useState("");
  const pending = works.filter(({ work, status }) => status.status === "waiting" || status.status === "error" || status.status === "stalled" || Boolean(work.stoppedAt))
    // Ekran 13: önce onay bekleyenler, sonra yarım kalanlar.
    .sort((a, b) => Number(a.status.status !== "waiting" || Boolean(a.work.stoppedAt)) - Number(b.status.status !== "waiting" || Boolean(b.work.stoppedAt)));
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
  /** Kütüphane'deki silmeyle aynı istek: video, dosyaları ve bölümü birlikte gider. */
  async function removeVideo() {
    const { id, projectId } = removing!;
    setBusy(true); setRemoveError("");
    try {
      const response = await fetch("/api/jobs/hub", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ items: [{ id, projectId }], done: true }) });
      const body = await response.json() as { error?: string; results?: { ok: boolean; error?: string }[] };
      const result = body.results?.[0];
      if (!response.ok || !result?.ok) throw new Error(result?.error ?? body.error ?? t("common.actionFailed"));
      setRemoving(undefined); router.refresh();
    } catch (reason) { setRemoveError((reason as Error).message); }
    finally { setBusy(false); }
  }
  const label = (value: WorkKindId) => t(`work.kind.${value}.title` as MessageKey);
  /** "bugün 09:01", "dün 20:08", daha eskisi gün. */
  const when = (iso: string) => {
    const date = new Date(iso);
    const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86_400_000);
    if (days !== 0 && days !== 1) return fmt.day(iso);
    return t(days ? "projects.detail.when.yesterday" : "projects.detail.when.today", { time: date.toLocaleTimeString(locale === "tr" ? "tr-TR" : "en-US", { hour: "2-digit", minute: "2-digit" }) });
  };
  return <div className="mx-auto max-w-[1272px] space-y-7 pb-4 text-kit" data-part="proje-detayi">
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div><Link href="/projects" className="text-kit-small text-kit-soft">{t("projects.title")}</Link>
        {editing ? <form onSubmit={(event) => void rename(event)}><input autoFocus aria-label={t("projects.renamePlaceholder")} className="field" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { setName(project.name); setEditing(false); } }} disabled={busy} /></form>
          : <div className="flex items-center gap-2"><h1 data-part="baslik" className="text-[28px] font-semibold">{inbox ? t("projects.inbox") : name}</h1>{!inbox && <button type="button" className="kit-focus p-2 text-kit-soft" aria-label={t("projects.rename")} onClick={() => setEditing(true)}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20l1-4L16 5l3 3L8 19z" /></svg></button>}</div>}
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
        {pending.length > 0 && <section data-part="bekleyenler"><h2 className="mb-2.5 text-[16px]/[23px] font-semibold">{t("projects.detail.pending")}</h2><ul className="grid gap-2.5">{pending.map(({ work, status, title, href }) => {
          const failed = status.status !== "waiting" || Boolean(work.stoppedAt);
          const gate = status.gate === "script" || status.gate === "concept" || status.gate === "preview" || status.gate === "cost" ? status.gate : "other";
          const destination = !failed && gate === "script" && typeof work.input.episodeId === "string" ? videoStopHref(work.input.episodeId, "script") : work.kind === "photo" ? workDetailHref(work.projectId, work.id) : href ?? workDetailHref(work.projectId, work.id);
          const person = work.kind === "character" ? characters.find((character) => character.id === work.input.characterId) : undefined;
          const reason = work.lastError ? workErrorSummaryText(work.lastError, locale) : t("projects.detail.row.stopped.body");
          const drawn = person?.looks.length ?? 0;
          return <li key={work.id} className="flex flex-wrap items-center gap-3 rounded-[14px] bg-kit-field px-4 py-3.5"><span aria-hidden="true" className={`size-2 flex-none rounded-full ${failed ? "bg-kit-red" : "bg-kit-accent"}`} />
            <div className="min-w-0 flex-[1_1_200px]"><p className="font-medium break-words">{failed ? person ? t("projects.detail.row.stopped.views", { name: person.name }) : t("projects.detail.row.stopped.title", { title: title.replace(/[.!?…]+$/, "") }) : t(`projects.detail.row.${gate}.title`, { title })}</p>
              <p className="text-kit-small text-kit-soft">{failed ? `${drawn ? `${t(drawn === 1 ? "projects.detail.row.stopped.drawn.one" : "projects.detail.row.stopped.drawn.other", { n: drawn })} ` : ""}${reason}` : t(`projects.detail.row.${gate}.body`)}</p></div>
            <Link className="btn-ghost min-h-10 px-4 py-2" href={destination}>{t(failed ? "projects.detail.row.stopped.action" : `projects.detail.row.${gate}.action`)}</Link></li>;
        })}</ul></section>}
        <section><nav aria-label={t("projects.tabs.label")} data-part="tur-sekmeleri" className="flex gap-5 overflow-x-auto border-b border-kit-line">{([undefined, ...WORK_KINDS] as const).map((tab) => <button key={tab ?? "all"} type="button" aria-current={kind === tab ? "page" : undefined} onClick={() => { setKind(tab); window.history.replaceState(null, "", tab ? projectHref(project.id, ({ video: "videos", photo: "photos", character: "characters", "game-asset": "game-assets", model3d: "models" } as const)[tab]) : projectHref(project.id)); }} className={`min-h-11 whitespace-nowrap border-b-2 ${kind === tab ? "border-kit-accent text-kit-text" : "border-transparent text-kit-soft"}`}>{tab ? label(tab) : t("projects.detail.all")} {tab ? count(tab) : outputs.length + cast.length + videoCount}</button>)}</nav>
          <div data-part="uretim-izgarasi" className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] gap-4">
            {shownWorks.map(({ work, status, title, href, episodeDeleted }) => {
              const preview = videos[work.id];
              const stopped = status.status === "error" || status.status === "stalled" || Boolean(work.stoppedAt);
              const waiting = status.status === "waiting" && !stopped;
              return <div key={work.id} className="relative"><Link href={href ?? workDetailHref(work.projectId, work.id)} className={`${CARD} h-full`}>
                <span className="block h-[200px] overflow-hidden bg-kit-field">{preview?.image ? <img className="size-full object-cover" src={`/api/assets/${preview.image}`} alt="" /> : preview?.text ? <span className="line-clamp-6 p-5 text-[15px]/[24px]">{preview.text}</span> : <span className="flex size-full items-center justify-center text-kit-soft">{label("video")}</span>}</span>
                <Alt title={title} tone={waiting ? "text-kit-accent" : stopped ? "text-kit-red" : undefined} sub={episodeDeleted ? t("projects.detail.episodeDeleted")
                  : waiting ? t(`projects.pending.${status.gate === "script" || status.gate === "concept" || status.gate === "preview" || status.gate === "cost" ? status.gate : "other"}`)
                    : stopped ? t("projects.detail.cardStopped", { kind: label("video") }) : t("projects.detail.cardSub", { kind: label("video"), when: when(work.createdAt) })} />
              </Link><div className="absolute right-2 top-2"><Menu label={t("projects.card.more", { name: title })} items={[{ label: t("library-view.delete"), danger: true, onSelect: () => { setRemoveError(""); setRemoving({ id: work.id, projectId: work.projectId, title }); } }]} /></div></div>;
            })}
            {shownCharacters.map((character) => {
              const stopped = pending.some(({ work, status }) => work.kind === "character" && work.input.characterId === character.id && status.status !== "waiting");
              return <Link key={character.id} href={characterHref(character.id)} data-part="karakter-karti" className={CARD}>
                <span className="block h-[200px] overflow-hidden bg-kit-field">{character.looks.length ? <span className="grid h-full grid-cols-4 grid-rows-2 gap-1.5 p-5">{Array.from({ length: 8 }, (_, index) => character.looks[index] ? <img key={index} className="size-full min-h-0 rounded-md object-cover" src={`/api/assets/${character.looks[index]}`} alt="" /> : <span key={index} className="min-h-0 rounded-md bg-kit-line" />)}</span> : character.image ? <img className="size-full object-contain" src={`/api/assets/${character.image}`} alt="" /> : null}</span>
                <Alt title={character.name} tone={stopped ? "text-kit-red" : undefined} sub={stopped ? t("projects.detail.cardStopped", { kind: label("character") }) : t(`projects.detail.characterCard.${character.status}`)} />
              </Link>;
            })}
            {shownGallery.map((item) => {
              const flat = item.media !== "model3d";
              const body = <>{flat ? <span className="block h-[200px] overflow-hidden bg-kit-field"><img className="size-full object-cover object-top" src={`/api/assets/${item.key}`} alt={item.title ?? t("gallery.imageAlt")} /></span> : <span className="flex h-[200px] items-center justify-center bg-kit-field">{t("projects.output3d")}</span>}
                <Alt title={item.title ?? t("gallery.untitled")} sub={t("projects.detail.cardSub", { kind: label(item.source.kind), when: when(item.createdAt) })} /></>;
              return !flat && !works.some(({ work }) => work.id === item.source.workId) ? <div key={item.id} className={CARD}>{body}</div>
                : <Link key={item.id} href={flat ? resultHref(item.id) : workDetailHref(item.source.projectId, item.source.workId)} className={CARD}>{body}</Link>;
            })}
            {!kind && next && <Link href={next.href} data-part="siradaki-adim" className="flex min-h-[200px] flex-col justify-center gap-1.5 rounded-2xl border border-dashed border-kit-dashed p-5">
              <span className="text-[15px]/[22px] font-semibold">{t(`projects.detail.next.${next.kind}.title`, { name: next.name ?? "" })}</span>
              <span className="text-kit-soft">{t(`projects.detail.next.${next.kind}.body`)}</span>
              <span className="mt-1.5 font-medium text-kit-accent">{t(`projects.detail.next.${next.kind}.action`)}</span>
            </Link>}
          </div>
          {!shownWorks.length && !shownGallery.length && !shownCharacters.length && (!next || kind) && <div className="py-8 text-kit-soft"><p>{t("projects.detail.noKind")}</p><Link className="mt-2 inline-block text-kit-accent" href={toolHref(selectedTool, inbox ? {} : { project: project.id })}>{t("projects.detail.create")}</Link></div>}
        </section>
      </div>
      {!inbox && <aside data-part="yan-panel" className="min-w-0"><ProjectDefaults projectId={project.id} stylePackId={project.defaultStylePackId} characterIds={project.defaultCharacterIds} defaults={project.defaults} characters={characters} picked={picked} samples={samples} customs={customs} newCharacterHref={withReturn(toolHref("character"), { target: { kind: "project", id: project.id }, project: project.id })} /></aside>}
    </div>
    {removing && <Pencere open title={t("library-view.delete.title")} sub={t("library-view.delete.sub", { name: removing.title })} onClose={() => setRemoving(undefined)}>
      {removeError && <p role="alert" className="text-kit-red">{t("library-view.delete.failed", { reason: removeError })}</p>}
      <div className="flex justify-end gap-2">
        <Dugme look="ghost" onClick={() => setRemoving(undefined)}>{t("library-view.cancel")}</Dugme>
        <Dugme look="primary" busy={busy} onClick={() => void removeVideo()}>{t("library-view.delete.confirm")}</Dugme>
      </div>
    </Pencere>}
    <ProjectCoverDialog open={dialog === "cover"} projectId={project.id} current={project.cover} onClose={() => setDialog(undefined)} onSaved={() => { setDialog(undefined); router.refresh(); }} />
    <ProjectDeleteDialog open={dialog === "delete"} projectId={project.id} projectName={name} initialImpact={detail.impact} onClose={() => setDialog(undefined)} onDeleted={() => { router.push("/projects"); router.refresh(); }} />
  </div>;
}
