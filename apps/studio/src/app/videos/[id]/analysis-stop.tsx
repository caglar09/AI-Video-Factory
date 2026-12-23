"use client";

import type { YoutubeState } from "@ys/pipeline/light";
import { Check, ExternalLink } from "lucide-react";
import type { MessageKey } from "../../../lib/i18n";
import { videoStopHref } from "../../../lib/routes";
import type { EpisodeResponse } from "../../../lib/types";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { asset } from "../../episodes/[id]/parts";
import { useI18n } from "../../locale-provider";

/** Videodaki yer: d:ss ya da s:dd:ss. */
export const clock = (ms: number) => {
  const sec = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
};

/** YouTube'da o saniyeden açan adres (kanonik adres her zaman ?v= taşır). */
export const atTime = (url: string, ms: number) => `${url}&t=${Math.floor(ms / 1000)}s`;

/** Anın küçük resmi: aralığa düşen ilk kare, yoksa öncesindeki son kare. */
export function frameAt(frames: YoutubeState["frames"], fromMs: number): string | undefined {
  const list = frames ?? [];
  return (list.find((f) => f.atMs >= fromMs) ?? list.at(-1))?.key;
}

/** Kaynağın künyesi: başlık, kanal, uzunluk, bağlantı ve istenen sınırlar (Analiz ve Short seçimi). */
export function VideoHeader({ data }: { data: EpisodeResponse }) {
  const { t } = useI18n();
  const input = data.state.input.youtube!;
  const meta = data.state.youtube?.meta;
  return (
    <div className="flex flex-col gap-0.5">
      <p className="font-semibold">{meta?.title ?? input.url}</p>
      <p className="flex flex-wrap items-center gap-x-3 text-kit-soft">
        {meta?.channel && <span>{meta.channel}</span>}
        {meta && <span>{clock(meta.durationMs)}</span>}
        <a href={input.url} target="_blank" rel="noreferrer" className="kit-focus inline-flex items-center gap-1 rounded text-kit-accent hover:underline">
          {t("other-stops.youtube.site")} <ExternalLink size={12} />
        </a>
        <span>{t("youtube.limits", { count: input.count, min: input.minSec, max: input.maxSec })}</span>
      </p>
    </div>
  );
}

/** Şeritte gösterilen en çok kare: uzun videoda eşit aralıkla seçilir. */
const STRIP = 24;

/** Analiz durağı (plan §6.15): ilerleme ve sahne akışı; rapor hazır olunca Short seçimine geçilir. */
export function AnalysisStop({ data }: { data: EpisodeResponse }) {
  const { t } = useI18n();
  const yt: YoutubeState = data.state.youtube ?? {};
  const report = yt.report;
  const steps: [MessageKey, string | undefined][] = [
    ["youtube.step.meta", yt.meta ? clock(yt.meta.durationMs) : undefined],
    ["youtube.step.video", yt.video ? `${yt.video.width}×${yt.video.height}` : undefined],
    ["youtube.step.transcript", yt.transcript ? t(`youtube.transcript.${yt.transcript.source}` as MessageKey, { n: yt.transcript.words }) : undefined],
    ["youtube.step.scenes", yt.scenes && yt.frames ? t("youtube.scenesFrames", { scenes: yt.scenes.length, frames: yt.frames.length }) : undefined],
    ["youtube.step.windows", yt.windows?.length ? t("youtube.windowsDone", { n: yt.windows.length }) : undefined],
  ];
  // Her sahnenin ilk karesi; çok sahneli videoda eşit aralıkla seyreltilir.
  const perScene = (yt.frames ?? []).filter((f, i, all) => f.scene !== all[i - 1]?.scene);
  const strip = perScene.filter((_, i) => i % Math.ceil(perScene.length / STRIP) === 0);

  return (
    <main className="mx-auto box-border flex w-full max-w-[1360px] flex-col gap-5 px-6 pt-7 pb-10 text-kit max-[1100px]:px-4">
      <h2 className="text-[20px]/[29px] font-semibold">{t(report ? "other-stops.youtube.analyzed" : "other-stops.youtube.analyzing")}</h2>
      <VideoHeader data={data} />
      {report ? (
        <Kart part="analiz-sonucu">
          <p>{t("other-stops.youtube.found", { n: report.candidates.length })}</p>
          <div><Dugme look="primary" size={48} href={videoStopHref(data.state.id, "shorts")}>{t("other-stops.youtube.toShorts")}</Dugme></div>
        </Kart>
      ) : (
        <ol data-testid="youtube-steps" className="flex flex-col gap-2">
          {steps.map(([key, done]) => (
            <li key={key} className={`flex items-center gap-2 ${done ? "" : "text-kit-soft"}`}>
              {done ? <Check size={14} className="text-kit-green" /> : <span className="inline-block size-3.5 rounded-full border border-kit-line" />}
              {t(key)}
              {done && <span className="text-kit-small text-kit-soft">· {done}</span>}
            </li>
          ))}
        </ol>
      )}
      {strip.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-semibold">{t("other-stops.youtube.flow")}</h3>
          <ul data-part="sahne-akisi" className="flex flex-wrap gap-2">
            {strip.map((f) => (
              <li key={f.key} className="flex w-32 flex-col gap-1">
                <img src={asset(f.key)} alt="" className="aspect-video w-full rounded-lg object-cover" />
                <span className="text-kit-small text-kit-soft">{clock(f.atMs)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
