"use client";
import { Player, type PlayerRef } from "@remotion/player";
import type { Timeline } from "@ys/core";
import { Episode } from "@ys/video";
import { cutsOf } from "@ys/video/cut";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { spokenWords } from "../../../lib/spoken-words";
import { useI18n } from "../../locale-provider";

/** Zaman çizelgesindeki göreli yollar (depo anahtarları, yazı tipleri) render'da public/ klasöründen, burada bu uçtan okunur. */
export const STATIC_BASE = "/api/assets";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/**
 * Bölümü render etmeden oynatır: render'ın çizdiği aynı `Episode` bileşeni Remotion oynatıcısında, tarayıcıda canlı çalışır
 * (12 Kas, kullanıcı: "render etmeden saniye saniye oynatma olsa"). MP4 üretilmez, API çağrısı ve render kilidi gerekmez;
 * durdurulan kare render ile aynıdır, oynarken tarayıcı yetişemezse kare atlar (ses senkron kalır). Ses render'daki son
 * düzey ayarını (loudnorm) almaz. Bileşen yalnız tarayıcıda yüklenir (three, pixi ve paper `window` ister).
 * `shot` verilince oynatıcı o çekime atlar; `seek` her istekte artar, aynı çekim yeniden istenebilir. Geçişin ilk
 * karesinde ekranda hâlâ önceki çekim durduğu için, oynatılmayacaksa geçişin bittiği kareye gidilir.
 * Denetim çubuğu tasarımdaki gibidir (ekran 10); süre, render'ın çıkaracağı videonun süresidir (`onDuration`).
 * Oynarken ya da çubuk sürüklenirken ekrandaki çekim değişince `onShot` haber verir (şerit onu izler).
 * `children` oynatıcının altına, o anki zamanla çizilir: altyazı tuvalde olduğundan basılabilir kelimeler burada durur.
 */
