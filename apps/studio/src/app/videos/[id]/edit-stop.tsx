"use client";

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, GripVertical, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { frameFor, freshId, PLAN_LIMIT } from "../../../lib/footage-plan";
import { videoStopHref } from "../../../lib/routes";
import type { EpisodeResponse } from "../../../lib/types";
import { OnayKarti } from "../../../ui/kit/approve-card";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { YerindeMetin } from "../../../ui/kit/inline-text";
import { SecimKutusu } from "../../../ui/kit/select-box";
import { approved as isApproved, asset, type Act } from "../../episodes/[id]/parts";
import { PronunciationPanel } from "../../episodes/[id]/pronunciation-panel";
import { VoiceAuditCard } from "../../episodes/[id]/voice-audit-card";
import { useI18n } from "../../locale-provider";
import { languageName, useLeaveGuard } from "./script-stop";
import { useNarration } from "./use-narration";
import { VoiceField } from "./voice-field";

type State = EpisodeResponse["state"];
type Plan = NonNullable<State["footagePlan"]>;
type Beat = Plan["beats"][number];
type Segment = Beat["segments"][number];
type Source = NonNullable<State["input"]["footage"]>["sources"][number];
type Cut = NonNullable<State["footageCuts"]>[number];
type Check = NonNullable<State["footageCheck"]>[string];
/** Sürüklenen: `beat` yoksa sahne, varsa o sahnenin parçası. */
type Drag = { beat?: number; from: number };

const MOODS = ["neutral", "day", "warm", "cool", "night", "dramatic"] as const;
const FITS = ["cover", "contain"] as const;
const AUDIOS = ["original", "ambient", "mute"] as const;
const STYLES = ["hook", "title", "label", "cta"] as const;
const POSITIONS = ["top", "center", "bottom"] as const;
const FIELD = "kit-focus min-h-10 min-w-0 rounded-xl border border-kit-line bg-kit-field px-3 disabled:opacity-40";

const sec = (ms: number) => (ms / 1000).toFixed(1);
const toMs = (value: string) => Math.max(0, Math.round(Number(value) * 1000));
const reorder = <T,>(list: T[], from: number, to: number) => { list.splice(to, 0, list.splice(from, 1)[0]!); };
/** Sunucu planıyla karşılaştırma: kayıtlı anlatım senaryoda yaşar (ayrı kaydedilir), kurgu değişikliği sayılmaz. */
const signature = (plan: Plan, saved: Set<string>) => JSON.stringify({ ...plan, beats: plan.beats.map((b) => (saved.has(b.id) ? { ...b, narration: "" } : b)) });

function IconButton({ label, move, disabled, onClick, children }: { label: string; move?: -1 | 1; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} data-move={move} disabled={disabled} onClick={onClick} className="kit-focus inline-grid size-10 flex-none cursor-pointer place-items-center rounded-lg border border-kit-line bg-kit-field disabled:cursor-not-allowed disabled:opacity-40">
      {children}
    </button>
  );
}

/** Sürükleme tutamağı; klavye için yanındaki ok düğmeleri aynı işi yapar. */
function Grip({ label, onStart }: { label: string; onStart: () => void }) {
  return (
    <span draggable title={label} onDragStart={(event: DragEvent) => { event.dataTransfer?.setData("text/plain", label); onStart(); }} className="flex-none cursor-grab text-kit-dim active:cursor-grabbing">
      <GripVertical size={18} aria-hidden="true" />
    </span>
  );
}

/**
 * Kurgu durağı (ekran 08 düzeni, plan §6.15). Her satır bir sahne: kare, altında anlatım; satır açılınca parça şeridi
 * (başlangıç ve bitiş tutamaçları, sayı alanları, kadraj, ses, süre). Sıra sürükleyerek ya da ok düğmeleriyle değişir.
 * Kurgu değişikliği taslakta durur ve "Kurguyu kaydet" ile eski düzenleyicinin isteğiyle (`edit-footage`) gider;
 * kaydedilmemiş değişiklik varken onay kapalıdır.
 */
