"use client";
import { ResearchPanel } from "./research-panel";
import { NarrationEditor, NarrationUndo } from "./narration-editor";
import { FootagePlanView, PLAN_DIRTY } from "./footage-plan";
import { FilmTreatment } from "./film-treatment";
import { VoiceAuditCard } from "./voice-audit-card";
import { PronunciationPanel } from "./pronunciation-panel";
import { Check, Mic, Undo2, Wand2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { EpisodeResponse } from "../../../lib/types";
import { useI18n } from "../../locale-provider";
import { AFTER_SCRIPT, approved as isApproved, costOf, type Act, modeOf } from "./parts";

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

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line p-6 text-sm text-muted">{children}</div>
  );
}
