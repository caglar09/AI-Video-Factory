"use client";

import { useState } from "react";
import type { EpisodeMigrationResult } from "@ys/pipeline/light";
import { useRouter } from "next/navigation";
import { useI18n } from "../locale-provider";

type Action = "preview" | "apply" | "rollback";

/** Mevcut videoları yalnız kullanıcının açık onayıyla projelere bağlar. */
export function ProjectMigration() {
  const { t } = useI18n();
  const router = useRouter();
  const [preview, setPreview] = useState<EpisodeMigrationResult>();
  const [outcome, setOutcome] = useState<{ action: Exclude<Action, "preview">; result: EpisodeMigrationResult }>();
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
      let body: EpisodeMigrationResult & { error?: string };
      try {
        body = (await response.json()) as EpisodeMigrationResult & { error?: string };
      } catch {
        throw new Error(t("common.actionFailed"));
      }
      if (!response.ok) throw new Error(body.error ?? t("common.actionFailed"));
      if (action === "preview") setPreview(body);
      else {
        setOutcome({ action, result: body });
        setPreview(undefined);
        router.refresh();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("common.actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    setPreview(undefined);
    setError("");
  }

  return (
    <section className="card space-y-3" aria-labelledby="project-migration-title">
      <div>
        <h2 id="project-migration-title" className="font-semibold">{t("projects.migrate.title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("projects.migrate.description")}</p>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {preview && <div className="rounded-lg border border-line p-3 text-sm" role="status">
        {preview.linkedEpisodes + preview.markedProjects + Number(preview.createdDefault) === 0
          ? t("projects.migrate.noChanges")
          : t("projects.migrate.previewResult", {
            linked: preview.linkedEpisodes,
            marked: preview.markedProjects,
            skipped: preview.skippedEpisodes,
            created: t(preview.createdDefault ? "projects.migrate.generalWillCreate" : "projects.migrate.generalExists"),
          })}
        {preview.skippedEpisodeIds?.length ? <p className="mt-1 text-xs text-muted">{t("projects.migrate.skippedIds", { ids: preview.skippedEpisodeIds.join(", ") })}</p> : null}
      </div>}
      {outcome && <p role="status" className="text-sm">
        {outcome.action === "apply"
          ? t("projects.migrate.done", { linked: outcome.result.linkedEpisodes, marked: outcome.result.markedProjects, skipped: outcome.result.skippedEpisodes })
          : t("projects.migrate.rolledBack", { works: outcome.result.removedWorks, projects: outcome.result.restoredProjects })}
        {outcome.action === "apply" && outcome.result.skippedEpisodeIds?.length ? <span> {t("projects.migrate.skippedIds", { ids: outcome.result.skippedEpisodeIds.join(", ") })}</span> : null}
      </p>}
      <div className="flex flex-wrap gap-2">
        {!preview && <button type="button" className="btn-secondary" disabled={busy} onClick={() => void run("preview")}>
          {t("projects.migrate.preview")}
        </button>}
        {preview && <>
          <button type="button" className="btn-primary" disabled={busy || preview.linkedEpisodes + preview.markedProjects + Number(preview.createdDefault) === 0} onClick={() => void run("apply")}>
            {t("projects.migrate.apply")}
          </button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={cancel}>{t("projects.migrate.cancel")}</button>
        </>}
        {outcome?.action === "apply" && (outcome.result.linkedEpisodes > 0 || outcome.result.markedProjects > 0) &&
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => void run("rollback")}>
            {t("projects.migrate.rollback")}
          </button>}
      </div>
    </section>
  );
}
