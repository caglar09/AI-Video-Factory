"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { isCardShaky, isCardUsable, STYLE_PACKS, type CharacterIdentityCard } from "@ys/core";
import type { AgentRole, ModelChoice } from "@ys/core";
import type { WorkActivityEntry, WorkState, WorkStatusInfo } from "@ys/pipeline/light";
import { useI18n } from "./locale-provider";
import type { JobView } from "../lib/types";
import { ActivityLog } from "../ui/activity-log";
import { ProjectPicker, type ProjectOption } from "../ui/project-picker";
import { EmptyState, OutputCard, ToolForm } from "../ui/work-shell";
import { ModelPicker, plainRoleName, withRoleModel } from "../ui/model-picker";
import { ToolFlow } from "../ui/tool-flow";
import { StepsStrip } from "../ui/steps-strip";
import { WorkFailureSummary } from "../ui/work-failure-summary";
import { limitOf } from "../lib/limit";
import { LimitNote } from "../ui/limit-note";

interface Character { id: string; name: string; identityCard?: CharacterIdentityCard | null }
interface Work { id: string; projectId: string; kind?: WorkState["kind"]; createdAt?: string; done: Record<string, string>; waitingFor?: string; activeStage?: string; heartbeatAt?: string; lastError?: WorkState["lastError"]; activity?: WorkActivityEntry[]; input?: Record<string, unknown> }
interface GalleryPhoto { id: string; key?: string; title?: string; media: string; mimeType: string }
interface PhotoEstimate { capability: string; totalUsd: number | null; providerId: string | null; priceKnown?: boolean; unknownProviders?: string[]; agentModels?: Partial<Record<AgentRole, ModelChoice>> }

