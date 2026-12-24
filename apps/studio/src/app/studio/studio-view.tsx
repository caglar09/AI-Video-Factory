"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "../locale-provider";
import { projectHref, studioHref } from "../../lib/routes";
import type { FeedData, FeedFilter, FeedItem } from "../../lib/studio-feed-types";
import type { WorkKindId } from "@ys/core";
import type { ToolId } from "../../ui/kit/icons";
import { ProjeSecici } from "../../ui/kit/project-switch";
import { AracRayi } from "../../ui/kit/tool-rail";
import { useVisiblePoll } from "../../ui/use-work-poll";
import { Feed, FeedFilters, FeedTypeFilter } from "./feed";
import { CharacterPanel } from "./character-panel";
import { GameAssetPanel } from "./game-asset-panel";
import { Model3dPanel } from "./model3d-panel";
import { PhotoPanel, type StartedWork } from "./photo-panel";
import { gameExample, modelExample } from "./prefill";
import type { CharacterPrefill, GameAssetPrefill, Model3dPrefill, PhotoPrefill, StudioViewProps, VideoChoices, VideoPrefill, VideoSource } from "./types";
import { VideoPanel } from "./video-panel";
import { Welcome } from "./welcome";

/** Akışı okur. `projesiz` hiçbir projede olmayan işlerdir; proje seçilmemişse bütün işler gösterilir. */
export function feedUrl(project: string | undefined, filter: FeedFilter, type?: WorkKindId): string {
  const query = new URLSearchParams({ feed: "1", filter });
  if (project) query.set("project", project);
  if (type) query.set("type", type);
  return `/api/jobs/hub?${query}`;
}

/** Yeni başlayan iş, akış onu henüz getirmediyse hemen kart olarak görünür (tarama 2 saniye bellektedir). */
function startedItem(work: StartedWork, project: string | undefined, title: string): FeedItem {
  const now = new Date().toISOString();
  return { id: work.id, kind: (work.kind as WorkKindId | undefined) ?? "photo", card: "running", title, projectId: work.projectId, projectIds: project ? [project] : [], createdAt: work.createdAt ?? now, at: now, startedAt: now, outputs: [], href: studioHref() };
}

const NO_CHOICES: VideoChoices = { customs: [], series: [] };
/** Açık panelin yeri: geniş ekranda sabit sütun, 1100 px altında panel kendi tam ekranını çizer. */
const PANEL = "sticky top-0 flex h-[calc(100dvh-61px)] min-w-[300px] flex-[0_1_368px] max-[1100px]:contents";

/**
 * Stüdyo (01, 02): araç rayı, açık araç paneli ve ortada canlı iş kartları. Hiç iş yoksa ilk açılış (01) görünür. Üretim
 * başlayınca sayfa değişmez, akışa kart eklenir; araç, proje ve tür süzgeci adreste durur (`/?tool=photo&project=…`).
 */
