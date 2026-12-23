"use client";

import { Captions, Download, Film, GraduationCap, Image as ImageIcon, RefreshCw, Stethoscope } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { RenderAuditCard } from "./render-audit-card";
import { StyleComparisonCard } from "./style-comparison-card";
import { QualityIssueBoard } from "./quality-issue-board";
import { qualityVersion } from "../../../lib/review";
import type { QualityIssue } from "@ys/pipeline/light";
import { stylePackOf } from "@ys/core/styles";
import { shotPasses } from "@ys/core/rules";
import { TYPOGRAPHY_PAIRS } from "@ys/core/typography";
import type { MessageKey } from "../../../lib/i18n";
import type { EpisodeResponse } from "../../../lib/types";
import { VOICES } from "../../../lib/voices";
import { useI18n } from "../../locale-provider";
import { kindLabel } from "../../../lib/episode-kind";
import { asset, Bar, Stat, modeOf, type Act } from "./parts";
import { spentText, unpricedOf } from "../../../lib/limit.ts";

export function OverviewTab({ data, busy = false, act, onInspectIssue, onScene }: { data: EpisodeResponse; busy?: boolean; act?: Act; onInspectIssue?: (issue: QualityIssue) => void; onScene?: (id: string) => void }) {
  const { t, fmt } = useI18n();
  const { usd, duration } = fmt;
  const { state } = data;
  const video = useRef<HTMLVideoElement>(null);
  const shortVideo = useRef<HTMLVideoElement>(null);
  const seekOutput = (target: "main" | "short", seconds: number) => {
    const player = target === "short" ? shortVideo.current : video.current;
    if (player) player.currentTime = seconds;
  };
  const videoSec = Object.values(state.voice ?? {}).reduce((n, v) => n + v.durationMs, 0) / 1000;
  const totalUsd = data.actual.byStage.reduce((n, g) => n + g.micros, 0) / 1_000_000;
  const unpriced = unpricedOf(data.actual.byStage);
  const prodSec = Object.values(state.stats ?? {}).reduce((n, s) => n + (s?.durationMs ?? 0), 0) / 1000;
  const firstShot = state.shots?.[0]?.id;
  const poster = firstShot && (state.keyframes?.[firstShot] ?? state.stills?.[firstShot])?.key;
  const src = state.render ? `/api/episodes/${state.id}/video?v=${encodeURIComponent(state.render.at)}` : undefined;

  return (
    <div className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid min-w-0 content-start gap-4">
        {src ? (
          <video
            ref={video}
            src={src}
            // Küçük resim varsa oynatıcının kapağı o (YouTube'daki gibi); yoksa ilk çekimin karesi.
            poster={state.render?.thumbnail ? `${src}&thumb` : poster ? asset(poster) : undefined}
            controls
            className="aspect-video w-full rounded-xl border border-line bg-black"
          />
        ) : (
          <div className="grid aspect-video place-items-center rounded-xl border border-dashed border-line bg-panel-2/30 p-6 text-center text-sm text-muted">
            <div>
              <Film size={28} className="mx-auto mb-2 opacity-50" />
              {t("ov.noVideo")}
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label={t("video.length")} value={videoSec ? duration(videoSec) : "—"} />
          <Stat label={t("video.total")} value={spentText(t, usd, totalUsd, unpriced)} />
          <Stat label={t("video.perMin")} value={videoSec > 0 ? spentText(t, usd, totalUsd / (videoSec / 60), unpriced) : "—"} />
          <Stat label={t("video.prodTime")} value={prodSec ? duration(prodSec) : "—"} />
        </div>
        {src && (
          <div className="flex flex-wrap items-center gap-3">
            <a className="btn-ghost" href={`${src}&download`}>
              <Download size={16} /> {t("video.download")}
            </a>
            <a className="btn-ghost" href={`${src}&srt`}>
              <Captions size={16} /> {t("video.srt")}
            </a>
            {state.render?.thumbnail && (
              <a className="btn-ghost" href={`${src}&thumb&download`}>
                <ImageIcon size={16} /> {t("video.thumbnail")}
              </a>
            )}
            {act && (
              <label className="flex items-center gap-2 text-sm" title={t("form.captions.hint")}>
                <input
                  type="checkbox"
                  checked={state.input.captions !== false}
                  disabled={busy}
                  onChange={(e) => act({ type: "set-captions", enabled: e.target.checked })}
                />
                {t("video.captions")}
              </label>
            )}
            {act && state.input.motionMode === "vector" && (
              <label className="flex items-center gap-2 text-sm" title={t("form.sfx.hint")}>
                <input
                  type="checkbox"
                  checked={state.input.sfx !== false}
                  disabled={busy}
                  onChange={(e) => act({ type: "set-sfx", enabled: e.target.checked })}
                />
                {t("video.sfx")}
              </label>
            )}
            {act && state.input.motionMode === "vector" && (
              <label className="flex items-center gap-2 text-sm" title={t("video.world.hint")}>
                <input
                  type="checkbox"
                  checked={state.input.world === true}
                  disabled={busy}
                  onChange={(e) => act({ type: "set-world", enabled: e.target.checked })}
                />
                {t("video.world")}
              </label>
            )}
            {act && (
              <label className="flex items-center gap-2 text-sm" title={t("form.music.hint")}>
                <input
                  type="checkbox"
                  checked={state.input.music !== false}
                  disabled={busy}
                  onChange={(e) => act({ type: "set-music", enabled: e.target.checked })}
                />
                {t("video.music")}
              </label>
            )}
            {act && state.input.width > state.input.height && (
              <label className="flex items-center gap-2 text-sm" title={t("form.short.hint")}>
                <input
                  type="checkbox"
                  checked={state.input.short !== false}
                  disabled={busy}
                  onChange={(e) => act({ type: "set-short", enabled: e.target.checked })}
                />
                {t("video.short")}
              </label>
            )}
            {act && (!state.done.render || (state.done.package && !state.done.short)) && (
              // Altyazı/ses/Short ayarı değişti: yalnız render ve Short yeniden çalışır (ücretsiz).
              <button className="btn-primary" disabled={busy} onClick={() => act({ type: "resume" })}>
                <RefreshCw size={16} /> {t("video.rerender")}
              </button>
            )}
          </div>
        )}
        {src && state.short && (
          <section className="card flex flex-wrap items-start gap-4 p-4">
            <video ref={shortVideo} src={`${src}&vshort=${encodeURIComponent(state.short.at)}&short`} controls className="aspect-[9/16] w-48 rounded-lg border border-line bg-black" />
            <div className="grid gap-2 text-sm">
              <h3 className="font-semibold">{t("video.short")}</h3>
              <p className="text-muted">{t("video.short.info", { sec: state.short.sec, scenes: state.short.scenes.join(", ") })}</p>
              <a className="btn-ghost" href={`${src}&short&download`}>
                <Download size={16} /> {t("video.download")}
              </a>
            </div>
          </section>
        )}
        <RenderAuditCard state={state} busy={busy} act={act} onSeek={(seconds) => seekOutput("main", seconds)} />
        <RenderAuditCard state={state} busy={busy} act={act} target="short" onSeek={(seconds) => seekOutput("short", seconds)} />
        <StyleComparisonCard state={state} busy={busy} act={act} onSeek={(seconds) => seekOutput("main", seconds)} />
        <QualityIssueBoard id={state.id} busy={busy} version={qualityVersion(data)} onSeek={seekOutput} onInspect={onInspectIssue} onScene={onScene} />
        {state.render?.research && <section className="card space-y-2 p-4"><h3 className="font-semibold">{t("research.frozen")}</h3><p className="text-sm text-muted">{t("research.count", { sources: state.render.research.sources, claims: state.render.research.claims, unresolved: state.render.research.unresolved })}</p><p className="text-xs text-muted">{t("research.frozenHint")}</p><a className="btn-ghost" href={`/api/episodes/${state.id}/research?render`} download>{t("research.download")}</a></section>}
        {Boolean(state.render?.archiveSources?.length) && <section className="card min-w-0 space-y-2 p-4" aria-label={t("archive.used")}>
          <h3 className="font-semibold">{t("archive.used")}</h3>
          <ul className="space-y-2 text-sm">{[...new Map(state.render!.archiveSources!.map((u) => [u.source.id, u.source])).values()].slice(0, 12).map((source) => <li key={source.id} className="break-words"><a href={source.sourceUrl} target="_blank" rel="noreferrer" className="text-accent underline">{source.title}</a><span className="text-muted"> · {source.creator}</span></li>)}</ul>
          <a className="btn-ghost" href={`/api/episodes/${state.id}/sources`} download>{t("archive.download")}</a>
        </section>}
        {state.package && <PackageCard pkg={state.package} shortTitle={state.short?.title} />}
        <Review data={data} />
      </div>
      <Facts data={data} />
    </div>
  );
}

const LESSON_PREVIEW = 5;

/** Yayın paketi: YouTube'a yüklerken kopyalanacak başlık, açıklama (bölümler ve hashtag'lerle) ve etiketler. */
function PackageCard({ pkg, shortTitle }: { pkg: NonNullable<EpisodeResponse["state"]["package"]>; shortTitle?: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<string>();
  const copy = (key: string, text: string) => {
    void navigator.clipboard.writeText(text).then(() => setCopied(key));
  };
  const field = (key: string, label: string, text: string, rows = 1) => (
    <label className="grid gap-1 text-sm">
      <span className="flex items-center justify-between">
        <span className="text-muted">{label}</span>
        <button type="button" className="btn-ghost" onClick={() => copy(key, text)}>
          {copied === key ? t("video.package.copied") : t("video.package.copy")}
        </button>
      </span>
      {rows > 1 ? <textarea readOnly rows={rows} className="field" value={text} /> : <input readOnly className="field" value={text} />}
    </label>
  );
  return (
    <section className="card grid gap-3 p-4">
      <h3 className="font-semibold">{t("video.package")}</h3>
      {field("title", t("video.package.title"), pkg.title)}
      {field("description", t("video.package.description"), pkg.description, 8)}
      {field("tags", t("video.package.tags"), pkg.tags.join(", "))}
      {shortTitle && field("short", t("video.short.title"), shortTitle)}
    </section>
  );
}

export function Review({ data }: { data: EpisodeResponse }) {
  const { t } = useI18n();
  const [allLessons, setAllLessons] = useState(false);
  const { state } = data;
  const review = state.review;
  if (!review) {
    return (
      <Panel icon={<GraduationCap size={16} />} title={t("ov.review")}>
        <p className="text-sm text-muted">{t("ov.noReview")}</p>
      </Panel>
    );
  }
  const shots = Object.values(review.shots);
  const avg = shots.length ? shots.reduce((n, s) => n + s.score, 0) / shots.length : 0;
  // Kontrol listeli kayıtta 8 barajı, eski genel puanlı kayıtta eski sınır.
  const weak = shots.filter((s) => (s.checks ? !shotPasses(s) : s.score < 6)).length;
  const counts = new Map<string, number>();
  for (const s of shots) for (const i of s.issues) counts.set(i.type, (counts.get(i.type) ?? 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const max = top[0]?.[1] ?? 1;
  return (
    <Panel icon={<GraduationCap size={16} />} title={t("ov.review")}>
      <div className="grid gap-5 md:grid-cols-[180px_1fr]">
        <div className="grid content-start gap-3">
          <div>
            <div className="label">{t("ov.avg")}</div>
            <div className={`text-3xl font-semibold tabular-nums ${avg >= 7 ? "text-ok" : avg >= 5 ? "text-accent" : "text-bad"}`}>
              {avg.toFixed(1)}
              <span className="text-base text-muted">/10</span>
            </div>
            <Bar value={avg * 10} tone={avg >= 7 ? "bg-ok" : avg >= 5 ? "bg-accent" : "bg-bad"} className="mt-2" />
          </div>
          <div className="text-sm text-muted">
            {t("ov.weak")}: <span className="font-medium text-white">{weak}</span> / {shots.length}
          </div>
          {state.draftReview && (
            <div className="text-xs text-muted">
              {t("prod.draft", {
                avg: state.draftReview.avg.toFixed(1),
                n: state.draftReview.revisedScenes.length,
              })}
            </div>
          )}
        </div>
        <div>
          <div className="label">{t("ov.issues")}</div>
          <ul className="grid gap-1.5">
            {top.map(([type, n]) => (
              <li key={type} className="grid grid-cols-[150px_1fr_32px] items-center gap-2 text-[13px]">
                <span className="truncate font-mono text-xs text-muted">{type}</span>
                <Bar value={(n / max) * 100} tone="bg-bad/70" />
                <span className="text-right text-xs tabular-nums">{n}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {review.lessons.length > 0 && (
        <div className="mt-5">
          <div className="label">
            {t("ov.lessons")} ({review.lessons.length})
          </div>
          <ul className="grid gap-1.5 text-sm">
            {(allLessons ? review.lessons : review.lessons.slice(0, LESSON_PREVIEW)).map((l, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-0.5 h-fit shrink-0 rounded bg-panel-2 px-1.5 text-[11px] text-muted">
                  {t(`lessons.target.${l.target}` as MessageKey)}
                </span>
                <span className="leading-snug">{l.rule}</span>
              </li>
            ))}
          </ul>
          {review.lessons.length > LESSON_PREVIEW && (
            <button className="mt-2 text-xs text-muted hover:text-white" onClick={() => setAllLessons(!allLessons)}>
              {allLessons ? t("ov.less") : t("ov.more", { n: review.lessons.length - LESSON_PREVIEW })}
            </button>
          )}
        </div>
      )}
      {state.scriptNotes && state.scriptNotes.length > 0 && (
        <details className="mt-5">
          <summary className="flex cursor-pointer items-center gap-2 text-sm text-muted">
            <Stethoscope size={14} /> {t("ov.scriptNotes")} ({state.scriptNotes.length})
          </summary>
          <ul className="mt-2 grid list-disc gap-1 pl-5 text-sm text-muted">
            {state.scriptNotes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </details>
      )}
    </Panel>
  );
}

export function Facts({ data }: { data: EpisodeResponse }) {
  const { t, fmt, locale } = useI18n();
  const { state } = data;
  const { input } = state;
  const mode = modeOf(input);
  const pack = stylePackOf(state.style?.pack);
  const voice = VOICES.find((v) => v.id === (input.voiceId ?? ""));
  const typography = state.render?.typography && TYPOGRAPHY_PAIRS[state.render.typography.pair];
  const rows: [string, ReactNode][] = [
    [t("fact.topic"), input.topic],
    [t("fact.lang"), input.lang.toUpperCase()],
    [t("fact.target"), fmt.duration(input.targetSec)],
    [t("fact.motion"), t(kindLabel(input))],
    ...(pack ? [[t("fact.pack"), pack.name[locale]] as [string, ReactNode]] : []),
    ...(mode === "vector" ? [[t("fact.line"), t(`line.${input.lineStyle ?? pack?.lineStyle ?? "outline"}` as MessageKey)] as [string, ReactNode]] : []),
    [t("fact.tier"), t(`form.tier.${input.tier}` as MessageKey)],
    // Anlatımsız film ve footage Short'unda ses yok.
    [t("fact.voice"), (input.motion && !input.motion.narration) || (input.footage && !input.footage.narration) ? "—" : voice ? t(voice.label) : (state.voiceProviderId ?? "—")],
    ...(typography ? [[t("fact.typography"), `${typography.heading.family} / ${typography.body.family}`] as [string, ReactNode]] : []),
    [t("fact.created"), fmt.date(state.createdAt)],
    [
      t("fact.id"),
      <span key="id" className="font-mono text-[11px] break-all">
        {state.id}
      </span>,
    ],
  ];
  return (
    <Panel title={t("ov.facts")}>
      <dl className="grid gap-2.5 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[100px_1fr] gap-2">
            <dt className="text-muted">{k}</dt>
            <dd className="min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
      {state.style && (
        <div className="mt-4 flex gap-1">
          {state.style.palette.map((c) => (
            <span key={c} title={c} className="h-5 flex-1 rounded border border-line" style={{ background: c }} />
          ))}
        </div>
      )}
    </Panel>
  );
}

function Panel({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="h-fit rounded-xl border border-line bg-panel-2/30 p-4">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
        {icon && <span className="text-muted">{icon}</span>}
        {title}
      </h3>
      {children}
    </section>
  );
}
