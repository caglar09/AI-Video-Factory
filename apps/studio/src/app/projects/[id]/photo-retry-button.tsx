"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useI18n } from "../../locale-provider";

/** Hatalı veya yarıda kalmış fotoğraf işi için proje detayında satır içi yeniden deneme düğmesi. */
export function PhotoRetryButton({
  projectId,
  workId,
  initialBudgetUsd,
  disabled,
  running = false,
  onStarted,
}: {
  projectId: string;
  workId: string;
  initialBudgetUsd?: number;
  disabled?: boolean;
  running?: boolean;
  onStarted?: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const needsBudget = !(typeof initialBudgetUsd === "number" && Number.isFinite(initialBudgetUsd) && initialBudgetUsd > 0);
  const [budget, setBudget] = useState(needsBudget ? "" : String(initialBudgetUsd));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function retry() {
    const budgetUsd = needsBudget ? Number(budget) : initialBudgetUsd!;
    if (!Number.isFinite(budgetUsd) || budgetUsd <= 0) {
      setError(t("photo.budgetRequired"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/projects/${projectId}/works`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ workId, budgetUsd }),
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
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {needsBudget && (
          <input
            aria-label={t("projects.detail.retryBudget")}
            type="number"
            min="0.01"
            step="0.01"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            placeholder="1.00"
            className="field w-28 py-1 text-xs"
          />
        )}
        <button
          type="button"
          className="btn-ghost px-3 py-1 text-xs"
          disabled={busy || disabled}
          onClick={() => void retry()}
        >
          <RotateCcw size={13} /> {running ? t("work.live.title") : busy ? t("projects.detail.retryingPhoto") : t("projects.detail.retryPhoto")}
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
