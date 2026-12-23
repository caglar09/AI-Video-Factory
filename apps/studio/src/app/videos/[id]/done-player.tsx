"use client";

import { useState, type RefObject } from "react";
import { useI18n } from "../../locale-provider";

export const clock = (sec: number): string => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

const ICON = "kit-focus flex size-11 flex-none cursor-pointer items-center justify-center rounded-full text-kit-text";
const PATHS = {
  play: "M7 5l12 7-12 7z",
  pause: "M7 5h4v14H7zM13 5h4v14h-4z",
  sound: "M4 9h4l5-4v14l-5-4H4zM16 8.5v7c1.7-.8 2.5-2 2.5-3.5s-.8-2.7-2.5-3.5z",
  muted: "M4 9h4l5-4v14l-5-4H4zM15.5 9.5l1-1L19 11l2.5-2.5 1 1L20 12l2.5 2.5-1 1L19 13l-2.5 2.5-1-1L18 12z",
  full: "M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z",
};
const Icon = ({ name }: { name: keyof typeof PATHS }) => <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d={PATHS[name]} /></svg>;

/**
 * Bitmiş videonun oynatıcısı (ekran 11): görüntünün üstünde oynat, ilerleme ve süre çubuğu. Kare alma ve son kontrol
 * aynı `video` öğesini kullanır. Kaynak değişince (Video ↔ Dikey Short) durum sıfırlanır.
 */
export function DonePlayer({ videoRef, src, poster, onReady, onTime }: {
  videoRef: RefObject<HTMLVideoElement | null>;
  src: string;
  poster?: string;
  /** Süre bilinince (ve bekleyen bir atlama uygulanabilecekken). */
  onReady?: (video: HTMLVideoElement) => void;
  onTime?: (seconds: number) => void;
}) {
  const { t } = useI18n();
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [total, setTotal] = useState(0);
  const [muted, setMuted] = useState(false);
  const video = () => videoRef.current!;
  const toggle = () => { if (playing) video().pause(); else void Promise.resolve(video().play()).catch(() => setPlaying(false)); };
  const update = (seconds: number) => { setTime(seconds); onTime?.(seconds); };

  return (
    <div className="relative h-[500px] overflow-hidden rounded-[18px] bg-black max-[1100px]:aspect-video max-[1100px]:h-auto">
      <video
        ref={videoRef}
        key={src}
        src={src}
        poster={poster}
        muted={muted}
        playsInline
        preload="metadata"
        aria-label={t("done.player")}
        onClick={toggle}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(event) => update(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => { setTotal(event.currentTarget.duration); setPlaying(false); update(0); onReady?.(event.currentTarget); }}
        className="h-full w-full object-contain"
      />
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-4 bg-[rgba(14,14,16,.82)] px-[18px] py-3.5 text-kit text-kit-text max-sm:gap-2 max-sm:px-3">
        <button type="button" aria-label={t(playing ? "done.pause" : "done.play")} onClick={toggle} className="kit-focus flex size-11 flex-none cursor-pointer items-center justify-center rounded-full bg-kit-text text-kit-ground">
          <Icon name={playing ? "pause" : "play"} />
        </button>
        <input type="range" min={0} max={total || 0} step={0.1} value={Math.min(time, total || 0)} aria-label={t("done.seek")} aria-valuetext={clock(time)}
          onChange={(event) => { const next = Number(event.target.value); video().currentTime = next; update(next); }}
          className="kit-focus h-[5px] min-w-0 flex-1 cursor-pointer accent-kit-accent" />
        <span className="flex-none tabular-nums">{clock(time)} / {clock(total)}</span>
        <span className="flex flex-none">
          <button type="button" aria-label={t(muted ? "done.unmute" : "done.mute")} onClick={() => setMuted(!muted)} className={ICON}><Icon name={muted ? "muted" : "sound"} /></button>
          <button type="button" aria-label={t("done.fullscreen")} onClick={() => void video().requestFullscreen?.()} className={ICON}><Icon name="full" /></button>
        </span>
      </div>
    </div>
  );
}
