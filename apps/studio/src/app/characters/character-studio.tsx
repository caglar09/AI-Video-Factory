"use client";

import { useEffect, useState } from "react";
import { useI18n } from "../locale-provider";
import { ProjectPicker, type ProjectOption } from "../../ui/project-picker";
import { EmptyState, OutputCard, ToolForm } from "../../ui/work-shell";
import { ModelPicker, withRoleModel } from "../../ui/model-picker";
import { ToolFlow } from "../../ui/tool-flow";
import type { AgentRole, ModelChoice } from "@ys/core";
import type { WorkActivityEntry } from "@ys/pipeline/light";
import { ActivityLog } from "../../ui/activity-log";

interface IdentityCard { id: string; status: "draft" | "ready"; views: { front?: string; side?: string; back?: string }; expressions: { id: string; label: string; itemId: string }[]; poses: { id: string; label: string; itemId: string }[] }
interface GalleryItem { id: string; key: string; title?: string }
interface Character { id: string; name: string; description: string; distinctive: string[]; identityCard: IdentityCard | null; identityItems: GalleryItem[] }
interface ActiveWork { projectId: string; workId: string }

const labels = ["front", "side", "back"] as const;

/**
 * hideList: kayıt listesini gizler. hideCreate: yeni kayıt formunu gizler (tek karakterin sayfasında).
 * compact: kartta ad ve görselleri tekrar etmez, yalnız durumu ve düğmeleri gösterir.
 * onCreated: yeni karakter kaydedilince çağrılır (sayfa karakterin kendi sayfasına geçer).
 * photoId: yeni karakterin örnek fotoğrafı olarak eklenecek galeri öğesi ("Bundan karakter yap").
 */
