"use client";

import { gameReviewSeen, type CostRequest, type Msg } from "@ys/core";
import type { WorkActivityEntry, WorkState, WorkStatusInfo } from "@ys/pipeline/light";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../locale-provider";
import type { JobView } from "../../../../../lib/types";
import { spentText } from "../../../../../lib/limit";
import { ActivityLog } from "../../../../../ui/activity-log";
import { approveWorkCostRequest, CostApprovalCard } from "../../../../../ui/cost-approval-card";
import { StatusChip } from "../../../../../ui/status-chip";
import { WorkFailureSummary } from "../../../../../ui/work-failure-summary";
import { WorkRunningSummary } from "../../../../../ui/work-running-summary";

interface Item { index: number; status: "pending" | "submitted" | "unknown" | "done" | "failed" | "review"; outputKey?: string; priceKnown?: false; providerId?: string; transparencyKey?: string; transparencyStatus?: string; transparencyIssues?: string[]; paidImageCostMicroUsd: number }
interface Work { id: string; projectId: string; kind?: WorkState["kind"]; createdAt?: string; done: Record<string, string>; approved: Record<string, string>; waitingFor?: string; costRequest?: CostRequest; activeStage?: string; heartbeatAt?: string; stoppedAt?: string; input: Record<string, unknown>; items?: Item[]; lastError?: { stage?: string; message: string; at?: string; text?: Msg; provider?: string; model?: string }; activity?: WorkActivityEntry[] }
interface WorkResponse { work?: Work; job?: JobView | null; status?: WorkStatusInfo; error?: string }

const assetUrl = (key: string) => `/api/assets/${key.split("/").map(encodeURIComponent).join("/")}`;
const isPendingWork = (work: Work) => !work.done.export && !work.lastError && work.waitingFor !== "review" && work.waitingFor !== "cost";
const STALL_AFTER_MS = 15 * 60_000;

