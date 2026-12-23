"use client";

import type { QualityIssue } from "@ys/pipeline/light";
import { useEffect, useId, useRef, useState } from "react";
import { qualityVersion } from "../../../lib/review";
import type { EpisodeResponse } from "../../../lib/types";
import { Dugme } from "../../../ui/kit/button";
import { useI18n } from "../../locale-provider";
import { asset, type Act } from "../../episodes/[id]/parts";
import { QualityIssueBoard } from "../../episodes/[id]/quality-issue-board";
import { RenderAuditCard } from "../../episodes/[id]/render-audit-card";
import { StyleComparisonCard } from "../../episodes/[id]/style-comparison-card";
import { clock } from "./done-player";

type Output = "main" | "short";
/** Satırda gösterilen bulgu düğmesi sayısı; kalanı ayrıntıda. */
const CHIPS = 3;
const CHIP = "kit-focus cursor-pointer rounded-full border border-kit-line bg-kit-field px-3 py-1 text-kit-small text-kit-text hover:border-kit-dashed";

/**
 * Son kontrol (§6.14): oynatıcının altında tek satır. Render denetimi video çıkınca üretimde kendiliğinden yapılır; kaydı
 * olmayan (eski) videoda bu ekran bir kez başlatır. Bulgu düğmesi oynatıcıyı o ana götürür; ayrıntıda iki çıktının
 * denetimi, örnek resim karşılaştırması ve düzeltilecekler panosu durur.
 */
export function FinalCheck({ data, busy, act, src, onSeek, onInspect, onScene }: {
  data: EpisodeResponse;
  busy: boolean;
  act: Act;
  /** Ana videonun adresi: karşılaştırmadaki kareler buradan okunur. */
  src: string;
  onSeek: (output: Output, seconds: number) => void;
  onInspect: (issue: QualityIssue) => void;
  onScene: (id: string) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const { state } = data;
  const render = state.render!;
  const audit = render.audit;
  const [open, setOpen] = useState(false);
  const [comparing, setComparing] = useState(false);

  // Kayıt yoksa bir kez kendiliğinden: yerel ve ücretsiz; render kilidi doluysa sırada bekler.
  const asked = useRef<string>(undefined);
  const due = !audit && !busy && Boolean(state.done.render) && Boolean(data.hasAuditTimeline || render.auditRanges?.length);
  useEffect(() => {
    if (!due || asked.current === render.at) return;
    asked.current = render.at;
    void act({ type: "audit-render" });
  }, [due, render.at, act]);

  const findings = audit?.findings ?? [];
  const count = audit?.status === "running" ? 0 : (audit?.findingsCount ?? 0);
  const clean = audit?.status === "complete" && !count;
  const sentence = !audit ? t(busy ? "done.check.queued" : "done.check.none")
    : audit.status === "running" ? t(busy ? "done.check.running" : "done.check.stopped")
      : count ? t("done.check.findings", { n: count })
        : t(clean ? "done.check.clean" : "done.check.stopped");

  const reference = render.styleReference && render.styleSampling ? render.styleReference : undefined;
  const comparison = render.styleComparison;
  // Fark bulunan kareler önde; yoksa videodan örnek kareler.
  const frames = comparison?.findings.length ? comparison.findings : (render.styleSampling?.samples ?? []);
  const compare = () => {
    if (!comparing && !comparison && !busy) void act({ type: "compare-style" });
    setComparing(!comparing);
  };

  return (
    <div data-part="son-kontrol" className="flex flex-col gap-2 text-kit text-kit-text">
      <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2">
        <span aria-hidden="true" className={clean ? "text-kit-green" : count ? "text-kit-accent" : "text-kit-soft"}>{clean ? "✓" : "●"}</span>
        <p aria-live="polite">{sentence}</p>
        {findings.slice(0, CHIPS).map((finding, i) => (
          <button key={`${finding.id}-${finding.kind}-${i}`} type="button" className={CHIP} onClick={() => onSeek("main", finding.startSec)}>
            {clock(finding.startSec)} {t(`audit.finding.${finding.kind}`)}
          </button>
        ))}
        <span className="ml-auto">
          <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="kit-focus min-h-11 cursor-pointer rounded-lg px-2 text-kit-soft hover:text-kit-text">
            {t("done.check.details")} <span aria-hidden="true">{open ? "▴" : "▾"}</span>
          </button>
        </span>
      </div>
      {reference && (
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
          <p>{t("done.compare.question")}</p>
          <Dugme size={36} onClick={compare}>{t(comparing ? "done.compare.close" : "done.compare.open")}</Dugme>
        </div>
      )}
      {reference && comparing && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <li><figure>
            <img src={asset(reference.key)} alt={t("done.compare.reference")} className="aspect-video w-full rounded-lg border border-kit-accent object-cover" />
            <figcaption className="mt-1 text-kit-small text-kit-soft">{t("done.compare.reference")}</figcaption>
          </figure></li>
          {frames.slice(0, 3).map((frame) => (
            <li key={frame.shotId}>
              <button type="button" className="kit-focus block w-full cursor-pointer rounded-lg text-left" onClick={() => onSeek("main", frame.seconds)}>
                <video src={`${src}#t=${frame.seconds.toFixed(2)}`} muted playsInline preload="metadata" className="aspect-video w-full rounded-lg border border-kit-line bg-black object-contain" />
                <span className="mt-1 block text-kit-small text-kit-soft">{t("done.compare.frame", { time: clock(frame.seconds) })}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <div id={id} className="grid gap-4">
          <RenderAuditCard state={state} busy={busy} act={act} onSeek={(seconds) => onSeek("main", seconds)} />
          <RenderAuditCard state={state} busy={busy} act={act} target="short" onSeek={(seconds) => onSeek("short", seconds)} />
          <StyleComparisonCard state={state} busy={busy} act={act} onSeek={(seconds) => onSeek("main", seconds)} />
          <QualityIssueBoard id={state.id} busy={busy} version={qualityVersion(data)} onSeek={onSeek} onInspect={onInspect} onScene={onScene} />
        </div>
      )}
    </div>
  );
}
