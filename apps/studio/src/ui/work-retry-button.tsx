"use client";

import { RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useI18n } from "../app/locale-provider";

/** Fotoğraf dışındaki üretim türleri için işi elle yeniden başlatan düğme. */
export function WorkRetryButton({
  projectId,
  workId,
  retryItems,
  disabled,
  running = false,
  onStarted,
}: {
  projectId: string;
  workId: string;
  retryItems?: number[];
  disabled?: boolean;
  running?: boolean;
  onStarted?: () => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function retry() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/projects/${projectId}/works`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          workId,
          ...(retryItems?.length ? { retryItems } : {}),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? t("work.fail.retryFailed"));
      onStarted?.();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("work.fail.retryFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-1.5">
      <button
        type="button"
        disabled={busy || disabled}
        onClick={() => void retry()}
        className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
      >
        <RotateCcw size={13} />
        {running ? t("work.live.title") : busy ? t("work.fail.retrying") : t("work.fail.retry")}
      </button>
      {error && (
        <p role="alert" className="text-xs text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
