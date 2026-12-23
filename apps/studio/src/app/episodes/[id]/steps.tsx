"use client";
import { ShotIntentDetails } from "./shot-intent";
import { ResearchPanel } from "./research-panel";
import { NarrationEditor, NarrationUndo } from "./narration-editor";
import { FootagePlanView, frameFor, PLAN_DIRTY } from "./footage-plan";
import { FilmTreatment } from "./film-treatment";
import { VoiceAuditCard } from "./voice-audit-card";
import { PronunciationPanel } from "./pronunciation-panel";
import { ArchivePicker } from "./archive-picker";
import { ReviewWorkspace, type IssueRequest } from "./review-workspace";

import type { EpisodeState, PlannedShotState } from "@ys/pipeline/light";
import { DRAFT_REVIEW, QUALITY_GATE, shotPasses, type ShotReviewRecord } from "@ys/core/rules";
import { stylePackOf } from "@ys/core/styles";
import { Check, CheckSquare, ChevronLeft, ChevronRight, Clapperboard, Mic, Play, RefreshCw, Square, Undo2, Wand2, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MessageKey } from "../../../lib/i18n";
import type { EpisodeResponse, QuotaView } from "../../../lib/types";
import { VOICES } from "../../../lib/voices";
import { useI18n } from "../../locale-provider";
import { AFTER_CONCEPT, AFTER_SCRIPT, approved as isApproved, asset, costOf, draftBelow, type Act, modeOf } from "./parts";
import { spentText, unpricedRows } from "../../../lib/limit.ts";

const MODES = ["animated", "mixed", "still", "vector"] as const;

// Oynatıcı (Remotion + sahne kodu: three, pixi, paper) yalnız istenince ve yalnız tarayıcıda yüklenir.
const TimelinePlayer = dynamic(() => import("./timeline-player"), { ssr: false });

// ---------------- senaryo ----------------

