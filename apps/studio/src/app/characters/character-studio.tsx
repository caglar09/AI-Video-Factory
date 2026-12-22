"use client";

import type { CostRequest } from "@ys/core";
import { approveWorkCostRequest, CostApprovalCard } from "../../ui/cost-approval-card";
import { limitOf } from "../../lib/limit";
import { workDetailHref } from "../../lib/routes";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../locale-provider";
import { ProjectPicker, type ProjectOption } from "../../ui/project-picker";
import { EmptyState, OutputCard, ToolForm } from "../../ui/work-shell";
import { ModelPicker, withRoleModel } from "../../ui/model-picker";
import { ToolFlow } from "../../ui/tool-flow";
import type { AgentRole, ModelChoice } from "@ys/core";
import type { WorkActivityEntry } from "@ys/pipeline/light";
import { workErrorSummaryText } from "../../lib/work-failure";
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
 * onChanged: iş başlayınca, bitince, hata verince ve onaydan sonra çağrılır (çevredeki sayfa kendini tazeler).
 * runningJob: sayfa yenilenince sürmekte olan iş; izleme kaldığı yerden devam eder.
 * photoId: yeni karakterin örnek fotoğrafı olarak eklenecek galeri öğesi ("Bundan karakter yap").
 */
export function CharacterStudio({ hideList = false, hideCreate = false, compact = false, initialInput, initialProjectId, onCreated, onChanged, runningJob, deletedWorkId, photoId }: { hideList?: boolean; hideCreate?: boolean; compact?: boolean; initialInput?: Record<string, unknown>; initialProjectId?: string; onCreated?: (characterId: string, referenceFailed?: boolean) => void; onChanged?: () => void; deletedWorkId?: string; runningJob?: ActiveWork; photoId?: string }) {
  const { t, locale } = useI18n();
  const [characters, setCharacters] = useState<Character[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState("");
  const [budget, setBudget] = useState(typeof initialInput?.budgetUsd === "number" ? String(initialInput.budgetUsd) : "");
  const [active, setActive] = useState<ActiveWork>();
  // Son işin günlüğü: iş bitse de yanda görünür kalır (Logu aç).
  const [logWork, setLogWork] = useState<ActiveWork>();
  // Harcama onayı bekleyen iş: onaylanınca izleme kaldığı yerden sürer.
  const [costWait, setCostWait] = useState<ActiveWork & { request: CostRequest }>();
  // Sayfada silinen iş günlük bölümünde açıksa o bölüm de kapanır.
  useEffect(() => { if (deletedWorkId) setLogWork((current) => (current?.workId === deletedWorkId ? undefined : current)); }, [deletedWorkId]);
  const [activity, setActivity] = useState<WorkActivityEntry[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [providerId, setProviderId] = useState("");
  const [agentModels, setAgentModels] = useState<Partial<Record<AgentRole, ModelChoice>>>({});
  const visibleCharacters = typeof initialInput?.characterId === "string" ? characters.filter((character) => character.id === initialInput.characterId) : characters;

  // İlk yüklemede bir kez varsayılan proje seçilir; sonraki yenilemeler "Projesiz" seçimini ezmez.
  const defaulted = useRef(false);

  async function reload() {
    const [charactersRes, projectsRes] = await Promise.all([fetch("/api/characters/studio"), fetch("/api/projects")]);
    if (!charactersRes.ok || !projectsRes.ok) throw new Error(t("character.loadFailed"));
    const characterBody = await charactersRes.json() as { characters: Character[] };
    const projectBody = await projectsRes.json() as { projects: ProjectOption[] };
    setCharacters(characterBody.characters);
    setProjects(projectBody.projects);
    const preferred = new URLSearchParams(window.location.search).get("project");
    if (!defaulted.current) {
      defaulted.current = true;
      const wanted = preferred ?? initialProjectId;
      // Yükleme sürerken yapılmış bir seçim korunur.
      // Adresteki proje listede yoksa (silinmiş ya da "projesiz") başka proje seçilmez.
      setProjectId((current) => current || ((wanted ? projectBody.projects.find((project) => project.id === wanted) : projectBody.projects[0])?.id ?? ""));
    }
  }

  useEffect(() => { void reload().catch(() => setError(t("character.loadFailed"))); }, [t]);
  // Sayfa yenilenince sürmekte olan iş varsa izleme ve günlük oradan devam eder.
  useEffect(() => {
    if (!runningJob) return;
    setActive((current) => current ?? runningJob);
    setLogWork((current) => current ?? runningJob);
  }, [runningJob?.projectId, runningJob?.workId]);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: number;
    let failures = 0;
    const finish = (message?: string) => { if (message) setError(message); setActive(undefined); onChanged?.(); };
    const poll = async () => {
      try {
        const response = await fetch(`/api/projects/${active.projectId}/works/${active.workId}`);
        if (cancelled) return;
        // İş silinmişse günlük bağlantısı da kaldırılır.
        if (response.status === 404) { setLogWork(undefined); finish(t("character.jobGone")); return; }
        const body = await response.json() as { job?: { status: string } | null; work?: { activity?: WorkActivityEntry[]; activeStage?: string; lastError?: Parameters<typeof workErrorSummaryText>[0]; waitingFor?: string; costRequest?: CostRequest } };
        if (cancelled) return;
        if (!response.ok || !body.work) throw new Error(t("character.loadFailed"));
        failures = 0;
        setActivity(body.work.activity ?? []);
        // Tek bir yoklama ya da iş kaydı yokken çalışan aşama "bitti" sayılmaz.
        if (body.job?.status === "running" || (!body.job && body.work.activeStage)) timer = window.setTimeout(() => void poll(), 1200);
        else if (body.job?.status === "error" || body.work.lastError) { finish(body.work.lastError ? workErrorSummaryText(body.work.lastError, locale) : t("character.jobFailed")); await reload().catch(() => undefined); }
        else {
          await reload();
          if (body.work.waitingFor === "cost" && body.work.costRequest) setCostWait({ ...active, request: body.work.costRequest });
          finish();
        }
      } catch {
        if (cancelled) return;
        failures += 1;
        if (failures < 3) timer = window.setTimeout(() => void poll(), 600);
        else finish(t("character.jobFailed"));
      }
    };
    timer = window.setTimeout(() => void poll(), 1200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [active, t, locale]); // eslint-disable-line react-hooks/exhaustive-deps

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
      let referenceFailed = false;
      // Seçili fotoğraf yeni karakterin örnek fotoğrafı olur; eklenemezse karakter yine de kaydedilmiştir.
      if (created && photoId) {
        const added = await fetch(`/api/characters/studio/${created}/references`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ itemId: photoId }) });
        referenceFailed = !added.ok;
        if (referenceFailed) setError(t("characters.referenceFailed"));
      }
      await reload();
      if (created) onCreated?.(created, referenceFailed);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("character.jobFailed")); }
    finally { setBusy(false); }
  }

  async function generate(characterId: string) {
    setBusy(true); setError("");
    const target = projectId || "projesiz";
    try {
      const response = await fetch(`/api/projects/${target}/works`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "character", input: { characterId, budgetUsd: limitOf(budget), ...(providerId ? { providerId } : {}), ...(Object.keys(agentModels).length ? { agentModels } : {}) } }) });
      const body = await response.json() as { work?: { id: string }; error?: string };
      if (!response.ok || !body.work) throw new Error(body.error ?? t("character.jobFailed"));
      setCostWait(undefined);
      setActive({ projectId: target, workId: body.work.id });
      setLogWork({ projectId: target, workId: body.work.id });
      setActivity([]);
      onChanged?.();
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
      onChanged?.();
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("character.jobFailed")); }
    finally { setBusy(false); }
  }

  const createOnly = hideList && !initialInput?.characterId;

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
    {!createOnly && <div className="card grid gap-3 sm:grid-cols-3">
      <ProjectPicker projects={projects} value={projectId} onChange={setProjectId} onCreated={(project) => setProjects((current) => [project, ...current])} disabled={busy} />
      <div><label className="label" htmlFor="character-budget">{t("character.budget")}</label><input id="character-budget" type="number" min="0.01" step="0.01" placeholder={t("limit.none")} value={budget} onChange={(event) => setBudget(event.target.value)} className="field" /><p className="mt-1 text-xs text-muted">{t("limit.hint")}</p></div>
      <p className="self-end text-xs text-muted">{t("character.budgetHint")}</p>
      <ToolFlow tool="character" />
      <ModelPicker capability="t2i,i2i_multiref" providerId={providerId} onProviderChange={setProviderId} roles={["asset-guess", "asset-gate"]} agentModels={agentModels} onAgentModelChange={(role, model) => setAgentModels((current) => withRoleModel(current, role, model))} />
    </div>}
    {costWait && !active && <CostApprovalCard request={costWait.request} onApprove={async () => {
      await approveWorkCostRequest(costWait.projectId, costWait.workId, costWait.request);
      setError("");
      setActive({ projectId: costWait.projectId, workId: costWait.workId });
      setCostWait(undefined);
    }} />}
    {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}
    {!hideList && (visibleCharacters.length ? <div className="grid gap-4 md:grid-cols-2">{visibleCharacters.map((character) => {
      const items = new Map(character.identityItems.map((item) => [item.id, item]));
      const card = character.identityCard;
      const ids = card ? [...labels.map((key) => card.views[key]), ...card.expressions.map((x) => x.itemId), ...card.poses.map((x) => x.itemId)].filter((id): id is string => !!id) : [];
      return <OutputCard key={character.id} className="grid content-start gap-3">
        <div className="flex items-start justify-between gap-3">{compact ? <span /> : <div><h3 className="font-semibold">{character.name}</h3><p className="text-sm text-muted">{character.description}</p><p className="mt-1 text-xs text-muted">{character.distinctive.join(" · ")}</p></div>}<span className="rounded bg-panel-2 px-2 py-1 text-xs">{t(card?.status === "ready" ? "character.ready" : card ? "character.draft" : "character.noCard")}</span></div>
        {!compact && <div className="flex flex-wrap gap-2">{ids.map((id) => { const item = items.get(id); return item ? <img key={id} src={`/api/assets/${item.key}`} alt={item.title ?? character.name} className="h-20 w-20 rounded border border-line object-cover" /> : null; })}</div>}
        <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary px-3 py-2" disabled={busy || Boolean(active)} onClick={() => void generate(character.id)}>{active ? t("character.working") : t("character.generate")}</button>
          {card?.status === "draft" && ids.length === 11 && <button type="button" className="btn px-3 py-2" disabled={busy} onClick={() => void approve(character.id)}>{t("character.approve")}</button>}</div>
        {card?.status === "draft" && ids.length === 11 && <p role="status" className="text-xs text-muted">{t("character.approveOptional")}</p>}
      </OutputCard>;
    })}</div> : <EmptyState>{characters.length || error ? t("character.empty") : t("character.loading")}</EmptyState>)}
    {logWork && <section className="card grid gap-3" aria-label={t("act.title")}>
      <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{t("act.title")}</h3><a className="text-sm text-accent hover:underline" href={workDetailHref(logWork.projectId, logWork.workId)}>{t("character.openLog")}</a></div>
      <ActivityLog activity={activity} live={Boolean(active)} emptyMessage={t("act.work.empty")} />
    </section>}
  </section>;
}
