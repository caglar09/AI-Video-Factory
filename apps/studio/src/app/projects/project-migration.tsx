"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { EpisodeMigrationResult } from "@ys/pipeline/light";
import { useI18n } from "../locale-provider";
import { countKey } from "./project-actions";

type Action = "apply" | "rollback";

/**
 * Hiçbir iş kaydına bağlı olmayan eski videolar (§6.19): "Projesiz üretimler" kartında tek cümle ve "Ekle".
 * Ekleyince videolar Projesiz'e iş kaydıyla bağlanır; "Geri al" yalnız eklenen kayıtları kaldırır, videolara dokunmaz.
 */
export function OldVideos({ count }: { count: number }) {
  const { t } = useI18n();
  const router = useRouter();
  const [added, setAdded] = useState<EpisodeMigrationResult>();
  const [undone, setUndone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: Action) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/projects/migrate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = (await response.json().catch(() => ({}))) as Partial<EpisodeMigrationResult> & { error?: string };
      if (!response.ok) throw new Error(body.error ?? t("common.actionFailed"));
      if (action === "apply") setAdded(body as EpisodeMigrationResult);
      else { setAdded(undefined); setUndone(true); }
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("common.actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  if (!count && !added && !undone) return null;
  const link = "kit-focus min-h-11 cursor-pointer rounded-xl px-2 font-medium text-kit-accent hover:underline disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="flex flex-col gap-1 text-kit-small text-kit-soft" data-part="eski-videolar">
      <div role="status" className="flex flex-wrap items-center gap-x-2">
        {added ? (
          <>
            <span>{t(countKey("projects.old.added", added.linkedEpisodes), { n: added.linkedEpisodes })}</span>
            {added.skippedEpisodes > 0 && <span>{t(countKey("projects.old.skipped", added.skippedEpisodes), { n: added.skippedEpisodes })}</span>}
            {added.linkedEpisodes > 0 && <button type="button" className={link} disabled={busy} onClick={() => void run("rollback")}>{t("projects.old.undo")}</button>}
          </>
        ) : (
          <>
            {undone && <span>{t("projects.old.undone")}</span>}
            {count > 0 && <span>{t(countKey("projects.old.line", count), { n: count })}</span>}
            {count > 0 && <button type="button" className={link} disabled={busy} onClick={() => void run("apply")}>{t("projects.old.add")}</button>}
          </>
        )}
      </div>
      {error && <p role="alert" className="text-kit-red">{error}</p>}
    </div>
  );
}
