"use client";

import type { CostRequest } from "@ys/core";
import { approveWorkCostRequest, CostApprovalCard } from "../ui/cost-approval-card";
import { toolsHref, workDetailHref } from "../lib/routes";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { isCardShaky, isCardUsable, stylePackOf, type CharacterIdentityCard, type Msg } from "@ys/core";
import type { WorkActivityEntry, WorkState, WorkStatusInfo } from "@ys/pipeline/light";
import { useI18n } from "./locale-provider";
import type { JobView } from "../lib/types";
import { ActivityLog } from "../ui/activity-log";
import { ProjectPicker, type ProjectOption } from "../ui/project-picker";
import { EmptyState, ToolForm } from "../ui/work-shell";
import { StatusChip } from "../ui/status-chip";
import { ModelPicker } from "../ui/model-picker";
import { ToolFlow } from "../ui/tool-flow";
import { StepsStrip } from "../ui/steps-strip";
import { WorkFailureSummary } from "../ui/work-failure-summary";
import { WorkRunningSummary } from "../ui/work-running-summary";
import { limitOf } from "../lib/limit";
import { spentText } from "../lib/limit.ts";

interface Character { id: string; name: string; identityCard?: CharacterIdentityCard | null }
interface Item { index: number; status: "pending" | "submitted" | "unknown" | "done" | "failed" | "review"; outputKey?: string; priceKnown?: false; providerId?: string; transparencyKey?: string; transparencyStatus?: string; transparencyIssues?: string[]; paidImageCostMicroUsd: number }
interface Work { id: string; projectId: string; kind?: WorkState["kind"]; createdAt?: string; done: Record<string, string>; approved: Record<string, string>; waitingFor?: string; costRequest?: CostRequest; activeStage?: string; heartbeatAt?: string; stoppedAt?: string; input: Record<string, unknown>; items?: Item[]; lastError?: { stage?: string; message: string; at?: string; text?: Msg; provider?: string; model?: string }; activity?: WorkActivityEntry[] }
interface WorkResponse { work?: Work; job?: JobView | null; status?: WorkStatusInfo; error?: string }

const assetUrl = (key: string) => `/api/assets/${key.split("/").map(encodeURIComponent).join("/")}`;
const isPendingWork = (work?: Work) => Boolean(work && !work.done.export && !work.lastError && work.waitingFor !== "review" && work.waitingFor !== "cost");
const STALL_AFTER_MS = 15 * 60_000;

