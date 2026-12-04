"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { STYLE_PACKS } from "@ys/core";
import type { WorkState } from "@ys/pipeline/light";
import { useI18n } from "./locale-provider";
import { ProjectPicker, type ProjectOption } from "../ui/project-picker";
import { EmptyState, OutputCard, ToolForm } from "../ui/work-shell";
import { StatusChip } from "../ui/status-chip";


/** Yeni 3D model işi başlatma formu ve seçili projenin son 3D işleri. */
export function Model3dForm() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState("");
  const [defaultStylePackId, setDefaultStylePackId] = useState("");
  const [works, setWorks] = useState<WorkState[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/projects").then(async (res) => {
      if (!res.ok) throw new Error(t("model3d.loadFailed"));
      const body = (await res.json()) as { projects?: ProjectOption[] };
      const rows = body.projects ?? [];
      setProjects(rows);
      const preferred = new URLSearchParams(window.location.search).get("project");
      const selected = rows.find((row) => row.id === preferred) ?? rows[0];
      setProjectId(selected?.id ?? "");
      setDefaultStylePackId(selected?.defaultStylePackId ?? "");
    }).catch(() => setError(t("model3d.loadFailed")));
  }, [t]);

  function selectProject(id: string) {
    const selected = projects.find((project) => project.id === id);
    setProjectId(id);
    setDefaultStylePackId(selected?.defaultStylePackId ?? "");
  }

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
      const selected = projectId;
      if (!selected) throw new Error(t("projects.required"));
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
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <ToolForm action={submit}>
        <div>
          <h1 className="text-2xl font-semibold">{t("model3d.title")}</h1>
          <p className="mt-2 text-sm text-muted">{t("model3d.intro")}</p>
        </div>
        <ProjectPicker projects={projects} value={projectId} onChange={selectProject} onCreated={(project) => setProjects((rows) => [project, ...rows])} />
        <div>
          <label className="label" htmlFor="prompt">{t("model3d.prompt")}</label>
          <textarea id="prompt" name="prompt" rows={4} required className="field" placeholder={t("model3d.promptPlaceholder")} />
        </div>
        <div>
          <label className="label" htmlFor="stylePackId">{t("model3d.style")}</label>
          <select id="stylePackId" name="stylePackId" className="field" value={defaultStylePackId} onChange={(event) => setDefaultStylePackId(event.target.value)}>
            <option value="">{t("model3d.noStyle")}</option>
            {STYLE_PACKS.map((pack) => <option key={pack.id} value={pack.id}>{pack.name[locale]}</option>)}
          </select>
        </div>
        {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}
        <button type="submit" disabled={busy} className="btn-primary justify-center px-4 py-2">
          {busy ? t("model3d.working") : t("model3d.generate")}
        </button>
      </ToolForm>
      <OutputCard className="h-fit space-y-3">
        <h2 className="font-semibold">{t("model3d.recent")}</h2>
        {works.length ? (
          <ul className="space-y-2 text-sm">
            {works.map((work) => {
              const title = (work.input.model3dRecipe as { title?: string } | undefined)?.title ?? String(work.input.prompt ?? work.id);
              return (
                <li key={work.id}>
                  <Link href={`/tools/model3d/${work.projectId}/${work.id}`} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 transition hover:border-accent">
                    <span className="truncate">{title}</span>
                    <StatusChip status={work.done.review ? "done" : work.waitingFor === "preview" ? "waiting" : "draft"} />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState>{t("model3d.recentEmpty")}</EmptyState>
        )}
      </OutputCard>
    </div>
  );
}
