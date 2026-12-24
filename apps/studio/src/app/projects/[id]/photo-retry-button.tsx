"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { exhaustedPhotoIndices } from "@ys/core";
import { limitOf } from "../../../lib/limit";
import { costText } from "../../../ui/kit/cost-line";
import { useI18n } from "../../locale-provider";
import { refsSentence, useEstimate } from "../../studio/panel-common";

/** Hatalı veya yarıda kalmış fotoğraf işi için proje detayında satır içi yeniden deneme düğmesi. */
export function PhotoRetryButton({
  projectId,
  workId,
  initialBudgetUsd,
  input,
  disabled,
  running = false,
  onStarted,
}: {
  projectId: string;
  workId: string;
  initialBudgetUsd?: number;
  /** İşin girdisi: çizim hakkı dolan karede düğme ücretli yeni çizim seçimine döner. */
  input?: Record<string, unknown>;
  disabled?: boolean;
  running?: boolean;
  onStarted?: () => void;
}) {
  const { t, locale } = useI18n();
  const exhausted = input ? exhaustedPhotoIndices(input) : [];
  const price = useEstimate(exhausted.length ? newAttemptQuote(input!, exhausted.length) : undefined);
  const router = useRouter();
  const needsBudget = !(typeof initialBudgetUsd === "number" && Number.isFinite(initialBudgetUsd) && initialBudgetUsd > 0);
  const [budget, setBudget] = useState(needsBudget ? "" : String(initialBudgetUsd));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function retry() {
    const budgetUsd = needsBudget ? limitOf(budget) : initialBudgetUsd!;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/projects/${projectId}/works`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ workId, budgetUsd, ...(exhausted.length ? { newAttempt: true } : {}) }),
      });
      let body: { error?: string } = {};
      try {
        body = (await res.json()) as { error?: string };
      } catch {
        // Bozuk/boş gövdede yedek hata mesajı kullanılır.
      }
      if (!res.ok) throw new Error(body.error ?? t("photo.jobFailed"));
      onStarted?.();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("photo.jobFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-1.5">
      {exhausted.length > 0 && (
        <p data-part="yeni-cizim" className="max-w-sm text-xs text-muted">
          {t("projects.detail.newAttemptWhy")}{" "}
          {price.tooManyRefs ? refsSentence(price.tooManyRefs, t)
            : price.cost ? t("projects.detail.newAttemptCost", { cost: costText(price.cost, t, locale) })
              : price.failed ? t("common.cost.failed") : price.missing ? t("studio.photo.noService") : ""}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {needsBudget && (
          <input
            aria-label={t("projects.detail.retryBudget")}
            type="number"
            min="0.01"
            step="0.01"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            placeholder={t("limit.none")}
            className="field w-28 py-1 text-xs"
          />
        )}
        <button
          type="button"
          className="btn-ghost px-3 py-1 text-xs"
          disabled={busy || disabled || (exhausted.length > 0 && !price.cost)}
          onClick={() => void retry()}
        >
          <RotateCcw size={13} /> {running ? t("work.live.title") : busy ? t("projects.detail.retryingPhoto") : t(exhausted.length ? "projects.detail.newAttempt" : "projects.detail.retryPhoto")}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-bad">
          {error}
        </p>
      )}
    </div>
  );
}

/** Yeni çizimin tahmin isteği: hakkı dolan kareler ve henüz hiç çizilmemiş olanlar. */
function newAttemptQuote(input: Record<string, unknown>, exhausted: number): string {
  const drawn = (input.photoOutputs as unknown[]).length;
  const total = Array.isArray(input.resolvedPrompts) ? input.resolvedPrompts.length : drawn;
  return JSON.stringify({
    kind: "photo", mode: "batch", batchPrompts: Array.from({ length: exhausted + Math.max(0, total - drawn) }, () => "-"),
    aspectRatio: input.aspectRatio, tier: input.tier, quality: input.quality, characterIds: input.characterIds, characterId: input.characterId,
    referenceItemIds: input.referenceItemIds, providerId: input.providerId, fallbackProviderIds: input.fallbackProviderIds, agentModels: input.agentModels ?? {},
  });
}
