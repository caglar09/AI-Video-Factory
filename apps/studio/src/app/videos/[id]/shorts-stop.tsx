"use client";

import type { YoutubeCandidate } from "@ys/pipeline/light";
import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import type { MessageKey } from "../../../lib/i18n";
import { videoHref } from "../../../lib/routes";
import type { EpisodeResponse } from "../../../lib/types";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { asset, type Act } from "../../episodes/[id]/parts";
import { useI18n } from "../../locale-provider";
import { atTime, clock, frameAt, VideoHeader } from "./analysis-stop";

const LINK = "kit-focus inline-flex items-center gap-1 rounded text-kit-small text-kit-accent hover:underline";

function TimeLink({ url, fromMs, toMs }: { url: string; fromMs: number; toMs: number }) {
  return (
    <a href={atTime(url, fromMs)} target="_blank" rel="noreferrer" className={`${LINK} font-mono`}>
      {clock(fromMs)}–{clock(toMs)} <ExternalLink size={11} />
    </a>
  );
}

/**
 * "Short'ları seç" durağı (plan §6.15): puanlı adaylar kart olarak (dikey küçük resim, süre ve başlangıç, gerekçe);
 * seçilenlerden Short'lar yapılır. Sahne günlüğü ve kesilecek yerler "Bütün sahneler" altında.
 */
