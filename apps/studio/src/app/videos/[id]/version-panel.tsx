"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { EpisodeResponse } from "../../../lib/types";
import type { Act } from "../../episodes/[id]/parts";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { Pencere } from "../../../ui/kit/dialog";
import { useI18n } from "../../locale-provider";

type Render = { id: string; kind: "main" | "short"; at: string; version?: number; voice?: { providerId?: string; voiceId?: string }; sec?: number };
type Version = { n: number; at: string; current: boolean; pinned: boolean; rendered: boolean; voice?: { providerId?: string; voiceId?: string } };
type View = { renders: Render[]; versions: Version[]; voices: unknown[] };
const TABS = ["voices", "versions", "videos"] as const;
type Tab = typeof TABS[number];

export function VersionPanel({ data, busy, act, onWatch, onWatchVersion, onRestored }: { data: EpisodeResponse; busy: boolean; act: Act; onWatch: (id: string) => void; onWatchVersion: (n: number) => void; onRestored: () => void }) {
  const { t } = useI18n();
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
  const change = async (type: "restore-version" | "pin-version" | "unpin-version", version: number) => {
    setWorking(true);
    try {
      if (await act({ type, version })) {
        setAttempt((n) => n + 1);
        if (type === "restore-version") { setConfirm(undefined); onRestored(); }
      }
    } finally { setWorking(false); }
  };
  const pinned = view?.versions.filter((item) => item.pinned).length ?? 0;
  return <Kart part="surumler">
    <div role="tablist" aria-label={t("history.tabs")} className="flex gap-4 border-b border-kit-line">
      {TABS.map((name, index) => <button key={name} ref={(node) => { buttons.current[index] = node; }} type="button" role="tab" id={`${group}-${name}`} aria-controls={`${group}-panel`} aria-selected={tab === name} tabIndex={tab === name ? 0 : -1} onClick={() => setTab(name)} onKeyDown={(event) => move(event, index)} className={`kit-focus min-h-11 cursor-pointer border-b-2 ${tab === name ? "border-kit-accent font-semibold" : "border-transparent text-kit-soft"}`}>{t(`history.${name}`)}</button>)}
    </div>
    <div role="tabpanel" id={`${group}-panel`} aria-labelledby={`${group}-${tab}`}>
      {failed ? <div role="alert"><p>{t("history.failed")}</p><Dugme size={36} onClick={() => setAttempt((n) => n + 1)}>{t("common.retry")}</Dugme></div>
        : !view ? <p role="status">{t("history.loading")}</p>
        : tab === "videos" ? !view.renders.length ? <p>{t("history.noVideos")}</p> : <ul className="flex flex-col gap-3">
          {view.renders.map((render) => <li key={render.id} className="flex flex-wrap items-center gap-2 border-b border-kit-line pb-3">
            <div className="min-w-0 flex-1"><p className="font-semibold">{t(render.kind === "short" ? "history.short" : "history.video")}</p><p className="text-kit-small text-kit-soft">{[render.version ? t("history.version", { n: render.version }) : "", render.voice?.voiceId ?? render.voice?.providerId ?? "", render.at].filter(Boolean).join(" · ")}</p></div>
            <Dugme size={40} onClick={() => onWatch(render.id)}>{t("history.watch")}</Dugme>
            <Dugme size={40} href={`/api/episodes/${id}/renders/${encodeURIComponent(render.id)}?download`}>{t("history.download")}</Dugme>
          </li>)}
        </ul> : tab === "versions" ? !view.versions.length ? <p>{t("history.noVersions")}</p> : <>
          <ul className="flex flex-col gap-3">{view.versions.map((version) => <li key={version.n} className="flex flex-wrap items-center gap-2 border-b border-kit-line pb-3">
            <div className="min-w-0 flex-1"><p className="font-semibold">{t("history.version", { n: version.n })}</p><p className="text-kit-small text-kit-soft">{[version.at, version.voice?.voiceId ?? version.voice?.providerId ?? "", version.rendered ? t("history.hasVideo") : ""].filter(Boolean).join(" · ")}</p></div>
            {version.current ? <span>{t("history.isCurrent")}</span> : <><Dugme size={40} onClick={() => onWatchVersion(version.n)}>{t("history.look")}</Dugme><Dugme size={40} disabled={busy || working} onClick={() => setConfirm(version.n)}>{t("history.restore")}</Dugme></>}
            <button type="button" aria-label={t(version.pinned ? "history.unpinLabel" : "history.pinLabel", { n: version.n })} aria-pressed={version.pinned} disabled={busy || working || (!version.pinned && pinned >= 3)} onClick={() => void change(version.pinned ? "unpin-version" : "pin-version", version.n)} className="kit-focus min-h-10 min-w-10 cursor-pointer rounded-lg border border-kit-line disabled:opacity-40">{version.pinned ? "★" : "☆"}</button>
          </li>)}</ul><p className="mt-2 text-kit-small text-kit-soft">{t("history.pinHint")}</p>
        </> : <p>{t("history.noVoices")}</p>}
    </div>
    {confirm !== undefined && <Pencere open title={t("history.restoreTitle", { n: confirm })} onClose={() => setConfirm(undefined)}>
      <p>{t("history.restoreDetails")}</p><div className="flex flex-wrap justify-end gap-2"><Dugme onClick={() => setConfirm(undefined)}>{t("common.cancel")}</Dugme><Dugme look="primary" disabled={busy || working} onClick={() => void change("restore-version", confirm)}>{t("history.restore")}</Dugme></div>
    </Pencere>}
  </Kart>;
}

export function OldRenderPlayer({ episodeId, renderId, onClose }: { episodeId: string; renderId: string; onClose: () => void }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  return <div className="flex flex-col gap-2"><div className="flex flex-wrap items-center justify-between gap-2"><p>{t("history.watching")}</p><Dugme size={40} onClick={onClose}>{t("history.current")}</Dugme></div>
    {failed ? <p role="alert">{t("history.fileGone")}</p> : <video key={renderId} controls playsInline aria-label={t("history.watching")} className="max-h-[70vh] w-full rounded-[18px] bg-black" src={`/api/episodes/${episodeId}/renders/${encodeURIComponent(renderId)}`} onError={() => setFailed(true)} />}
  </div>;
}
