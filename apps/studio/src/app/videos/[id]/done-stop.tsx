"use client";

import type { QualityIssue } from "@ys/pipeline/light";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fontChoiceOf, videoFonts, type FontValue } from "../../../lib/font-choice";
import { resultHref, toolHref, videoHref } from "../../../lib/routes";
import type { EpisodeResponse } from "../../../lib/types";
import { buttonClass, Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { YaziTipiSatiri } from "../../../ui/kit/font-picker";
import { grabFrame, saveFrame } from "../../../ui/kit/frame-grab";
import { Anahtar } from "../../../ui/kit/switch";
import { useI18n } from "../../locale-provider";
import { asset, modeOf, type Act } from "../../episodes/[id]/parts";
import { clock, DonePlayer } from "./done-player";
import { FinalCheck } from "./final-check";
import { AltyaziKelimeleri } from "./subtitle-words";
import { OldRenderPlayer, VersionPanel } from "./version-panel";

const TimelinePlayer = dynamic(() => import("../../episodes/[id]/timeline-player"), { ssr: false });

type Output = "main" | "short";
type Setting = "captions" | "music" | "sfx" | "world";
const ACTIONS: Record<Setting, string> = { captions: "set-captions", music: "set-music", sfx: "set-sfx", world: "set-world" };
const CHAPTER = /^(?:(\d+):)?(\d{1,2}):(\d{2})\s+(.+)$/;

/** Açıklamadaki bölüm satırları ("0:42 Başlık"); YouTube ile aynı biçim. */
export function chaptersOf(description: string): { at: number; label: string }[] {
  return description.split("\n").flatMap((line) => {
    const match = CHAPTER.exec(line.trim());
    return match ? [{ at: Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]), label: match[4]! }] : [];
  });
}

/** Son üretimin yeniden çıkarma süresi (dakika); hiç ölçülmediyse undefined. */
function remakeMinutes(state: EpisodeResponse["state"], timeline: boolean): number | undefined {
  const ms = [...(timeline ? ["timeline" as const] : []), "render" as const, "short" as const].reduce((sum, stage) => sum + (state.stats?.[stage]?.durationMs ?? 0), 0);
  return ms ? Math.max(1, Math.round(ms / 60_000)) : undefined;
}

/**
 * Bitti durağı (ekran 11, F20): solda oynatıcı, son kontrol ve yayın metinleri; sağda indirmeler, küçük değişiklikler ve
 * sıradaki adım. Anahtarlar burada toplanır ve tek "uygula" ile gönderilir: yeniden çıkarma işi bir kez açılır.
 */
