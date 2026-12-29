"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { EpisodeResponse } from "../../../lib/types";
import type { Act } from "../../episodes/[id]/parts";
import { buttonClass, Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { Pencere } from "../../../ui/kit/dialog";
import { useI18n } from "../../locale-provider";
import { KonusanSesleri } from "./speaker-voices";
import { useVoiceNames } from "../../../ui/kit/voice-library";
import { offersVoice, VoiceChange } from "./voice-change";

type VoiceRef = { providerId?: string; voiceId?: string; speakers?: { speaker: string; providerId: string; voiceId?: string }[] };
type Render = { id: string; kind: "main" | "short"; at: string; version?: number; voice?: VoiceRef; sec?: number };
type Version = { n: number; at: string; current: boolean; pinned: boolean; rendered: boolean; voice?: VoiceRef };
type Voice = VoiceRef & { version: number; at: string; current: boolean; stale?: "text" | "pronunciation" | "plan" };
type View = { renders: Render[]; versions: Version[]; voices: Voice[] };
const TABS = ["voices", "versions", "videos"] as const;
type Tab = typeof TABS[number];

export function VersionPanel({ data, busy, act, projectId, onWatch, onWatchVersion, onListenVoice, onRestored }: { data: EpisodeResponse; busy: boolean; act: Act; projectId?: string; onWatch: (id: string) => void; onWatchVersion: (n: number) => void; onListenVoice: (n: number) => void; onRestored: () => void }) {
  const { t, fmt } = useI18n();
  const [tab, setTab] = useState<Tab>("voices");
  const [view, setView] = useState<View>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [confirm, setConfirm] = useState<number>();
  const [working, setWorking] = useState(false);
  const group = useId();
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const id = data.state.id;
  const revision = data.sourceRevision ?? data.revision;
  useEffect(() => {
    const controller = new AbortController();
    setView(undefined); setFailed(false);
    void fetch(`/api/episodes/${id}/versions`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => { if (!response.ok) throw new Error("versions"); return response.json() as Promise<View>; })
      .then((next) => { if (!controller.signal.aborted) setView(next); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id, revision, attempt]);
  const move = (event: KeyboardEvent, index: number) => {
    const next = event.key === "ArrowRight" ? (index + 1) % TABS.length : event.key === "ArrowLeft" ? (index + TABS.length - 1) % TABS.length : event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault(); setTab(TABS[next]!); buttons.current[next]?.focus();
  };
  const change = async (type: "restore-version" | "pin-version" | "unpin-version" | "use-voice", version: number) => {
    setWorking(true);
    try {
      if (await act({ type, version })) {
        setAttempt((n) => n + 1);
        if (type === "restore-version" || type === "use-voice") { setConfirm(undefined); onRestored(); }
      }
    } finally { setWorking(false); }
  };
  const pinned = view?.versions.filter((item) => item.pinned).length ?? 0;
  const date = (value: string) => Number.isNaN(Date.parse(value)) ? value : fmt.date(value);
  // Diyalog sesi konuşan konuşan yazılır: "Ada: ses". VoysLity kimliğinin adı biliniyorsa ad yazılır.
  const shownVoices: (VoiceRef | undefined)[] = [...(view?.versions ?? []).map((one) => one.voice), ...(view?.renders ?? []).map((one) => one.voice), ...(view?.voices ?? [])];
  const names = useVoiceNames(shownVoices.flatMap<{ providerId?: string; voiceId?: string } | undefined>((voice) => voice?.speakers ?? [voice]));
  const voiceText = (voice?: { providerId?: string; voiceId?: string }) => (voice?.voiceId && names[voice.voiceId]) || voice?.voiceId || voice?.providerId || "";
  const voiceName = (voice?: VoiceRef) => voice?.speakers
    ? voice.speakers.map((one) => `${data.state.input.dialogue?.speakers.find((s) => s.id === one.speaker)?.name ?? one.speaker}: ${voiceText(one)}`).join(", ")
    : voiceText(voice);
  return <Kart part="surumler">
    <div role="tablist" aria-label={t("video-stops.history.tabs")} className="flex gap-4 border-b border-kit-line">
      {TABS.map((name, index) => <button key={name} ref={(node) => { buttons.current[index] = node; }} type="button" role="tab" id={`${group}-${name}`} aria-controls={`${group}-panel`} aria-selected={tab === name} tabIndex={tab === name ? 0 : -1} onClick={() => setTab(name)} onKeyDown={(event) => move(event, index)} className={`kit-focus min-h-11 cursor-pointer border-b-2 ${tab === name ? "border-kit-accent font-semibold" : "border-transparent text-kit-soft"}`}>{t(`video-stops.history.${name}`)}</button>)}
    </div>
    <div role="tabpanel" id={`${group}-panel`} aria-labelledby={`${group}-${tab}`}>
      {failed ? <div role="alert"><p>{t("video-stops.history.failed")}</p><Dugme size={36} onClick={() => setAttempt((n) => n + 1)}>{t("common.retry")}</Dugme></div>
        : !view ? <p role="status">{t("video-stops.history.loading")}</p>
        : tab === "videos" ? !view.renders.length ? <p>{t("video-stops.history.noVideos")}</p> : <ul className="flex flex-col gap-3">
          {view.renders.map((render) => <li key={render.id} className="flex flex-wrap items-center gap-2 border-b border-kit-line pb-3">
            <div className="min-w-0 flex-1"><p className="font-semibold">{t(render.kind === "short" ? "video-stops.history.short" : "video-stops.history.video")}</p><p className="text-kit-small text-kit-soft">{[render.version ? t("video-stops.history.version", { n: render.version }) : "", voiceName(render.voice), render.sec ? fmt.duration(render.sec) : "", date(render.at)].filter(Boolean).join(" · ")}</p></div>
            <Dugme size={40} onClick={() => onWatch(render.id)}>{t("video-stops.history.watch")}</Dugme>
            <a className={buttonClass("secondary", 40)} href={`/api/episodes/${id}/renders/${encodeURIComponent(render.id)}?download`} download>{t("video-stops.history.download")}</a>
          </li>)}
        </ul> : tab === "versions" ? !view.versions.length ? <p>{t("video-stops.history.noVersions")}</p> : <>
          <ul className="flex flex-col gap-3">{view.versions.map((version) => <li key={version.n} className="flex flex-wrap items-center gap-2 border-b border-kit-line pb-3">
            <div className="min-w-0 basis-full"><p className="font-semibold">{t("video-stops.history.version", { n: version.n })}</p><p className="text-kit-small text-kit-soft">{[date(version.at), voiceName(version.voice), version.rendered ? t("video-stops.history.hasVideo") : ""].filter(Boolean).join(" · ")}</p></div>
            {version.current ? <span>{t("video-stops.history.isCurrent")}</span> : <><Dugme size={40} onClick={() => onWatchVersion(version.n)}>{t("video-stops.history.look")}</Dugme><Dugme size={40} disabled={busy || working} onClick={() => setConfirm(version.n)}>{t("video-stops.history.restore")}</Dugme></>}
            <button type="button" aria-label={t(version.pinned ? "video-stops.history.unpinLabel" : "video-stops.history.pinLabel", { n: version.n })} aria-pressed={version.pinned} disabled={busy || working || (!version.pinned && pinned >= 3)} onClick={() => void change(version.pinned ? "unpin-version" : "pin-version", version.n)} className="kit-focus min-h-10 min-w-10 cursor-pointer rounded-lg border border-kit-line disabled:opacity-40">{version.pinned ? "★" : "☆"}</button>
          </li>)}</ul><p className="mt-2 text-kit-small text-kit-soft">{t("video-stops.history.pinHint")}</p>
        </> : <div className="flex flex-col gap-3">
          {!view.voices.length ? <p>{t("video-stops.history.noVoices")}</p> : <ul className="flex flex-col gap-3">{view.voices.map((voice) => <li key={voice.version} className="flex flex-wrap items-center gap-2 border-b border-kit-line pb-3">
            <div className="min-w-0 basis-full"><p className="font-semibold break-words">{voiceName(voice) || t("video-stops.history.automatic")}</p><p className="text-kit-small text-kit-soft">{[voice.providerId, t("video-stops.history.version", { n: voice.version }), date(voice.at)].filter(Boolean).join(" · ")}</p>{voice.stale && <p className="text-kit-small text-kit-red">{t(`video-stops.history.stale.${voice.stale}`)}</p>}</div>
            <Dugme size={40} onClick={() => onListenVoice(voice.version)}>{t("video-stops.history.listen")}</Dugme>
            {voice.current ? <span>{t("video-stops.history.voiceCurrent")}</span> : <Dugme size={40} disabled={busy || working || Boolean(voice.stale)} onClick={() => void change("use-voice", voice.version)}>{t("video-stops.history.useVoice")}</Dugme>}
          </li>)}</ul>}
          <p className="text-kit-small text-kit-soft">{t("video-stops.history.voiceFree")}</p>
          {data.state.input.dialogue && <KonusanSesleri data={data} busy={busy || working} act={act} projectId={projectId} />}
          {offersVoice(data.state) && <VoiceChange data={data} busy={busy || working} act={act} projectId={projectId} defaultOpen={data.state.lastError?.stage === "voice"} />}
        </div>}
    </div>
    {confirm !== undefined && <Pencere open title={t("video-stops.history.restoreTitle", { n: confirm })} onClose={() => setConfirm(undefined)}>
      <p>{t("video-stops.history.restoreDetails")}</p><div className="flex flex-wrap justify-end gap-2"><Dugme onClick={() => setConfirm(undefined)}>{t("common.cancel")}</Dugme><Dugme look="primary" disabled={busy || working} onClick={() => void change("restore-version", confirm)}>{t("video-stops.history.restore")}</Dugme></div>
    </Pencere>}
  </Kart>;
}

export function OldRenderPlayer({ episodeId, renderId, onClose }: { episodeId: string; renderId: string; onClose: () => void }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  return <div className="flex flex-col gap-2"><div className="flex flex-wrap items-center justify-between gap-2"><p>{t("video-stops.history.watching")}</p><Dugme size={40} onClick={onClose}>{t("video-stops.history.current")}</Dugme></div>
    {failed ? <p role="alert">{t("video-stops.history.fileGone")}</p> : <video key={renderId} controls playsInline aria-label={t("video-stops.history.watching")} className="max-h-[70vh] w-full rounded-[18px] bg-black" src={`/api/episodes/${episodeId}/renders/${encodeURIComponent(renderId)}`} onError={() => setFailed(true)} />}
  </div>;
}
