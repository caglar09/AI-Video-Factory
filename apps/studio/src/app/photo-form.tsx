"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { STYLE_PACKS } from "@ys/core";
import { useI18n } from "./locale-provider";
import { ProjectPicker, type ProjectOption } from "../ui/project-picker";
import { EmptyState, OutputCard, ToolForm } from "../ui/work-shell";

interface Character { id: string; name: string; identityCard?: { status: "draft" | "ready" } | null }
interface Work { id: string; projectId: string; done: Record<string, string> }

export function PhotoForm() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState("");
  const [defaultStylePackId, setDefaultStylePackId] = useState("");
  const [defaultCharacterId, setDefaultCharacterId] = useState("");
  const [characters, setCharacters] = useState<Character[]>([]);
  const [work, setWork] = useState<Work>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"single" | "variations" | "batch">("single");
  const [retryReady, setRetryReady] = useState(false);

  useEffect(() => { void Promise.all([fetch("/api/projects"), fetch("/api/characters/studio").catch(() => null)]).then(async ([projectsRes, charactersRes]) => {
    if (!projectsRes.ok) throw new Error(t("photo.loadFailed"));
    const projectBody = await projectsRes.json() as { projects?: ProjectOption[] };
    const characterBody = charactersRes?.ok ? await charactersRes.json() as { characters?: Character[] } : {};
    const rows = projectBody.projects ?? []; const preferred = new URLSearchParams(window.location.search).get("project"); const selected = rows.find((p) => p.id === preferred) ?? rows[0]; setProjects(rows); setProjectId(selected?.id ?? ""); setDefaultStylePackId(selected?.defaultStylePackId ?? ""); setDefaultCharacterId(selected?.defaultCharacterIds?.[0] ?? ""); setCharacters((characterBody.characters ?? []).filter((c) => c.identityCard?.status === "ready"));
  }).catch(() => setError(t("photo.loadFailed"))); }, [t]);

  function selectProject(id: string) {
    const selected = projects.find((project) => project.id === id);
    setProjectId(id); setDefaultStylePackId(selected?.defaultStylePackId ?? ""); setDefaultCharacterId(selected?.defaultCharacterIds?.[0] ?? "");
  }

  useEffect(() => {
    if (!work) return;
    if (work.done.review) {
      router.push(`/gallery?projectId=${work.projectId}`);
      return;
    }
    if (retryReady) return;
    const timer = window.setTimeout(() => {
      void fetch(`/api/projects/${work.projectId}/works/${work.id}`).then((r) => r.json()).then((b: { work?: Work; job?: { status: string } | null }) => {
        if (!b.work) throw new Error(t("photo.loadFailed"));
        setWork(b.work);
        if (b.work.done.review) {
          router.push(`/gallery?projectId=${work.projectId}`);
          return;
        }
        if (b.job?.status === "error") {
          setError(t("photo.jobFailed")); setBusy(false); setRetryReady(true);
          return;
        }
        if (b.job?.status === "done") router.push(`/gallery?projectId=${work.projectId}`);
      }).catch(() => { setError(t("photo.loadFailed")); setBusy(false); setRetryReady(true); });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [work, retryReady, router, t]);

  async function submit(form: FormData) {
    setBusy(true); setError("");
    setRetryReady(false);
    try {
      const selected = projectId;
      if (!selected) throw new Error(t("projects.required"));
      const mode = String(form.get("mode"));
      const body = {
        mode, prompt: mode === "batch" ? "" : form.get("prompt"),
        batchPrompts: mode === "batch" ? String(form.get("batchPrompts")).split("\n").map((x) => x.trim()).filter(Boolean) : [],
        count: mode === "variations" ? Number(form.get("count")) : 1, aspectRatio: form.get("aspectRatio"), sizePreset: form.get("sizePreset"),
        stylePackId: form.get("stylePackId") || undefined, styleLock: form.get("styleLock") === "on", improvePrompt: form.get("improvePrompt") === "on",
        tier: "economy",
        budgetUsd: Number(form.get("budgetUsd")),
        characterId: form.get("characterId") || undefined,
      };
      const response = await fetch(`/api/projects/${selected}/works`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: body }) });
      const result = await response.json() as { work?: Work; error?: string };
      if (!response.ok || !result.work) throw new Error(result.error ?? t("photo.jobFailed"));
      setWork(result.work);
    } catch (e) { setError(e instanceof Error ? e.message : t("photo.jobFailed")); setBusy(false); }
  }

  async function retryWork(currentWork: Work, form: HTMLFormElement) {
    const budgetUsd = Number(new FormData(form).get("budgetUsd"));
    if (!Number.isFinite(budgetUsd) || budgetUsd <= 0) {
      setError(t("photo.budgetRequired"));
      setRetryReady(true);
      return;
    }
    setBusy(true); setError(""); setRetryReady(false);
    try {
      const response = await fetch(`/api/projects/${currentWork.projectId}/works`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workId: currentWork.id, budgetUsd }),
      });
      const result = await response.json() as { work?: Work; error?: string };
      if (!response.ok || !result.work) throw new Error(result.error ?? t("photo.jobFailed"));
      setWork(result.work);
    } catch (e) { setError(e instanceof Error ? e.message : t("photo.jobFailed")); setBusy(false); setRetryReady(true); }
  }

  return <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
    <ToolForm action={submit} className="">
      <div><h1 className="text-2xl font-semibold">{t("photo.title")}</h1><p className="mt-2 text-sm text-muted">{t("photo.intro")}</p></div>
      <ProjectPicker projects={projects} value={projectId} onChange={selectProject} onCreated={(project) => setProjects((rows) => [project, ...rows])} />
      <div><label className="label" htmlFor="mode">{t("photo.mode")}</label><select id="mode" name="mode" className="field" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}><option value="single">{t("photo.single")}</option><option value="variations">{t("photo.variations")}</option><option value="batch">{t("photo.batch")}</option></select></div>
      {mode === "batch" ? <div><label className="label" htmlFor="batchPrompts">{t("photo.batchPrompts")}</label><textarea id="batchPrompts" name="batchPrompts" rows={5} className="field" placeholder={t("photo.batchHint")} /></div> : <div><label className="label" htmlFor="prompt">{t("photo.prompt")}</label><textarea id="prompt" name="prompt" rows={5} className="field" placeholder={t("photo.promptPlaceholder")} /></div>}
      <div className={`grid gap-4 ${mode === "variations" ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        {mode === "variations" && <div><label className="label" htmlFor="count">{t("photo.count")}</label><input id="count" name="count" type="number" min={2} max={8} defaultValue={3} className="field" /></div>}
        <div><label className="label" htmlFor="aspectRatio">{t("photo.ratio")}</label><select id="aspectRatio" name="aspectRatio" className="field" defaultValue="1:1"><option>1:1</option><option>16:9</option><option>9:16</option></select></div>
        <div><label className="label" htmlFor="sizePreset">{t("photo.size")}</label><select id="sizePreset" name="sizePreset" className="field" defaultValue="medium"><option value="small">{t("photo.small")}</option><option value="medium">{t("photo.medium")}</option><option value="large">{t("photo.large")}</option></select><p className="mt-1 text-xs text-muted">{t("photo.sizeHint")}</p></div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="label" htmlFor="characterId">{t("photo.character")}</label><select id="characterId" name="characterId" className="field" value={characters.some((character) => character.id === defaultCharacterId) ? defaultCharacterId : ""} onChange={(event) => setDefaultCharacterId(event.target.value)}><option value="">{t("photo.noCharacter")}</option>{characters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}</select></div>
        <div><label className="label" htmlFor="budgetUsd">{t("photo.budget")}</label><input id="budgetUsd" name="budgetUsd" type="number" min="0.01" step="0.01" required className="field" /><p className="mt-1 text-xs text-muted">{t("photo.budgetHint")}</p></div>
      </div>
      <div><label className="label" htmlFor="stylePackId">{t("photo.style")}</label><select id="stylePackId" name="stylePackId" className="field" value={defaultStylePackId} onChange={(event) => setDefaultStylePackId(event.target.value)}><option value="">{t("photo.noStyle")}</option>{STYLE_PACKS.map((pack) => <option key={pack.id} value={pack.id}>{pack.name[locale]}</option>)}</select></div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="styleLock" />{t("photo.styleLock")}</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="improvePrompt" />{t("photo.improve")}</label>
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}
      {retryReady && work && <button type="button" onClick={(event) => void retryWork(work, event.currentTarget.form!)} disabled={busy} className="btn-primary justify-center px-4 py-2">{t("photo.retry")}</button>}
      <button type="submit" disabled={busy || retryReady} className="btn-primary justify-center px-4 py-2">{busy ? t("photo.working") : t("photo.generate")}</button>
    </ToolForm>
    <OutputCard className="h-fit space-y-3"><h2 className="font-semibold">{t("photo.gallery")}</h2><EmptyState>{t("photo.galleryHint")}</EmptyState><Link className="text-sm text-accent underline" href="/gallery">{t("photo.openGallery")} →</Link></OutputCard>
  </div>;
}