export function DoneStop({ data, busy, act, projectId, onInspect, onScene, initialOutput, initialTime }: {
  data: EpisodeResponse;
  busy: boolean;
  act: Act;
  projectId?: string;
  initialOutput?: Output;
  initialTime?: number;
  onInspect: (issue: QualityIssue) => void;
  onScene: (id: string) => void;
}) {
  const { t, fmt } = useI18n();
  const { state } = data;
  const render = state.render;
  const video = useRef<HTMLVideoElement>(null);
  const grabBar = useRef<HTMLDivElement>(null);
  const pending = useRef<number>(initialOutput === "short" && !state.short ? undefined : initialTime);
  const [output, setOutput] = useState<Output>(initialOutput ?? "main");
  const [oldRender, setOldRender] = useState<string>();
  const [savedVersion, setSavedVersion] = useState<number>();
  const [listening, setListening] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState<number>();
  const [size, setSize] = useState<number>();
  const [hasSubtitles, setHasSubtitles] = useState(false);
  const [grab, setGrab] = useState<{ status: "open" | "saving" | "failed"; error?: string } | { status: "saved"; id: string }>();

  const base = `/api/episodes/${state.id}/video`;
  const src = render ? `${base}?v=${encodeURIComponent(render.at)}` : "";
  const short = state.short;
  const shown: Output = output === "short" && short ? "short" : "main";
  const playing = shown === "short" ? `${src}&vshort=${encodeURIComponent(short!.at)}&short` : src;

  // Dosya boyu tek baytlık aralık isteğinin cevabından okunur ("bytes 0-0/12345").
  useEffect(() => {
    if (!src) return;
    let live = true;
    void fetch(src, { headers: { range: "bytes=0-0" } })
      .then((response) => Number(response.headers.get("content-range")?.split("/")[1]))
      .then((bytes) => { if (live && bytes > 0) setSize(bytes); }, () => undefined);
    return () => { live = false; };
  }, [src]);

  useEffect(() => {
    setHasSubtitles(false);
    if (!src) return;
    let live = true;
    void fetch(`${src}&srt`, { method: "HEAD" }).then((response) => { if (live) setHasSubtitles(response.ok); }, () => undefined);
    return () => { live = false; };
  }, [src]);

  const seek = (target: Output, seconds: number) => {
    if (oldRender || savedVersion !== undefined) { setOldRender(undefined); setSavedVersion(undefined); pending.current = seconds; }
    const next: Output = target === "short" && short ? "short" : "main";
    if (next === shown && video.current) {
      video.current.currentTime = seconds;
      setTime(seconds);
    } else {
      pending.current = seconds;
      setOutput(next);
    }
    video.current?.scrollIntoView?.({ block: "nearest" });
  };
  const ready = (element: HTMLVideoElement) => {
    if (shown === "main") setLength(element.duration);
    if (pending.current === undefined) return;
    element.currentTime = pending.current;
    setTime(pending.current);
    pending.current = undefined;
  };
  const openGrab = () => {
    setOldRender(undefined);
    setSavedVersion(undefined);
    setGrab({ status: "open" });
    video.current?.pause();
    grabBar.current?.scrollIntoView?.({ block: "nearest" });
  };
  const takeFrame = async () => {
    setGrab({ status: "saving" });
    let frame: Awaited<ReturnType<typeof grabFrame>>;
    try {
      frame = await grabFrame(video.current!);
    } catch {
      setGrab({ status: "failed", error: t("done.grabFailed") });
      return;
    }
    try {
      const name = t("done.grabName", { title: state.story?.title ?? state.input.topic, time: clock(frame.atSec).replace(":", ".") });
      const item = await saveFrame(frame, { episodeId: state.id, name, projectId, ...(shown === "short" ? { output: "short" } : {}) });
      setGrab({ status: "saved", id: item.id });
    } catch (error) {
      setGrab({ status: "failed", error: (error as Error).message });
    }
  };

  if (!render) return <div className="mx-auto max-w-[1360px] px-6 pt-7 pb-10 text-kit-soft max-[1100px]:px-4">{t("done.noVideo")}</div>;

  return (
    <div className="mx-auto flex w-full max-w-[1360px] flex-wrap items-start gap-7 px-6 pt-7 pb-10 max-[1100px]:px-4">
      <div data-part="icerik" className="flex min-w-0 flex-[999_1_600px] flex-col gap-5">
        <div data-part="oynatici" className="relative">
          {oldRender ? <OldRenderPlayer key={oldRender} episodeId={state.id} renderId={oldRender} onClose={() => setOldRender(undefined)} /> : savedVersion !== undefined ? <div className="flex flex-col gap-2"><div className="flex flex-wrap items-center justify-between gap-2"><p>{t(listening ? "video-stops.history.listening" : "video-stops.history.viewingVersion", { n: savedVersion })}</p><Dugme size={40} onClick={() => setSavedVersion(undefined)}>{t("video-stops.history.current")}</Dugme></div><TimelinePlayer id={state.id} savedVersion={savedVersion} {...(listening ? { seconds: 0, play: true } : {})} /></div> : <DonePlayer videoRef={video} src={playing} poster={shown === "main" && render.thumbnail ? `${src}&thumb` : undefined} onReady={ready} onTime={setTime} />}
          {!oldRender && savedVersion === undefined && short && (
            <div role="group" aria-label={t("done.outputs")} className="absolute top-3 right-3 flex overflow-hidden rounded-xl border border-kit-line bg-[rgba(14,14,16,.82)] text-kit-small">
              {(["main", "short"] as const).map((id) => (
                <button key={id} type="button" aria-pressed={shown === id} onClick={() => setOutput(id)}
                  className={`kit-focus min-h-9 cursor-pointer px-3 ${shown === id ? "bg-kit-text text-kit-ground" : "text-kit-text"}`}>
                  {t(id === "main" ? "done.main" : "done.short")}
                </button>
              ))}
            </div>
          )}
        </div>
        {/* Kelimelerin zamanı ana videonundur; dikey Short başka bir aralıktır. */}
        {!oldRender && savedVersion === undefined && (shown === "short"
          ? <p className="text-kit-small text-kit-soft">{t("video-stops.words.mainOnly")}</p>
          : <AltyaziKelimeleri data={data} ms={time * 1000} pause={() => video.current?.pause()} busy={busy} act={act} finished projectId={projectId} />)}
        <div ref={grabBar} hidden={!grab}>
          {grab && (
            <Kart tone="attention">
              <div className="flex flex-wrap items-center gap-3">
                <p className="mr-auto tabular-nums" aria-live="polite">
                  {grab.status === "saved" ? t("done.grabSaved") : grab.status === "failed" ? <span role="alert" className="text-kit-red">{grab.error}</span> : t("done.grabAt", { time: clock(time) })}
                </p>
                {grab.status === "saved" && <Link href={resultHref(grab.id)} className="kit-focus underline">{t("done.grabOpen")}</Link>}
                <Dugme look="primary" size={40} busy={grab.status === "saving"} onClick={() => void takeFrame()}>{t("done.grabNow")}</Dugme>
                <Dugme size={40} onClick={() => setGrab(undefined)}>{t("done.grabCancel")}</Dugme>
              </div>
            </Kart>
          )}
        </div>
        <FinalCheck data={data} busy={busy} act={act} src={src} onSeek={seek} onInspect={onInspect} onScene={onScene} />
        <PublishCard data={data} onSeek={(seconds) => seek("main", seconds)} />
      </div>

      <aside data-part="yan-panel" className="flex max-w-[460px] min-w-0 flex-[1_1_360px] flex-col gap-4 max-[1100px]:max-w-none">
        <VersionPanel data={data} busy={busy} act={act} projectId={projectId} onWatch={(render) => { setSavedVersion(undefined); setOldRender(render); }} onWatchVersion={(n) => { setListening(false); setOldRender(undefined); setSavedVersion(n); }} onListenVoice={(n) => { setListening(true); setOldRender(undefined); setSavedVersion(n); }} onRestored={() => { setSavedVersion(undefined); setOldRender(undefined); }} />
        <Downloads data={data} busy={busy} act={act} base={base} src={src} hasSubtitles={hasSubtitles}
          meta={length && size ? t("done.meta", { duration: fmt.duration(Math.round(length)), size: size < 104_858 ? `${fmt.number(Math.ceil(size / 1024))} KB` : `${fmt.number(Math.round((size / 1_048_576) * 10) / 10)} MB` }) : undefined} />
        <Changes data={data} busy={busy} act={act} />
        <Next data={data} busy={busy} act={act} projectId={projectId} onGrab={openGrab} />
      </aside>
    </div>
  );
}

