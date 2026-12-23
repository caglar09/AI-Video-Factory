"use client";

import type { EpisodeEstimate, EstimateRow, MotionMode } from "@ys/pipeline/light";
import { useEffect, useState } from "react";
import type { Locale, Translate } from "../../lib/i18n";
import { costText, type Estimate } from "../../ui/kit/cost-line";
import type { MotionChoice } from "../../ui/kit/motion-choice";

const ESTIMATE_DELAY_MS = 300;
export type VideoEstimates = Record<MotionMode, EpisodeEstimate>;

/** Canlı tahmin: alanlar değişince kısa bekleyip sunucudan. Üretim başlatmaz, para harcamaz. `body` yoksa sorulmaz. */
export function useVideoEstimates(body: string | undefined): VideoEstimates | undefined {
  const [estimates, setEstimates] = useState<VideoEstimates>();
  useEffect(() => {
    if (!body) return;
    let live = true;
    const timer = setTimeout(() => {
      void fetch("/api/estimate", { method: "POST", headers: { "content-type": "application/json" }, body })
        .then(async (response) => {
          if (response.ok && live) setEstimates((await response.json()) as VideoEstimates);
        })
        .catch(() => {});
    }, ESTIMATE_DELAY_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [body]);
  return body ? estimates : undefined;
}

const rowCost = (row: EstimateRow): Estimate => ({ usd: row.costUsd, priceKnown: row.priceKnown !== false, unknownProviders: row.providerId ? [row.providerId] : [] });
const clipsOf = (estimate: EpisodeEstimate) => estimate.rows.find((row) => row.stage === "clips");

/** Hareket seçeneklerinin klip tutarı: seçilenin yanında ötekiler de görünür. */
export function clipEstimates(estimates: VideoEstimates | undefined): Partial<Record<MotionChoice, Estimate>> | undefined {
  if (!estimates) return undefined;
  return Object.fromEntries((["animated", "mixed", "still"] as const).flatMap((mode) => {
    const row = clipsOf(estimates[mode]);
    return row ? [[mode, rowCost(row)]] : [];
  }));
}

/** Hareketli çekim yapacak bağlı servis yok: "Hepsi"nin klip satırında aday kalmamıştır. */
export const lacksClipService = (estimates: VideoEstimates | undefined): boolean => Boolean(estimates && clipsOf(estimates.animated)?.reason);
/** Resim çizecek bağlı servis yok. */
export const lacksImageService = (estimate: EpisodeEstimate | undefined): boolean => Boolean(estimate?.rows.some((row) => row.stage === "keyframes" && row.reason));

/** Ana düğmenin altındaki tutar ve süre. Not varken tutar tavandır ("en çok"). */
export const totalCost = (estimate: EpisodeEstimate, ceiling: boolean): Estimate => ({ usd: estimate.usd, priceKnown: estimate.priceKnown, unknownProviders: estimate.unknownProviders, minutes: estimate.totalSeconds / 60, ceiling });

/** Dökümün satırları: yalnız tutarı olan ya da tutarı bilinmeyen adımlar. */
export function costDetail(estimate: EpisodeEstimate, t: Translate, locale: Locale): { label: string; value: string }[] {
  return estimate.rows
    .filter((row) => row.costUsd > 0 || row.priceKnown === false)
    .map((row) => ({ label: t(`video-panel.step.${row.stage}`), value: row.reason ? t("video-panel.noService") : costText(rowCost(row), t, locale) }));
}
