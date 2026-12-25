"use client";

import type { MotionFilm, MotionScene } from "@ys/core";
import { useEffect, useRef, useState } from "react";
import { videoStopHref } from "../../../lib/routes";
import type { EpisodeResponse } from "../../../lib/types";
import { OnayKarti } from "../../../ui/kit/approve-card";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { YerindeMetin } from "../../../ui/kit/inline-text";
import { NotAlani } from "../../../ui/kit/note-box";
import { approved as isApproved, asset, type Act } from "../../episodes/[id]/parts";
import { PronunciationPanel } from "../../episodes/[id]/pronunciation-panel";
import { VoiceAuditCard } from "../../episodes/[id]/voice-audit-card";
import { useI18n } from "../../locale-provider";
import { languageName, savedEdits, useLeaveGuard } from "./script-stop";
import { useNarration } from "./use-narration";
import { VoiceField } from "./voice-field";

/** Sahnenin ekrandaki ana metni (dile göre): satırda filmin ne söylediği okunur. */
export function sceneText(s: MotionScene): string {
  switch (s.language) {
    case "kinetic":
      return s.kinetic!.lines.join(" / ");
    case "data": {
      const d = s.data!;
      const values = d.chart === "count" ? `${d.count!.prefix}${d.count!.to}${d.count!.suffix}${d.unit ?? ""}` : d.points.map((p) => `${p.label} ${p.value}${d.unit ?? ""}`).join(", ");
      return `${d.title}: ${values}${d.callout ? ` (${d.callout})` : ""}`;
    }
    case "diagram": {
      const g = s.diagram!;
      const label = new Map(g.nodes.map((n) => [n.id, n.label]));
      const flow = g.edges.length ? g.edges.map((e) => `${label.get(e.from)} → ${label.get(e.to)}`).join(", ") : g.nodes.map((n) => n.label).join(", ");
      return `${g.title ? `${g.title}: ` : ""}${flow}`;
    }
    case "grid":
      return `${s.grid!.title ? `${s.grid!.title}: ` : ""}${s.grid!.cards.map((c) => (c.stat ? `${c.stat} ${c.title}` : c.title)).join(" · ")}`;
    case "field":
      return [s.field!.title, s.field!.subtitle].filter(Boolean).join(" / ") || s.field!.kind;
    case "object":
      return [s.object!.title, s.object!.caption].filter(Boolean).join(" / ") || s.object!.preset;
  }
}

/** Sahnenin hızı, izleyicinin anlayacağı üç sözle. */
const PACE = { eighth: "other-stops.film.fast", beat: "other-stops.film.medium", half: "other-stops.film.slow", bar: "other-stops.film.slow" } as const;
const COLORS = ["ground", "ink", "accent", "alt"] as const;

/** Onaydan önce küçük resim yoktur: filmin kendi renkleriyle yer tutucu kart. */
function Frame({ still, palette, index }: { still?: string; palette: MotionFilm["palette"]; index: number }) {
  return (
    <span className="h-[82px] w-[132px] flex-none overflow-hidden rounded-[10px]">
      {still ? <img src={asset(still)} alt="" className="size-full object-cover" /> : (
        <svg aria-hidden="true" viewBox="0 0 132 82" className="block size-full">
          <rect width="132" height="82" fill={palette.ground} />
          <rect x="14" y={index % 2 ? 22 : 30} width="78" height="10" rx="3" fill={palette.ink} />
          <rect x="14" y={index % 2 ? 40 : 48} width="52" height="10" rx="3" fill={palette.accent} />
          <circle cx="112" cy={index % 2 ? 62 : 20} r="7" fill={palette.alt} />
        </svg>
      )}
    </span>
  );
}

/**
 * Film senaryosu durağı (ekran 08 düzeni, plan §6.15): her satır bir sahne (küçük kare, ekrandaki metin, süre, hız).
 * Yan kolonda onay, notla yeniden yazma, renkler ve dikkat edilecekler; ritim çizelgesi altta açılır.
 */