export function PhotoForm({ initialInput, initialProjectId }: { initialInput?: Record<string, unknown>; initialProjectId?: string }) {
  const { t, fmt, locale } = useI18n();
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState(initialProjectId ?? "");
  const [defaultStylePackId, setDefaultStylePackId] = useState("");
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<string[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [galleryPhotos, setGalleryPhotos] = useState<GalleryPhoto[]>([]);
  const [referenceItemIds, setReferenceItemIds] = useState<string[]>(Array.isArray(initialInput?.referenceItemIds) ? initialInput.referenceItemIds.filter((id): id is string => typeof id === "string") : []);
  const [work, setWork] = useState<Work>();
  const [job, setJob] = useState<JobView | null>(null);
  const [serverStatus, setServerStatus] = useState<WorkStatusInfo | undefined>(undefined);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"single" | "variations" | "batch">(initialInput?.mode === "variations" || initialInput?.mode === "batch" ? initialInput.mode : "single");
  const [count, setCount] = useState(typeof initialInput?.count === "number" ? initialInput.count : 3);
  const [aspectRatio, setAspectRatio] = useState<"1:1" | "16:9" | "9:16">(initialInput?.aspectRatio === "16:9" || initialInput?.aspectRatio === "9:16" ? initialInput.aspectRatio : "1:1");
  const [limitFilled, setLimitFilled] = useState(typeof initialInput?.budgetUsd === "number");
  const [estimate, setEstimate] = useState<PhotoEstimate>();
  const [retryReady, setRetryReady] = useState(false);
  const [providerId, setProviderId] = useState("");
  const [agentModels, setAgentModels] = useState<Partial<Record<AgentRole, ModelChoice>>>({});

  useEffect(() => { void Promise.all([fetch("/api/projects"), fetch("/api/characters/studio").catch(() => null)]).then(async ([projectsRes, charactersRes]) => {
    if (!projectsRes.ok) throw new Error(t("photo.loadFailed"));
    const projectBody = await projectsRes.json() as { projects?: ProjectOption[] };
    const characterBody = charactersRes?.ok ? await charactersRes.json() as { characters?: Character[] } : {};
    const rows = projectBody.projects ?? []; const params = new URLSearchParams(window.location.search); const wanted = params.get("project") ?? initialProjectId; const selected = wanted ? rows.find((p) => p.id === wanted) : rows[0]; const preferredCharacters = params.getAll("characterId"); const inputCharacters = Array.isArray(initialInput?.characterIds) ? initialInput.characterIds.filter((id): id is string => typeof id === "string") : typeof initialInput?.characterId === "string" ? [initialInput.characterId] : []; const defaults = inputCharacters.length ? inputCharacters : preferredCharacters.length ? preferredCharacters : selected?.defaultCharacterIds ?? []; setProjects(rows); setProjectId(selected?.id ?? ""); setDefaultStylePackId(typeof initialInput?.stylePackId === "string" ? initialInput.stylePackId : selected?.defaultStylePackId ?? ""); const allCharacters = characterBody.characters ?? []; const readyIds = new Set(allCharacters.filter((c) => isCardUsable(c.identityCard)).map((c) => c.id)); setSelectedCharacterIds(defaults.filter((id) => readyIds.has(id))); setCharacters(allCharacters);
  }).catch(() => setError(t("photo.loadFailed"))); }, [t]);

  useEffect(() => {
    // Projesiz iş bütün galeriden referans seçebilir.
    let active = true;
    void fetch("/api/gallery?kind=photo&limit=100" + (projectId ? "&projectId=" + encodeURIComponent(projectId) : "")).then(async (response) => {
      if (!response.ok) throw new Error(t("photo.loadFailed"));
      const body = await response.json() as { items?: GalleryPhoto[] };
      const params = new URLSearchParams(window.location.search);
      const selected = params.get("ref") ?? params.get("referenceItemId");
      if (!active) return;
      setGalleryPhotos(body.items ?? []);
      if (selected && (body.items ?? []).some((item) => item.id === selected)) setReferenceItemIds([selected]);
    }).catch(() => { if (active) setGalleryPhotos([]); });
    return () => { active = false; };
  }, [projectId, t]);

  useEffect(() => {
    let active = true;
    void fetch("/api/estimate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: "photo",
        mode,
        count: mode === "variations" ? count : 1,
        aspectRatio,
        characterIds: selectedCharacterIds,
        referenceItemIds,
        providerId,
        agentModels,
      }),
    }).then(async (response) => {
      if (!response.ok || !active) return;
      const body = await response.json() as Partial<PhotoEstimate>;
      if (active && typeof body.capability === "string") setEstimate({ capability: body.capability, totalUsd: body.totalUsd ?? null, providerId: body.providerId ?? null, priceKnown: body.priceKnown, unknownProviders: body.unknownProviders, agentModels: body.agentModels });
    }).catch(() => {});
    return () => { active = false; };
  }, [mode, count, aspectRatio, selectedCharacterIds, referenceItemIds, providerId, agentModels]);

  function selectProject(id: string) {
    const selected = projects.find((project) => project.id === id);
    setProjectId(id); setDefaultStylePackId(selected?.defaultStylePackId ?? ""); setSelectedCharacterIds(selected?.defaultCharacterIds ?? []);
  }

  useEffect(() => {
    if (!work) return;
    const workHref = `/projects/${work.projectId}/works/${work.id}`;
    if (work.done.review) {
      router.push(workHref);
      return;
    }
    if (retryReady) return;
    const timer = window.setTimeout(() => {
      void fetch(`/api/projects/${work.projectId}/works/${work.id}`).then((r) => r.json()).then((b: { work?: Work; job?: JobView | null; status?: WorkStatusInfo }) => {
        if (!b.work) throw new Error(t("photo.loadFailed"));
        setWork(b.work);
        setJob(b.job ?? null);
        setServerStatus(b.status);
        if (b.work.done.review) {
          router.push(workHref);
          return;
        }
        if (b.job?.status === "error") {
          setError(t("photo.jobFailed")); setBusy(false); setRetryReady(true);
          return;
        }
        if (b.job?.status === "done") router.push(workHref);
      }).catch(() => { setError(t("photo.loadFailed")); setBusy(false); setRetryReady(true); });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [work, retryReady, router, t]);

  const submitting = useRef(false);

  async function submit(form: FormData) {
    // Çift tıklama ikinci bir iş açmasın: durum güncellenmeden gelen ikinci gönderim burada durur.
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true); setError("");
    setRetryReady(false);
    try {
      const selected = projectId || "projesiz";
      const mode = String(form.get("mode"));
      if (form.get("styleLock") === "on" && !form.get("stylePackId")) throw new Error(t("photo.styleLockNeedsStyle"));
      const body = {
        mode, prompt: mode === "batch" ? "" : form.get("prompt"),
        batchPrompts: mode === "batch" ? String(form.get("batchPrompts")).split("\n").map((x) => x.trim()).filter(Boolean) : [],
        count: mode === "variations" ? Number(form.get("count")) : 1, aspectRatio: form.get("aspectRatio"), sizePreset: form.get("sizePreset"),
        stylePackId: form.get("stylePackId") || undefined, styleLock: form.get("styleLock") === "on", improvePrompt: form.get("improvePrompt") === "on",
        tier: "economy",
        budgetUsd: limitOf(form.get("budgetUsd")),
        characterId: form.getAll("characterIds")[0] || undefined,
        characterIds: form.getAll("characterIds"),
        referenceItemIds: form.getAll("referenceItemIds"),
        ...(providerId ? { providerId } : {}),
        ...(Object.keys(agentModels).length ? { agentModels } : {}),
      };
      const response = await fetch(`/api/projects/${selected}/works`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: body }) });
      const result = await response.json() as { work?: Work; error?: string };
      if (!response.ok || !result.work) throw new Error(result.error ?? t("photo.jobFailed"));
      setWork(result.work);
    } catch (e) { setError(e instanceof Error ? e.message : t("photo.jobFailed")); setBusy(false); }
    finally { submitting.current = false; }
  }

  async function retryWork(currentWork: Work, form: HTMLFormElement) {
    const budgetUsd = limitOf(new FormData(form).get("budgetUsd"));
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

  // Seçili karakterlerden seti eksik ya da onaysız olanlar: tek, satır içi uyarı.
  const shakyNames = characters.filter((c) => selectedCharacterIds.includes(c.id) && c.identityCard && isCardShaky(c.identityCard)).map((c) => c.name).join(", ");
  return <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
    <ToolForm onSubmit={(event) => { event.preventDefault(); void submit(new FormData(event.currentTarget)); }} className="">
      <div><h1 className="text-2xl font-semibold">{t("photo.title")}</h1><p className="mt-2 text-sm text-muted">{t("photo.intro")}</p></div>
      <StepsStrip steps={["steps.photo.describe", "steps.photo.character", "steps.photo.reference", "steps.photo.generate"]} />
      <ProjectPicker projects={projects} value={projectId} onChange={selectProject} onCreated={(project) => setProjects((rows) => [project, ...rows])} />
      <ToolFlow tool="photo" />
      <div><label className="label" htmlFor="mode">{t("photo.mode")}</label><select id="mode" name="mode" className="field" value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}><option value="single">{t("photo.single")}</option><option value="variations">{t("photo.variations")}</option><option value="batch">{t("photo.batch")}</option></select></div>
      {mode === "batch" ? <div><label className="label" htmlFor="batchPrompts">{t("photo.batchPrompts")}</label><textarea id="batchPrompts" name="batchPrompts" rows={5} className="field" defaultValue={Array.isArray(initialInput?.batchPrompts) ? initialInput.batchPrompts.filter((value): value is string => typeof value === "string").join("\n") : ""} placeholder={t("photo.batchHint")} /></div> : <div><label className="label" htmlFor="prompt">{t("photo.prompt")}</label><textarea id="prompt" name="prompt" rows={5} className="field" defaultValue={typeof initialInput?.prompt === "string" ? initialInput.prompt : ""} placeholder={t("photo.promptPlaceholder")} /></div>}
      <div className={`grid gap-4 ${mode === "variations" ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        {mode === "variations" && <div><label className="label" htmlFor="count">{t("photo.count")}</label><input id="count" name="count" type="number" min={2} max={8} value={count} onChange={(e) => setCount(Math.max(2, Math.min(8, Number(e.target.value) || 2)))} className="field" /></div>}
        <div><label className="label" htmlFor="aspectRatio">{t("photo.ratio")}</label><select id="aspectRatio" name="aspectRatio" className="field" value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value as typeof aspectRatio)}><option>1:1</option><option>16:9</option><option>9:16</option></select></div>
        <div><label className="label" htmlFor="sizePreset">{t("photo.size")}</label><select id="sizePreset" name="sizePreset" className="field" defaultValue={typeof initialInput?.sizePreset === "string" ? initialInput.sizePreset : "medium"}><option value="small">{t("photo.small")}</option><option value="medium">{t("photo.medium")}</option><option value="large">{t("photo.large")}</option></select><p className="mt-1 text-xs text-muted">{t("photo.sizeHint")}</p></div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <fieldset><legend className="label">{t("photo.character")}</legend><div className="grid max-h-32 gap-2 overflow-y-auto rounded-lg border border-line p-3">{characters.length ? characters.map((character) => { const usable = isCardUsable(character.identityCard); return <label key={character.id} className="flex flex-wrap items-center gap-2 text-sm"><input type="checkbox" name="characterIds" value={character.id} checked={selectedCharacterIds.includes(character.id)} disabled={!usable || (!selectedCharacterIds.includes(character.id) && selectedCharacterIds.length + referenceItemIds.length >= 4)} onChange={(event) => setSelectedCharacterIds((ids) => event.target.checked ? [...ids, character.id] : ids.filter((id) => id !== character.id))} />{character.name}{!usable && <span className="text-xs text-muted">· {t("photo.characterNotReady")} <a className="text-accent underline" href={`/characters/${encodeURIComponent(character.id)}`}>{t("photo.characterNotReadyOpen")}</a></span>}</label>; }) : <p className="text-sm text-muted">{t("photo.noCharacter")}</p>}</div>{shakyNames && <p role="status" className="mt-2 text-xs text-warn">{t("characters.card.shaky", { names: shakyNames })}</p>}</fieldset>
        <div><label className="label" htmlFor="budgetUsd">{t("photo.budget")}</label><input id="budgetUsd" name="budgetUsd" type="number" min="0.01" step="0.01" placeholder={t("limit.none")} defaultValue={typeof initialInput?.budgetUsd === "number" ? initialInput.budgetUsd : ""} className="field" onChange={(event) => setLimitFilled(limitOf(event.target.value) !== undefined)} /><p className="mt-1 text-xs text-muted">{t("photo.budgetHint")} {t("limit.hint")}</p>{limitFilled && <LimitNote services={estimate?.unknownProviders ?? []} />}</div>
      </div>
      <fieldset><legend className="label">{t("photo.references")}</legend><div className="grid max-h-64 gap-2 overflow-y-auto rounded-lg border border-line p-3">{galleryPhotos.filter((item) => item.media === "image" && item.mimeType.startsWith("image/")).map((item) => <label key={item.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="referenceItemIds" value={item.id} checked={referenceItemIds.includes(item.id)} disabled={!referenceItemIds.includes(item.id) && selectedCharacterIds.length + referenceItemIds.length >= 4} onChange={(event) => setReferenceItemIds((ids) => event.target.checked ? [...ids, item.id] : ids.filter((id) => id !== item.id))} />{item.key && <img src={`/api/assets/${item.key}`} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded object-cover" />}<span className="min-w-0 break-words">{item.title ?? item.id}</span></label>)}{referenceItemIds.filter((id) => !galleryPhotos.some((item) => item.id === id)).map((id) => <label key={id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="referenceItemIds" value={id} checked onChange={() => setReferenceItemIds((ids) => ids.filter((x) => x !== id))} /><span className="min-w-0 break-words">{id}</span></label>)}</div></fieldset>
      <div><label className="label" htmlFor="stylePackId">{t("photo.style")}</label><select id="stylePackId" name="stylePackId" className="field" value={defaultStylePackId} onChange={(event) => setDefaultStylePackId(event.target.value)}><option value="">{t("photo.noStyle")}</option>{STYLE_PACKS.map((pack) => <option key={pack.id} value={pack.id}>{pack.name[locale]}</option>)}</select></div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="styleLock" defaultChecked={initialInput?.styleLock === true} />{t("photo.styleLock")}</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="improvePrompt" defaultChecked={initialInput?.improvePrompt === true} />{t("photo.improve")}</label>
      {estimate && (
        <p role="status" aria-live="polite" className="rounded-lg border border-line bg-panel-2 px-3 py-2 text-xs text-muted">
          {estimate.totalUsd !== null && estimate.providerId
            ? t("photo.estimate", { usd: fmt.usd(estimate.totalUsd), capability: estimate.capability, provider: estimate.providerId })
            : estimate.priceKnown === false && estimate.providerId
              ? t("common.cost.unknown", { service: estimate.providerId })
              : t("photo.estimateNone")}
          {estimate.agentModels && Object.keys(estimate.agentModels).length > 0 && ` · ${t("photo.estimateAgents", { models: Object.entries(estimate.agentModels).map(([role, model]) => `${plainRoleName(role as AgentRole, t)}: ${model}`).join(", ") })}`}
        </p>
      )}
      <div className="sr-only" role="status" aria-live="polite">{busy ? t("photo.working") : ""}</div>
      <ModelPicker note={t("photo.modelNote")} capability={selectedCharacterIds.length || referenceItemIds.length ? "i2i_multiref" : "t2i"} providerId={providerId} onProviderChange={setProviderId} roles={["art-director"]} agentModels={agentModels} onAgentModelChange={(role, model) => setAgentModels((current) => withRoleModel(current, role, model))} />
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}
      {retryReady && work && <p role="status" className="text-xs text-muted">{t("photo.retryNote")}</p>}
      {retryReady && work && <div className="flex flex-wrap gap-2"><button type="button" onClick={(event) => void retryWork(work, event.currentTarget.form!)} disabled={busy} className="btn-primary justify-center px-4 py-2">{t("photo.retry")}</button><button type="button" onClick={() => { setRetryReady(false); setWork(undefined); setServerStatus(undefined); setError(""); }} disabled={busy} className="btn justify-center px-4 py-2">{t("photo.startNew")}</button></div>}
      <button type="submit" disabled={busy || retryReady} className="btn-primary justify-center px-4 py-2">{busy ? t("photo.working") : t("photo.generate")}</button>
    </ToolForm>
    <div className="grid content-start gap-4">
      <OutputCard className="h-fit space-y-3"><h2 className="font-semibold">{t("photo.gallery")}</h2><EmptyState>{t("photo.galleryHint")}</EmptyState><Link className="text-sm text-accent underline" href={projectId ? `/projects/${encodeURIComponent(projectId)}/library` : "/library"}>{t("photo.openGallery")} →</Link></OutputCard>
      {work && (
        <div className="space-y-4">
          <WorkFailureSummary
            work={{
              id: work.id,
              projectId: work.projectId,
              kind: work.kind ?? "photo",
              createdAt: work.createdAt ?? new Date(0).toISOString(),
              input: work.input ?? {},
              done: work.done,
              approved: {},
              waitingFor: work.waitingFor,
              activeStage: work.activeStage,
              heartbeatAt: work.heartbeatAt,
              lastError: work.lastError,
              activity: work.activity,
              stats: {},
            }}
            status={serverStatus ?? (busy ? { status: "running", stage: work.activeStage } : { status: "error", stage: work.lastError?.stage })}
            hideRetry
          />
          <OutputCard className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">{t("act.title")}</h2>
              <Link className="text-xs text-accent underline" href={`/projects/${encodeURIComponent(work.projectId)}/works/${encodeURIComponent(work.id)}`}>
                {t("work.detail.openWork")} →
              </Link>
            </div>
            <ActivityLog
              activity={work.activity ?? []}
              job={job}
              emptyMessage={t("act.work.empty")}
              live={busy}
              stalled={serverStatus?.status === "stalled"}
            />
          </OutputCard>
        </div>
      )}
    </div>
  </div>;
}
