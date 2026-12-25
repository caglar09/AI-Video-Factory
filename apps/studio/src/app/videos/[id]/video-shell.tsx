"use client";

import type { QualityIssue } from "@ys/pipeline/light";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { MessageKey } from "../../../lib/i18n";
import type { EpisodeResponse } from "../../../lib/types";
import { videoStopHref, VIDEO_STOP_TABS } from "../../../lib/routes";
import { currentStop, STOP_LABELS, stopsOf, stopStatus, videoKindOf, type StopId } from "../../../lib/stops";
import { DurakCizgisi } from "../../../ui/kit/stop-rail";
import { Dugme } from "../../../ui/kit/button";
import { useI18n } from "../../locale-provider";
import type { Act } from "../../episodes/[id]/parts";
import { AnalysisStop } from "./analysis-stop";
import { CastStop } from "./cast-stop";
import { DeleteVideo } from "./delete-video";
import { Details } from "./details";
import { DoneStop } from "./done-stop";
import { EditStop } from "./edit-stop";
import { FilmStop } from "./film-stop";
import { KeptDraftNotice } from "./kept-draft";
import { PreviewStop } from "./preview-stop";
import { ScriptStop } from "./script-stop";
import { ShortsStop } from "./shorts-stop";
import { StopStatus } from "./stop-status";
import { useEpisode } from "./use-episode";

export type ShellStop = StopId | "details";

/** Bitti'de seçilen bulgu Önizleme'de açılsın: sayfa değişirken sekmenin oturum belleğinde taşınır. */
const ISSUE_KEY = (id: string) => `ys.issue.${id}`;
const KIND_LABELS = { topic: "video-stops.kind.topic", footage: "footage.tab.footage", film: "film.tab", youtube: "youtube.tab" } as const satisfies Record<string, MessageKey>;

/** Onaylayınca iş sonraki durakta sürer; ilerleme, hata ve tutar sorusu orada görünür. */
const APPROVALS = ["approve-script", "approve-concept", "approve-preview"];
/** Sırası gelen durak bulunulan durağın ilerisindeyse o durak. */
function stopAhead(data: EpisodeResponse, stop: ShellStop): StopId | undefined {
  const ids = stopsOf(data.state).map((s) => s.id), now = currentStop(data.state, data.status);
  return ids.indexOf(now) > ids.indexOf(stop as StopId) ? now : undefined;
}

/**
 * Video çatısı (F16, ekran 08–11): başlık ve durak çizgisi, tek yoklayıcı, bekleme ve hata hâlleri. Yeni ekranı olan durak
 * kendini çizer (Senaryo, Kurgu, film, Kadro, Analiz, Short seçimi, Önizleme, Bitti, Ayrıntı).
 */