export function FilmStop({ data, busy, act, focusScene }: { data: EpisodeResponse; busy: boolean; act: Act; focusScene?: string }) {
  const { t, locale } = useI18n();
  const { state } = data;
  const film = state.motionFilm;
  const withNarration = state.input.motion?.narration === true;
  const narration = useNarration(state.id, act);
  const [notice, setNotice] = useState<string>();
  const scenes = film?.scenes ?? [];
  const beatSec = film ? 60 / film.bpm : 0;
  const total = Math.round(scenes.reduce((n, s) => n + s.beats, 0) * beatSec);
  const textOf = (s: MotionScene) => state.script?.scenes.find((x) => x.id === s.id)?.narration ?? s.narration;
  const dirty = withNarration && scenes.some((s) => narration.draftOf(s.id, textOf(s)).trim() !== textOf(s).trim());
  useLeaveGuard(dirty, t("other-stops.leave"));

  const locked = isApproved(state, "script");
  const canReopen = Boolean(state.approvals?.script && !state.approvals.concept && !state.input.autoApprove);
  // Yeniden yazma yarıda: kayıttaki film eski, yenisi gelmeden onaylanmaz ve düzeltilmez.
  const unwritten = Boolean(film) && !state.done.script;
  const editable = !locked && !busy && !unwritten;

  // "Senaryoda göster" ilgili sahneye odaklanır.
  const focused = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!focusScene || focused.current === focusScene) return;
    const row = document.getElementById(`scene-${state.id}-${focusScene}`);
    if (row) { row.focus(); row.scrollIntoView?.({ block: "center" }); focused.current = focusScene; }
  }, [focusScene, film, state.id]);

  const undo = async (editId: string) => {
    setNotice(undefined);
    try {
      await narration.undo(editId);
    } catch (cause) {
      setNotice((cause as Error).message);
    }
  };
  const remake = async (note: string) => {
    if ((savedEdits(state) > 0 || dirty) && !window.confirm(t("other-stops.film.rewriteAsk"))) return false;
    const ok = await act({ type: "remake-film", note });
    if (ok) narration.clear();
    return ok;
  };

  const sub = !film || unwritten ? (busy ? "other-stops.film.writing" : "other-stops.film.none") : locked ? (canReopen ? "other-stops.film.locked" : "other-stops.film.approved") : "other-stops.film.sub";
  const stats = t("other-stops.film.stats", { n: scenes.length, sec: total });
  const findings = state.motionLint ?? [];

  return (
    <>
      <div className="mx-auto box-border flex w-full max-w-[1360px] flex-wrap items-start gap-7 px-6 pt-7 pb-10 max-[1100px]:px-4">
        <div data-part="icerik" className="flex min-w-0 flex-[999_1_600px] flex-col gap-5">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-[20px]/[29px] font-semibold">{film && !locked ? t("other-stops.film.title") : t("other-stops.film.heading")}</h2>
            <p className="text-kit-soft">{t(sub)}</p>
          </div>
          {film && (
            <ol className="flex flex-col gap-2.5">
              {scenes.map((s, i) => {
                const n = i + 1;
                const text = textOf(s);
                const edit = state.narrationEdit?.sceneId === s.id ? state.narrationEdit.id : undefined;
                return (
                  <li key={s.id} id={`scene-${state.id}-${s.id}`} data-scene={s.id} tabIndex={-1} className="kit-focus flex flex-col gap-2 rounded-2xl border border-kit-line bg-kit-card p-3.5 focus-within:border-kit-accent">
                    <div className="flex flex-wrap items-center gap-4">
                      <Frame still={state.stills?.[s.id]?.key} palette={film.palette} index={i} />
                      <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1">
                        <span className="text-kit-small text-kit-soft">{t("other-stops.edit.scene", { n })}</span>
                        <p data-testid="film-scene-text" className="text-[17px]/[26px]">{sceneText(s)}</p>
                        {withNarration && (
                          <YerindeMetin
                            label={t("edit.narration", { scene: n })}
                            value={text}
                            disabled={!editable}
                            onTextChange={(value) => narration.setDraft(s.id, text, value)}
                            onSave={async (value) => { await narration.save(s.id, text, value); }}
                            onUndo={edit && editable ? () => void undo(edit) : undefined}
                          />
                        )}
                      </div>
                      <div className="flex flex-none flex-col items-end gap-1 text-kit-soft">
                        <span>{t("other-stops.seconds", { n: (s.beats * beatSec).toFixed(1) })}</span>
                        <span data-pace={s.pace} className="rounded-full border border-kit-line px-2.5 text-kit-small">{t(PACE[s.pace])}</span>
                        {s.illustrative && <span className="rounded-full border border-kit-accent px-2.5 text-kit-small text-kit-accent">{t("film.illustrative")}</span>}
                      </div>
                    </div>
                    <details>
                      <summary aria-label={t("other-stops.film.more", { n })} className="kit-focus w-fit cursor-pointer rounded text-kit-small text-kit-soft">{t("other-stops.film.moreLabel")}</summary>
                      <p className="mt-1 text-kit-small text-kit-soft">
                        {[t(`film.lang.${s.language}`), t("film.beats", { beats: s.beats, sec: (s.beats * beatSec).toFixed(1) }), t(`film.transition.${s.transition}`), t(`film.camera.${s.camera}`), t(`film.ground.${s.ground}`), ...(s.hit !== "none" ? [`♪ ${s.hit}`] : [])].join(" · ")}
                      </p>
                    </details>
                  </li>
                );
              })}
            </ol>
          )}
          {notice && <p role="alert" className="text-kit-small text-kit-red">{notice}</p>}
        </div>

        <aside data-part="yan-panel" className="flex max-w-[460px] min-w-0 flex-[1_1_360px] flex-col gap-4 max-[1100px]:max-w-none">
          {film && !unwritten && (locked
            ? (
              <Kart part="onay-karti">
                <h2 className="text-[16px]/[23px] font-semibold">{t("other-stops.film.approvedCard")}</h2>
                <p className="text-kit-soft">{stats}</p>
                <Dugme look="primary" size={48} full href={videoStopHref(state.id, "preview")}>{t("other-stops.toPreview")}</Dugme>
                {canReopen && <Dugme size={44} full busy={busy} onClick={() => void act({ type: "revoke-script" })}>{t("other-stops.film.reopen")}</Dugme>}
              </Kart>
            )
            : (
              <OnayKarti
                part="onay-karti"
                title={t("other-stops.film.ready")}
                action={{ label: t("film.approve"), onClick: () => void act({ type: "approve-script", seen: data.gateDigests?.script }), disabled: busy || dirty }}
                note={t(dirty ? "other-stops.unsaved" : "other-stops.film.approveNote")}
              >
                {stats}
              </OnayKarti>
            ))}
          {film && !locked && (
            <NotAlani part="not-alani" label={t("other-stops.film.noteLabel")} placeholder={t("film.remake.placeholder")} submitLabel={t("other-stops.film.rewrite")} disabled={busy} onSubmit={remake} />
          )}
          {film && (
            <Kart part="renkler">
              <h2 className="text-[16px]/[23px] font-semibold">{t("other-stops.film.colors")}</h2>
              <ul className="grid grid-cols-2 gap-2">
                {COLORS.map((c) => (
                  <li key={c} className="flex items-center gap-2 text-kit-small">
                    <span className="size-6 flex-none rounded-md border border-kit-line" style={{ background: film.palette[c] }} />
                    {t(`other-stops.film.color.${c}`)}
                  </li>
                ))}
              </ul>
            </Kart>
          )}
          {findings.length > 0 && (
            <Kart part="bulgular" tone="attention">
              <h2 className="text-[16px]/[23px] font-semibold">{t("other-stops.film.findings")}</h2>
              <ul className="flex flex-col gap-2">
                {findings.map((f, i) => {
                  const scene = scenes.findIndex((s) => s.id === f.sceneId) + 1;
                  return (
                    <li key={i}>
                      {t(`other-stops.film.finding.${f.kind}`)}{" "}
                      <span className="text-kit-small text-kit-soft">{scene ? t("other-stops.film.where", { n: scene, sec: f.atSec }) : t("other-stops.film.at", { sec: f.atSec })}</span>
                    </li>
                  );
                })}
              </ul>
            </Kart>
          )}
          <Kart part="ses-ve-dil">
            {withNarration && <VoiceField data={data} busy={busy} act={act} />}
            <p className="text-kit-small text-kit-soft">{t("other-stops.fixedLang", { lang: languageName(state.input.lang, locale) })}</p>
          </Kart>
        </aside>
      </div>

      {film && (
        <section className="mx-auto flex max-w-[1360px] flex-col gap-4 px-6 pb-10 text-kit max-[1100px]:px-4">
          <details className="rounded-[18px] border border-kit-line bg-kit-card p-5">
            <summary className="kit-focus cursor-pointer rounded font-medium">{t("other-stops.film.tempo")}</summary>
            <p className="mt-3 text-kit-soft">{t("film.meta", { bpm: film.bpm, sec: total, scenes: scenes.length, route: t(`film.route.${film.route}`) })}</p>
            <div data-testid="film-rhythm" className="mt-3 flex h-12 overflow-hidden rounded-lg border border-kit-line">
              {film.sections.map((s, i) => (
                <div key={i} title={t("film.section", { name: t(`film.section.${s.name}`), bars: s.bars, energy: s.energy })} className="flex min-w-0 flex-col justify-center border-r border-kit-line px-2 text-[12px] leading-tight last:border-0" style={{ flexGrow: s.bars, flexBasis: 0, background: `color-mix(in srgb, var(--color-kit-accent) ${s.energy * 4}%, transparent)` }}>
                  <span className="truncate font-semibold">{t(`film.section.${s.name}`)}</span>
                  <span className="truncate text-kit-soft">{s.bars} · {s.energy}/10</span>
                </div>
              ))}
            </div>
          </details>
          {withNarration && (
            <details className="rounded-[18px] border border-kit-line bg-kit-card p-5">
              <summary className="kit-focus cursor-pointer rounded font-medium">{t("other-stops.audit")}</summary>
              <div className="mt-4 grid gap-5">
                <VoiceAuditCard key={`voice-${state.id}`} state={state} busy={busy} act={act} />
                <PronunciationPanel key={`pronunciation-${state.id}`} id={state.id} busy={busy} version={JSON.stringify([state.pronunciationOverrides, state.pronunciationPlan, state.voice, state.script])} />
              </div>
            </details>
          )}
        </section>
      )}
    </>
  );
}