/** Oyun varlığı işinin ayrıntısı (eski iş adresi): atlas indirmeleri, öğe durumları, onay, yeniden deneme ve günlük. */
export function GameAssetWorkView({ initialWork, initialJob, initialStatus }: { initialWork: Work; initialJob?: JobView | null; initialStatus?: WorkStatusInfo }) {
  const { t } = useI18n();
  const [work, setWork] = useState<Work>(initialWork);
  const [job, setJob] = useState<JobView | null>(initialJob ?? null);
  const [serverStatus, setServerStatus] = useState<WorkStatusInfo | undefined>(() => initialJob?.status === "running" ? { status: "running", stage: initialWork.activeStage ?? initialStatus?.stage } : initialStatus);
  const [busy, setBusy] = useState(() => initialJob?.status === "running" || initialStatus?.status === "running" || isPendingWork(initialWork));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const project = work.projectId;
    const workId = work.id;
    if (!busy) return;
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
  }, [work.id, work.projectId, busy, t]);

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

  /** Onay reddedilince kayıt yeniden okunur: kart güncel soruyu gösterir. Okunamazsa eldeki kalır. */
  async function reload(currentWork: Work) {
    try {
      const response = await fetch(`/api/projects/${currentWork.projectId}/works/${currentWork.id}`);
      const result = await response.json() as WorkResponse;
      if (result.work) { setWork(result.work); setServerStatus(result.status); }
    } catch { /* kart reddi zaten gösteriyor */ }
  }

  async function approve(currentWork: Work) {
    setBusy(true); setError(""); setNotice("");
    try {
      await send(`/api/projects/${currentWork.projectId}/works/${currentWork.id}`, { approve: "review", seen: gameReviewSeen(currentWork.items ?? []) });
      await send(`/api/projects/${currentWork.projectId}/works`, { workId: currentWork.id });
      setNotice(t("gameAsset.approved"));
    } catch (e) {
      // Görseller değiştiyse kart güncel listeyi gösterir.
      await reload(currentWork);
      setError(e instanceof Error ? e.message : t("gameAsset.jobFailed")); setBusy(false);
    }
  }

  async function retry(currentWork: Work, items: number[]) {
    setBusy(true); setError("");
    try { await send(`/api/projects/${currentWork.projectId}/works`, { workId: currentWork.id, retryItems: items }); }
    catch (e) { setError(e instanceof Error ? e.message : t("gameAsset.jobFailed")); setBusy(false); }
  }

  const firstNames = Array.isArray(work.input.names) ? work.input.names.filter((value): value is string => typeof value === "string" && value.trim() !== "") : [];
  const workTitle = firstNames.length ? `${firstNames[0]}${firstNames.length > 1 ? ` +${firstNames.length - 1}` : ""}` : t("gameAsset.workTitle");
  const costText = spentText(
    t,
    (n) => `$${n.toFixed(4)}`,
    (work.items ?? []).reduce((sum, item) => sum + item.paidImageCostMicroUsd, 0) / 1_000_000,
    (work.items ?? []).filter((item) => item.priceKnown === false).length,
  );
  const workState = {
    ...work,
    kind: work.kind ?? "game-asset",
    createdAt: work.createdAt ?? new Date(0).toISOString(),
    stats: {},
    lastError: work.lastError ? { ...work.lastError, stage: work.lastError.stage ?? "generate", at: work.lastError.at ?? "" } : undefined,
  } as WorkState;
  const effectiveStatus: WorkStatusInfo = serverStatus ?? (busy
    ? (work.heartbeatAt && Date.now() - Date.parse(work.heartbeatAt) > STALL_AFTER_MS ? { status: "stalled", stage: work.activeStage } : { status: "running", stage: work.activeStage })
    : error || work.lastError
      ? { status: "error", stage: work.lastError?.stage }
      : work.waitingFor
        ? { status: "waiting", gate: work.waitingFor }
        : work.done.export
          ? { status: "done" }
          : { status: "draft" });

  return <div className="grid gap-6">
    <aside className="card h-fit space-y-4">
      <div className="sr-only" role="status" aria-live="polite">{busy ? t("gameAsset.working") : work.waitingFor === "review" ? t("gameAsset.approvalHint") : ""}</div>
      <div className="flex min-w-0 items-start justify-between gap-3"><h1 className="min-w-0 break-words font-semibold [overflow-wrap:anywhere]" title={work.id}>{workTitle}</h1><span className="shrink-0"><StatusChip status={effectiveStatus.status} stopped={Boolean(work.stoppedAt)} /></span></div><p className="text-sm text-muted">{t("gameAsset.cost")}: {costText}</p>
      <WorkRunningSummary work={workState} job={job} status={effectiveStatus} />
      <WorkFailureSummary work={workState} status={effectiveStatus} onStarted={() => setBusy(true)} hideAnotherModel running={job?.status === "running"} />
      {work.done.export && typeof work.input.atlasId === "string" && <section className="space-y-3 border-t border-line pt-4">
        <h2 className="font-semibold">{t("gameAsset.atlas")}</h2>
        <img className="max-h-64 w-full rounded border border-line bg-slate-100 object-contain p-2" src={`/api/projects/${encodeURIComponent(work.projectId)}/works/${encodeURIComponent(work.id)}/atlas/preview`} alt={t("gameAsset.atlasPreview")} />
        <div className="flex flex-wrap gap-3 text-sm">
          <a className="text-accent underline" href={`/api/projects/${encodeURIComponent(work.projectId)}/works/${encodeURIComponent(work.id)}/atlas/manifest`} download="manifest.json">{t("gameAsset.downloadManifest")}</a>
          <a className="text-accent underline" href={`/api/projects/${encodeURIComponent(work.projectId)}/works/${encodeURIComponent(work.id)}/atlas/sheet`} download="sheet.png">{t("gameAsset.downloadSheet")}</a>
          <a className="text-accent underline" href={`/api/projects/${encodeURIComponent(work.projectId)}/works/${encodeURIComponent(work.id)}/atlas/preview`} download="preview.png">{t("gameAsset.downloadPreview")}</a>
        </div>
      </section>}
      {error && <p role="alert" className="break-words rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm text-bad [overflow-wrap:anywhere]">{error}</p>}
      {work.lastError && job?.status !== "running" && effectiveStatus.status !== "running" && <p role="alert" className="break-words rounded-lg bg-bad/10 p-3 text-sm text-bad [overflow-wrap:anywhere]">{t("gameAsset.error")}: {work.lastError.message}</p>}
      {work.waitingFor === "cost" && work.costRequest && !busy && <CostApprovalCard request={work.costRequest} onApprove={async () => { await approveWorkCostRequest(work.projectId, work.id, work.costRequest!).catch(async (e: unknown) => { await reload(work); throw e; }); setError(""); setBusy(true); }} />}
      {work.waitingFor === "review" && !busy && <div className="space-y-3 border-t border-line pt-4"><p className="text-sm text-muted">{t("gameAsset.approvalHint")}</p><button type="button" onClick={() => void approve(work)} disabled={busy} className="btn-primary w-full justify-center px-4 py-2">{t("gameAsset.approve")}</button></div>}
      {notice && <p role="status" className="break-words rounded-lg border border-ok/40 bg-ok/10 p-3 text-sm text-ok [overflow-wrap:anywhere]">{notice}</p>}
      {(work.items ?? []).map((item) => <div key={item.index} className="space-y-2 border-t border-line pt-3">
        <div className="flex items-center justify-between gap-3"><h2 className="text-sm font-semibold">{t("gameAsset.item", { index: item.index + 1 })}</h2><span className="rounded-full border border-line px-2 py-0.5 text-xs">{t(`gameAsset.status.${item.status}`)}</span></div>
        <p className="break-words text-xs text-muted [overflow-wrap:anywhere]">{[
          spentText(t, (n) => `$${n.toFixed(4)}`, item.paidImageCostMicroUsd / 1_000_000, item.priceKnown === false ? 1 : 0),
          item.providerId ? t("modelPicker.used", { model: item.providerId }) : "",
          item.transparencyIssues?.length ? `${t("gameAsset.qc")}: ${item.transparencyIssues.join(", ")}` : "",
        ].filter(Boolean).join(" · ")}</p>
        {item.outputKey && <div className="grid grid-cols-2 gap-2"><div className="space-y-1"><p className="text-xs text-muted">{t("gameAsset.original")}</p><img className="h-28 w-full rounded border border-line bg-white object-contain p-2" src={assetUrl(item.outputKey)} alt={t("gameAsset.original")} /></div>{item.transparencyKey && <div className="space-y-1"><p className="text-xs text-muted">{t("gameAsset.cleaned")}</p><div className="grid h-28 min-h-0 grid-cols-2 overflow-hidden rounded border border-line"><img className="h-28 min-h-0 w-full bg-white object-contain p-2" src={assetUrl(item.transparencyKey)} alt={t("gameAsset.white")} /><img className="h-28 min-h-0 w-full bg-slate-800 object-contain p-2" src={assetUrl(item.transparencyKey)} alt={t("gameAsset.dark")} /></div></div>}</div>}
        {item.status === "unknown" || item.status === "failed" ? <button type="button" onClick={() => void retry(work, [item.index])} disabled={busy} className="text-xs text-accent underline">{t("gameAsset.retrySelected")}</button> : null}
      </div>)}
      <section className="space-y-3 border-t border-line pt-4">
          <h2 className="text-base font-semibold">{t("act.title")}</h2>
          <ActivityLog
            activity={work.activity ?? []}
            job={job}
            emptyMessage={t("act.work.empty")}
            live={busy}
            stalled={effectiveStatus.status === "stalled"}
          />
      </section>
    </aside>
  </div>;
}