export function VideoShell({ id, stop, projectName, projectId }: { id: string; stop: ShellStop; projectName?: string; projectId?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const scene = params.get("scene") ?? undefined;
  const panel = VIDEO_STOP_TABS[stop];
  const { data, loadFailed, pending, error, act: send, reload } = useEpisode(id, panel);
  const [approvedHere, setApprovedHere] = useState(false);
  const act: Act = useCallback(async (action, onBody) => {
    const ok = await send(action, onBody);
    if (ok && APPROVALS.includes(String(action.type))) setApprovedHere(true);
    return ok;
  }, [send]);
  // Bu sayfada verilen onaydan sonra sıradaki durağa geçilir; kendiliğinden ilerleyen iş sayfayı değiştirmez.
  const ahead = data && approvedHere ? stopAhead(data, stop) : undefined;
  useEffect(() => { if (ahead) router.push(videoStopHref(id, ahead)); }, [ahead, id, router]);
  const [issue, setIssue] = useState<QualityIssue>();

  useEffect(() => {
    if (stop !== "preview") return;
    const saved = sessionStorage.getItem(ISSUE_KEY(id));
    if (!saved) return;
    sessionStorage.removeItem(ISSUE_KEY(id));
    setIssue(JSON.parse(saved) as QualityIssue);
  }, [id, stop]);

  const connection = loadFailed && (
    <div role="alert" className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-3 px-6 pt-5 text-kit-red max-[1100px]:px-4">
      <p>{t(data ? "episode.stale" : "episode.loadFailed")}</p>
      <Dugme size={40} onClick={() => void reload()}>{t("common.retry")}</Dugme>
    </div>
  );
  if (!data) return <div className="text-kit text-kit-text">{connection || <p className="mx-auto max-w-[1360px] px-6 pt-7 text-kit-soft">{t("common.loading")}</p>}</div>;

  const { state, status } = data;
  const kind = videoKindOf(state.input);
  const now = currentStop(state, status);
  const busy = pending || status.status === "running" || data.job?.status === "running";
  const minutes = Math.round(state.input.targetSec / 60);
  const length = minutes >= 1 ? t("video-stops.minutes", { n: minutes }) : t("video-stops.seconds", { n: state.input.targetSec });
  const sub = [t(KIND_LABELS[kind]), length, ...(projectName ? [t("video-stops.project", { name: projectName })] : [])].join(", ");
  const stops = stopsOf(state).map((s) => {
    const at = stopStatus(state, s.id, status, data.hasVideo);
    return { id: s.id, label: t(STOP_LABELS[s.id]), done: at === "done", href: at === "locked" ? undefined : videoStopHref(id, s.id) };
  });
  // Bitti'de müzik ya da efekt değişince yeni video burada beklenir: ilerleme ve "Devam et" eski videonun üstünde durur.
  const remaking = stop === "done" && stopStatus(state, stop, status, data.hasVideo) === "open";
  const detailsHref = videoStopHref(id, "details");
  const scriptStop = kind === "footage" ? "edit" : "script";
  const openScene = (sceneId: string) => router.push(videoStopHref(id, scriptStop, { scene: sceneId }));
  const inspectIssue = (picked: QualityIssue) => { sessionStorage.setItem(ISSUE_KEY(id), JSON.stringify(picked)); router.push(videoStopHref(id, "preview")); };
  const ready = data.panel === panel;

  let body: React.ReactNode;
  if (!ready) body = <p className="mx-auto max-w-[1360px] px-6 pt-7 text-kit-soft">{t("common.loading")}</p>;
  else if (stop === "details") body = <Details data={data} busy={busy} act={act} />;
  else if (stop === "script" || stop === "edit") {
    const Text = kind === "footage" ? EditStop : kind === "film" ? FilmStop : ScriptStop;
    body = <Text key={id} data={data} busy={busy} act={act} focusScene={scene} />;
  }
  else if (stop === "cast") body = <CastStop key={id} data={data} busy={busy} act={act} projectId={projectId} />;
  else if (stop === "preview") body = <PreviewStop key={id} data={data} busy={busy} act={act} issue={issue} onScene={openScene} doneHref={videoStopHref(id, "done")} projectId={projectId} />;
  else if (stop === "done") {
    const atText = params.get("at"), at = Number(atText);
    body = <DoneStop key={id} data={data} busy={busy} act={act} projectId={projectId} onInspect={inspectIssue} onScene={openScene} initialOutput={params.get("output") === "short" ? "short" : "main"} initialTime={atText !== null && Number.isFinite(at) && at >= 0 ? at : undefined} />;
  }
  else if (stop === "analysis") body = <AnalysisStop data={data} />;
  else body = <ShortsStop key={id} data={data} busy={busy} act={act} />;

  return (
    <div className="min-h-full bg-kit-ground text-kit text-kit-text">
      <DurakCizgisi title={state.story?.title ?? state.input.topic} sub={sub} stops={stops} active={stop === "details" ? "" : stop} detailsHref={detailsHref} detailsActive={stop === "details"} />
      {connection}
      {error && <p role="alert" className="mx-auto max-w-[1360px] px-6 pt-5 text-kit-red max-[1100px]:px-4">{error}</p>}
      {(stop === now || remaking) && <StopStatus data={data} busy={busy} act={act} detailsHref={detailsHref} onSeeShots={() => router.push(videoStopHref(id, "preview"))} />}
      {state.keptDraft && (stop === "preview" || (stop === "done" && state.keptDraft.rendered)) && <KeptDraftNotice data={data} busy={busy} act={act} />}
      {/* Yarıda kalan, hata veren ve onay bekleyen video buradan silinir; biten video Kütüphane'den ve Stüdyo kartından. */}
      {!busy && status.status !== "done" && <DeleteVideo id={id} title={state.story?.title ?? state.input.topic} />}
      {body}
    </div>
  );
}
