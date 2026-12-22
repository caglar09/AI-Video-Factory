"use client";

import { workDetailHref } from "../lib/routes";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { STYLE_PACKS } from "@ys/core";
import type { WorkState } from "@ys/pipeline/light";
import { useI18n } from "./locale-provider";
import { ProjectPicker, type ProjectOption } from "../ui/project-picker";
import { EmptyState, OutputCard, ToolForm } from "../ui/work-shell";
import { StatusChip } from "../ui/status-chip";
import { ModelPicker, withRoleModel } from "../ui/model-picker";
import { ToolFlow } from "../ui/tool-flow";
import { StepsStrip } from "../ui/steps-strip";
import type { AgentRole, ModelChoice } from "@ys/core";

interface StyleCharacter { id: string; name: string; stylePack?: string }
interface PalettePhoto { id: string; title?: string; stylePack?: string; media: string; mimeType: string }


/** Yeni 3D model işi başlatma formu ve seçili projenin son 3D işleri. */
export function Model3dForm({ initialInput, initialProjectId }: { initialInput?: Record<string, unknown>; initialProjectId?: string }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState(initialProjectId ?? "");
  const [defaultStylePackId, setDefaultStylePackId] = useState(typeof initialInput?.stylePackId === "string" ? initialInput.stylePackId : "");
  const [characters, setCharacters] = useState<StyleCharacter[]>([]);
  const [photos, setPhotos] = useState<PalettePhoto[]>([]);
  const [characterId, setCharacterId] = useState(typeof initialInput?.characterId === "string" ? initialInput.characterId : "");
  const [referenceItemId, setReferenceItemId] = useState(typeof initialInput?.referenceItemId === "string" ? initialInput.referenceItemId : "");
  const [works, setWorks] = useState<WorkState[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [agentModels, setAgentModels] = useState<Partial<Record<AgentRole, ModelChoice>>>({});

  useEffect(() => {
    void fetch("/api/projects").then(async (res) => {
      if (!res.ok) throw new Error(t("model3d.loadFailed"));
      const body = (await res.json()) as { projects?: ProjectOption[] };
      const rows = body.projects ?? [];
      setProjects(rows);
      const preferred = new URLSearchParams(window.location.search).get("project");
      const wanted = preferred ?? initialProjectId;
      const selected = wanted ? rows.find((row) => row.id === wanted) : rows[0];
      setProjectId(selected?.id ?? "");
      setDefaultStylePackId(selected?.defaultStylePackId ?? "");
      const params = new URLSearchParams(window.location.search);
      setCharacterId(params.get("characterId") ?? "");
      setReferenceItemId(params.get("ref") ?? params.get("referenceItemId") ?? "");
    }).catch(() => setError(t("model3d.loadFailed")));
    void fetch("/api/characters/studio").then(async (res) => { const body = await res.json() as { characters?: StyleCharacter[] }; setCharacters(body.characters ?? []); }).catch(() => {});
  }, [t]);

  function selectProject(id: string) {
    const selected = projects.find((project) => project.id === id);
    setProjectId(id);
    setDefaultStylePackId(selected?.defaultStylePackId ?? "");
  }

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/projects/${projectId || "projesiz"}/works`).then(async (res) => {
      if (!res.ok) return;
      const body = (await res.json()) as { works?: WorkState[] };
      if (!cancelled) setWorks((body.works ?? []).filter((work) => work.kind === "model3d"));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [projectId]);

  useEffect(() => {
    let active = true;
    void fetch("/api/gallery?kind=photo" + (projectId ? "&projectId=" + encodeURIComponent(projectId) : "")).then(async (res) => { const body = await res.json() as { items?: PalettePhoto[] }; if (active) setPhotos((body.items ?? []).filter((item) => item.media === "image" && item.mimeType.startsWith("image/"))); }).catch(() => {});
    return () => { active = false; };
  }, [projectId]);

  const submitting = useRef(false);

  async function submit(form: FormData) {
    // Çift tıklama ikinci bir iş açmasın.
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const selected = projectId || "projesiz";
      const stylePackId = String(form.get("stylePackId")).trim();
      const response = await fetch(`/api/projects/${selected}/works`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "model3d",
          input: {
            prompt: String(form.get("prompt")),
            ...(stylePackId ? { stylePackId } : {}),
            ...(characterId ? { characterId } : {}),
            ...(referenceItemId ? { referenceItemId } : {}),
            ...(Object.keys(agentModels).length ? { agentModels } : {}),
          },
        }),
      });
      const result = (await response.json()) as { work?: WorkState; error?: string };
      if (!response.ok || !result.work) throw new Error(result.error ?? t("model3d.jobFailed"));
      router.push(workDetailHref(selected, result.work.id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("model3d.jobFailed"));
      setBusy(false);
    } finally { submitting.current = false; }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <ToolForm onSubmit={(event) => { event.preventDefault(); void submit(new FormData(event.currentTarget)); }}>
        <div>
          <h1 className="text-2xl font-semibold">{t("model3d.title")}</h1>
          <p className="mt-2 text-sm text-muted">{t("model3d.intro")}</p>
        </div>
        <StepsStrip steps={["steps.model3d.describe", "steps.model3d.generate", "steps.model3d.inspect", "steps.model3d.approve"]} />
        <ProjectPicker projects={projects} value={projectId} onChange={selectProject} onCreated={(project) => setProjects((rows) => [project, ...rows])} />
        <ToolFlow tool="model3d" />
        <div>
          <label className="label" htmlFor="prompt">{t("model3d.prompt")}</label>
          <textarea id="prompt" name="prompt" rows={4} required defaultValue={typeof initialInput?.prompt === "string" ? initialInput.prompt : ""} className="field" placeholder={t("model3d.promptPlaceholder")} />
        </div>
        <div>
          <label className="label" htmlFor="stylePackId">{t("model3d.style")}</label>
          <select id="stylePackId" name="stylePackId" className="field" value={defaultStylePackId} onChange={(event) => setDefaultStylePackId(event.target.value)}>
            <option value="">{t("model3d.noStyle")}</option>
            {STYLE_PACKS.map((pack) => <option key={pack.id} value={pack.id}>{pack.name[locale]}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="characterId">{t("model3d.characterReference")}</label>
          <select id="characterId" className="field" value={characterId} onChange={(event) => { const id = event.target.value; setCharacterId(id); const style = characters.find((character) => character.id === id)?.stylePack; if (style) setDefaultStylePackId(style); }}>
            <option value="">{t("model3d.noCharacterReference")}</option>
            {characters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="referenceItemId">{t("model3d.paletteReference")}</label>
          <select id="referenceItemId" className="field" value={referenceItemId} onChange={(event) => { const id = event.target.value; setReferenceItemId(id); const style = photos.find((photo) => photo.id === id)?.stylePack; if (style) setDefaultStylePackId(style); }}>
            <option value="">{t("model3d.noPaletteReference")}</option>
            {photos.map((photo) => <option key={photo.id} value={photo.id}>{photo.title ?? photo.id}</option>)}
          </select>
        </div>
      <ModelPicker roles={["model3d-designer"]} agentModels={agentModels} onAgentModelChange={(role, model) => setAgentModels((current) => withRoleModel(current, role, model))} />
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
                  <Link href={workDetailHref(work.projectId, work.id)} className="flex items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 transition hover:border-accent">
                    <span className="truncate">{title}{typeof work.input.actualAgentModel === "string" ? ` · ${t("modelPicker.used", { model: work.input.actualAgentModel })}` : ""}</span>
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
