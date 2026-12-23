"use client";
import { ResearchPanel } from "./research-panel";
import { NarrationEditor, NarrationUndo } from "./narration-editor";
import { FootagePlanView, PLAN_DIRTY } from "./footage-plan";
import { FilmTreatment } from "./film-treatment";
import { VoiceAuditCard } from "./voice-audit-card";
import { PronunciationPanel } from "./pronunciation-panel";
import type { EpisodeState } from "@ys/pipeline/light";
import { QUALITY_GATE } from "@ys/core/rules";
import { stylePackOf } from "@ys/core/styles";
import { Check, Clapperboard, Mic, RefreshCw, Undo2, Wand2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MessageKey } from "../../../lib/i18n";
import type { EpisodeResponse, QuotaView } from "../../../lib/types";
import { VOICES } from "../../../lib/voices";
import { useI18n } from "../../locale-provider";
import { AFTER_CONCEPT, AFTER_SCRIPT, approved as isApproved, asset, costOf, type Act, modeOf } from "./parts";
import { spentText, unpricedRows } from "../../../lib/limit.ts";

const MODES = ["animated", "mixed", "still", "vector"] as const;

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

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line p-6 text-sm text-muted">{children}</div>
  );
}
