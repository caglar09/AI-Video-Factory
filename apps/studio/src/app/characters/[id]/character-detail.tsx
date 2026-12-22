"use client";

import { useEffect, useMemo, useState } from "react";
import { DeleteWorkButton } from "../../../ui/delete-work-button";
import { isCardApproved, isCardUsable, missingSlots, type SharedCharacter, type CharacterIdentityCard } from "@ys/core";
import { useRouter } from "next/navigation";
import { useI18n } from "../../locale-provider";
import { CharacterStudio } from "../character-studio";

export function CharacterDetail({ character, videoId, card, identityItems, referenceItems = [], usedIn, usageUrl, packs, notice }: { character: SharedCharacter; videoId?: string; card: CharacterIdentityCard | null; identityItems: { id: string; key: string; title?: string }[]; referenceItems?: { id: string; title?: string }[]; usedIn: { key: string; href: string; title: string; kind: string; status?: string; projectId?: string; workId?: string }[]; usageUrl?: string; packs: { id: string; name: string }[]; notice?: "referenceFailed" }) {
  const router = useRouter();
  const { t } = useI18n();
  const [pack, setPack] = useState(character.stylePack ?? packs[0]?.id ?? "");
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [polling, setPolling] = useState(false);
  const [drawingDone, setDrawingDone] = useState(false);
  const [uses, setUses] = useState(usedIn);
  const [jobs, setJobs] = useState<typeof usedIn>([]);
  const [deletedWorkId, setDeletedWorkId] = useState<string>();
  const [usageLoading, setUsageLoading] = useState(Boolean(usageUrl));
  const [usageError, setUsageError] = useState(false);
  const [usageTruncated, setUsageTruncated] = useState(false);
  const [usageNonce, setUsageNonce] = useState(0);
  const [references, setReferences] = useState(character.referenceItemIds);
  const [referenceItemId, setReferenceItemId] = useState("");
  const runningJob = useMemo(() => { const job = jobs.find((item) => item.status === "running" && item.projectId && item.workId); return job?.projectId && job.workId ? { projectId: job.projectId, workId: job.workId } : undefined; }, [jobs]);
  const linked = character.source.type === "bank" || Boolean(character.vector);
  const approved = isCardApproved(card);
  const cardStatus = approved ? "characters.card.ready" : card ? "characters.card.draft" : "characters.card.none";
  // Eski tam kartta tek eksik Soldan'dır; yalnız bilgi olarak yazılır.
  const onlyLeftMissing = isCardUsable(card) && missingSlots(card!, "angles").join() === "left";
  const bankKey = character.vector?.bankKey ?? (character.source.type === "bank" ? character.source.key : undefined);

  useEffect(() => {
    if (!usageUrl) return;
    let cancelled = false;
    void fetch(usageUrl).then(async (response) => {
      const body = await response.json() as { uses?: typeof usedIn; jobs?: typeof usedIn; truncated?: boolean };
      if (!response.ok) throw new Error("usage");
      if (!cancelled) { setUses(body.uses ?? []); setJobs(body.jobs ?? []); setUsageTruncated(Boolean(body.truncated)); }
    }).catch(() => { if (!cancelled) setUsageError(true); }).finally(() => { if (!cancelled) setUsageLoading(false); });
    return () => { cancelled = true; };
  }, [usageUrl, usageNonce]);

  useEffect(() => {
    if (!polling) return;
    let cancelled = false;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const response = await fetch("/api/characters");
        const body = await response.json() as { job?: { status?: string } | null };
        if (!response.ok || !body.job) throw new Error("job");
        if (cancelled) return;
        if (body.job.status === "running") timer = window.setTimeout(() => void poll(), 1200);
        else if (body.job.status === "error") { setError(t("characters.drawingFailed")); setPolling(false); }
        else if (body.job.status === "done") { setDrawingDone(true); setPolling(false); router.refresh(); }
        else throw new Error("job");
      } catch {
        if (!cancelled) { setError(t("characters.drawingFailed")); setPolling(false); }
      }
    };
    void poll();
    return () => { cancelled = true; if (timer !== undefined) window.clearTimeout(timer); };
  }, [polling, router, t]);

  const generateDrawing = async () => {
    if (!window.confirm(t("characters.drawingConfirm"))) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/characters/studio/${character.id}/vector`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmed: true, pack }) });
      const body = await response.json() as { error?: string; existing?: boolean };
      if (!response.ok) throw new Error(body.error ?? t("character.jobFailed"));
      setStarted(true);
      if (body.existing) { setDrawingDone(true); router.refresh(); }
      else setPolling(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("character.jobFailed")); }
    finally { setBusy(false); }
  };
  return <section className="grid gap-4">
    <div className="card grid gap-3 sm:grid-cols-[minmax(0,1fr)_2fr]">
      {bankKey ? <img src={`/api/assets/${bankKey}`} alt={character.name} className="h-64 w-full rounded bg-panel-2 object-contain" /> : <div className="grid h-64 place-items-center rounded bg-panel-2 text-sm text-muted">{t("characters.noDrawing")}</div>}
      <div className="grid content-start gap-3"><p className="text-sm text-muted">{character.description}</p>{character.distinctive.length > 0 && <p className="text-sm">{character.distinctive.join(" · ")}</p>}
        <p className="text-sm">{t(linked ? "characters.video.ready" : "characters.video.missing")} · {t(cardStatus)}</p>
        {!isCardUsable(card) && <p className="text-sm text-warn">{t("characters.animationNotReady")}</p>}
        <div className="flex flex-wrap gap-2">{videoId ? <a className="btn-primary px-3 py-2" href={`/create/video?characterId=${encodeURIComponent(videoId)}`}>{t("characters.startVideo")}</a> : <span className="btn cursor-not-allowed px-3 py-2 opacity-50" aria-disabled="true">{t("characters.startVideo")}</span>}<a className="btn px-3 py-2" href={`/create/photo?characterId=${encodeURIComponent(character.id)}`}>{t("characters.makePhoto")}</a><a className="btn px-3 py-2" href={`/create/game-asset?characterId=${encodeURIComponent(character.id)}`}>{t("characters.makeGameAsset")}</a><a className="btn px-3 py-2" href={`/create/model3d?characterId=${encodeURIComponent(character.id)}`}>{t("characters.makeModel3d")}</a></div>
      </div>
    </div>
    {card && <div className="card grid gap-3"><h2 className="font-semibold">{t("characters.identityCard")}</h2><p className="text-sm text-muted" role={approved ? undefined : "status"}>{t(cardStatus)}{approved ? "" : ` · ${t("characters.draftWarning")}`}</p>{onlyLeftMissing && <p className="text-sm text-muted">{t("characters.noLeftView")}</p>}<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{identityItems.map((item) => <img key={item.id} src={`/api/assets/${item.key}`} alt={item.title ?? character.name} className="aspect-square w-full rounded bg-panel-2 object-cover" />)}</div></div>}
    <section className="card grid gap-3" aria-label={t("characters.realisticLook")}>
      <h2 className="font-semibold">{t("characters.realisticLook")}</h2>
      {notice === "referenceFailed" && <p role="alert" className="text-sm text-bad">{t("characters.referenceFailed")}</p>}
      <CharacterStudio hideCreate compact initialInput={{ characterId: character.id }} onChanged={() => { router.refresh(); setUsageNonce((n) => n + 1); }} runningJob={runningJob} deletedWorkId={deletedWorkId} />
    </section>
    {!linked && card && <div className="card grid gap-3"><h2 className="font-semibold">{t("characters.generateDrawing")}</h2><p className="text-sm text-muted">{t("characters.drawingEstimate")}</p><p className="text-xs text-muted">{t("bank.add.cost")}</p><label className="max-w-sm text-xs text-muted">{t("bank.add.pack")}<select className="field mt-1" value={pack} onChange={(event) => setPack(event.target.value)}>{packs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button type="button" className="btn-primary w-fit px-3 py-2" disabled={busy || !pack || started} onClick={() => void generateDrawing()}>{t("characters.generateDrawing")}</button>{started && <p role="status" className="text-sm text-ok">{t(drawingDone ? "characters.drawingDone" : "characters.drawingStarted")}</p>}</div>}
    {error && <p role="alert" className="text-sm text-bad">{error}</p>}
    <section className="card grid gap-3"><h2 className="font-semibold">{t("characters.references")}</h2>{referenceItems.length ? <div className="flex flex-wrap items-end gap-2"><label className="min-w-0 w-full flex-1 text-sm sm:min-w-56">{t("characters.addReference")}<select className="field mt-1" value={referenceItemId} onChange={(event) => setReferenceItemId(event.target.value)}><option value="">{t("characters.chooseReference")}</option>{referenceItems.filter((item) => !references.includes(item.id)).map((item) => <option key={item.id} value={item.id}>{item.title ?? item.id}</option>)}</select></label><button type="button" className="btn px-3 py-2" disabled={!referenceItemId} onClick={() => { void fetch(`/api/characters/studio/${encodeURIComponent(character.id)}/references`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ itemId: referenceItemId }) }).then(async (response) => { if (!response.ok) throw new Error("reference"); setReferences((items) => [...new Set([...items, referenceItemId])]); setReferenceItemId(""); }).catch(() => setError(t("characters.referenceFailed"))); }}>{t("characters.addReference")}</button></div> : <p className="text-sm text-muted">{t("characters.referenceEmpty")}</p>}{references.length > 0 && <ul className="flex flex-wrap gap-2">{references.map((id) => <li key={id} className="rounded border border-line px-2 py-1 text-xs">{referenceItems.find((item) => item.id === id)?.title ?? id}</li>)}</ul>}</section>
    {jobs.length > 0 && <section className="card"><h2 className="font-semibold">{t("characters.jobs")}</h2><ul className="mt-2 grid gap-2">{jobs.map((item) => <li key={item.key} className="flex flex-wrap items-center gap-2"><a className="text-sm text-accent underline" href={item.href}>{item.title}{item.status ? ` · ${t(`work.status.${item.status}` as never)}` : ""} · {t("characters.jobLog")}</a>{item.projectId && item.workId && <DeleteWorkButton projectId={item.projectId} workId={item.workId} title={item.title} running={item.status === "running"} kind={item.kind} onDeleted={() => { setDeletedWorkId(item.workId); setJobs((current) => current.filter((job) => job.key !== item.key)); }} />}</li>)}</ul></section>}
    <section className="card"><h2 className="font-semibold">{t("characters.usedIn")}</h2>{usageLoading ? <p role="status" className="mt-2 text-sm text-muted">{t("characters.usageLoading")}</p> : usageError ? <p role="alert" className="mt-2 text-sm text-bad">{t("characters.usageFailed")}</p> : uses.length ? <ul className="mt-2 grid gap-2">{uses.map((item) => <li key={item.key}><a className="text-sm text-accent underline" href={item.href}>{item.title} · {t(`work.kind.${item.kind}.title` as never)}</a></li>)}</ul> : <p className="mt-2 text-sm text-muted">{t("characters.usedInEmpty")}</p>}{usageTruncated && <p role="status" className="mt-2 text-xs text-muted">{t("characters.usageTruncated")}</p>}</section>
  </section>;
}
