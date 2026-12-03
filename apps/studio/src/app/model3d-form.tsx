"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { STYLE_PACKS } from "@ys/core";
import type { WorkState } from "@ys/pipeline/light";
import { useI18n } from "./locale-provider";

interface Project { id: string; name: string }

/** Yeni 3D model işi başlatma formu ve seçili projenin son 3D işleri. */
export function Model3dForm() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [works, setWorks] = useState<WorkState[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/projects").then(async (res) => {
      if (!res.ok) throw new Error(t("model3d.loadFailed"));
      const body = (await res.json()) as { projects?: Project[] };
      const rows = body.projects ?? [];
      setProjects(rows);
      setProjectId(rows[0]?.id ?? "");
    }).catch(() => setError(t("model3d.loadFailed")));
  }, [t]);

  useEffect(() => {
    if (!projectId) { setWorks([]); return; }
    let cancelled = false;
    void fetch(`/api/projects/${projectId}/works`).then(async (res) => {
      if (!res.ok) return;
      const body = (await res.json()) as { works?: WorkState[] };
      if (!cancelled) setWorks((body.works ?? []).filter((work) => work.kind === "model3d"));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [projectId]);

  async function submit(form: FormData) {
    setBusy(true);
    setError("");
    try {
      let selected = projectId;
      if (!selected) {
        const created = await fetch("/api/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: form.get("projectName") }),
        });
        const result = (await created.json()) as { project?: Project; error?: string };
        if (!created.ok || !result.project) throw new Error(result.error ?? t("model3d.loadFailed"));
        selected = result.project.id;
        setProjects((rows) => [result.project!, ...rows]);
        setProjectId(selected);
      }
      const stylePackId = String(form.get("stylePackId")).trim();
      const response = await fetch(`/api/projects/${selected}/works`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "model3d",
          input: {
            prompt: String(form.get("prompt")),
            ...(stylePackId ? { stylePackId } : {}),
          },
        }),
      });
      const result = (await response.json()) as { work?: WorkState; error?: string };
      if (!response.ok || !result.work) throw new Error(result.error ?? t("model3d.jobFailed"));
      router.push(`/tools/model3d/${selected}/${result.work.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("model3d.jobFailed"));
      setBusy(false);
    }
  }

  return (
    <form action={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="card grid content-start gap-5">
        <div>
          <h1 className="text-2xl font-semibold">{t("model3d.title")}</h1>
          <p className="mt-2 text-sm text-muted">{t("model3d.intro")}</p>
        </div>
        {!projects.length ? (
          <div>
            <label className="label" htmlFor="projectName">{t("model3d.projectName")}</label>
            <input id="projectName" name="projectName" required className="field" placeholder={t("model3d.projectPlaceholder")} />
          </div>
        ) : (
          <div>
            <label className="label" htmlFor="projectId">{t("model3d.project")}</label>
            <select id="projectId" className="field" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className="label" htmlFor="prompt">{t("model3d.prompt")}</label>
          <textarea id="prompt" name="prompt" rows={4} required className="field" placeholder={t("model3d.promptPlaceholder")} />
        </div>
        <div>
          <label className="label" htmlFor="stylePackId">{t("model3d.style")}</label>
          <select id="stylePackId" name="stylePackId" className="field" defaultValue="">
            <option value="">{t("model3d.noStyle")}</option>
            {STYLE_PACKS.map((pack) => <option key={pack.id} value={pack.id}>{pack.name[locale]}</option>)}
          </select>
        </div>
        {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}
        <button type="submit" disabled={busy} className="btn-primary justify-center px-4 py-2">
          {busy ? t("model3d.working") : t("model3d.generate")}
        </button>
      </div>
      <aside className="card h-fit space-y-3">
        <h2 className="font-semibold">{t("model3d.recent")}</h2>
        {works.length ? (
          <ul className="space-y-2 text-sm">
            {works.map((work) => {
              const title = (work.input.model3dRecipe as { title?: string } | undefined)?.title ?? String(work.input.prompt ?? work.id);
              const badge = work.done.review ? t("model3d.approved") : work.waitingFor === "preview" ? t("model3d.stageWaiting") : t("model3d.stagePending");
              return (
                <li key={work.id}>
                  <Link href={`/tools/model3d/${work.projectId}/${work.id}`} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 transition hover:border-accent">
                    <span className="truncate">{title}</span>
                    <span className="shrink-0 text-xs text-muted">{badge}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t("model3d.recentEmpty")}</p>
        )}
      </aside>
    </form>
  );
}
