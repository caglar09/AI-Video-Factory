"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../locale-provider";
import { projectHref, studioHref, toolHref } from "../../lib/routes";
import type { FeedData, FeedFilter, FeedItem } from "../../lib/studio-feed-types";
import type { ToolId } from "../../ui/kit/icons";
import { ProjeSecici } from "../../ui/kit/project-switch";
import { AracRayi } from "../../ui/kit/tool-rail";
import { useVisiblePoll } from "../../ui/use-work-poll";
import { Feed, FeedFilters } from "./feed";
import { PhotoPanel, type StartedWork } from "./photo-panel";
import type { PhotoPrefill, StudioViewProps } from "./types";
import { Welcome } from "./welcome";

/** Akışı okur. `projesiz` hiçbir projede olmayan işlerdir; proje seçilmemişse bütün işler gösterilir. */
export function feedUrl(project: string | undefined, filter: FeedFilter): string {
  const query = new URLSearchParams({ feed: "1", filter });
  if (project) query.set("project", project);
  return `/api/jobs/hub?${query}`;
}

/** Yeni başlayan iş, akış onu henüz getirmediyse hemen kart olarak görünür (tarama 2 saniye bellektedir). */
function startedItem(work: StartedWork, project: string | undefined, title: string): FeedItem {
  const now = new Date().toISOString();
  return { id: work.id, kind: "photo", card: "running", title, projectId: work.projectId, projectIds: project ? [project] : [], createdAt: work.createdAt ?? now, at: now, startedAt: now, outputs: [], href: studioHref() };
}

/**
 * Stüdyo (01, 02): araç rayı, açık araç paneli ve ortada canlı iş kartları. Hiç iş yoksa ilk açılış (01) görünür. Üretim
 * başlayınca sayfa değişmez, akışa kart eklenir; araç ve proje adreste durur (`/?tool=photo&project=…`).
 */
export function StudioView({ tool: firstTool, project: firstProject, projects, characters, samples, prefill: firstPrefill, feed: firstFeed, now }: StudioViewProps & { feed: FeedData; now?: number }) {
  const { t } = useI18n();
  const router = useRouter();
  const [tool, setTool] = useState(firstTool);
  const [project, setProject] = useState(firstProject);
  const [filter, setFilter] = useState<FeedFilter>("all");
  const [feed, setFeed] = useState(firstFeed);
  const [failed, setFailed] = useState(false);
  const [started, setStarted] = useState<FeedItem[]>([]);
  const [prefill, setPrefill] = useState<{ key: number; value?: PhotoPrefill }>({ key: 0, value: firstPrefill });

  // Adres yalnız araç ve projeyi taşır; bir kerelik sorgular (örnek, dönüş karakteri) uygulanınca silinir.
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; if (firstPrefill) return; }
    window.history.replaceState(window.history.state, "", studioHref({ tool, project }));
  }, [tool, project]);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(feedUrl(project, filter), { cache: "no-store", signal });
      if (!response.ok) throw new Error(String(response.status));
      const data = (await response.json()) as FeedData;
      setFeed(data);
      // Akış getirdiyse ya da süzgeç onu göstermiyorsa (10 sn sonra) geçici kart düşer.
      setStarted((list) => list.filter((item) => !data.items.some((known) => known.id === item.id) && Date.now() - Date.parse(item.at) < 10_000));
      setFailed(false);
    } catch {
      if (!signal?.aborted) setFailed(true);
    }
  }, [project, filter]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    void load();
  }, [load]);
  useVisiblePoll(load, feed.running || started.length > 0, `${project}/${filter}`);

  // Karakter işi durum değiştirince (ana resim geldi, hata verdi) panelin karakter kutuları sunucudan yenilenir.
  const characterSignature = feed.items.filter((item) => item.kind === "character").map((item) => `${item.id}:${item.card}`).join();
  const lastSignature = useRef(characterSignature);
  useEffect(() => {
    if (lastSignature.current === characterSignature) return;
    lastSignature.current = characterSignature;
    router.refresh();
  }, [characterSignature, router]);

  const items = useMemo(() => [...started.filter((item) => !feed.items.some((known) => known.id === item.id)), ...feed.items], [started, feed.items]);
  const welcome = feed.empty && filter === "all" && started.length === 0;

  const pick = (next: ToolId) => {
    if (next === "photo") setTool("photo");
    else router.push(toolHref(next, project ? { project } : {}));
  };
  const onStarted = (work: StartedWork) => {
    const title = typeof work.input?.prompt === "string" && work.input.prompt ? work.input.prompt : t("studio.example.photo.title");
    setStarted((list) => [startedItem(work, project, title), ...list]);
    setFilter((current) => (current === "done" || current === "waiting" ? "all" : current));
    void load();
  };
  const choose = (id: string | undefined) => {
    setProject(id);
    setStarted([]);
  };

  return (
    <div className="flex min-h-[calc(100dvh-61px)] items-stretch text-kit text-kit-text max-[1100px]:pb-24">
      <AracRayi active={tool} onPick={pick} />
      {tool === "photo" && (
        <div className="sticky top-0 flex h-[calc(100dvh-61px)] min-w-[300px] flex-[0_1_368px] max-[1100px]:contents">
          <PhotoPanel
            key={`${prefill.key}`}
            project={project}
            projects={projects}
            characters={characters}
            samples={samples}
            prefill={prefill.value}
            onPrefilled={() => window.history.replaceState(window.history.state, "", studioHref({ tool: "photo", project }))}
            onStarted={onStarted}
            onClose={() => setTool(undefined)}
          />
        </div>
      )}
      <div className={`flex min-w-0 flex-[999_1_560px] flex-col ${welcome ? "gap-7 px-10 pt-6 pb-12 max-[700px]:px-4" : "gap-[18px] px-6 pt-5 pb-8 max-[700px]:px-4"}`}>
        <div className="flex flex-wrap items-center gap-3">
          <ProjeSecici projects={projects} value={project} onChange={choose} />
          {project && <Link href={projectHref(project)} className="kit-focus rounded px-1 py-3 text-kit-soft hover:text-kit-text">{t("studio.openProject")}</Link>}
          {!welcome && <FeedFilters value={filter} onChange={setFilter} />}
        </div>
        {failed && <p role="alert" className="text-kit-small text-kit-red">{t("studio.feed.loadFailed")}</p>}
        {welcome
          ? <Welcome project={project} onPhotoExample={() => { setTool("photo"); setPrefill((old) => ({ key: old.key + 1, value: { values: { prompts: [t("studio.example.photo.prompt")] } } })); }} />
          : <Feed items={items} filter={filter} project={project} projects={projects} truncated={feed.truncated} onChanged={() => void load()} serverNow={now} />}
      </div>
    </div>
  );
}