const TITLE = "text-[16px]/[23px] font-semibold";

/** Yayın metinleri: kopyalanınca düğmede iki saniye "Kopyalandı" yazar; bölüm satırları oynatıcıyı o ana götürür. */
function PublishCard({ data, onSeek }: { data: EpisodeResponse; onSeek: (seconds: number) => void }) {
  const { t } = useI18n();
  const { package: pkg, short } = data.state;
  const [copied, setCopied] = useState<{ key: string; ok: boolean }>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async (key: string, text: string) => {
    let ok = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      ok = false;
    }
    setCopied({ key, ok });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(undefined), 2000);
  };
  const row = (key: string, label: string, text: string) => (
    <div key={key} className="flex items-center gap-3 border-t border-kit-line py-3">
      <div className="min-w-0 flex-1">
        <div className="text-[12px]/[17px] text-kit-soft">{label}</div>
        <p className="line-clamp-2 break-words whitespace-pre-line">{text}</p>
      </div>
      <Dugme size={40} label={t("done.copyLabel", { what: label })} onClick={() => void copy(key, text)}>
        {copied?.key === key ? t(copied.ok ? "done.copied" : "done.copyFailed") : t("done.copy")}
      </Dugme>
    </div>
  );
  const chapters = pkg ? chaptersOf(pkg.description) : [];
  return (
    <div data-part="youtube-metinleri">
      <Kart>
        <h2 className={TITLE}>{t("done.youtube")}</h2>
        {/* Düğmenin erişilebilir adı sabit kaldığından kopyalama sonucu ayrıca duyurulur. */}
        <p className="sr-only" role="status">{copied && t(copied.ok ? "done.copied" : "done.copyFailed")}</p>
        {pkg ? (
          <div className="-mb-3">
            {row("title", t("done.title"), pkg.title)}
            {row("description", t("done.description"), pkg.description)}
            {row("tags", t("done.tags"), pkg.tags.join(", "))}
            {short && row("short", t("done.shortTitle"), short.title)}
            {chapters.length > 0 && (
              <div className="border-t border-kit-line py-3">
                <div className="mb-1 text-[12px]/[17px] text-kit-soft">{t("done.chapters")}</div>
                <ul className="flex flex-wrap gap-2">
                  {chapters.map((chapter) => (
                    <li key={chapter.at}>
                      <button type="button" className="kit-focus min-h-9 cursor-pointer rounded-full border border-kit-line bg-kit-field px-3 text-kit-small hover:border-kit-dashed" onClick={() => onSeek(chapter.at)}>
                        <span className="tabular-nums">{clock(chapter.at)}</span> {chapter.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : <p className="text-kit-soft">{t("done.noPackage")}</p>}
      </Kart>
    </div>
  );
}

function Download({ href, children, primary }: { href?: string; children: ReactNode; primary?: boolean }) {
  const look = buttonClass(primary ? "primary" : "secondary", 48, true);
  return href ? <a className={look} href={href} download>{children}</a> : <button type="button" disabled className={look}>{children}</button>;
}

function Downloads({ data, busy, act, base, src, meta, hasSubtitles }: { data: EpisodeResponse; busy: boolean; act: Act; base: string; src: string; meta?: string; hasSubtitles: boolean }) {
  const { t } = useI18n();
  const { state } = data;
  const { input } = state;
  const short = state.short;
  // Yeni Short çıkarılamadıysa önceki durur: videodan eskiyse ona ait değildir.
  const stale = Boolean(short && short.at < state.render!.at);
  // Dikey videoda, footage Short'unda Short çıkarılmaz; yatayda yoksa "Short çıkar".
  const canMake = input.width > input.height && !input.footage;
  const makeShort = async () => {
    if (await act({ type: "set-short", enabled: true })) await act({ type: "resume" });
  };
  return (
    <Kart>
      <h2 className={TITLE}>{t("done.ready")}</h2>
      <div className="flex flex-col gap-1">
        <Download primary href={`${src}&download`}>{t("done.download")}</Download>
        {meta && <p className="text-center text-kit-small text-kit-soft">{meta}</p>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {short ? <Download href={`${base}?v=${encodeURIComponent(short.at)}&short&download`}>{t("done.short")}</Download>
          : canMake && <Dugme size={48} full disabled={busy || !state.done.render} onClick={() => void makeShort()}>{t("done.makeShort")}</Dugme>}
        <Download href={state.render!.thumbnail ? `${src}&thumb&download` : undefined}>{t("done.thumbnail")}</Download>
        <Download href={hasSubtitles ? `${src}&srt` : undefined}>{t("done.srt")}</Download>
        <Download href={state.package ? `${src}&package` : undefined}>{t("done.package")}</Download>
      </div>
      {stale && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-kit-small text-kit-soft">{t("done.shortStale")}</p>
          {canMake && <Dugme size={40} disabled={busy || !state.done.render} onClick={() => void makeShort()}>{t("done.makeShort")}</Dugme>}
        </div>
      )}
    </Kart>
  );
}

/** Küçük değişiklik: anahtarlar yerelde toplanır, tek düğmeyle gönderilip bir kez yeniden çıkarılır. */
function Changes({ data, busy, act }: { data: EpisodeResponse; busy: boolean; act: Act }) {
  const { t } = useI18n();
  const { state } = data;
  const { input } = state;
  const vector = modeOf(input) === "vector";
  const current: Record<Setting, boolean> = { captions: input.captions !== false, music: input.music !== false, sfx: input.sfx !== false, world: input.world === true };
  const settings: Setting[] = vector ? ["captions", "music", "sfx", "world"] : ["captions", "music"];
  const [draft, setDraft] = useState<Partial<Record<Setting, boolean>>>({});
  const [applying, setApplying] = useState(false);
  const [fontDraft, setFontDraft] = useState<FontValue>();
  const fonts = videoFonts(state.fonts);
  // Seçilen değer şimdikiyle aynıysa (ya da uygulandıysa) taslak sayılmaz.
  const newFonts = fontDraft && JSON.stringify(fontChoiceOf(fontDraft)) !== JSON.stringify(fontChoiceOf(fonts.value)) ? fontDraft : undefined;
  const changed = settings.filter((key) => draft[key] !== undefined && draft[key] !== current[key]);
  const minutes = remakeMinutes(state, changed.some((key) => key !== "captions"));
  const apply = async () => {
    setApplying(true);
    // Yazı tipi önce: indirilemiyorsa hiçbir ayar değişmeden durulur.
    if (newFonts && !(await act({ type: "set-fonts", fontChoice: fontChoiceOf(newFonts) }))) { setApplying(false); return; }
    for (const key of changed) {
      if (!(await act({ type: ACTIONS[key], enabled: draft[key] }))) { setApplying(false); return; }
    }
    await act({ type: "resume" });
    setDraft({});
    setFontDraft(undefined);
    setApplying(false);
  };

  const still = data.stillClips ?? [];
  const clipAvailable = Boolean(data.estimates[modeOf(input)]?.rows.find((row) => row.stage === "clips")?.providerId);
  return (
    <Kart part="kucuk-degisiklik">
      <h2 className={TITLE}>{t("done.changes")}</h2>
      {still.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-kit-accent">
          <p>{t("done.stillClips", { n: still.length })}</p>
          <Dugme size={36} disabled={busy || !clipAvailable} onClick={() => void act({ type: "set-shot-motion", shotIds: still, moving: true })}>{t("done.retryClips")}</Dugme>
          <p className="w-full text-[12px]/[17px] text-kit-soft">{t(clipAvailable ? "done.retryHint" : "done.retryNoService")}</p>
        </div>
      )}
      <div>
        {settings.map((key) => (
          <Anahtar key={key} label={t(`done.${key}`)} checked={draft[key] ?? current[key]} disabled={busy || applying} onChange={(value) => setDraft((old) => ({ ...old, [key]: value }))} />
        ))}
      </div>
      <YaziTipiSatiri {...(newFonts ? { value: newFonts } : fonts)} lang={state.input.lang} disabled={busy || applying} onChange={setFontDraft} />
      <p className="text-[12px]/[17px] text-kit-soft">{t(changed.includes("world") ? "done.worldHint" : "done.changesHint")}</p>
      {(changed.length > 0 || newFonts) && (
        <Dugme look="primary" full busy={applying} disabled={busy} onClick={() => void apply()}>
          {minutes ? t("done.applyTime", { n: minutes }) : t("done.apply")}
        </Dugme>
      )}
    </Kart>
  );
}

/** Sırada ne var: aynı karakterle yeni video, serinin yeni bölümü (seri yoksa önce ad) ve videodan kare. */
function Next({ data, busy, act, projectId, onGrab }: { data: EpisodeResponse; busy: boolean; act: Act; projectId?: string; onGrab: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const { state } = data;
  const series = state.input.series;
  const plain = !state.input.footage && !state.input.youtube && !state.input.motion;
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const project = projectId ? { project: projectId } : {};
  const seriesHref = (value: string) => toolHref("video", { from: state.id, series: value, ...project });
  const start = async () => {
    const value = name.trim();
    if (value && await act({ type: "set-series", series: value })) router.push(seriesHref(value));
  };
  return (
    <Kart part="sirada">
      <h2 className={TITLE}>{t("done.next")}</h2>
      <div className="flex flex-col gap-4">
        <Dugme size={48} full href={toolHref("video", { from: state.id, ...project })}>{t("done.again")}</Dugme>
        {plain && (series ? (
          <Link href={seriesHref(series)} className="kit-focus rounded-lg text-center text-kit-soft underline hover:text-kit-text">{t("done.series", { series })} →</Link>
        ) : naming ? (
          <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void start(); }}>
            <input aria-label={t("done.seriesName")} placeholder={t("done.seriesName")} autoFocus value={name} maxLength={80} onChange={(event) => setName(event.target.value)}
              className="kit-focus min-h-11 min-w-0 flex-1 rounded-xl border border-kit-line bg-kit-field px-3" />
            <Dugme type="submit" disabled={busy || !name.trim()}>{t("done.seriesGo")}</Dugme>
          </form>
        ) : (
          <button type="button" onClick={() => setNaming(true)} className="kit-focus min-h-9 cursor-pointer rounded-lg text-kit-soft underline hover:text-kit-text">{t("done.makeSeries")}</button>
        ))}
        <Dugme size={48} full onClick={onGrab}>{t("done.grab")}</Dugme>
      </div>
    </Kart>
  );
}
