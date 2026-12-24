"use client";

import { FolderOpen, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { WORK_KINDS, type WorkKindId } from "@ys/core";
import type { ProjectImage, ProjectSummary } from "@ys/pipeline/light";
import type { MessageKey, Translate } from "../../lib/i18n";
import type { ProjectsView as ProjectsViewData } from "../../lib/projects";
import { jobHref, pictureSrc, projectHref, studioHref, videoStopHref } from "../../lib/routes";
import type { FeedItem } from "../../lib/studio-feed-types";
import { Dugme } from "../../ui/kit/button";
import { BosDurum } from "../../ui/kit/empty";
import { Menu, type MenuItem } from "../../ui/kit/menu";
import { Bildirim } from "../../ui/kit/toast";
import { useVisiblePoll } from "../../ui/use-work-poll";
import { useI18n } from "../locale-provider";
import { countKey, NewProjectDialog, ProjectCoverDialog, ProjectDeleteDialog, ProjectNameDialog } from "./project-actions";
import { OldVideos } from "./project-migration";

/** Projesiz üretimlerin Kütüphane'deki yeri; "projelere yerleştir" seçimi açık getirir (F24 süzgeci). */
export const LOOSE_LIBRARY_HREF = "/library?project=none";
export const LOOSE_PLACE_HREF = "/library?project=none&select=1";

type Dialog = { type: "rename" | "cover" | "delete"; summary: ProjectSummary } | { type: "new" };

const KIND_NOUN = (kind: WorkKindId) => `projects.kind.${kind}` as MessageKey;

/** "1 video, 1 fotoğraf, 3 oyun öğesi": bitmiş çıktıların türlere göre sayısı. */
export function countsLine(summary: ProjectSummary, t: Translate): string {
  const parts = WORK_KINDS.filter((kind) => summary.byKind[kind].outputs > 0)
    .map((kind) => t(countKey(`projects.card.count.${kind}`, summary.byKind[kind].outputs), { n: summary.byKind[kind].outputs }));
  return parts.length ? parts.join(", ") : t("projects.card.noOutputs");
}

/** Kartın tek durum satırı: önce hata, sonra onay bekleyen, sonra süren iş. Hiçbiri yoksa satır yok. */
export function statusLine(summary: ProjectSummary, t: Translate): { tone: "red" | "accent" | "blue"; text: string } | undefined {
  if (summary.error > 0) {
    const kinds = WORK_KINDS.filter((kind) => summary.byKind[kind].error > 0);
    const text = kinds.length === 1
      ? t(countKey("projects.card.failed", summary.error), { n: summary.error, kind: t(KIND_NOUN(kinds[0]!)) })
      : t(countKey("projects.card.failedMixed", summary.error), { n: summary.error });
    return { tone: "red", text };
  }
  if (summary.waiting > 0) return { tone: "accent", text: t(countKey("projects.card.waiting", summary.waiting), { n: summary.waiting }) };
  if (summary.running > 0) return { tone: "blue", text: t(countKey("projects.card.running", summary.running), { n: summary.running }) };
}

/** Kaldığın yerdeki bir bekleyen satırın başlığı, alt satırı ve düğmesi. */
export function pendingRow(item: FeedItem, t: Translate): { tone: "red" | "accent"; title: string; sub: string; label: string; href: string } {
  const sub = t("projects.pending.sub", { title: item.title, kind: t(KIND_NOUN(item.kind)) });
  if (item.card === "error") {
    return { tone: "red", title: t(`projects.pending.failed.${item.kind}` as MessageKey), sub: item.error ?? item.title, label: t("projects.pending.fix"), href: jobHref({ job: item.id }) };
  }
  if (item.card === "stopped") {
    return { tone: "red", title: t(`projects.pending.stopped.${item.kind}` as MessageKey), sub: item.error ?? sub, label: t("projects.pending.fix"), href: jobHref({ job: item.id }) };
  }
  const look = t("projects.pending.look");
  const video = item.episodeId;
  if (video && item.gate === "script") return { tone: "accent", title: t("projects.pending.script"), sub, label: t("projects.pending.read"), href: videoStopHref(video, "script") };
  if (video && item.gate === "concept") return { tone: "accent", title: t("projects.pending.concept"), sub, label: look, href: videoStopHref(video, "cast") };
  if (video && item.gate === "preview") return { tone: "accent", title: t("projects.pending.preview"), sub, label: look, href: videoStopHref(video, "preview") };
  if (item.gate === "cost") return { tone: "accent", title: t("projects.pending.cost"), sub, label: look, href: item.href };
  if (video) return { tone: "accent", title: t("projects.pending.other"), sub, label: look, href: videoStopHref(video, "analysis") };
  const title = item.kind === "character" ? t("projects.pending.views") : item.kind === "model3d" ? t("projects.pending.preview") : t("projects.pending.other");
  return { tone: "accent", title, sub, label: look, href: item.href };
}

const DOT = { red: "bg-kit-red", accent: "bg-kit-accent", blue: "bg-kit-blue" } as const;
const TONE = { red: "text-kit-red", accent: "text-kit-accent", blue: "text-kit-blue" } as const;

/**
 * Kolaj: seçilmiş kapak tek başına, yoksa en yeni üç resim (büyüğü solda); hiç resim yoksa boş zemin.
 * `fill`: yükseklik en az `height`, kalan yeri doldurur (kaldığın yer kartında yazı uzayınca resim altta boşluk bırakmasın).
 */
export function Collage({ images, cover, height, fill = false }: { images: readonly ProjectImage[]; cover?: ProjectImage; height: number; fill?: boolean }) {
  const shown = cover ? [cover] : images.slice(0, 3);
  const style = fill ? { minHeight: height } : { height };
  const grow = fill ? "flex-1" : "";
  if (!shown.length) {
    return <div style={style} className={`flex items-center justify-center bg-kit-field text-kit-dim ${grow}`}><FolderOpen size={36} aria-hidden="true" /></div>;
  }
  const grid = shown.length === 1 ? "grid-cols-1" : shown.length === 2 ? "grid-cols-[2fr_1fr]" : "grid-cols-[2fr_1fr] grid-rows-2";
  const cells = shown.map((image, index) => (
    <div key={image.key} className={`min-h-0 overflow-hidden ${index === 0 && shown.length === 3 ? "row-span-2" : ""}`}>
      <img src={pictureSrc(image.key)} alt="" loading="lazy" className={`block size-full ${image.key.endsWith(".glb") ? "bg-kit-field object-contain" : "object-cover"}`} />
    </div>
  ));
  // Doldururken resimlerin kendi boyu satırları büyütmesin: ızgara kutuyu kaplar, kutunun boyunu yan sütun belirler.
  if (fill) return <div style={style} className="relative flex-1"><div className={`absolute inset-0 grid gap-[3px] overflow-hidden ${grid}`}>{cells}</div></div>;
  return <div style={style} className={`grid gap-[3px] overflow-hidden ${grid}`}>{cells}</div>;
}

function projectMenu(summary: ProjectSummary, t: Translate, open: (dialog: Dialog) => void): MenuItem[] {
  return [
    { label: t("projects.menu.rename"), onSelect: () => open({ type: "rename", summary }) },
    { label: t("projects.menu.cover"), onSelect: () => open({ type: "cover", summary }) },
    { label: t("projects.menu.delete"), danger: true, onSelect: () => open({ type: "delete", summary }) },
  ];
}

function Hero({ summary, pending, more, open }: { summary: ProjectSummary; pending: FeedItem[]; more: number; open: (dialog: Dialog) => void }) {
  const { t } = useI18n();
  const { project } = summary;
  return (
    <div data-part="kaldigin-yer" className="flex flex-wrap overflow-hidden rounded-2xl border border-kit-line bg-kit-card">
      <div className="flex flex-[1_1_460px] flex-col"><Collage images={summary.images} cover={summary.cover} height={340} fill /></div>
      <div className="box-border flex min-w-0 flex-[1_1_440px] flex-col gap-[18px] px-7 py-6 max-[1100px]:px-5">
        <div className="flex justify-between gap-3">
          <div className="min-w-0">
            <div className="text-kit-small text-kit-soft">{t("projects.hero.label")}</div>
            <h2 className="text-[24px]/[35px] font-semibold break-words">
              <Link href={projectHref(project.id)} className="kit-focus rounded hover:underline">{project.name}</Link>
            </h2>
            {!pending.length && <p className="text-kit-small text-kit-soft">{countsLine(summary, t)}</p>}
          </div>
          <Menu items={projectMenu(summary, t, open)} label={t("projects.card.more", { name: project.name })} />
        </div>
        {pending.length ? (
          <ul className="flex flex-col gap-2">
            {pending.map((item) => {
              const row = pendingRow(item, t);
              return (
                <li key={item.id} className="flex flex-wrap items-center gap-3 rounded-[14px] bg-kit-field px-4 py-3.5">
                  <span aria-hidden="true" className={`size-2 flex-none rounded-full ${DOT[row.tone]}`} />
                  <div className="min-w-0 flex-[1_1_200px]">
                    <div className="font-medium">{row.title}</div>
                    <div className="truncate text-kit-small text-kit-soft" title={row.sub}>{row.sub}</div>
                  </div>
                  <Dugme href={row.href} size={40}>{row.label}</Dugme>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-kit-soft">{t("projects.hero.nothing")}</p>
        )}
        {more > 0 && <p className="text-kit-small text-kit-soft">{t(countKey("projects.hero.more", more), { n: more })}</p>}
        <div className="mt-auto flex flex-wrap gap-2">
          <Dugme href={studioHref({ project: project.id })} look="primary" size={48}>{t("projects.hero.openStudio")}</Dugme>
          <Dugme href={projectHref(project.id)} size={48}>{t("projects.hero.openProject")}</Dugme>
        </div>
      </div>
    </div>
  );
}

/** Kartın ortak çatısı: kolaj, başlık ve menü, gövde, altta tek düğme. */
function Tile({ images, cover, title, sub, menu, menuLabel, children, action }: {
  images: readonly ProjectImage[]; cover?: ProjectImage; title: ReactNode; sub: string; menu: MenuItem[]; menuLabel: string; children?: ReactNode; action: ReactNode;
}) {
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-kit-line bg-kit-card">
      <Collage images={images} cover={cover} height={210} />
      <div className="flex flex-1 flex-col gap-3.5 px-[18px] pt-4 pb-[18px]">
        <div className="flex justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[17px]/[25px] font-semibold break-words">{title}</h2>
            <p className="text-kit-small text-kit-soft">{sub}</p>
          </div>
          <Menu items={menu} label={menuLabel} />
        </div>
        {children}
        <div className="mt-auto">{action}</div>
      </div>
    </article>
  );
}

function ProjectTile({ summary, open }: { summary: ProjectSummary; open: (dialog: Dialog) => void }) {
  const { t } = useI18n();
  const { project } = summary;
  const status = statusLine(summary, t);
  return (
    <Tile
      images={summary.images}
      cover={summary.cover}
      title={<Link href={projectHref(project.id)} className="kit-focus rounded hover:underline">{project.name}</Link>}
      sub={countsLine(summary, t)}
      menu={projectMenu(summary, t, open)}
      menuLabel={t("projects.card.more", { name: project.name })}
      action={<Dugme href={studioHref({ project: project.id })}>{t("projects.hero.openStudio")}</Dugme>}
    >
      {status && (
        <span className={`inline-flex items-center gap-2 text-kit-small ${TONE[status.tone]}`}>
          <span aria-hidden="true" className={`size-2 flex-none rounded-full ${DOT[status.tone]}`} />
          {status.text}
        </span>
      )}
    </Tile>
  );
}

function LooseTile({ inbox, oldVideos }: { inbox: ProjectSummary | null; oldVideos: number }) {
  const { t } = useI18n();
  const count = inbox?.totalOutputs ?? 0;
  const title = t("projects.loose.title");
  return (
    <Tile
      images={inbox?.images ?? []}
      title={title}
      sub={t("projects.loose.sub")}
      menu={[{ label: t("projects.menu.library"), href: LOOSE_LIBRARY_HREF }]}
      menuLabel={t("projects.card.more", { name: title })}
      action={<Dugme href={LOOSE_LIBRARY_HREF}>{t("projects.loose.see")}</Dugme>}
    >
      {count > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 text-kit-small text-kit-soft">
          <span>{t(countKey("projects.loose.count", count), { n: count })}</span>
          <Link href={LOOSE_PLACE_HREF} className="kit-focus rounded px-1 font-medium text-kit-accent hover:underline">{t("projects.loose.place")}</Link>
        </div>
      ) : (
        <p className="text-kit-small text-kit-soft">{t("projects.loose.later")}</p>
      )}
      <OldVideos count={oldVideos} />
    </Tile>
  );
}

/** Projeler ekranı (12): üstte kaldığın proje, altta öteki projeler ve "Projesiz üretimler". */
export function ProjectsView({ projects, inbox, pending, morePending, oldVideos }: ProjectsViewData) {
  const { t } = useI18n();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<Dialog>();
  const [toast, setToast] = useState<{ text: string; id: number }>();
  const running = projects.some((summary) => summary.running > 0) || (inbox?.running ?? 0) > 0;
  useVisiblePoll(async () => router.refresh(), running, "projects");

  const done = (text: string) => {
    setDialog(undefined);
    setToast((last) => ({ text, id: (last?.id ?? 0) + 1 }));
    router.refresh();
  };
  const term = search.trim().toLocaleLowerCase("tr");
  const [hero, ...rest] = projects;
  const shown = term ? projects.filter((summary) => summary.project.name.toLocaleLowerCase("tr").includes(term)) : rest;
  const showLoose = !term && (projects.length > 0 || (inbox?.totalWorks ?? 0) + (inbox?.totalOutputs ?? 0) > 0 || oldVideos > 0);
  const current = dialog && dialog.type !== "new" ? dialog.summary : undefined;

  return (
    <div className="mx-auto flex w-full max-w-[1192px] flex-col gap-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 data-part="baslik" className="flex-[1_1_200px] text-kit-title font-semibold tracking-[-.02em]">{t("projects.title")}</h1>
        <div className="relative min-w-[200px] flex-[0_1_280px]">
          <Search size={18} aria-hidden="true" className="pointer-events-none absolute top-[13px] left-3 text-kit-soft" />
          <input
            data-part="arama"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label={t("projects.list.search")}
            placeholder={t("projects.list.search")}
            className="kit-focus box-border min-h-11 w-full rounded-xl border border-kit-line bg-kit-card pr-3 pl-10 text-kit text-kit-text placeholder:text-kit-dim"
          />
        </div>
        <Dugme look="primary" onClick={() => setDialog({ type: "new" })}>{t("projects.list.new")}</Dugme>
      </div>

      {!projects.length && <BosDurum text={t("projects.list.empty")} part="bos-durum" />}
      {hero && !term && <Hero summary={hero} pending={pending} more={morePending} open={setDialog} />}
      {term && !shown.length && <p role="status" className="text-kit-soft">{t("projects.list.noMatches", { term: search.trim() })}</p>}
      {(shown.length > 0 || showLoose) && (
        <div data-part="proje-kartlari" className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-5">
          {shown.map((summary) => <ProjectTile key={summary.project.id} summary={summary} open={setDialog} />)}
          {showLoose && <LooseTile inbox={inbox} oldVideos={oldVideos} />}
        </div>
      )}

      <NewProjectDialog open={dialog?.type === "new"} onClose={() => setDialog(undefined)} />
      {current && (
        <>
          <ProjectNameDialog open={dialog!.type === "rename"} projectId={current.project.id} name={current.project.name} onClose={() => setDialog(undefined)} onSaved={() => done(t("projects.naming.saved"))} />
          <ProjectCoverDialog open={dialog!.type === "cover"} projectId={current.project.id} current={current.cover?.id} onClose={() => setDialog(undefined)} onSaved={() => done(t("projects.cover.saved"))} />
          <ProjectDeleteDialog open={dialog!.type === "delete"} projectId={current.project.id} projectName={current.project.name} onClose={() => setDialog(undefined)} onDeleted={() => done(t("projects.remove.done", { name: current.project.name }))} />
        </>
      )}
      <Bildirim text={toast?.text} id={toast?.id} onClose={() => setToast(undefined)} />
    </div>
  );
}