export function ScriptTab({ data, busy, act, focusScene }: { data: EpisodeResponse; busy: boolean; act: Act; focusScene?: { id: string; seq: number } }) {
  const { t, fmt } = useI18n();
  const { duration, number } = fmt;
  const { state } = data;
  const focused = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!focusScene || focused.current === focusScene.seq) return;
    const element = document.getElementById(`scene-${state.id}-${focusScene.id}`);
    if (element) { element.focus(); element.scrollIntoView({ block: "center" }); focused.current = focusScene.seq; }
  }, [focusScene, state.script]);
  const [dirtyScenes, setDirtyScenes] = useState<Record<string, boolean>>({});
  const markDirty = useCallback((sceneId: string, dirty: boolean) => {
    const key = `${state.id}:${sceneId}`;
    setDirtyScenes((previous) => previous[key] === dirty ? previous : { ...previous, [key]: dirty });
  }, [state.id]);
  const est = data.estimates[modeOf(state.input)];
  const approved = isApproved(state, "script");
  if (!state.script) {
    return (
      <><ResearchPanel key={state.id} id={state.id} busy={busy} /><PronunciationPanel key={`pronunciation-${state.id}`} id={state.id} busy={busy} version={JSON.stringify(state.pronunciationOverrides)} /><Empty>
        {busy ? t("script.writing") : t("script.none")}
        {!busy && (
          <button className="btn-primary" onClick={() => act({ type: "generate-script" })}>
            <Wand2 size={16} /> {t("script.generate")}
          </button>
        )}
      </Empty></>
    );
  }
  const words = state.script.scenes.reduce((n, s) => n + s.narration.split(/\s+/).filter(Boolean).length, 0);
  const chars = state.script.scenes.reduce((n, s) => n + s.narration.length, 0);
  const unsaved = [...state.script.scenes.map((s) => s.id), PLAN_DIRTY].some((id) => dirtyScenes[`${state.id}:${id}`]);
  // Footage bölümü: senaryo kurgudur (vuruşlar ve parçalar); araştırma ve hikâye kartı yok, maliyet tahmini modun değil.
  const footage = state.input.footage && state.footagePlan;
  // Hareketli grafik filmi: senaryo filmin tarifidir (ritim çizelgesi ve sahneler).
  const film = state.input.motion && state.motionFilm;
  const plain = !footage && !film;
  return (
    <div className="grid gap-5">
      {plain && <ResearchPanel key={state.id} id={state.id} busy={busy} scenes={state.script.scenes} onRewrite={state.story ? () => act({ type: "rewrite-script" }) : undefined} />}
      <VoiceAuditCard key={`voice-${state.id}`} state={state} busy={busy} act={act} />
      <PronunciationPanel key={`pronunciation-${state.id}`} id={state.id} busy={busy} version={JSON.stringify([state.pronunciationOverrides, state.pronunciationPlan, state.voice, state.script])} />
      {state.narrationEdit && <NarrationUndo key={`${state.id}-${state.narrationEdit.id}`} id={state.id} editId={state.narrationEdit.id} busy={busy} act={act} />}
      {state.story && plain && (
        <div className="grid gap-4 rounded-xl border border-line bg-panel-2/50 p-4 text-sm md:grid-cols-2">
          <div>
            <div className="label">{t("script.logline")}</div>
            <p className="leading-relaxed">{state.story.logline}</p>
          </div>
          <div>
            <div className="label">{t("script.hook")}</div>
            <p className="leading-relaxed text-muted">{state.story.hook}</p>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-muted">
          {t("script.stats", {
            scenes: state.script.scenes.length,
            words: number(words),
            chars: number(chars),
          })}
        </span>
        {!approved && (
          <button className="btn-primary" disabled={busy || unsaved} onClick={() => act({ type: "approve-script" })}>
            <Check size={16} /> {footage ? t("footage.plan.approve") : film ? t("film.approve") : t("script.approve")} {plain && <span className="font-normal opacity-70">({costOf(est, AFTER_SCRIPT, fmt, t)})</span>}
          </button>
        )}
        {approved && state.approvals?.script && !state.approvals?.concept && !state.input.autoApprove && (
          <button className="btn-ghost" disabled={busy} onClick={() => act({ type: "revoke-script" })}>
            <Undo2 size={16} /> {t("script.revoke")}
          </button>
        )}
      </div>
      {unsaved && <p className="text-sm text-muted">{t("edit.unsaved")}</p>}
      {film ? <FilmTreatment state={state} film={film} busy={busy} approved={approved} act={act} onDirtyChange={markDirty} /> : footage ? <FootagePlanView key={JSON.stringify(footage)} state={state} plan={footage} busy={busy} approved={approved} act={act} onDirtyChange={markDirty} /> : <ol className="grid gap-3">
        {state.script.scenes.map((scene, i) => {
          const voice = state.voice?.[scene.id];
          return (
            <li key={scene.id} id={`scene-${state.id}-${scene.id}`} tabIndex={-1} className="grid gap-3 rounded-xl border border-line bg-panel-2/30 p-3 md:grid-cols-[150px_1fr]">
              <div className="text-xs text-muted">
                <div className="flex items-center gap-2">
                  <span className="grid h-6 w-6 place-items-center rounded-md bg-panel-2 text-[11px] font-semibold text-white">
                    {i + 1}
                  </span>
                  <span className="font-mono">{scene.id}</span>
                </div>
                <div className="mt-2 leading-snug">{scene.location}</div>
                <div className="mt-1 italic">{scene.emotion}</div>
                {voice && (
                  <div className="mt-2 inline-flex items-center gap-1 text-ok">
                    <Mic size={11} /> {duration(voice.durationMs / 1000)}
                  </div>
                )}
              </div>
              <NarrationEditor key={`${state.id}-${scene.id}`} id={state.id} sceneId={scene.id} narration={scene.narration} disabled={approved || busy} act={act} onDirtyChange={markDirty} />
            </li>
          );
        })}
      </ol>}
    </div>
  );
}

// ---------------- oyuncular ve konsept ----------------

function QuotaBox({ q }: { q: QuotaView }) {
  const { t, fmt } = useI18n();
  const left = q.quota.limit - q.quota.used;
  const enough = left >= q.needed;
  return (
    <div className={`rounded-xl border p-3 text-sm ${enough ? "border-line bg-panel-2" : "border-bad/50 bg-bad/10"}`}>
      <div className="flex flex-wrap justify-between gap-2">
        <span>
          {t("quota.left", {
            provider: q.providerId,
            plan: q.quota.plan ?? "plan",
            left: fmt.number(left),
            limit: fmt.number(q.quota.limit),
          })}
        </span>
        <span className={enough ? "text-ok" : "text-bad"}>
          {t("quota.needed", { n: fmt.number(q.needed) })} {enough ? "✓" : t("quota.notEnough")}
        </span>
      </div>
      {q.quota.resetsAt && <div className="mt-1 text-xs text-muted">{t("quota.resets", { date: fmt.day(q.quota.resetsAt) })}</div>}
    </div>
  );
}

export function ConceptTab({ data, busy, act }: { data: EpisodeResponse; busy: boolean; act: Act }) {
  const { t, fmt, locale } = useI18n();
  const { usd, duration } = fmt;
  const { state } = data;
  const { cast, concept, style } = state;
  const approved = isApproved(state, "concept");
  if (!cast || !concept) {
    return (
      <Empty>
        {busy ? t("concept.preparing") : t("concept.none")}
        {!busy && cast && (
          <button className="btn-primary" onClick={() => act({ type: "regenerate-concept" })}>
            <Wand2 size={16} /> {t("concept.generate")}
          </button>
        )}
      </Empty>
    );
  }
  const entities = [
    ...cast.characters.map((c) => ({
      id: c.id,
      name: c.name,
      sub: c.role,
      desc: c.visualDescription,
      kind: t("concept.character"),
      character: true,
    })),
    ...cast.locations.map((l) => ({
      id: l.id,
      name: l.name,
      sub: "",
      desc: l.visualDescription,
      kind: t("concept.location"),
      character: false,
    })),
  ];
  const missing = entities.filter((e) => !concept.selected[e.id]).length;
  const mode = modeOf(state.input);
  const est = data.estimates[mode];
  const quotaShort = data.quota && data.quota.quota.limit - data.quota.quota.used < data.quota.needed;
  const locked = approved || busy;

  return (
    <div className="grid gap-6">
      {style && (
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-line bg-panel-2/50 p-4 text-sm">
          <div className="min-w-0 flex-1">
            <div className="label">{t("concept.style")}</div>
            <div className="leading-relaxed">
              {stylePackOf(style.pack) ? <span className="font-medium">{stylePackOf(style.pack)!.name[locale]} · </span> : null}
              {style.artStyle}
            </div>
          </div>
          <div className="flex gap-1">
            {style.palette.map((c) => (
              <span key={c} title={c} className="h-7 w-7 rounded-md border border-line" style={{ background: c }} />
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {entities.map((e) => (
          <div key={e.id} className="rounded-xl border border-line bg-panel-2/30 p-3">
            <div className="mb-1 flex items-baseline gap-2">
              <span className="rounded-md bg-panel-2 px-2 py-0.5 text-[11px] text-muted">{e.kind}</span>
              <span className="font-medium">{e.name}</span>
              {e.sub && <span className="truncate text-sm text-muted">· {e.sub}</span>}
            </div>
            <p className="mb-3 line-clamp-2 text-xs text-muted" title={e.desc}>
              {e.desc}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(concept.candidates[e.id] ?? []).map((c, i) => {
                const selected = concept.selected[e.id]?.key === c.key;
                // 3D paketlerde seçili karakter render'da 3D figür olarak çizilir: kartta onun önizlemesi.
                const figure = state.figurePreviews?.[c.key];
                return (
                  <button
                    key={c.key}
                    disabled={locked}
                    onClick={() => act({ type: "select", entityId: e.id, index: i })}
                    className={`relative overflow-hidden rounded-lg border-2 bg-panel-2 transition ${selected ? "border-accent" : "border-transparent enabled:hover:border-line"} ${locked && !selected ? "opacity-50" : ""}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={asset(figure ?? c.key)}
                      alt={t("concept.candidate", { name: e.name, n: i + 1 })}
                      className={`aspect-video w-full ${figure || c.mimeType === "image/svg+xml" ? "object-contain p-1" : "object-cover"}`}
                    />
                    {figure && (
                      <span className="absolute bottom-1.5 left-1.5 rounded bg-black/60 px-1.5 text-[10px] font-semibold text-white" title={t("concept.figureHint")}>
                        {t("concept.figure")}
                      </span>
                    )}
                    {selected && (
                      <span className="absolute top-1.5 right-1.5 grid h-5 w-5 place-items-center rounded-full bg-accent text-accent-ink">
                        <Check size={12} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {e.character && !locked && <ReuseFromLibrary data={data} castId={e.id} act={act} />}
          </div>
        ))}
      </div>

      {!approved && (
        <div className="flex flex-wrap gap-3">
          <button className="btn-ghost" disabled={busy} onClick={() => act({ type: "regenerate-concept" })}>
            <RefreshCw size={16} /> {t("concept.regenerate")}
          </button>
          {mode !== "vector" && (
            <button className="btn-ghost" disabled={busy || missing > 0} onClick={() => act({ type: "preview" })}>
              <Wand2 size={16} /> {t("concept.preview")}
            </button>
          )}
          {missing > 0 && <span className="self-center text-sm text-muted">{t("concept.missing", { n: missing })}</span>}
        </div>
      )}

      <QualityGate state={state} busy={busy} act={act} />

      {concept.previews && concept.previews.length > 0 && (
        <div>
          <div className="label">{t("concept.previews")}</div>
          <div className="grid gap-3 sm:grid-cols-3">
            {concept.previews.map((p) => (
              <figure key={p.key} className="overflow-hidden rounded-xl bg-panel-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={asset(p.key)} alt="" className="aspect-video w-full object-cover" />
                <figcaption className="line-clamp-2 p-2 text-xs text-muted">{p.caption}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="grid content-start gap-2">
          <label className="label" htmlFor="concept-voice">{t("concept.voice")}</label>
          <select
            id="concept-voice"
            className="field"
            value={state.input.voiceId ?? ""}
            disabled={busy || Boolean(state.done.voice)}
            onChange={(e) => act({ type: "change-voice", voiceId: e.target.value })}
          >
            {VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                {t(v.label)}
              </option>
            ))}
          </select>
          {data.quota && <QuotaBox q={data.quota} />}
        </div>
        <div>
          <div className="label">{t("concept.motion")}</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {MODES.filter((m) => data.estimates[m]).map((m) => {
              const e = data.estimates[m];
              return (
                <button
                  key={m}
                  disabled={locked}
                  onClick={() => act({ type: "set-motion", motionMode: m })}
                  className={`rounded-xl border p-3 text-left transition ${mode === m ? "border-accent bg-accent/10" : "border-line bg-panel-2 enabled:hover:border-muted"} ${locked && mode !== m ? "opacity-50" : ""}`}
                >
                  <div className="flex items-center justify-between font-medium">
                    {t(`motion.${m}`)}
                    <span className="text-sm text-muted tabular-nums">~{spentText(t, usd, e.totalUsd, unpricedRows(e.rows))}</span>
                  </div>
                  <div className="mt-1 text-xs text-muted">{t(`motion.${m}.hint`)}</div>
                  <div className="mt-2 text-xs text-muted">{t("concept.prodTime", { time: duration(e.totalSeconds) })}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {!approved && (
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
          {quotaShort && <span className="text-sm text-bad">{t("concept.quotaShort")}</span>}
          <button
            className="btn-primary"
            disabled={busy || missing > 0 || Boolean(quotaShort)}
            onClick={() => act({ type: "approve-concept" })}
          >
            <Clapperboard size={16} /> {t("concept.approve")}{" "}
            <span className="font-normal opacity-70">({costOf(est, AFTER_CONCEPT, fmt, t)})</span>
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------- kalite kapısı ----------------

/**
 * Her SVG'nin kapı sonucu: reddedilenler önce. Çizim (reddedildiyse en iyi deneme) ve internetten bulunan referanslar
 * yan yana; adı bilmeyen denetçinin tahmini, puanlar, kusurlar ve kaynaklar.
 */
/** Kütüphanedeki (aynı stilde) onaylı bir karakteri bu kadro üyesi için kullan: yeniden çizilmez, para harcanmaz. */
function ReuseFromLibrary({ data, castId, act }: { data: EpisodeResponse; castId: string; act: Act }) {
  const { t } = useI18n();
  const taken = new Set((data.state.concept?.candidates[castId] ?? []).map((r) => r.key));
  const options = data.library.filter((l) => !taken.has(l.key));
  if (!options.length) return null;
  return (
    <select
      aria-label={t("concept.reuseLabel")}
      className="field mt-2 py-1 text-xs"
      value=""
      title={t("concept.reuseHint")}
      onChange={(e) => e.target.value && act({ type: "reuse-character", castId, key: e.target.value })}
    >
      <option value="">{t("concept.reuse", { n: options.length })}</option>
      {options.map((l) => (
        <option key={l.key} value={l.key}>
          {l.name}
          {l.episodes.length ? ` (${t("concept.reuseUsed", { n: l.episodes.length })})` : ""}
        </option>
      ))}
    </select>
  );
}

function QualityGate({ state, busy, act }: { state: EpisodeState; busy: boolean; act: Act }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const realism = state.input.realism !== false;
  const checks = Object.entries(state.assetChecks ?? {}).sort(([, a], [, b]) => Number(a.passed) - Number(b.passed));
  if (!checks.length) return null;
  const rejected = checks.filter(([, c]) => !c.passed).length;
  const shown = all ? checks : checks.slice(0, Math.max(4, rejected));
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="label">{t("gate.title")}</div>
          <p className="text-xs text-muted">{t("gate.intro")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs" title={t("form.realism.hint")}>
            <input type="checkbox" checked={realism} disabled={busy} onChange={(e) => act({ type: "set-realism", enabled: e.target.checked })} />
            {t("gate.realismToggle")}
          </label>
          <span className={`text-xs font-medium ${rejected ? "text-bad" : "text-ok"}`}>{t("gate.summary", { passed: checks.length - rejected, rejected })}</span>
        </div>
      </div>
      {!realism && <p className="rounded-lg bg-accent/10 px-3 py-2 text-xs text-accent">{t("gate.realismOff")}</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {shown.map(([key, c]) => {
          const tone = (v: number, min: number) => (v >= min ? "text-ok" : "text-bad");
          return (
            <div key={key} className={`grid gap-2 rounded-xl border p-3 ${c.passed ? "border-line bg-panel-2/30" : "border-bad/60 bg-bad/8"}`}>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate font-medium">
                  {c.name} <span className="text-xs font-normal text-muted">· {t(`gate.kind.${c.kind}` as MessageKey)}</span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${c.passed ? "bg-ok/15 text-ok" : "bg-bad/15 text-bad"}`}>
                  {c.override ? t(c.override.decision === "accepted" ? "gate.humanAccepted" : "gate.humanRejected") : c.passed ? t("gate.passed") : t("gate.rejected")}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-3 text-xs tabular-nums">
                <span className={tone(c.recognizable, QUALITY_GATE.recognizableMin[c.kind])}>{t("gate.recognizable", { score: c.recognizable })}</span>
                {c.fidelity !== undefined && <span className={tone(c.fidelity, QUALITY_GATE.fidelityMin)}>{t("gate.fidelity", { score: c.fidelity })}</span>}
                {c.limbs !== undefined && <span className={tone(c.limbs, QUALITY_GATE.limbsMin)}>{t("gate.limbs", { score: c.limbs })}</span>}
                <span className="text-muted">{t("gate.attempts", { n: c.attempts })}</span>
              </div>
              {c.guess && <div className="text-xs text-muted">{t("gate.guess", { guess: c.guess })}</div>}
              <div className="grid grid-cols-4 gap-1.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={asset(c.rejectedKey ?? key)}
                  alt={c.name}
                  className={`aspect-square w-full rounded-md border bg-white object-contain p-1 ${c.passed ? "border-accent/50" : "border-bad"}`}
                />
                {c.refs.slice(0, 3).map((r, i) => (
                  <a key={r} href={c.sources[i]?.url} target="_blank" rel="noreferrer noopener" title={c.sources[i]?.title}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={asset(r)} alt={c.sources[i]?.title ?? ""} className="aspect-square w-full rounded-md bg-panel-2 object-cover" />
                  </a>
                ))}
              </div>
              {c.defects.length > 0 && (
                <ul className="list-disc pl-4 text-xs text-muted">
                  {c.defects.slice(0, 4).map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
              )}
              {c.plan && (
                <details className="text-xs text-muted">
                  <summary className="cursor-pointer hover:text-white">{t("gate.plan")}</summary>
                  <div className="mt-1 grid gap-0.5">
                    <div className="text-white/90">{c.plan.subject}</div>
                    {c.plan.cues.length > 0 && <div>{t("gate.planCues", { items: c.plan.cues.join(" · ") })}</div>}
                    {c.plan.moved.length > 0 && <div className="text-accent">{t("gate.planMoved", { items: c.plan.moved.join(" · ") })}</div>}
                  </div>
                </details>
              )}
              {c.override?.note && <div className="text-xs text-accent">{t("gate.note", { note: c.override.note })}</div>}
              <HumanDecision checkKey={key} passed={c.passed} human={c.override?.decision} busy={busy} act={act} />
              {c.sources.length > 0 && (
                <div className="text-[11px] text-muted">
                  {t("gate.sources")}
                  {c.query && ` ("${c.query}")`}:{" "}
                  {c.sources.map((src, i) => (
                    <span key={src.url}>
                      {i > 0 && " · "}
                      <a className="underline decoration-line hover:text-white" href={src.url} target="_blank" rel="noreferrer noopener">
                        {src.title}
                      </a>
                      {src.license && ` (${src.license})`}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {checks.length > shown.length && (
        <button className="justify-self-start text-xs text-muted hover:text-white" onClick={() => setAll(true)}>
          {t("gate.showAll", { n: checks.length })}
        </button>
      )}
    </div>
  );
}

/** Kalite kapısı kartında insan kararı: reddedileni kabul et, ya da (geçmiş olsa da) notla reddet ve yeniden çizdir. */
function HumanDecision({
  checkKey,
  passed,
  human,
  busy,
  act,
}: {
  checkKey: string;
  passed: boolean;
  human?: "accepted" | "rejected";
  busy: boolean;
  act: Act;
}) {
  const { t } = useI18n();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  if (rejecting) {
    return (
      <div className="grid gap-2">
        <textarea aria-label={t("gate.rejectNoteLabel")} className="field min-h-16 text-xs" placeholder={t("gate.notePlaceholder")} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex gap-2">
          <button
            className="btn-primary py-1 text-xs"
            disabled={busy}
            onClick={async () => {
              if (!(await act({ type: "reject-asset", key: checkKey, note }))) return;
              setRejecting(false);
            }}
          >
            {t("gate.rejectConfirm")}
          </button>
          <button className="btn-ghost py-1 text-xs" onClick={() => setRejecting(false)}>
            {t("gate.cancel")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {!passed && human !== "rejected" && (
        <button className="btn-primary py-1 text-xs" disabled={busy} onClick={() => act({ type: "accept-asset", key: checkKey })}>
          <Check size={14} /> {t("gate.accept")}
        </button>
      )}
      {human !== "rejected" && (
        <button className="btn-ghost py-1 text-xs" disabled={busy} onClick={() => setRejecting(true)}>
          <X size={14} /> {passed ? t("gate.rejectPassed") : t("gate.redrawWithNote")}
        </button>
      )}
    </div>
  );
}

// ---------------- çekimler ----------------

/** Çekimin yerine geçen hazır görsel: arşiv ya da kullanıcının galeri resmi. */
const insertOf = (state: EpisodeState, id: string) => state.archives?.[id] ?? state.shotImages?.[id];

/**
 * Çekimin küçük resmi: görsel modda üretilen kare, vektör modda inceleme aşamasının render karesi, footage'da parçanın
 * kaynağından taranmış en yakın kare.
 */
const thumbOf = (state: EpisodeState, id: string) => insertOf(state, id) ?? state.keyframes?.[id] ?? state.stills?.[id] ?? footageThumb(state, id);

function footageThumb(state: EpisodeState, id: string) {
  const cut = state.footageCuts?.find((c) => c.id === id);
  const key = cut && frameFor(state.footageScan, cut.source, cut.fromMs, cut.toMs);
  return key ? { key, mimeType: "image/jpeg" } : undefined;
}

const scoreOf = (state: EpisodeState, id: string) => {
  if (insertOf(state, id) && !state.done.review) return undefined;
  const qa = insertOf(state, id) ? undefined : state.qa?.[id];
  if (qa && !qa.skipped) return { score: qa.score, issues: qa.issues, bad: !qa.passed };
  // Render sonrası inceleme, yoksa render öncesi taslak denetimi (8 barajı taslakta uygulanır, puanı render'dan önce görünsün).
  const rv = state.review?.shots[id] ?? state.draftReview?.shots[id];
  return rv
    ? {
        score: rv.score,
        issues: rv.issues,
        // Kontrol listeli kayıtta baraj; eski genel puanlı kayıtta eski kural.
        bad: rv.checks ? !shotPasses(rv) : rv.score < 6 || rv.issues.length > 0,
      }
    : undefined;
};

export function ShotsTab({ data, busy, act, workspace = false, active = true, issueRequest, onScene }: { data: EpisodeResponse; busy: boolean; act: Act; workspace?: boolean; active?: boolean; issueRequest?: IssueRequest; onScene?: (id: string) => void }) {
  const { t, fmt } = useI18n();
  const { usd } = fmt;
  const { state } = data;
  const shots = state.shots ?? [];
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<number>();
  const [note, setNote] = useState("");
  const [open, setOpen] = useState<string>();
  const [weakOnly, setWeakOnly] = useState(false);
  // Oynatıcı: kapalıyken undefined; `shot` varsa o çekimden oynar, `seek` aynı çekimin yeniden istenmesini ayırır.
  const [playing, setPlaying] = useState<{ shot?: string; seek: number }>();
  const playFrom = state.done.timeline
    ? (id: string) => {
        setOpen(workspace ? id : undefined);
        setPlaying((p) => ({ shot: id, seek: (p?.seek ?? 0) + 1 }));
      }
    : undefined;
  // Footage çekimleri yeniden çizilmez (kullanıcının görüntüsü), film sahneleri koddan çizilir: kare yenileme düğmeleri yok.
  const footage = Boolean(state.input.footage || state.input.motion);
  const imageMode = (modeOf(state.input)) !== "vector" && !footage;
  const failedQa = shots.filter((s) => !insertOf(state, s.id) && state.qa?.[s.id] && !state.qa[s.id]!.passed).map((s) => s.id);
  const kfRow = data.estimates[modeOf(state.input)].rows.find((r) => r.stage === "keyframes");
  const perFrame = kfRow && kfRow.quantity ? kfRow.costUsd / kfRow.quantity : 0;
  const frameUnpriced = unpricedRows(kfRow ? [kfRow] : []);
  if (!shots.length && !workspace) return <Empty>{t("shots.empty")}</Empty>;

  // Shift ile tıklama: son seçilen çekimden buna kadar aralık seçilir (sahne aralığını yeniden oluşturmak için).
  const toggle = (id: string, range = false) => {
    const at = shots.findIndex((s) => s.id === id);
    setPicked((prev) => {
      const next = new Set(prev);
      if (range && anchor !== undefined) for (const s of shots.slice(Math.min(anchor, at), Math.max(anchor, at) + 1)) next.add(s.id);
      else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setAnchor(at);
  };
  const visible = weakOnly ? shots.filter((s) => scoreOf(state, s.id)?.bad) : shots;
  const current = open ? shots.find((s) => s.id === open) : undefined;
  const scenesPicked = new Set(shots.filter((s) => picked.has(s.id)).map((s) => s.sceneId)).size;
  const pending = Object.keys(state.replans ?? {});
  // Kare incelemesi (render sonrası, yoksa taslak denetimi): zayıflar toplu seçilir, bulguları nota kendiliğinden eklenir.
  const reviewOf = (id: string) => insertOf(state, id) ? (state.done.review ? state.review?.shots[id] : undefined) : (state.review?.shots[id] ?? state.draftReview?.shots[id]);
  // Zayıf: denetlenmiş ve geçemeyen kare (kontrol listeli kayıtta 8 barajı, eski kayıtta eski sınır).
  const weak = shots.filter((s) => {
    const r = reviewOf(s.id);
    return r !== undefined && !shotPasses(r);
  }).map((s) => s.id);
  const weakBelow = shots.some((s) => reviewOf(s.id)?.checks) ? DRAFT_REVIEW.passAtLeast : DRAFT_REVIEW.badAtMost + 1;
  // Barajı geçemeyen sahneler: render yapımcının açık onayını bekler (otomatik onay da durur).
  const below = draftBelow(state);
  const findings = [...picked].some((id) => reviewOf(id)?.issues.length);
  const shotsRow = data.estimates[modeOf(state.input)].rows.find((r) => r.stage === "shots");
  const perScene = shotsRow && shotsRow.quantity ? shotsRow.costUsd / shotsRow.quantity : 0;
  const sceneUnpriced = unpricedRows(shotsRow ? [shotsRow] : []);
  const inspector = current && <ShotDetail state={state} shot={current} index={shots.indexOf(current)} total={shots.length} inline={workspace} onPlay={playFrom && (() => playFrom(current.id))} onClose={() => setOpen(undefined)} onMove={d => setOpen(shots[(shots.indexOf(current) + d + shots.length) % shots.length]!.id)} />;

  return (
    <div className="grid gap-4">
      {data.status.status === "waiting" && data.status.stage === "render" && (
        // Önizleme kapısı: render yapımcının onayıyla başlar (beğenmediği çekimleri önce yeniden oluşturabilir).
        <div className="grid gap-2 rounded-lg border border-accent/50 bg-accent/10 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex-1">{t("shots.waiting")}</span>
            <button className="btn-primary py-1.5 text-xs" disabled={busy} onClick={() => act({ type: "approve-preview" })}>
              <Clapperboard size={14} /> {t(below.length ? "shots.approveBelow" : "shots.approve")}
            </button>
          </div>
          {below.length > 0 && (
            <div className="grid gap-1 text-xs" role="alert">
              <p className="text-bad">{t("shots.below", { min: DRAFT_REVIEW.passAtLeast, n: below.length })}</p>
              <ul className="flex flex-wrap gap-1.5">
                {below.map((b) => (
                  <li key={b.sceneId} className="rounded-md bg-bad/15 px-2 py-0.5 tabular-nums">
                    {b.sceneId}
                    {b.worst !== null && ` · ${t("shots.below.worst", { score: b.worst })}`}
                    {b.unreviewed > 0 && ` · ${t("shots.below.unreviewed", { n: b.unreviewed })}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {workspace && <ReviewWorkspace data={data} active={active} busy={busy} PlayerComponent={TimelinePlayer} external={issueRequest} playRequest={playing} onShot={setOpen} onScene={onScene} onCorrect={(id, detail) => { setPicked(new Set([id])); setNote(detail.slice(0, 1500)); }}>{inspector}</ReviewWorkspace>}
      {!workspace && playing && state.done.timeline && <TimelinePlayer id={state.id} shot={playing.shot} seek={playing.seek} version={state.done.timeline} />}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">{t("shots.count", { n: shots.length })}</span>
        {state.done.timeline && !workspace && (
          // Zaman çizelgesi hazırsa bölüm render edilmeden oynatılabilir (iş sürerken de: yalnız okur).
          <button className={`chip ${playing ? "chip-on" : ""}`} onClick={() => setPlaying(playing ? undefined : { seek: 0 })}>
            <Play size={12} /> {t(playing ? "shots.play.close" : "shots.play")}
          </button>
        )}
        <button className={`chip ${weakOnly ? "chip-on" : ""}`} onClick={() => setWeakOnly(!weakOnly)}>
          {t("shots.weakOnly")}
        </button>
        {state.draftReview && (
          <span className="text-xs text-muted">
            {t("prod.draft", {
              avg: state.draftReview.avg.toFixed(1),
              n: state.draftReview.revisedScenes.length,
            })}
          </span>
        )}
        {imageMode && (
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {failedQa.length > 0 && (
              <button className="btn-ghost py-1 text-xs" disabled={busy} onClick={() => setPicked(new Set(failedQa))}>
                {t("prod.pickFailed")} ({failedQa.length})
              </button>
            )}
            {picked.size > 0 && (
              <>
                <button className="btn-ghost py-1 text-xs" onClick={() => setPicked(new Set())}>
                  {t("prod.clear")}
                </button>
                <button
                  className="btn-primary py-1 text-xs"
                  disabled={busy}
                  onClick={async () => {
                    if (!(await act({ type: "redraw", shotIds: [...picked] }))) return;
                    setPicked(new Set());
                  }}
                >
                  <RefreshCw size={14} />{" "}
                  {t("prod.redraw", {
                    n: picked.size,
                    usd: spentText(t, usd, perFrame * picked.size, frameUnpriced),
                  })}
                </button>
              </>
            )}
          </span>
        )}
      </div>

      {!imageMode && !footage && (
        // Notla yeniden oluşturma (render öncesi ya da sonrası): yönetmen seçilen çekimlerin sahnelerini notla yeniden planlar.
        <div className="grid gap-2 rounded-lg border border-line bg-panel-2 p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <p className="flex-1 text-xs text-muted">{t("prod.replanHint")}</p>
            {weak.length > 0 && (
              <button className="btn-ghost py-1 text-xs" disabled={busy} onClick={() => setPicked(new Set(weak))}>
                {t("prod.pickWeak", { min: weakBelow })} ({weak.length})
              </button>
            )}
          </div>
          {pending.length > 0 && <p className="text-xs text-run">{t("prod.replanPending", { scenes: pending.join(", ") })}</p>}
          {picked.size > 0 && (
            <>
              <textarea
                aria-label={t("prod.replanNote")}
                className="field"
                rows={3}
                maxLength={1500}
                placeholder={t("prod.replanNote")}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                <button className="btn-ghost py-1 text-xs" onClick={() => setPicked(new Set())}>
                  {t("prod.clear")}
                </button>
                <button
                  className="btn-primary py-1 text-xs"
                  disabled={busy || (!note.trim() && !findings)}
                  onClick={async () => {
                    if (!(await act({ type: "replan", shotIds: [...picked], note }))) return;
                    setPicked(new Set());
                    setNote("");
                  }}
                >
                  <Wand2 size={14} /> {t("prod.replan", { n: scenesPicked, usd: spentText(t, usd, perScene * scenesPicked, sceneUnpriced) })}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <ArchivePicker state={state} busy={busy} act={act} />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {visible.map((s) => (
          <ShotCard
            key={s.id}
            state={state}
            shot={s}
            index={shots.indexOf(s)}
            active={open === s.id}
            picked={picked.has(s.id)}
            onOpen={() => setOpen(open === s.id ? undefined : s.id)}
            onPick={!busy && !footage && (!imageMode || state.keyframes?.[s.id]) ? (range) => toggle(s.id, range) : undefined}
            onPlay={playFrom && (() => playFrom(s.id))}
          />
        ))}
      </div>

      {!workspace && inspector}
    </div>
  );
}

function ShotCard({
  state,
  shot,
  index,
  active,
  picked,
  onOpen,
  onPick,
  onPlay,
}: {
  state: EpisodeState;
  shot: PlannedShotState;
  index: number;
  active: boolean;
  picked: boolean;
  onOpen: () => void;
  onPick?: (range: boolean) => void;
  onPlay?: () => void;
}) {
  const { t } = useI18n();
  const thumb = thumbOf(state, shot.id);
  const sc = scoreOf(state, shot.id);
  const clip = insertOf(state, shot.id) ? undefined : state.clips?.[shot.id];
  return (
    <div
      className={`group relative overflow-hidden rounded-lg border bg-panel-2 transition ${active ? "border-accent" : picked ? "border-accent/70" : sc?.bad ? "border-bad/60" : "border-line hover:border-muted"}`}
    >
      <button type="button" className="block w-full text-left" onClick={onOpen}>
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={asset(thumb.key)} alt={shot.id} loading="lazy" className={`aspect-video w-full ${insertOf(state, shot.id) ? "object-contain" : "object-cover"}`} />
        ) : (
          <div className="grid aspect-video place-items-center text-xs text-muted">{shot.id}</div>
        )}
        <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-[11px]">
          <span className="truncate text-muted">
            <span className="font-semibold text-white">#{index + 1}</span> · {shot.sceneId}
          </span>
          <span className="shrink-0 text-muted tabular-nums">
            {((shot.endMs - shot.startMs) / 1000).toFixed(1)} {t("unit.sec")}
          </span>
        </div>
      </button>
      {sc && (
        <span
          className={`absolute top-1.5 right-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${sc.bad ? "text-bad" : "text-ok"}`}
        >
          {sc.score}/10{sc.issues.length ? ` · ${sc.issues.length}!` : ""}
        </span>
      )}
      {clip && (
        <span className="absolute top-1.5 left-1.5 max-w-[90%] truncate rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] text-run" title={clip.providerId ? t("modelPicker.used", { model: clip.providerId }) : undefined}>
          ▶ {clip.durationSec} {t("unit.sec")}{clip.providerId ? ` · ${clip.providerId}` : ""}
        </span>
      )}
      {onPick && (
        <button
          type="button"
          onClick={(e) => onPick(e.shiftKey)}
          aria-label={shot.id}
          className={`absolute bottom-9 left-1.5 rounded bg-black/70 p-0.5 ${picked ? "text-accent" : "text-white/70 opacity-0 group-hover:opacity-100"}`}
        >
          {picked ? <CheckSquare size={16} /> : <Square size={16} />}
        </button>
      )}
      {onPlay && (
        <button
          type="button"
          onClick={onPlay}
          aria-label={`${t("shots.playFrom")} #${index + 1}`}
          title={t("shots.playFrom")}
          className="absolute right-1.5 bottom-9 rounded bg-black/70 p-1 text-white/80 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        >
          <Play size={14} />
        </button>
      )}
    </div>
  );
}

function ShotDetail({
  state,
  shot,
  index,
  total,
  onPlay,
  onClose,
  onMove,
  inline = false,
}: {
  state: EpisodeState;
  shot: PlannedShotState;
  index: number;
  total: number;
  onPlay?: () => void;
  onClose: () => void;
  onMove: (delta: number) => void;
  inline?: boolean;
}) {
  const { t, fmt } = useI18n();
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (inline) return;
    const origin = document.activeElement as HTMLElement;
    container.current!.querySelector<HTMLButtonElement>("button")!.focus();
    return () => { if (origin.isConnected) origin.focus(); };
  }, [inline]);
  // Klavye: Esc kapatır, oklar önceki/sonraki çekime geçer.
  useEffect(() => {
    if (inline) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "Tab") {
        const buttons = [...container.current!.querySelectorAll<HTMLButtonElement>("button:not([disabled])")];
        const first = buttons[0]!, last = buttons.at(-1)!;
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
      else if (e.key === "ArrowRight") onMove(1);
      else if (e.key === "ArrowLeft") onMove(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onMove, inline]);
  const thumb = thumbOf(state, shot.id);
  const qa = insertOf(state, shot.id) ? undefined : state.qa?.[shot.id];
  const rv = insertOf(state, shot.id) && !state.done.review ? undefined : (state.review?.shots[shot.id] ?? state.draftReview?.shots[shot.id]);
  // Kontrol listeli kayıtta bulgular listenin içinde, kanıtıyla gösterilir; ayrıca yinelenmez.
  const issues = [...(qa?.issues ?? []), ...(rv && !rv.checks ? rv.issues : [])];
  const scene = state.script?.scenes.find((s) => s.id === shot.sceneId);
  return (
    <div
      className={inline ? "min-w-0 rounded-xl border border-line" : "fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"}
      onClick={inline ? undefined : onClose}
      role={inline ? "region" : "dialog"}
      aria-label={t("workspace.inspector")}
      aria-modal={inline ? undefined : true}
    >
      <div
        ref={container}
        className={inline ? "grid min-w-0 gap-3 p-3 text-sm" : "grid max-h-[92vh] w-full max-w-6xl gap-4 overflow-auto rounded-2xl border border-line bg-panel p-4 shadow-2xl lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"}
        onClick={(e) => e.stopPropagation()}
      >
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={asset(thumb.key)} alt={shot.id} className="w-full rounded-lg bg-black" />
        ) : (
          <div className="grid aspect-video place-items-center rounded-lg bg-panel-2 text-sm text-muted">{shot.id}</div>
        )}
        <div className="grid content-start gap-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm">
              <span className="font-semibold">#{index + 1}</span>
              <span className="text-muted"> / {total} · </span>
              <span className="font-mono text-xs text-muted">{shot.id}</span>
            </div>
            <div className="flex gap-1">
              {onPlay && (
                <button className="btn-ghost px-2 py-1 text-xs" onClick={onPlay}>
                  <Play size={14} /> {t("shots.playFrom")}
                </button>
              )}
              <button className="btn-ghost px-2 py-1 text-xs" onClick={() => onMove(-1)} aria-label="←">
                <ChevronLeft size={14} />
              </button>
              <button className="btn-ghost px-2 py-1 text-xs" onClick={() => onMove(1)} aria-label="→">
                <ChevronRight size={14} />
              </button>
              <button className="btn-ghost px-2 py-1 text-xs" onClick={onClose}>
                <X size={14} /> {t("shots.close")}
              </button>
            </div>
          </div>
          <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-[13px]">
            <dt className="text-muted">{t("shots.scene")}</dt>
            <dd>
              {shot.sceneId}
              {scene && <span className="text-muted"> · {scene.location}</span>}
            </dd>
            <dt className="text-muted">{t("shots.time")}</dt>
            <dd className="tabular-nums">
              {fmt.duration(shot.startMs / 1000)} → {fmt.duration(shot.endMs / 1000)}
            </dd>
            <dt className="text-muted">{t("shots.camera")}</dt>
            <dd>
              {shot.camera}
              {shot.ambience && shot.ambience !== "none" && (
                <span className="text-muted"> · {t("prod.effect", { name: shot.ambience })}</span>
              )}
            </dd>
            {state.refPlans?.[shot.id] && (
              <>
                <dt className="text-muted">{t("shots.refs")}</dt>
                <dd data-testid="ref-plan">{t(`shots.refs.${state.refPlans[shot.id]!.mode}`, { sent: state.refPlans[shot.id]!.sent, limit: state.refPlans[shot.id]!.limit })} · {state.refPlans[shot.id]!.items.join(", ")}</dd>
              </>
            )}
            {qa?.identity && qa.identity.length > 0 && (
              <>
                <dt className="text-muted">{t("shots.identity")}</dt>
                <dd data-testid="identity-scores">{qa.identity.filter((i) => i.present).map((i) => `${i.name} ${i.score}/10`).join(" · ") || "—"}</dd>
              </>
            )}
            {(qa || rv) && (
              <>
                <dt className="text-muted">{t("shots.score")}</dt>
                <dd className="tabular-nums">
                  {qa && !qa.skipped && t("prod.qa", { score: qa.score, n: qa.attempts })}
                  {qa && !qa.skipped && rv && " · "}
                  {rv && t("prod.review", { score: rv.score })}
                </dd>
              </>
            )}
          </dl>
          <div>
            <div className="label">{t("shots.desc")}</div>
            <p className="leading-relaxed text-muted">{shot.description}</p>
          </div>
          <ShotIntentDetails intent={shot.intent} subjectLabel={state.cast?.characters.find((c) => c.id === shot.intent?.subject)?.name ?? state.vectorProps?.[shot.intent?.subject ?? ""]?.description} targetLabel={state.cast?.characters.find((c) => c.id === shot.intent?.target)?.name ?? state.vectorProps?.[shot.intent?.target ?? ""]?.description} narration={scene?.narration} />
          {scene && <section className="grid gap-1"><h3 className="label">{t("edit.narration", { scene: scene.id })}</h3><p className="break-words leading-relaxed">{scene.narration}</p></section>}
          {issues.length > 0 && (
            <div>
              <div className="label">{t("shots.issues")}</div>
              <ul className="grid gap-1.5">
                {issues.map((i, n) => (
                  <li key={n} className="rounded-lg bg-bad/10 px-2.5 py-1.5 text-[13px]">
                    <span className="font-mono text-[11px] text-bad">{i.type}</span> <span className="text-muted">— {i.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {rv?.checks && <Checklist checks={rv.checks} />}
        </div>
      </div>
    </div>
  );
}

/**
 * Denetçinin kontrol listesi: her madde için kararı ve karede gördüğü (kanıt). Kalanlar başta; puan bunlardan hesaplanır
 * (12 Kas, kullanıcı: "kontrol edilecekleri gerçekten kontrol ettiğine" emin olmak istiyor).
 */
function Checklist({ checks }: { checks: NonNullable<ShotReviewRecord["checks"]> }) {
  const { t } = useI18n();
  const rank = { fail: 0, pass: 1, na: 2 } as const;
  const rows = Object.entries(checks).sort((a, b) => rank[a[1].verdict] - rank[b[1].verdict]);
  return (
    <div>
      <div className="label">{t("shots.checks")}</div>
      <ul className="grid gap-1">
        {rows.map(([id, c]) => (
          <li key={id} className={`grid grid-cols-[18px_1fr] gap-1.5 rounded-md px-2 py-1 text-[12.5px] ${c.verdict === "fail" ? "bg-bad/10" : ""}`}>
            <span aria-label={t(`check.verdict.${c.verdict}`)} className={c.verdict === "fail" ? "text-bad" : c.verdict === "pass" ? "text-ok" : "text-muted"}>
              {c.verdict === "fail" ? "✗" : c.verdict === "pass" ? "✓" : "–"}
            </span>
            <span>
              <span className="font-medium">{t(`check.${id}` as MessageKey)}</span> <span className="text-muted">— {c.evidence}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line p-6 text-sm text-muted">{children}</div>
  );
}
