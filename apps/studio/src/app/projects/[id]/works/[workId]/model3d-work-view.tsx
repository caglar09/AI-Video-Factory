"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Model3dBuildOutput, Model3dRecipe } from "@ys/core";
import type { WorkState } from "@ys/pipeline/light";
import { useI18n } from "../../../../locale-provider";
import type { MessageKey } from "../../../../../lib/i18n";
import { StatusChip } from "../../../../../ui/status-chip";

const Model3dViewer = dynamic(() => import("./model3d-viewer"), { ssr: false });

const STAGES = ["plan", "build", "review"] as const;

interface JobInfo { status: string; log?: string[] }

/** Tek bir 3D model işinin aşama durumu, döndürülebilir önizlemesi, GLB indirme ve onay kontrolleri. */
export function Model3dWorkView({ initialWork, initialJob }: { initialWork: WorkState; initialJob: JobInfo | null }) {
  const { t } = useI18n();
  const [work, setWork] = useState<WorkState>(initialWork);
  const [job, setJob] = useState<JobInfo | null>(initialJob);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const running = job?.status === "running";

  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetch(`/api/projects/${work.projectId}/works/${work.id}`).then(async (res) => {
        const body = (await res.json()) as { work?: WorkState; job?: JobInfo | null; error?: string };
        if (cancelled) return;
        if (!res.ok || !body.work) throw new Error(body.error ?? t("model3d.loadFailed"));
        setWork(body.work);
        setJob(body.job ?? null);
        if (body.job?.status === "error") setError(body.work.lastError?.message ?? t("model3d.jobFailed"));
      }).catch(() => {
        if (!cancelled) {
          setError(t("model3d.loadFailed"));
          setJob(null);
        }
      });
    }, 1500);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [running, work, t]);

  async function postAction(action: "approve" | "rebuild") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${work.projectId}/works/${work.id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = (await response.json()) as { work?: WorkState; job?: JobInfo | null; error?: string };
      if (!response.ok || !body.work) throw new Error(body.error ?? t("model3d.jobFailed"));
      setWork(body.work);
      setJob(body.job ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("model3d.jobFailed"));
    } finally {
      setBusy(false);
    }
  }

  const recipe = work.input.model3dRecipe as Model3dRecipe | undefined;
  const output = work.input.model3dOutput as Model3dBuildOutput | undefined;
  const title = recipe?.title ?? String(work.input.prompt ?? work.id);
  const fileName = `${title.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "model"}.glb`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/create/model3d" className="text-sm text-accent">← {t("model3d.back")}</Link>
        <div className="flex flex-wrap gap-2">
          {STAGES.map((stage) => {
            const label = work.done[stage] ? t("model3d.stageDone") : work.waitingFor === "preview" && stage === "review" ? t("model3d.stageWaiting") : t("model3d.stagePending");
            return (
              <span key={stage} className="rounded-lg border border-line bg-panel px-3 py-1 text-xs">
                {t(`work.stage.${stage}` as MessageKey)}: <strong>{label}</strong>
              </span>
            );
          })}
        </div>
      </div>

      <header className="card space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-semibold [overflow-wrap:anywhere]">{title}</h1>
            <p className="mt-1 break-words text-sm text-muted [overflow-wrap:anywhere]">{recipe?.summary ?? String(work.input.prompt ?? "")}</p>
          </div>
          <StatusChip status={running ? "running" : error || work.lastError ? "error" : work.waitingFor ? "waiting" : work.done.review ? "done" : "draft"} />
        </div>
        {running && <p role="status" aria-live="polite" className="text-sm text-accent">{t("model3d.working")}</p>}
        {work.waitingFor === "preview" && !running && <p role="status" aria-live="polite" className="text-sm text-muted">{t("model3d.waitingNotice")}</p>}
        {(error || (!running && work.lastError?.message)) && (
          <p role="alert" className="break-words rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm text-bad [overflow-wrap:anywhere]">
            {error || work.lastError?.message}
          </p>
        )}
      </header>

      {output?.fileKey && (
        <section className="card space-y-4">
          <Model3dViewer url={`/api/assets/${output.fileKey}`} title={title} />
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <div className="flex flex-wrap gap-3 text-xs text-muted">
              <span>{t("model3d.partsCount", { n: output.partsCount })}</span>
              <span>{t("model3d.sizeKb", { kb: Math.max(1, Math.round(output.bytes / 1024)) })}</span>
              {output.groups.length > 0 && <span>{t("model3d.groupsLabel", { groups: output.groups.join(", ") })}</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={`/api/assets/${output.fileKey}`} download={fileName} className="btn px-4 py-2 text-sm">
                {t("model3d.download")}
              </a>
              {!work.done.review && (
                <button type="button" disabled={busy || running} onClick={() => void postAction("approve")} className="btn-primary px-4 py-2 text-sm">
                  {t("model3d.approve")}
                </button>
              )}
              <button type="button" disabled={busy || running} onClick={() => void postAction("rebuild")} className="btn-ghost px-4 py-2 text-sm">
                {t("model3d.rebuild")}
              </button>
            </div>
          </div>
        </section>
      )}

      {!output?.fileKey && !running && (
        <div className="card flex items-center justify-end">
          <button type="button" disabled={busy} onClick={() => void postAction("rebuild")} className="btn-primary px-4 py-2 text-sm">
            {t("model3d.rebuild")}
          </button>
        </div>
      )}

      {recipe?.parts && (
        <section className="card space-y-3">
          <h2 className="font-semibold">{t("model3d.recipeTitle")}</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {recipe.parts.map((part, index) => (
              <li key={`${part.name}-${index}`} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="inline-block h-3 w-3 rounded-full border border-line" style={{ backgroundColor: part.color }} />
                  <span className="font-medium">{part.name}</span>
                  <span className="text-muted">{part.kind}</span>
                </div>
                <span className="text-muted">{part.group ?? "—"}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