export function StudioView({ tool: firstTool, project: firstProject, type: firstType, projects, characters, samples, video = NO_CHOICES, prefill: firstPrefill, videoPrefill: firstVideoPrefill, characterPrefill: firstCharacter, gameAssetPrefill: firstGameAsset, model3dPrefill: firstModel3d, feed: firstFeed, now }: StudioViewProps & { feed: FeedData; now?: number }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [tool, setTool] = useState(firstTool);
  const [project, setProject] = useState(firstProject);
  const [filter, setFilter] = useState<FeedFilter>("all");
  const [type, setType] = useState(firstType);
  const [feed, setFeed] = useState(firstFeed);
  const [failed, setFailed] = useState(false);
  const [started, setStarted] = useState<FeedItem[]>([]);
  const [prefill, setPrefill] = useState<{ key: number; value?: PhotoPrefill }>({ key: 0, value: firstPrefill });
  const [videoPrefill, setVideoPrefill] = useState<{ key: number; value?: VideoPrefill }>({ key: 0, value: firstVideoPrefill });
  const [character, setCharacter] = useState<{ key: number; value?: CharacterPrefill }>({ key: 0, value: firstCharacter });
  const [gameAsset, setGameAsset] = useState<{ key: number; value?: GameAssetPrefill }>({ key: 0, value: firstGameAsset });
  const [model3d, setModel3d] = useState<{ key: number; value?: Model3dPrefill }>({ key: 0, value: firstModel3d });

  // Adres yalnız araç, proje ve tür süzgecini taşır; bir kerelik sorgular (örnek, dönüş karakteri) uygulanınca silinir. Durum `null`
  // verilir: Next'in kendi durumuyla yapılan yazım yönlendiricinin adresini güncellemez, `router.refresh()` eski sorguyu
  // geri getirirdi. İlk kuruluşta yazılmaz: bu efekt Next'in `replaceState`'i sarmasından önce çalışır, o an `null`
  // yazmak geçmiş kaydını bozar (Geri düğmesi çalışmaz).
  const address = useRef({ tool: firstTool, project: firstProject, type: firstType });
  useEffect(() => {
    if (address.current.tool === tool && address.current.project === project && address.current.type === type) return;
    address.current = { tool, project, type };
    window.history.replaceState(null, "", studioHref({ tool, project, type }));
  }, [tool, project, type]);

  // Uygulanan dolgu bırakılır: panel kapanıp açılınca taslağın üstüne yeniden yazılmasın. `key` değişmez.
  const prefilled = (next: ToolId) => {
    const clear = <T,>(old: { key: number; value?: T }) => ({ key: old.key, value: undefined });
    if (next === "photo") setPrefill(clear);
    else if (next === "video") setVideoPrefill(clear);
    else if (next === "character") setCharacter(clear);
    else if (next === "game-asset") setGameAsset(clear);
    else setModel3d(clear);
    window.history.replaceState(null, "", studioHref({ tool: next, project, type }));
  };

  // Aynı sayfadaki bağlantı (kartın "Buna benzer üret"i) görünümü yeniden kurmaz; yeni dolgu burada panele verilir.
  const lastPrefill = useRef({ photo: firstPrefill, video: firstVideoPrefill, character: firstCharacter, gameAsset: firstGameAsset, model3d: firstModel3d });
  useEffect(() => {
    const last = lastPrefill.current;
    const next = { photo: firstPrefill, video: firstVideoPrefill, character: firstCharacter, gameAsset: firstGameAsset, model3d: firstModel3d };
    lastPrefill.current = next;
    const fresh = (key: keyof typeof next) => Boolean(next[key]) && next[key] !== last[key];
    if (!(Object.keys(next) as (keyof typeof next)[]).some(fresh)) return;
    setTool(firstTool);
    setProject(firstProject);
    const bump = <T,>(value: T) => (old: { key: number }) => ({ key: old.key + 1, value });
    if (fresh("photo")) setPrefill(bump(firstPrefill));
    if (fresh("video")) setVideoPrefill(bump(firstVideoPrefill));
    if (fresh("character")) setCharacter(bump(firstCharacter));
    if (fresh("gameAsset")) setGameAsset(bump(firstGameAsset));
    if (fresh("model3d")) setModel3d(bump(firstModel3d));
  }, [firstPrefill, firstVideoPrefill, firstCharacter, firstGameAsset, firstModel3d]);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(feedUrl(project, filter, type), { cache: "no-store", signal });
      if (!response.ok) throw new Error(String(response.status));
      const data = (await response.json()) as FeedData;
      setFeed(data);
      // Akış getirdiyse ya da süzgeç onu göstermiyorsa (10 sn sonra) geçici kart düşer.
      setStarted((list) => list.filter((item) => !data.items.some((known) => known.id === item.id) && Date.now() - Date.parse(item.at) < 10_000));
      setFailed(false);
    } catch {
      if (!signal?.aborted) setFailed(true);
    }
    // Kart yazıları sunucuda çevrilir: dil değişince akış yeniden istenir.
  }, [project, filter, type, locale]);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    void load();
  }, [load]);
  useVisiblePoll(load, feed.running || started.length > 0, `${project}/${filter}/${type}`);

  // Karakter işi durum değiştirince (ana resim geldi, hata verdi) panelin karakter kutuları sunucudan yenilenir.
  const characterSignature = feed.items.filter((item) => item.kind === "character").map((item) => `${item.id}:${item.card}`).join();
  const lastSignature = useRef(characterSignature);
  useEffect(() => {
    if (lastSignature.current === characterSignature) return;
    lastSignature.current = characterSignature;
    router.refresh();
  }, [characterSignature, router]);

  const items = useMemo(() => [...started.filter((item) => (!type || item.kind === type) && !feed.items.some((known) => known.id === item.id)), ...feed.items], [started, feed.items, type]);
  const welcome = feed.empty && filter === "all" && !type && started.length === 0;

  const onStarted = (work: StartedWork) => {
    const said = work.title || work.input?.prompt || work.input?.topic;
    const title = typeof said === "string" && said ? said : work.kind && work.kind !== "photo" && work.kind !== "video" ? t(`common.tool.${work.kind}` as never) : t(work.kind === "video" ? "video-panel.title" : "studio.example.photo.title");
    setStarted((list) => [startedItem(work, project, title), ...list]);
    setFilter((current) => (current === "done" || current === "waiting" ? "all" : current));
    // Başlayan iş süzgecin dışında kalmasın.
    setType((current) => (current && current !== (work.kind ?? "photo") ? undefined : current));
    void load();
  };
  const openVideo = (source: VideoSource) => {
    setTool("video");
    setVideoPrefill((old) => ({ key: old.key + 1, value: { values: { source, ...(source === "topic" ? { topic: t("video-panel.example") } : {}) } } }));
  };
  // 01'in karakter, oyun varlığı ve 3D örnekleri: araç açılır, oyun ve 3D alanları da dolar.
  const openTool = (next: ToolId) => {
    setTool(next);
    if (next === "game-asset") setGameAsset((old) => ({ key: old.key + 1, value: { values: gameExample(t("studio.example.game.items")) } }));
    if (next === "model3d") setModel3d((old) => ({ key: old.key + 1, value: { values: modelExample(t("studio.example.model.prompt")) } }));
  };
  const choose = (id: string | undefined) => {
    setProject(id);
    setStarted([]);
  };

  return (
    <div className="flex min-h-[calc(100dvh-61px)] items-stretch text-kit text-kit-text max-[1100px]:pb-24">
      <AracRayi active={tool} onPick={setTool} />
      {tool === "photo" && (
        <div className={PANEL}>
          <PhotoPanel
            key={`${prefill.key}`}
            project={project}
            projects={projects}
            characters={characters}
            samples={samples}
            customs={video.customs}
            prefill={prefill.value}
            onPrefilled={() => prefilled("photo")}
            onStarted={onStarted}
            onClose={() => setTool(undefined)}
          />
        </div>
      )}
      {tool === "video" && (
        <div className={PANEL}>
          <VideoPanel
            key={`${videoPrefill.key}`}
            project={project}
            projects={projects}
            characters={characters}
            choices={video}
            samples={samples}
            prefill={videoPrefill.value}
            onPrefilled={() => prefilled("video")}
            onStarted={onStarted}
            onClose={() => setTool(undefined)}
          />
        </div>
      )}
      {tool === "character" && (
        <div className={PANEL}>
          <CharacterPanel key={`${character.key}`} project={project} projects={projects} samples={samples} customs={video.customs} prefill={character.value} onPrefilled={() => prefilled("character")} onStarted={onStarted} onClose={() => setTool(undefined)} />
        </div>
      )}
      {tool === "game-asset" && (
        <div className={PANEL}>
          <GameAssetPanel key={`${gameAsset.key}`} project={project} projects={projects} characters={characters} samples={samples} customs={video.customs} prefill={gameAsset.value} onPrefilled={() => prefilled("game-asset")} onStarted={onStarted} onClose={() => setTool(undefined)} />
        </div>
      )}
      {tool === "model3d" && (
        <div className={PANEL}>
          <Model3dPanel key={`${model3d.key}`} project={project} projects={projects} characters={characters} samples={samples} prefill={model3d.value} onPrefilled={() => prefilled("model3d")} onStarted={onStarted} onClose={() => setTool(undefined)} />
        </div>
      )}
      <div className={`flex min-w-0 flex-[999_1_560px] flex-col ${welcome ? "gap-7 px-10 pt-6 pb-12 max-[700px]:px-4" : "gap-[18px] px-6 pt-5 pb-8 max-[700px]:px-4"}`}>
        {/* Karşılama ekranının kendi başlığı var; akışta başlık yalnız ekran okuyucu içindir. */}
        {!welcome && <h1 className="sr-only">{t("common.nav.studio")}</h1>}
        <div className="flex flex-wrap items-center gap-3">
          <ProjeSecici projects={projects} value={project} onChange={choose} />
          {project && <Link href={projectHref(project)} className="kit-focus rounded px-1 py-3 text-kit-soft hover:text-kit-text">{t("studio.openProject")}</Link>}
          {!welcome && <FeedTypeFilter value={type} onChange={setType} />}
          {!welcome && <FeedFilters value={filter} onChange={setFilter} />}
        </div>
        {failed && <p role="alert" className="text-kit-small text-kit-red">{t("studio.feed.loadFailed")}</p>}
        {welcome
          ? <Welcome project={project} onPhotoExample={() => { setTool("photo"); setPrefill((old) => ({ key: old.key + 1, value: { values: { prompts: [t("studio.example.photo.prompt")] } } })); }} onVideo={openVideo} onTool={openTool} />
          : <Feed items={items} filter={filter} type={type} project={project} projects={projects} truncated={feed.truncated} onChanged={() => void load()} serverNow={now} />}
      </div>
    </div>
  );
}