export function EditStop({ data, busy, act, focusScene }: { data: EpisodeResponse; busy: boolean; act: Act; focusScene?: string }) {
  const { t, locale } = useI18n();
  const { state } = data;
  const plan = state.footagePlan;
  const footage = state.input.footage!;
  const narration = useNarration(state.id, act);
  const [stored, setStored] = useState<{ draft: Plan; base: string }>();
  const [open, setOpen] = useState<string>();
  const [drag, setDrag] = useState<Drag>();
  const [moved, setMoved] = useState<{ row: string; by: -1 | 1 }>();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string>();

  const saved = new Set((plan?.beats ?? []).filter((b) => b.narration).map((b) => b.id));
  const base = plan ? signature(plan, saved) : "";
  const draft = stored?.base === base ? stored.draft : plan;
  const beats = draft?.beats ?? [];
  const planDirty = Boolean(draft) && signature(draft!, saved) !== base;
  const textOf = (beat: Beat) => state.script?.scenes.find((s) => s.id === beat.id)?.narration ?? beat.narration;
  const narrationDirty = beats.filter((b) => saved.has(b.id) && narration.draftOf(b.id, textOf(b)).trim() !== textOf(b).trim());
  const dirty = planDirty || narrationDirty.length > 0;
  useLeaveGuard(dirty, t("other-stops.leave"));

  const locked = isApproved(state, "script");
  const editable = !locked && !busy && !saving;
  const canReopen = Boolean(state.approvals?.script && !state.approvals.concept && !state.input.autoApprove);
  const sources = footage.sources;
  const names = new Map(sources.map((s) => [s.id, s]));
  const cuts = state.footageCuts ?? [];
  const timedOf = (beat: Beat) => (planDirty ? [] : cuts.filter((c) => c.beat === beat.id));
  const msOf = (beat: Beat) => {
    const timed = timedOf(beat);
    return timed.length ? timed.reduce((n, c) => n + c.durMs, 0) : beat.segments.reduce((n, s) => n + Math.max(0, s.toMs - s.fromMs), 0);
  };
  const total = beats.reduce((n, b) => n + msOf(b), 0);

  const update = (fn: (p: Plan) => void) => {
    const next = structuredClone(draft!);
    fn(next);
    setStored({ draft: next, base });
  };
  /** Yeni parça: ilk kaynaktan 3 sn (resimde süre), kırpılmış, sessiz; kullanıcı kaynağı ve aralığı seçer. */
  const newSegment = (): Segment => ({ source: sources[0]!.id, fromMs: 0, toMs: Math.min(3000, sources[0]!.kind === "video" ? sources[0]!.durationMs : 3000), focusX: 0.5, fit: "cover", audio: "mute", why: "" });
  // Taşınan satırın aynı yöndeki ok düğmesi odağı korur (uçtaysa öteki yön).
  useEffect(() => {
    if (!moved) return;
    const row = document.querySelector(`[data-row="${moved.row}"]`)!;
    (row.querySelector<HTMLElement>(`[data-move="${moved.by}"]:not(:disabled)`) ?? row.querySelector<HTMLElement>("[data-move]:not(:disabled)"))!.focus();
    setMoved(undefined);
  }, [moved]);
  // "Senaryoda göster" (Bitti, Önizleme) ilgili sahneyi açar ve odaklar.
  const focused = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!focusScene || focused.current === focusScene) return;
    const row = document.getElementById(`scene-${state.id}-${focusScene}`);
    if (row) { setOpen(focusScene); row.focus(); row.scrollIntoView?.({ block: "center" }); focused.current = focusScene; }
  }, [focusScene, plan, state.id]);

  const savePlan = async () => {
    setSaving(true);
    setNotice(undefined);
    try {
      for (const beat of narrationDirty) await narration.save(beat.id, textOf(beat), narration.draftOf(beat.id, textOf(beat)).trim());
      if (await act({ type: "edit-footage", plan: draft })) { setStored(undefined); narration.clear(); }
    } catch (cause) {
      setNotice((cause as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const undo = async (editId: string) => {
    setNotice(undefined);
    try {
      await narration.undo(editId);
    } catch (cause) {
      setNotice((cause as Error).message);
    }
  };

  const sub = !plan ? (busy ? "other-stops.edit.writing" : "other-stops.edit.none") : locked ? (canReopen ? "other-stops.edit.locked" : "other-stops.edit.approved") : "other-stops.edit.sub";
  const stats = t("other-stops.edit.stats", { n: beats.length, sec: Math.round(total / 1000), target: state.input.targetSec });

  return (
    <>
      <main className="mx-auto box-border flex w-full max-w-[1360px] flex-wrap items-start gap-7 px-6 pt-7 pb-10 max-[1100px]:px-4">
        <div data-part="icerik" className="flex min-w-0 flex-[999_1_600px] flex-col gap-5">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-[20px]/[29px] font-semibold">{t(plan && !locked ? "other-stops.edit.title" : "other-stops.edit.heading")}</h2>
            <p className="text-kit-soft">{t(sub)}</p>
          </div>
          {beats.length > 0 && (
            <ol className="flex flex-col gap-2.5">
              {beats.map((beat, i) => {
                const n = i + 1;
                const first = beat.segments[0]!;
                const frame = frameFor(state.footageScan, first.source, first.fromMs, first.toMs);
                const shown = open === beat.id;
                const edit = state.narrationEdit?.sceneId === beat.id ? state.narrationEdit.id : undefined;
                const text = textOf(beat);
                const toggle = () => setOpen(shown ? undefined : beat.id);
                const timed = timedOf(beat);
                return (
                  <li
                    key={beat.id}
                    id={`scene-${state.id}-${beat.id}`}
                    data-beat={beat.id}
                    data-row={beat.id}
                    tabIndex={-1}
                    onDragOver={(event) => { if (drag && drag.beat === undefined) event.preventDefault(); }}
                    onDrop={() => {
                      if (drag && drag.beat === undefined) { update((p) => reorder(p.beats, drag.from, i)); setDrag(undefined); }
                    }}
                    className="kit-focus flex flex-col gap-3 rounded-2xl border border-kit-line bg-kit-card p-3.5 focus-within:border-kit-accent"
                  >
                    <div className="flex cursor-pointer flex-wrap items-center gap-3" onClick={(event) => { if (!(event.target as Element).closest("button,input,select,textarea,label")) toggle(); }}>
                      {editable && <Grip label={t("other-stops.edit.drag", { n })} onStart={() => setDrag({ from: i })} />}
                      <span className="h-[82px] w-[132px] flex-none overflow-hidden rounded-[10px] bg-kit-field">
                        {frame && <img src={asset(frame)} alt="" className="size-full object-cover" style={{ objectPosition: `${first.focusX * 100}% 50%` }} />}
                      </span>
                      <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1">
                        <span className="text-kit-small text-kit-soft">{t("other-stops.edit.scene", { n })}</span>
                        {saved.has(beat.id) ? (
                          <YerindeMetin
                            label={t("edit.narration", { scene: n })}
                            value={text}
                            disabled={!editable}
                            onTextChange={(value) => narration.setDraft(beat.id, text, value)}
                            onSave={(value) => narration.save(beat.id, text, value)}
                            onUndo={edit && editable ? () => void undo(edit) : undefined}
                          />
                        ) : editable && footage.narration ? (
                          <textarea aria-label={t("footage.edit.narration")} rows={2} className={`${FIELD} w-full py-2`} placeholder={t("footage.edit.narrationHint")} value={beat.narration} onChange={(e) => update((p) => void (p.beats[i]!.narration = e.target.value))} />
                        ) : (
                          <p className="text-kit-soft">{beat.narration || t("footage.plan.noNarration")}</p>
                        )}
                      </div>
                      <span className="flex-none text-kit-soft">{t("other-stops.seconds", { n: sec(msOf(beat)) })}</span>
                      {editable && (
                        <span className="flex flex-none gap-1">
                          <IconButton label={t("footage.edit.beatUp")} move={-1} disabled={i === 0} onClick={() => { update((p) => reorder(p.beats, i, i - 1)); setMoved({ row: beat.id, by: -1 }); }}><ArrowUp size={16} /></IconButton>
                          <IconButton label={t("footage.edit.beatDown")} move={1} disabled={i === beats.length - 1} onClick={() => { update((p) => reorder(p.beats, i, i + 1)); setMoved({ row: beat.id, by: 1 }); }}><ArrowDown size={16} /></IconButton>
                        </span>
                      )}
                      <button type="button" aria-expanded={shown} onClick={toggle} className="kit-focus min-h-10 flex-none cursor-pointer rounded-xl border border-kit-line bg-kit-field px-3">
                        {t("other-stops.edit.parts", { n: beat.segments.length })}
                      </button>
                    </div>
                    {shown && (
                      <div data-part="parca-seridi" className="flex flex-col gap-3 border-t border-kit-line pt-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {editable ? (
                            <select aria-label={t("footage.edit.mood")} className={FIELD} value={beat.mood} onChange={(e) => update((p) => void (p.beats[i]!.mood = e.target.value as Beat["mood"]))}>
                              {MOODS.map((m) => <option key={m} value={m}>{t(`footage.mood.${m}`)}</option>)}
                            </select>
                          ) : (
                            <span className="text-kit-soft">{t(`footage.mood.${beat.mood}` as "footage.mood.neutral")}</span>
                          )}
                          {editable && (
                            <span className="ml-auto">
                              <IconButton label={t("footage.edit.beatRemove")} disabled={beats.length === 1} onClick={() => update((p) => { p.beats.splice(i, 1); p.overlays = p.overlays.filter((o) => o.beat !== beat.id); })}><Trash2 size={16} /></IconButton>
                            </span>
                          )}
                        </div>
                        <ul className="grid gap-3 sm:grid-cols-2">
                          {beat.segments.map((seg, j) => (
                            <Part
                              key={j}
                              id={`${beat.id}-${j + 1}`}
                              row={`${beat.id}-${j}`}
                              index={j}
                              count={beat.segments.length}
                              seg={seg}
                              sources={sources}
                              source={names.get(seg.source)}
                              frame={frameFor(state.footageScan, seg.source, seg.fromMs, seg.toMs)}
                              cut={timed[j]}
                              check={timed[j] && state.footageCheck?.[timed[j]!.id]}
                              editable={editable}
                              onChange={(fn) => update((p) => fn(p.beats[i]!.segments[j]!))}
                              onMove={(by) => { update((p) => reorder(p.beats[i]!.segments, j, j + by)); setMoved({ row: `${beat.id}-${j + by}`, by }); }}
                              onRemove={() => update((p) => void p.beats[i]!.segments.splice(j, 1))}
                              onDragStart={() => setDrag({ beat: i, from: j })}
                              accepts={drag?.beat === i}
                              onDrop={() => { update((p) => reorder(p.beats[i]!.segments, drag!.from, j)); setDrag(undefined); }}
                            />
                          ))}
                        </ul>
                        {editable && (
                          <div><Dugme size={40} disabled={beat.segments.length >= PLAN_LIMIT.segments} onClick={() => update((p) => void p.beats[i]!.segments.push(newSegment()))}>{t("footage.edit.addPart")}</Dugme></div>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {editable && draft && (
            <div>
              <Dugme size={40} disabled={beats.length >= PLAN_LIMIT.beats} onClick={() => update((p) => { const id = freshId(p); p.beats.push({ id, narration: "", mood: "neutral", segments: [newSegment()] }); setOpen(id); })}>{t("footage.edit.addBeat")}</Dugme>
            </div>
          )}
          {notice && <p role="alert" className="text-kit-small text-kit-red">{notice}</p>}
          {planDirty && !locked && (
            <div data-part="kaydet-seridi" className="sticky bottom-3 flex flex-wrap items-center gap-2 rounded-2xl border border-kit-accent bg-kit-card p-3.5">
              <span className="min-w-0 flex-1 font-medium">{t("other-stops.edit.unsavedCard")}</span>
              <Dugme look="ghost" size={40} disabled={saving} onClick={() => setStored(undefined)}>{t("footage.edit.reset")}</Dugme>
              <Dugme look="primary" size={40} busy={saving} disabled={busy} onClick={() => void savePlan()}>{t("footage.edit.save")}</Dugme>
            </div>
          )}
        </div>

        <aside data-part="yan-panel" className="flex max-w-[460px] min-w-0 flex-[1_1_360px] flex-col gap-4 max-[1100px]:max-w-none">
          {plan && (locked
            ? (
              <Kart part="onay-karti">
                <h2 className="text-[16px]/[23px] font-semibold">{t("other-stops.edit.approvedCard")}</h2>
                <p className="text-kit-soft">{stats}</p>
                <Dugme look="primary" size={48} full href={videoStopHref(state.id, "preview")}>{t("other-stops.toPreview")}</Dugme>
                {canReopen && <Dugme size={44} full busy={busy} onClick={() => void act({ type: "revoke-script" })}>{t("other-stops.edit.reopen")}</Dugme>}
              </Kart>
            )
            : (
              <OnayKarti
                part="onay-karti"
                title={t("other-stops.edit.ready")}
                action={{ label: t("other-stops.edit.approve"), onClick: () => void act({ type: "approve-script" }), disabled: busy || saving || dirty }}
                note={t(dirty ? "other-stops.unsaved" : "other-stops.edit.approveNote")}
              >
                {stats}
              </OnayKarti>
            ))}
          {draft && (
            <Kart part="ekran-yazilari">
              <h2 className="text-[16px]/[23px] font-semibold">{t("footage.plan.overlays")}</h2>
              {draft.overlays.length > 0 && (
                <ul className="flex flex-col gap-3">
                  {draft.overlays.map((o, k) => {
                    const scene = beats.findIndex((b) => b.id === o.beat) + 1;
                    return editable ? (
                      <li key={k} data-overlay-item={o.style} className="flex flex-col gap-2">
                        <div className="flex gap-2">
                          <input aria-label={t("footage.edit.text")} className={`${FIELD} flex-1`} maxLength={60} value={o.text} onChange={(e) => update((p) => void (p.overlays[k]!.text = e.target.value))} />
                          <IconButton label={t("footage.edit.textRemove")} onClick={() => update((p) => void p.overlays.splice(k, 1))}><Trash2 size={16} /></IconButton>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <select aria-label={t("footage.edit.style")} className={`${FIELD} basis-full`} value={o.style} onChange={(e) => update((p) => void (p.overlays[k]!.style = e.target.value as typeof o.style))}>
                            {STYLES.map((s) => <option key={s} value={s}>{t(`footage.style.${s}`)}</option>)}
                          </select>
                          <select aria-label={t("footage.edit.position")} className={`${FIELD} flex-1`} value={o.position} onChange={(e) => update((p) => void (p.overlays[k]!.position = e.target.value as typeof o.position))}>
                            {POSITIONS.map((s) => <option key={s} value={s}>{t(`footage.position.${s}`)}</option>)}
                          </select>
                          <select aria-label={t("footage.edit.beat")} className={`${FIELD} flex-1`} value={o.beat} onChange={(e) => update((p) => void (p.overlays[k]!.beat = e.target.value))}>
                            {beats.map((b, i) => <option key={b.id} value={b.id}>{t("other-stops.edit.scene", { n: i + 1 })}</option>)}
                          </select>
                        </div>
                      </li>
                    ) : (
                      <li key={k} data-overlay-item={o.style}>
                        {o.text} <span className="text-kit-small text-kit-soft">· {t(`footage.style.${o.style}`)} · {t("other-stops.edit.scene", { n: scene })}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              {editable && (
                <Dugme size={40} disabled={draft.overlays.length >= PLAN_LIMIT.overlays} onClick={() => update((p) => void p.overlays.push({ text: "", style: "label", beat: p.beats[0]!.id, position: "top" }))}>{t("footage.edit.addText")}</Dugme>
              )}
            </Kart>
          )}
          <Kart part="ses-ve-dil">
            {footage.narration ? <VoiceField data={data} busy={busy} act={act} /> : <p className="text-kit-soft">{t("footage.plan.noNarration")}</p>}
            <p className="text-kit-small text-kit-soft">{t("other-stops.fixedLang", { lang: languageName(state.input.lang, locale) })}</p>
          </Kart>
        </aside>
      </main>

      {plan && footage.narration && (
        <section className="mx-auto max-w-[1360px] px-6 pb-10 max-[1100px]:px-4">
          <details className="rounded-[18px] border border-kit-line bg-kit-card p-5 text-kit">
            <summary className="kit-focus cursor-pointer rounded font-medium">{t("other-stops.audit")}</summary>
            <div className="mt-4 grid gap-5">
              <VoiceAuditCard key={`voice-${state.id}`} state={state} busy={busy} act={act} />
              <PronunciationPanel key={`pronunciation-${state.id}`} id={state.id} busy={busy} version={JSON.stringify([state.pronunciationOverrides, state.pronunciationPlan, state.voice, state.script])} />
            </div>
          </details>
        </section>
      )}
    </>
  );
}

/** İki tutamaç: üst üste iki kaydırıcı. Aralık en az `minSegMs` kalır; tam değer yandaki sayı alanlarından yazılır. */
function Trim({ seg, durationMs, onChange }: { seg: Segment; durationMs: number; onChange: (fn: (s: Segment) => void) => void }) {
  const { t } = useI18n();
  const pct = (ms: number) => `${Math.min(100, Math.max(0, (ms / durationMs) * 100))}%`;
  const range = { type: "range", min: 0, max: durationMs / 1000, step: 0.1, className: "kit-trim" } as const;
  return (
    <div data-part="tutamaclar" className="relative h-7">
      <div className="absolute inset-x-0 top-3 h-1 rounded bg-kit-line" />
      <div className="absolute top-3 h-1 rounded bg-kit-accent" style={{ left: pct(seg.fromMs), width: pct(seg.toMs - seg.fromMs) }} />
      <input {...range} aria-label={t("other-stops.edit.start")} value={seg.fromMs / 1000} onChange={(e) => onChange((s) => void (s.fromMs = Math.max(0, Math.min(toMs(e.target.value), s.toMs - PLAN_LIMIT.minSegMs))))} />
      <input {...range} aria-label={t("other-stops.edit.end")} value={seg.toMs / 1000} onChange={(e) => onChange((s) => void (s.toMs = Math.max(toMs(e.target.value), s.fromMs + PLAN_LIMIT.minSegMs)))} />
    </div>
  );
}

/** Tek parça: kare, kaynak, aralık; düzenlenebilirken tutamaçlar, odak, kadraj, ses ve sıra. */
function Part({ id, row, index, count, seg, source, sources, frame, cut, check, editable, onChange, onMove, onRemove, onDragStart, accepts, onDrop }: {
  id: string;
  row: string;
  index: number;
  count: number;
  seg: Segment;
  source?: Source;
  sources: Source[];
  frame?: string;
  cut?: Cut;
  /** Kadraj denetimi: özne kesildiyse düzeltildi mi. */
  check?: Check;
  editable: boolean;
  onChange: (fn: (s: Segment) => void) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  onDragStart: () => void;
  accepts: boolean;
  onDrop: () => void;
}) {
  const { t } = useI18n();
  const image = source?.kind === "image";
  const silent = image || !source?.audio;
  const n = index + 1;
  return (
    <li
      data-segment={id}
      data-row={row}
      onDragOver={(event) => { if (accepts) event.preventDefault(); }}
      onDrop={() => { if (accepts) onDrop(); }}
      className="flex min-w-0 flex-col gap-2 rounded-xl border border-kit-line bg-kit-field p-3"
    >
      <div className="flex items-center gap-2">
        {editable && <Grip label={t("other-stops.edit.dragPart", { n })} onStart={onDragStart} />}
        <span className="min-w-0 flex-1 truncate text-kit-small">{source?.name ?? seg.source}</span>
        {editable && (
          <>
            <IconButton label={t("footage.edit.left")} move={-1} disabled={index === 0} onClick={() => onMove(-1)}><ArrowLeft size={16} /></IconButton>
            <IconButton label={t("footage.edit.right")} move={1} disabled={n === count} onClick={() => onMove(1)}><ArrowRight size={16} /></IconButton>
            <IconButton label={t("footage.edit.remove")} disabled={count === 1} onClick={onRemove}><Trash2 size={16} /></IconButton>
          </>
        )}
      </div>
      {frame ? <img src={asset(frame)} alt={seg.why} className="aspect-video w-full rounded-lg object-cover" style={{ objectPosition: `${seg.focusX * 100}% 50%` }} /> : <div className="aspect-video w-full rounded-lg bg-kit-card" />}
      {editable ? (
        <>
          <SecimKutusu label={t("footage.edit.source")} value={seg.source} onChange={(value) => onChange((s) => {
            s.source = value;
            // Resimde aralık yok; ses yok.
            if (sources.find((x) => x.id === value)!.kind === "image") Object.assign(s, { fromMs: 0, audio: "mute" });
          })}>
            {sources.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </SecimKutusu>
          {image ? (
            <label className="flex items-center gap-2 text-kit-small">{t("footage.edit.seconds")}
              <input aria-label={t("footage.edit.seconds")} type="number" min={0.8} step={0.1} className={`${FIELD} w-24`} value={seg.toMs / 1000} onChange={(e) => onChange((s) => void (s.toMs = toMs(e.target.value)))} />
            </label>
          ) : (
            <>
              {source?.kind === "video" && <Trim seg={seg} durationMs={source.durationMs} onChange={onChange} />}
              <div className="flex flex-wrap items-center gap-2 text-kit-small">
                <input aria-label={t("footage.edit.from")} type="number" min={0} step={0.1} className={`${FIELD} w-24`} value={seg.fromMs / 1000} onChange={(e) => onChange((s) => void (s.fromMs = toMs(e.target.value)))} />
                –
                <input aria-label={t("footage.edit.to")} type="number" min={0} step={0.1} className={`${FIELD} w-24`} value={seg.toMs / 1000} onChange={(e) => onChange((s) => void (s.toMs = toMs(e.target.value)))} />
                <span className="text-kit-soft">{t("other-stops.edit.length", { sec: sec(Math.max(0, seg.toMs - seg.fromMs)) })}</span>
              </div>
            </>
          )}
          <label className="flex items-center gap-2 text-kit-small">{t("footage.edit.focus")}
            <input aria-label={t("footage.edit.focus")} type="range" min={0} max={1} step={0.05} className="min-w-0 flex-1 accent-kit-accent" value={seg.focusX} onChange={(e) => onChange((s) => void (s.focusX = Number(e.target.value)))} />
          </label>
          <div className="flex flex-wrap gap-2">
            <select aria-label={t("footage.edit.fit")} className={`${FIELD} flex-1`} value={seg.fit} onChange={(e) => onChange((s) => void (s.fit = e.target.value as Segment["fit"]))}>
              {FITS.map((f) => <option key={f} value={f}>{t(`footage.fit.${f}`)}</option>)}
            </select>
            <select aria-label={t("footage.edit.audio")} className={`${FIELD} flex-1`} value={seg.audio} disabled={silent} onChange={(e) => onChange((s) => void (s.audio = e.target.value as Segment["audio"]))}>
              {AUDIOS.map((a) => <option key={a} value={a}>{t(`footage.audio.${a}`)}</option>)}
            </select>
          </div>
        </>
      ) : (
        <p className="text-kit-small text-kit-soft">
          {image ? t("footage.plan.still", { sec: sec(cut?.durMs ?? seg.toMs) }) : t("footage.plan.range", { from: sec(cut?.fromMs ?? seg.fromMs), to: sec(cut?.toMs ?? seg.toMs) })}
          {cut && cut.speed < 1 ? ` · ×${cut.speed.toFixed(2)}` : ""}
          {cut && cut.holdMs > 0 ? ` · ${t("footage.plan.hold", { sec: sec(cut.holdMs) })}` : ""}
          {` · ${t(`footage.fit.${seg.fit}`)} · ${t(`footage.audio.${cut?.audio ?? seg.audio}`)}`}
        </p>
      )}
      {check && check.verdict !== "ok" && (
        <span data-check={check.verdict} title={check.evidence} className={`text-kit-small ${check.fixed ? "text-kit-green" : "text-kit-red"}`}>
          {t(check.fixed ? "footage.check.fixed" : check.verdict === "empty" ? "footage.check.empty" : "footage.check.cut")}
        </span>
      )}
      {seg.why && <span className="text-kit-small text-kit-soft italic">{seg.why}</span>}
    </li>
  );
}