export function CharacterStudio({ hideList = false, hideCreate = false, compact = false, initialInput, initialProjectId, onCreated, photoId }: { hideList?: boolean; hideCreate?: boolean; compact?: boolean; initialInput?: Record<string, unknown>; initialProjectId?: string; onCreated?: (characterId: string) => void; photoId?: string }) {
  const { t } = useI18n();
  const [characters, setCharacters] = useState<Character[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState(initialProjectId ?? "");
  const [budget, setBudget] = useState(typeof initialInput?.budgetUsd === "number" ? String(initialInput.budgetUsd) : "");
  const [active, setActive] = useState<ActiveWork>();
  // Son işin günlüğü: iş bitse de yanda görünür kalır (Logu aç).
  const [logWork, setLogWork] = useState<ActiveWork>();
  const [activity, setActivity] = useState<WorkActivityEntry[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [providerId, setProviderId] = useState("");
  const [agentModels, setAgentModels] = useState<Partial<Record<AgentRole, ModelChoice>>>({});
  const visibleCharacters = typeof initialInput?.characterId === "string" ? characters.filter((character) => character.id === initialInput.characterId) : characters;

  async function reload() {
    const [charactersRes, projectsRes] = await Promise.all([fetch("/api/characters/studio"), fetch("/api/projects")]);
    if (!charactersRes.ok || !projectsRes.ok) throw new Error(t("character.loadFailed"));
    const characterBody = await charactersRes.json() as { characters: Character[] };
    const projectBody = await projectsRes.json() as { projects: ProjectOption[] };
    setCharacters(characterBody.characters);
    setProjects(projectBody.projects);
    const preferred = new URLSearchParams(window.location.search).get("project");
    setProjectId((current) => current || projectBody.projects.find((project) => project.id === (preferred ?? initialProjectId))?.id || projectBody.projects[0]?.id || "");
  }

  useEffect(() => { void reload().catch(() => setError(t("character.loadFailed"))); }, [t]);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: number;
    const poll = async () => {
      try {
        const response = await fetch(`/api/projects/${active.projectId}/works/${active.workId}`);
        const body = await response.json() as { job?: { status: string }; work?: { activity?: WorkActivityEntry[] } };
        if (cancelled) return;
        if (!response.ok || !body.work) throw new Error(t("character.loadFailed"));
        setActivity(body.work.activity ?? []);
        if (body.job?.status === "running") timer = window.setTimeout(() => void poll(), 1200);
        else {
          if (body.job?.status === "error") setError(t("character.jobFailed"));
          else await reload();
          setActive(undefined);
        }
      } catch {
        if (!cancelled) { setError(t("character.jobFailed")); setActive(undefined); }
      }
    };
    timer = window.setTimeout(() => void poll(), 1200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [active, t]);

  async function createCharacter(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await fetch("/api/characters/studio", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: form.get("name"), description: form.get("description"), distinctive: String(form.get("distinctive") ?? "").split(",").map((x) => x.trim()).filter(Boolean) }) });
      const body = await response.json() as { error?: string; character?: { id: string } };
      if (!response.ok) throw new Error(body.error ?? t("character.jobFailed"));
      formElement.reset();
      const created = body.character?.id;
      // Seçili fotoğraf yeni karakterin örnek fotoğrafı olur; eklenemezse karakter yine de kaydedilmiştir.
      if (created && photoId) {
        const added = await fetch(`/api/characters/studio/${created}/references`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ itemId: photoId }) });
        if (!added.ok) setError(t("characters.referenceFailed"));
      }
      await reload();
      if (created) onCreated?.(created);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("character.jobFailed")); }
    finally { setBusy(false); }
  }

  async function generate(characterId: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/works`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "character", input: { characterId, budgetUsd: Number(budget), ...(providerId ? { providerId } : {}), ...(Object.keys(agentModels).length ? { agentModels } : {}) } }) });
      const body = await response.json() as { work?: { id: string }; error?: string };
      if (!response.ok || !body.work) throw new Error(body.error ?? t("character.jobFailed"));
      setActive({ projectId, workId: body.work.id });
      setLogWork({ projectId, workId: body.work.id });
      setActivity([]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("character.jobFailed")); }
    finally { setBusy(false); }
  }

  async function approve(characterId: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/characters/studio/${characterId}/identity-card`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "ready" }) });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? t("character.jobFailed"));
      await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("character.jobFailed")); }
    finally { setBusy(false); }
  }

  return <section className="grid gap-4">
    {!compact && <header><h2 className="text-xl font-semibold">{t("character.studio")}</h2><p className="mt-1 text-sm text-muted">{t("character.studioHint")}</p></header>}
    {!hideCreate && <ToolForm onSubmit={(event) => void createCharacter(event)} className="gap-3">
      <h3 className="font-semibold">{t("character.create")}</h3>
      <div className="grid gap-3 sm:grid-cols-2"><div><label className="label" htmlFor="studio-character-name">{t("character.name")}</label><input id="studio-character-name" name="name" required maxLength={100} className="field" /></div>
        <div><label className="label" htmlFor="studio-character-distinctive">{t("character.distinctive")}</label><input id="studio-character-distinctive" name="distinctive" className="field" placeholder={t("character.distinctiveHint")} /></div></div>
      <div><label className="label" htmlFor="studio-character-description">{t("character.description")}</label><textarea id="studio-character-description" name="description" required rows={3} className="field" /></div>
      {photoId && <p className="text-xs text-muted">{t("characters.fromPhoto")}</p>}
      <button className="btn-primary w-fit px-4 py-2" disabled={busy}>{t("character.save")}</button>
    </ToolForm>}
    <div className="card grid gap-3 sm:grid-cols-3">
      <ProjectPicker projects={projects} value={projectId} onChange={setProjectId} onCreated={(project) => setProjects((current) => [project, ...current])} disabled={busy} />
      <div><label className="label" htmlFor="character-budget">{t("character.budget")}</label><input id="character-budget" type="number" min="0.01" step="0.01" required value={budget} onChange={(event) => setBudget(event.target.value)} className="field" /></div>
      <p className="self-end text-xs text-muted">{t("character.budgetHint")}</p>
      <ToolFlow tool="character" />
      <ModelPicker capability="t2i,i2i_multiref" providerId={providerId} onProviderChange={setProviderId} roles={["asset-guess", "asset-gate"]} agentModels={agentModels} onAgentModelChange={(role, model) => setAgentModels((current) => withRoleModel(current, role, model))} />
    </div>
    {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}
    {!hideList && (visibleCharacters.length ? <div className="grid gap-4 md:grid-cols-2">{visibleCharacters.map((character) => {
      const items = new Map(character.identityItems.map((item) => [item.id, item]));
      const card = character.identityCard;
      const ids = card ? [...labels.map((key) => card.views[key]), ...card.expressions.map((x) => x.itemId), ...card.poses.map((x) => x.itemId)].filter((id): id is string => !!id) : [];
      return <OutputCard key={character.id} className="grid content-start gap-3">
        <div className="flex items-start justify-between gap-3">{compact ? <span /> : <div><h3 className="font-semibold">{character.name}</h3><p className="text-sm text-muted">{character.description}</p><p className="mt-1 text-xs text-muted">{character.distinctive.join(" · ")}</p></div>}<span className="rounded bg-panel-2 px-2 py-1 text-xs">{t(card?.status === "ready" ? "character.ready" : card ? "character.draft" : "character.noCard")}</span></div>
        {!compact && <div className="flex flex-wrap gap-2">{ids.map((id) => { const item = items.get(id); return item ? <img key={id} src={`/api/assets/${item.key}`} alt={item.title ?? character.name} className="h-20 w-20 rounded border border-line object-cover" /> : null; })}</div>}
        <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary px-3 py-2" disabled={busy || !projectId || !budget || Boolean(active)} onClick={() => void generate(character.id)}>{active ? t("character.working") : t("character.generate")}</button>
          {card?.status === "draft" && ids.length === 11 && <button type="button" className="btn px-3 py-2" disabled={busy} onClick={() => void approve(character.id)}>{t("character.approve")}</button>}</div>
        {card?.status === "draft" && ids.length === 11 && <p role="status" className="text-xs text-muted">{t("character.approveOptional")}</p>}
      </OutputCard>;
    })}</div> : <EmptyState>{t("character.empty")}</EmptyState>)}
    {logWork && <section className="card grid gap-3" aria-label={t("act.title")}>
      <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{t("act.title")}</h3><a className="text-sm text-accent hover:underline" href={`/projects/${logWork.projectId}/works/${logWork.workId}`}>{t("character.openLog")}</a></div>
      <ActivityLog activity={activity} live={Boolean(active)} emptyMessage={t("act.work.empty")} />
    </section>}
  </section>;
}