export interface PlayerMoment { words: Timeline["captions"]; ms: number; pause: () => void }
export interface TimelinePlayerProps { children?: (at: PlayerMoment) => ReactNode; id: string; /** Son çalışan (saklanan) taslağı oynat. */ kept?: boolean; savedVersion?: number; shot?: string; seek?: number; version?: string; seconds?: number; play?: boolean; onDuration?: (seconds: number) => void; onShot?: (shotId: string) => void }
export default function TimelinePlayer({ children, id, kept = false, savedVersion, shot, seek, version, seconds, play = false, onDuration, onShot }: TimelinePlayerProps) {
  const { t } = useI18n();
  const [timeline, setTimeline] = useState<Timeline>();
  const [error, setError] = useState<string>();
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const player = useRef<PlayerRef>(null);
  const durationHandler = useRef(onDuration); durationHandler.current = onDuration;
  const shotHandler = useRef(onShot); shotHandler.current = onShot;

  useEffect(() => {
    if (!timeline) return;
    const current = player.current!;
    let showing: string | undefined;
    const onFrame = (event: { detail: { frame: number } }) => {
      setFrame(event.detail.frame);
      const id = timeline.visuals.findLast((v) => v.fromFrame <= event.detail.frame)?.shotId;
      if (id && id !== showing) shotHandler.current?.((showing = id));
    };
    const onPlay = () => setPlaying(true), onPause = () => setPlaying(false);
    current.addEventListener("frameupdate", onFrame);
    current.addEventListener("play", onPlay);
    current.addEventListener("pause", onPause);
    current.addEventListener("ended", onPause);
    durationHandler.current?.(timeline.durationInFrames / timeline.fps);
    return () => {
      current.removeEventListener("frameupdate", onFrame);
      current.removeEventListener("play", onPlay);
      current.removeEventListener("pause", onPause);
      current.removeEventListener("ended", onPause);
      current.pause();
    };
  }, [timeline]);

  // Çekime atlama: zaman çizelgesi gelince ya da açıkken yeni istekte.
  useEffect(() => {
    if (!timeline) return;
    const at = shot ? timeline.visuals.findIndex((v) => v.shotId === shot) : -1;
    if (seconds === undefined && at < 0) return;
    const entered = () => timeline.visuals[at]!.fromFrame + (play ? 0 : cutsOf(timeline.visuals, timeline.episodeId)[at]?.frames ?? 0);
    const target = Math.max(0, Math.min(timeline.durationInFrames - 1, seconds !== undefined ? Math.round(seconds * timeline.fps) : entered()));
    player.current!.seekTo(target);
    setFrame(target);
    if (play) player.current!.play();
    else player.current!.pause();
  }, [timeline, shot, seek, seconds, play]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => { setError(t("shots.play.error")); controller.abort(); }, 30_000);
    // Remotion'ın staticFile() çağrıları bu köke çözülür; oynatıcı yüklenmeden önce ayarlanır.
    window.remotion_staticBase = STATIC_BASE;
    setTimeline(undefined);
    setError(undefined);
    void (async () => {
      try {
        const res = await fetch(`/api/episodes/${id}/timeline${savedVersion !== undefined ? `?version=${savedVersion}` : kept ? "?draft=kept" : ""}`, { cache: "no-store", signal: controller.signal });
        const body = (await res.json()) as Timeline & { error?: string };
        if (controller.signal.aborted) return;
        if (res.ok) setTimeline(body);
        else setError(body.error ?? t("shots.play.error"));
      } catch {
        if (!controller.signal.aborted) setError(t("shots.play.error"));
      } finally { clearTimeout(timer); }
    })();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [id, kept, savedVersion, t, version]);

  const box = "relative overflow-hidden rounded-[18px] bg-black";
  if (error) return <div className={`${box} flex h-[min(520px,70vh)] items-center justify-center p-6`}><p className="text-kit text-kit-red" role="alert">{error}</p></div>;
  if (!timeline) return <div className={`${box} flex h-[min(520px,70vh)] items-center justify-center p-6`}><p className="text-kit text-kit-soft">{t("shots.play.loading")}</p></div>;
  const total = timeline.durationInFrames / timeline.fps;
  return (
    <>
    <div className={box}>
      {/* Oynatılan görüntü ekran okuyucuya okunmaz (resimlerinin adı yoktur); denetimler aşağıdaki çubuktadır. packages/video'ya
          dokunulmaz: oradaki her değişiklik bütün render önbelleğini yeniden ürettirir. */}
      <div aria-hidden="true">
        <Player
          ref={player}
          component={Episode}
          inputProps={{ timeline }}
          durationInFrames={timeline.durationInFrames}
          fps={timeline.fps}
          compositionWidth={timeline.width}
          compositionHeight={timeline.height}
          clickToPlay
          acknowledgeRemotionLicense
          style={{ width: "100%", maxHeight: "min(520px, 70vh)" }}
        />
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-4 max-sm:static bg-[rgba(14,14,16,.82)] px-[18px] py-3.5 text-kit text-kit-text">
        <button type="button" aria-label={t(playing ? "preview.pause" : "preview.play")} onClick={() => player.current!.toggle()} className="kit-focus flex size-11 flex-none cursor-pointer items-center justify-center rounded-full bg-kit-text text-kit-ground">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">{playing ? <path d="M7 5h4v14H7zM13 5h4v14h-4z" /> : <path d="M7 5l12 7-12 7z" />}</svg>
        </button>
        <input type="range" min={0} max={timeline.durationInFrames - 1} value={Math.min(frame, timeline.durationInFrames - 1)} aria-label={t("preview.seek")}
          onChange={(event) => { const next = Number(event.target.value); setFrame(next); player.current!.seekTo(next); }}
          className="kit-focus h-[5px] min-w-0 flex-1 cursor-pointer accent-kit-accent" />
        <span className="flex-none tabular-nums">{clock(frame / timeline.fps)} / {clock(total)}</span>
      </div>
    </div>
    {children?.({ words: spokenWords(timeline), ms: (frame / timeline.fps) * 1000, pause: () => player.current!.pause() })}
    </>
  );
}