export function GameAssetForm({ initialWork, initialInput, initialProjectId, initialJob, initialStatus }: { initialWork?: Work; initialInput?: Record<string, unknown>; initialProjectId?: string; initialJob?: JobView | null; initialStatus?: WorkStatusInfo }) {
  const { t } = useI18n();
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState(initialProjectId ?? "");
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<string[]>(Array.isArray(initialInput?.characterIds) ? initialInput.characterIds.filter((id): id is string => typeof id === "string") : []);
  const [defaultStylePackId, setDefaultStylePackId] = useState(typeof initialInput?.styleLockId === "string" ? initialInput.styleLockId : "");
  const [defaultStyleDescription, setDefaultStyleDescription] = useState("");
  const [characters, setCharacters] = useState<Character[]>([]);
  const [work, setWork] = useState<Work | undefined>(initialWork);
  const [job, setJob] = useState<JobView | null>(initialJob ?? null);
  const [serverStatus, setServerStatus] = useState<WorkStatusInfo | undefined>(() => initialJob?.status === "running" ? { status: "running", stage: initialWork?.activeStage ?? initialStatus?.stage } : initialStatus);
  const [busy, setBusy] = useState(() => initialJob?.status === "running" || initialStatus?.status === "running" || isPendingWork(initialWork));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [styleMode, setStyleMode] = useState<"description" | "lock">(typeof initialInput?.styleLockId === "string" ? "lock" : "description");
  const [providerId, setProviderId] = useState("");

  useEffect(() => {
    let active = true;
    void Promise.all([fetch("/api/projects"), fetch("/api/characters/studio")]).then(async ([p, c]) => {
      if (!p.ok || !c.ok) throw new Error(t("gameAsset.loadFailed"));
      const projectRows = (await p.json() as { projects?: ProjectOption[] }).projects ?? [];
      const characterRows = (await c.json() as { characters?: Character[] }).characters ?? [];
      if (active) {
        setProjects(projectRows);
        const preferred = new URLSearchParams(window.location.search).get("project");
        const wanted = preferred ?? initialProjectId;
        // Adresteki proje listede yoksa (silinmiş ya da "projesiz") başka proje seçilmez.
        const selected = wanted ? projectRows.find((row) => row.id === wanted) : projectRows[0];
        setProjectId(selected?.id ?? "");
        const params = new URLSearchParams(window.location.search);
        const preferredCharacters = params.getAll("characterId");
        if (!preferredCharacters.length && params.has("ref")) preferredCharacters.push(params.get("ref")!);
        const inputCharacters = Array.isArray(initialInput?.characterIds) ? initialInput.characterIds.filter((id): id is string => typeof id === "string") : typeof initialInput?.characterId === "string" ? [initialInput.characterId] : [];
        const readyIds = new Set(characterRows.filter((row) => isCardUsable(row.identityCard)).map((row) => row.id));
        // Onaylanmamış karakter seçili kalmaz (sunucu reddeder); listede nedeniyle gösterilir.
        setSelectedCharacterIds((inputCharacters.length ? inputCharacters : preferredCharacters.length ? preferredCharacters : selected?.defaultCharacterIds ?? []).filter((id) => readyIds.has(id)));
        setDefaultStylePackId(typeof initialInput?.styleLockId === "string" ? initialInput.styleLockId : stylePackOf(selected?.defaultStylePackId)?.id ?? "");
        setDefaultStyleDescription(typeof initialInput?.styleDescription === "string" ? initialInput.styleDescription : stylePackOf(selected?.defaultStylePackId)?.promptPrefix ?? "");
        setCharacters(characterRows);
      }
    }).catch(() => { if (active) setError(t("gameAsset.loadFailed")); });
    return () => { active = false; };
  }, [t]);

  function selectProject(id: string) {
    const selected = projects.find((project) => project.id === id);
    setProjectId(id);
    setSelectedCharacterIds((selected?.defaultCharacterIds ?? []).filter((characterId) => characters.some((row) => row.id === characterId && isCardUsable(row.identityCard))));
    // "custom:<id>" bir paket değildir; kilit alanına yazılmaz.
    setDefaultStylePackId(stylePackOf(selected?.defaultStylePackId)?.id ?? "");
    setDefaultStyleDescription(typeof initialInput?.styleDescription === "string" ? initialInput.styleDescription : stylePackOf(selected?.defaultStylePackId)?.promptPrefix ?? "");
  }

  useEffect(() => {
    const project = work?.projectId;
    const workId = work?.id;
    if (!project || !workId || !busy) return;
    let active = true;
    let timer = 0;
    const poll = async () => {
      try {
        const response = await fetch(`/api/projects/${project}/works/${workId}`);
        const body = await response.json() as WorkResponse;
        if (!response.ok || !body.work) throw new Error(body.error ?? t("gameAsset.loadFailed"));
        if (!active) return;
        setWork(body.work);
        setJob(body.job ?? null);
        setServerStatus(body.status);
        if (body.job?.status === "error") {
          setError(body.work.lastError?.message ?? t("gameAsset.jobFailed"));
          setBusy(false);
          return;
        }
        if (body.job?.status === "done" || body.job === null || body.work.done.export || body.work.waitingFor === "review" || body.work.waitingFor === "cost") {
          setBusy(false);
          return;
        }
      } catch (e) {
        if (active) { setError(e instanceof Error ? e.message : t("gameAsset.loadFailed")); setBusy(false); }
        return;
      }
      timer = window.setTimeout(() => void poll(), 1200);
    };
    timer = window.setTimeout(() => void poll(), 700);
    return () => { active = false; window.clearTimeout(timer); };
  }, [work?.id, work?.projectId, busy, t]);

  async function send(path: string, body: unknown) {
    const response = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json() as WorkResponse;
    if (!response.ok || !result.work) throw new Error(result.error ?? t("gameAsset.jobFailed"));
    setWork(result.work);
    setJob(result.job ?? null);
    setServerStatus(result.status);
    setBusy(Boolean(result.job?.status === "running"));
    return result.work;
  }

  // Çift tıklama ikinci bir iş açmasın: durum güncellenmeden gelen ikinci gönderim burada durur.
  const submitting = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true); setError("");
    try {
      const target = projectId || "projesiz";
      const form = new FormData(event.currentTarget);
      const names = String(form.get("names")).split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
      const capUsd = limitOf(form.get("maxCostUsd"));
      const created = await send(`/api/projects/${target}/works`, { kind: "game-asset", input: {
        projectId: target, assetType: form.get("assetType"), names, description: form.get("description"), count: Number(form.get("count")),
        atlasSize: Number(form.get("atlasSize")), padding: Number(form.get("padding")), extrude: Number(form.get("extrude")),
        ...(styleMode === "lock" ? { styleLockId: form.get("styleLockId") } : { styleDescription: form.get("styleDescription") }),
        characterId: selectedCharacterIds[0], characterIds: selectedCharacterIds, backgroundColor: form.get("backgroundColor"), ...(capUsd === undefined ? {} : { maxCostMicroUsd: Math.round(capUsd * 1_000_000) }),
        ...(providerId ? { providerId } : {}),
      } });
      router.push(workDetailHref(target, created.id));
    } catch (e) { setError(e instanceof Error ? e.message : t("gameAsset.jobFailed")); setBusy(false); submitting.current = false; }
  }

  async function approve(currentWork: Work) {
    setBusy(true); setError(""); setNotice("");
    try {
      await send(`/api/projects/${currentWork.projectId}/works/${currentWork.id}`, { approve: "review" });
      await send(`/api/projects/${currentWork.projectId}/works`, { workId: currentWork.id });
      setNotice(t("gameAsset.approved"));
    } catch (e) { setError(e instanceof Error ? e.message : t("gameAsset.jobFailed")); setBusy(false); }
  }

  async function retry(currentWork: Work, items: number[]) {
    setBusy(true); setError("");
    try { await send(`/api/projects/${currentWork.projectId}/works`, { workId: currentWork.id, retryItems: items }); }
    catch (e) { setError(e instanceof Error ? e.message : t("gameAsset.jobFailed")); setBusy(false); }
  }

  const firstNames = Array.isArray(work?.input.names) ? work.input.names.filter((value): value is string => typeof value === "string" && value.trim() !== "") : [];
  const workTitle = firstNames.length ? `${firstNames[0]}${firstNames.length > 1 ? ` +${firstNames.length - 1}` : ""}` : t("gameAsset.workTitle");
  const costText = spentText(
    t,
    (n) => `$${n.toFixed(4)}`,
    (work?.items ?? []).reduce((sum, item) => sum + item.paidImageCostMicroUsd, 0) / 1_000_000,
    (work?.items ?? []).filter((item) => item.priceKnown === false).length,
  );
  const workState = work ? {
    ...work,
    kind: work.kind ?? "game-asset",
    createdAt: work.createdAt ?? new Date(0).toISOString(),
    stats: {},
    lastError: work.lastError ? { ...work.lastError, stage: work.lastError.stage ?? "generate", at: work.lastError.at ?? "" } : undefined,
  } as WorkState : undefined;
  const effectiveStatus: WorkStatusInfo = serverStatus ?? (busy
    ? (work?.heartbeatAt && Date.now() - Date.parse(work.heartbeatAt) > STALL_AFTER_MS ? { status: "stalled", stage: work.activeStage } : { status: "running", stage: work?.activeStage })
    : error || work?.lastError
      ? { status: "error", stage: work?.lastError?.stage }
      : work?.waitingFor
        ? { status: "waiting", gate: work.waitingFor }
        : work?.done.export
          ? { status: "done" }
          : { status: "draft" });

  // Seçili karakterlerden seti eksik ya da onaysız olanlar: tek, satır içi uyarı.
  const shakyNames = characters.filter((c) => selectedCharacterIds.includes(c.id) && c.identityCard && isCardShaky(c.identityCard)).map((c) => c.name).join(", ");
  return <div className={`grid gap-6 ${initialWork ? "" : "lg:grid-cols-[minmax(0,1fr)_380px]"}`}>
    {!initialWork && <ToolForm onSubmit={(event) => void submit(event)}>
      <StepsStrip steps={["steps.game.list", "steps.game.generate", "steps.game.approve", "steps.game.atlas"]} />
      <ProjectPicker projects={projects} value={projectId} onChange={selectProject} onCreated={(project) => setProjects((rows) => [project, ...rows])} />
      <ToolFlow tool="game-asset" />
      <div><label className="label" htmlFor="assetType">{t("gameAsset.type")}</label><select id="assetType" name="assetType" className="field" defaultValue={typeof initialInput?.assetType === "string" ? initialInput.assetType : "icon"}>{(["icon", "item", "tile", "ui"] as const).map((type) => <option key={type} value={type}>{t(`gameAsset.type.${type}`)}</option>)}</select></div>
      <div className="grid gap-4 sm:grid-cols-2"><div><label className="label" htmlFor="assetCount">{t("gameAsset.count")}</label><input id="assetCount" name="count" type="number" min="1" max="30" defaultValue={typeof initialInput?.count === "number" ? initialInput.count : 1} required className="field" /></div><div><label className="label" htmlFor="maxCostUsd">{t("gameAsset.maxCost")}</label><input id="maxCostUsd" name="maxCostUsd" type="number" min="0.01" step="0.01" placeholder={t("limit.none")} defaultValue={typeof initialInput?.maxCostMicroUsd === "number" ? initialInput.maxCostMicroUsd / 1_000_000 : ""} className="field" /><p className="mt-1 text-xs text-muted">{t("limit.hint")} {t("gameAsset.llmNote")}</p></div></div>
      <div className="grid gap-4 sm:grid-cols-3"><div><label className="label" htmlFor="atlasSize">{t("gameAsset.atlasSize")}</label><input id="atlasSize" name="atlasSize" type="number" min="1" max="4096" defaultValue={typeof initialInput?.atlasSize === "number" ? initialInput.atlasSize : 2048} required className="field" /></div><div><label className="label" htmlFor="atlasPadding">{t("gameAsset.padding")}</label><input id="atlasPadding" name="padding" type="number" min="0" max="128" defaultValue={typeof initialInput?.padding === "number" ? initialInput.padding : 2} required className="field" /></div><div><label className="label" htmlFor="atlasExtrude">{t("gameAsset.extrude")}</label><input id="atlasExtrude" name="extrude" type="number" min="0" max="16" defaultValue={typeof initialInput?.extrude === "number" ? initialInput.extrude : 0} required className="field" /></div></div>
      <div><label className="label" htmlFor="assetNames">{t("gameAsset.names")}</label><textarea id="assetNames" name="names" rows={4} required defaultValue={Array.isArray(initialInput?.names) ? initialInput.names.filter((value): value is string => typeof value === "string").join("\n") : ""} className="field" placeholder="Potion\nIron key" /></div>
      <div><label className="label" htmlFor="assetDescription">{t("gameAsset.description")}</label><textarea id="assetDescription" name="description" rows={3} defaultValue={typeof initialInput?.description === "string" ? initialInput.description : ""} className="field" /></div>
      <div><label className="label" htmlFor="styleMode">{t("gameAsset.styleMode")}</label><select id="styleMode" className="field" value={styleMode} onChange={(event) => setStyleMode(event.target.value as typeof styleMode)}><option value="description">{t("gameAsset.style.description")}</option><option value="lock">{t("gameAsset.style.lock")}</option></select></div>
      {styleMode === "description" ? <div><label className="label" htmlFor="styleDescription">{t("gameAsset.styleDescription")}</label><textarea id="styleDescription" name="styleDescription" rows={3} required className="field" value={typeof initialInput?.styleDescription === "string" ? defaultStyleDescription || initialInput.styleDescription : defaultStyleDescription} onChange={(event) => setDefaultStyleDescription(event.target.value)} /></div> : <div><label className="label" htmlFor="styleLockId">{t("gameAsset.styleLockId")}</label><input id="styleLockId" name="styleLockId" required className="field" value={defaultStylePackId} onChange={(event) => setDefaultStylePackId(event.target.value)} placeholder="flat-explainer" /></div>}
      <div className="grid gap-4 sm:grid-cols-2"><fieldset><legend className="label">{t("gameAsset.character")}</legend><div className="grid max-h-32 gap-2 overflow-y-auto rounded-lg border border-line p-3">{characters.length ? characters.map((character) => { const usable = isCardUsable(character.identityCard); return <label key={character.id} className="flex flex-wrap items-center gap-2 text-sm"><input type="checkbox" name="characterIds" value={character.id} checked={selectedCharacterIds.includes(character.id)} disabled={!usable || (!selectedCharacterIds.includes(character.id) && selectedCharacterIds.length >= 4)} onChange={(event) => setSelectedCharacterIds((ids) => event.target.checked ? [...ids, character.id] : ids.filter((id) => id !== character.id))} />{character.name}{!usable && <span className="text-xs text-muted">· {t("photo.characterNotReady")} <a className="text-accent underline" href={`/characters/${encodeURIComponent(character.id)}`}>{t("photo.characterNotReadyOpen")}</a></span>}</label>; }) : <p className="text-sm text-muted">{t("gameAsset.noCharacter")}</p>}</div>{shakyNames && <p role="status" className="mt-2 text-xs text-warn">{t("characters.card.shaky", { names: shakyNames })}</p>}</fieldset><div><label className="label" htmlFor="backgroundColor">{t("gameAsset.background")}</label><input id="backgroundColor" name="backgroundColor" type="color" defaultValue={typeof initialInput?.backgroundColor === "string" ? initialInput.backgroundColor : "#ff00ff"} className="field h-11 p-1" /></div></div>
      <ModelPicker capability={selectedCharacterIds.length ? "i2i_multiref" : "t2i"} providerId={providerId} onProviderChange={setProviderId} />
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}
      <button type="submit" disabled={busy} className="btn-primary justify-center px-4 py-2">{busy ? t("gameAsset.working") : t("gameAsset.generate")}</button>
      <Link href={toolsHref({ project: projectId || undefined })} className="text-sm text-accent underline">← {t("create.back")}</Link>
    </ToolForm>}

    <aside className="card h-fit space-y-4">
      <div className="sr-only" role="status" aria-live="polite">{busy ? t("gameAsset.working") : work?.waitingFor === "review" ? t("gameAsset.approvalHint") : ""}</div>
      {work ? <>
        <div className="flex min-w-0 items-start justify-between gap-3"><h2 className="min-w-0 break-words font-semibold [overflow-wrap:anywhere]" title={work.id}>{workTitle}</h2><span className="shrink-0"><StatusChip status={effectiveStatus.status} stopped={Boolean(work.stoppedAt)} /></span></div><p className="text-sm text-muted">{t("gameAsset.cost")}: {costText}</p>
        {workState && <>
          <WorkRunningSummary work={workState} job={job} status={effectiveStatus} />
          <WorkFailureSummary work={workState} status={effectiveStatus} onStarted={() => setBusy(true)} hideAnotherModel running={job?.status === "running"} />
        </>}
        {work.done.export && typeof work.input.atlasId === "string" && <section className="space-y-3 border-t border-line pt-4">
          <h3 className="font-semibold">{t("gameAsset.atlas")}</h3>
          <img className="max-h-64 w-full rounded border border-line bg-slate-100 object-contain p-2" src={`/api/projects/${encodeURIComponent(work.projectId)}/works/${encodeURIComponent(work.id)}/atlas/preview`} alt={t("gameAsset.atlasPreview")} />
          <div className="flex flex-wrap gap-3 text-sm">
            <a className="text-accent underline" href={`/api/projects/${encodeURIComponent(work.projectId)}/works/${encodeURIComponent(work.id)}/atlas/manifest`} download="manifest.json">{t("gameAsset.downloadManifest")}</a>
            <a className="text-accent underline" href={`/api/projects/${encodeURIComponent(work.projectId)}/works/${encodeURIComponent(work.id)}/atlas/sheet`} download="sheet.png">{t("gameAsset.downloadSheet")}</a>
            <a className="text-accent underline" href={`/api/projects/${encodeURIComponent(work.projectId)}/works/${encodeURIComponent(work.id)}/atlas/preview`} download="preview.png">{t("gameAsset.downloadPreview")}</a>
          </div>
        </section>}
        {initialWork && error && <p role="alert" className="break-words rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm text-bad [overflow-wrap:anywhere]">{error}</p>}
        {work.lastError && job?.status !== "running" && effectiveStatus.status !== "running" && <p role="alert" className="break-words rounded-lg bg-bad/10 p-3 text-sm text-bad [overflow-wrap:anywhere]">{t("gameAsset.error")}: {work.lastError.message}</p>}
        {work.waitingFor === "cost" && work.costRequest && !busy && <CostApprovalCard request={work.costRequest} onApprove={async () => { await approveWorkCostRequest(work.projectId, work.id, work.costRequest!); setError(""); setBusy(true); }} />}
        {work.waitingFor === "review" && !busy && <div className="space-y-3 border-t border-line pt-4"><p className="text-sm text-muted">{t("gameAsset.approvalHint")}</p><button type="button" onClick={() => void approve(work)} disabled={busy} className="btn-primary w-full justify-center px-4 py-2">{t("gameAsset.approve")}</button></div>}
        {notice && <p role="status" className="break-words rounded-lg border border-ok/40 bg-ok/10 p-3 text-sm text-ok [overflow-wrap:anywhere]">{notice}</p>}
        {(work.items ?? []).map((item) => <div key={item.index} className="space-y-2 border-t border-line pt-3">
          <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold">{t("gameAsset.item", { index: item.index + 1 })}</h3><span className="rounded-full border border-line px-2 py-0.5 text-xs">{t(`gameAsset.status.${item.status}`)}</span></div>
          <p className="break-words text-xs text-muted [overflow-wrap:anywhere]">{[
            spentText(t, (n) => `$${n.toFixed(4)}`, item.paidImageCostMicroUsd / 1_000_000, item.priceKnown === false ? 1 : 0),
            item.providerId ? t("modelPicker.used", { model: item.providerId }) : "",
            item.transparencyIssues?.length ? `${t("gameAsset.qc")}: ${item.transparencyIssues.join(", ")}` : "",
          ].filter(Boolean).join(" · ")}</p>
          {item.outputKey && <div className="grid grid-cols-2 gap-2"><div className="space-y-1"><p className="text-xs text-muted">{t("gameAsset.original")}</p><img className="h-28 w-full rounded border border-line bg-white object-contain p-2" src={assetUrl(item.outputKey)} alt={t("gameAsset.original")} /></div>{item.transparencyKey && <div className="space-y-1"><p className="text-xs text-muted">{t("gameAsset.cleaned")}</p><div className="grid h-28 min-h-0 grid-cols-2 overflow-hidden rounded border border-line"><img className="h-28 min-h-0 w-full bg-white object-contain p-2" src={assetUrl(item.transparencyKey)} alt={t("gameAsset.white")} /><img className="h-28 min-h-0 w-full bg-slate-800 object-contain p-2" src={assetUrl(item.transparencyKey)} alt={t("gameAsset.dark")} /></div></div>}</div>}
          {item.status === "unknown" || item.status === "failed" ? <button type="button" onClick={() => void retry(work, [item.index])} disabled={busy} className="text-xs text-accent underline">{t("gameAsset.retrySelected")}</button> : null}
        </div>)}
        {initialWork && (
          <section className="space-y-3 border-t border-line pt-4">
            <h3 className="text-base font-semibold">{t("act.title")}</h3>
            <ActivityLog
              activity={work.activity ?? []}
              job={job}
              emptyMessage={t("act.work.empty")}
              live={busy}
              stalled={effectiveStatus.status === "stalled"}
            />
          </section>
        )}
      </> : <EmptyState>{t("gameAsset.approvalHint")}</EmptyState>}
    </aside>
  </div>;
}