export function ShortsStop({ data, busy, act }: { data: EpisodeResponse; busy: boolean; act: Act }) {
  const { t } = useI18n();
  const { state } = data;
  const input = state.input.youtube!;
  const report = state.youtube?.report;
  const frames = state.youtube?.frames;
  const [picked, setPicked] = useState<string[]>([]);
  const [review, setReview] = useState(false);
  // Kutu analizin ayarıyla açılır: dokunulmazsa o ayar korunur, işaret değişirse seçim kazanır.
  const [music, setMusic] = useState(data.state.input.music !== false);
  // Aynı gönderimin kimliği başarıya kadar durur: yarıda kalan seçimi yeniden göndermek aynı Short'ları açmaz.
  const request = useRef<string>(undefined);
  const made = new Map((state.youtube?.shorts ?? []).map((s) => [s.candidate, s.episodeId]));
  const toggle = (id: string) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const make = async () => {
    request.current ??= `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    if (!(await act({ type: "make-shorts", candidates: picked, review, music, request: request.current }))) return;
    request.current = undefined;
    setPicked([]);
  };

  return (
    <div className="mx-auto box-border flex w-full max-w-[1360px] flex-col gap-5 px-6 pt-7 pb-10 text-kit max-[1100px]:px-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[20px]/[29px] font-semibold">{t("other-stops.youtube.title")}</h2>
        {report && (
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="size-4 accent-kit-accent" checked={review} onChange={(e) => setReview(e.target.checked)} /> {t("other-stops.youtube.review")}
            </label>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="size-4 accent-kit-accent" checked={music} onChange={(e) => setMusic(e.target.checked)} /> {t("other-stops.youtube.music")}
            </label>
            <Dugme look="primary" size={48} disabled={busy || !picked.length} onClick={() => void make()}>{t("other-stops.youtube.make", { n: picked.length })}</Dugme>
          </div>
        )}
      </div>
      <VideoHeader data={data} />
      {!report && <p className="text-kit-soft">{t("other-stops.youtube.notReady")}</p>}
      {report && (
        <>
          {report.candidates.length === 0 && <p className="text-kit-soft">{t("youtube.noCandidates")}</p>}
          <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,400px),1fr))]">
            {report.candidates.map((c) => (
              <li key={c.id} data-testid={`candidate-${c.id}`}>
                <Candidate c={c} url={input.url} frame={frameAt(frames, c.segments[0]!.fromMs)} episodeId={made.get(c.id)} picked={picked.includes(c.id)} onToggle={() => toggle(c.id)} />
              </li>
            ))}
          </ul>
          <details className="rounded-[18px] border border-kit-line bg-kit-card p-5" open={report.candidates.length === 0}>
            <summary className="kit-focus cursor-pointer rounded font-medium">{t("other-stops.youtube.all", { scenes: report.scenes.length, cuts: report.cuts.length })}</summary>
            <h3 className="mt-4 font-semibold">{t("other-stops.youtube.scenes")}</h3>
            <ul data-part="sahne-gunlugu" className="mt-2 flex flex-col gap-2">
              {report.scenes.map((s, i) => (
                <li key={i} className="flex gap-3 border-b border-kit-line pb-2 last:border-0">
                  {s.frameKey ? <img src={asset(s.frameKey)} alt="" className="h-[54px] w-24 flex-none rounded-lg object-cover" /> : <span className="h-[54px] w-24 flex-none rounded-lg bg-kit-field" />}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <TimeLink url={input.url} fromMs={s.fromSec * 1000} toMs={s.toSec * 1000} />
                      <span className="text-kit-small text-kit-soft" title={t("youtube.energy")}>
                        {"●".repeat(s.energy)}
                        {"○".repeat(5 - s.energy)}
                      </span>
                      {s.quality !== "good" && <span className="rounded-full border border-kit-red px-2 text-kit-small text-kit-red">{t(`youtube.quality.${s.quality}` as MessageKey)}</span>}
                    </div>
                    <p>{s.summary}</p>
                    {s.people && <p className="text-kit-small text-kit-soft">{s.people}</p>}
                    {s.onScreenText && <p className="text-kit-small text-kit-soft">“{s.onScreenText}”</p>}
                  </div>
                </li>
              ))}
            </ul>
            <h3 className="mt-4 font-semibold">{t("other-stops.youtube.cuts")}</h3>
            <ul data-part="kesilecekler" className="mt-2 flex flex-col gap-1.5">
              {report.cuts.map((c, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <TimeLink url={input.url} fromMs={c.fromSec * 1000} toMs={c.toSec * 1000} />
                  <span className="rounded-full border border-kit-line px-2 text-kit-small">{t(`youtube.cut.${c.reason}` as MessageKey)}</span>
                  <span className="text-kit-soft">{c.note}</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

function Candidate({ c, url, frame, episodeId, picked, onToggle }: { c: YoutubeCandidate; url: string; frame?: string; episodeId?: string; picked: boolean; onToggle: () => void }) {
  const { t } = useI18n();
  const first = c.segments[0]!;
  return (
    <Kart radius={16} tone={picked ? "attention" : "plain"}>
      <div className="flex h-full gap-3 p-3.5">
        <span className="aspect-[9/16] w-24 flex-none self-start overflow-hidden rounded-[10px] bg-kit-field">
          {frame && <img src={asset(frame)} alt="" className="size-full object-cover" style={{ objectPosition: `${first.focusX * 100}% 50%` }} />}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h3 className="font-semibold">{c.title}</h3>
          <p className="text-kit-small text-kit-soft">{t("other-stops.youtube.meta", { sec: Math.round(c.durationMs / 1000), at: clock(first.fromMs), parts: c.segments.length })} · {t("other-stops.youtube.score", { score: c.score })}</p>
          {c.hook && <p>“{c.hook}”</p>}
          <p className="text-kit-soft">{c.why}</p>
          <div className="flex flex-wrap gap-2">
            {c.segments.map((s, i) => <TimeLink key={i} url={url} fromMs={s.fromMs} toMs={s.toMs} />)}
          </div>
          <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
            {episodeId ? (
              <Link href={videoHref(episodeId)} className={LINK}>{t("youtube.open")}</Link>
            ) : (
              <label className="flex min-h-11 items-center gap-2 font-medium">
                <input type="checkbox" className="size-5 accent-kit-accent" checked={picked} onChange={onToggle} aria-label={t("other-stops.youtube.pick", { title: c.title })} /> {t("youtube.pick")}
              </label>
            )}
            <a href={atTime(url, first.fromMs)} target="_blank" rel="noreferrer" className={LINK}>
              {t("other-stops.youtube.watch")} <ExternalLink size={11} />
            </a>
          </div>
        </div>
      </div>
    </Kart>
  );
}
