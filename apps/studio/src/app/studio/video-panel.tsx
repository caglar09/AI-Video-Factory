"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { dialogueQuoteBody, withSeries } from "../../lib/dialogue-draft";
import { useDraft } from "../../lib/drafts";
import { errorKey } from "../../lib/errors";
import { videoHref } from "../../lib/routes";
import { Secenek } from "../../ui/kit/choice-group";
import type { Estimate } from "../../ui/kit/cost-line";
import type { Failure } from "../../ui/kit/failure-line";
import { KaynakSimgesi } from "../../ui/kit/icons";
import type { RefItem } from "../../ui/kit/reference-drop";
import { AracPaneli } from "../../ui/kit/tool-panel";
import { useI18n } from "../locale-provider";
import type { StartedWork } from "./photo-panel";
import { useQuote } from "./use-quote";
import { DiyalogAlanlari } from "./video-dialogue";
import type { StudioCharacter, StudioProject, VideoChoices, VideoPrefill, VideoValues } from "./types";
import { costDetail, lacksImageService, totalCost, useVideoEstimates } from "./video-estimate";
import { Satir } from "./video-fields";
import { FilmAlanlari } from "./video-film";
import { CekimAlanlari } from "./video-footage";
import { KonuAlanlari } from "./video-topic";
import { motionOf, SCENE_REFS_MAX, VIDEO_SOURCES, videoBody, videoDefaults, videoEstimateBody, videoProblem, withPicks } from "./video-values";
import { YoutubeAlanlari } from "./video-youtube";

export interface VideoPanelProps {
  project?: string;
  projects: readonly StudioProject[];
  characters: readonly StudioCharacter[];
  choices: VideoChoices;
  prefill?: VideoPrefill;
  /** Adresle gelen dolgu uygulandı; görünüm adresten bir kerelik sorguları siler. */
  onPrefilled?: () => void;
  /** Video açıldı ve senaryosu başladı: akış kartı hemen gösterir. */
  onStarted: (work: StartedWork) => void;
  onClose?: () => void;
}

const NONE: readonly RefItem[] = [];
const NO_DIALOGUE = { cast: [], series: [], services: [] };

/** Listeden gönderilen dosyaları çıkarır. */
const without = (files: VideoValues["files"], sent: VideoValues["files"]) => files.filter((file) => !sent.some(({ key }) => key === file.key));

/** Video paneli (04): bütün kaynaklar tek panelde ve tek taslakta; eski dört formun istek gövdesi aynen korunur (§5.1, §5.2). */
export function VideoPanel({ project, projects, characters, choices, prefill, onPrefilled, onStarted, onClose }: VideoPanelProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const sources = choices.dialogue ?? NO_DIALOGUE;
  const current = projects.find((candidate) => candidate.id === project);
  const defaults = useMemo(() => videoDefaults(current, characters), [current, characters]);
  const draft = useDraft<VideoValues>("video", project, defaults);
  const values = draft.values;
  // Süren istek bittiğinde o anki liste gerekir (istek sürerken dosya eklenebilir).
  const latest = useRef(values);
  latest.current = values;
  // Taslağın `refs`'i yalnız galeri kimlikleridir; sahne resimleri değişince birlikte yazılır.
  const set = (patch: Partial<VideoValues>) => draft.set(patch, patch.sceneRefs?.map((item) => item.id));

  // Adresle gelen dolgu taslağın üstüne bir kez yazılır; silinmiş karakter seçimden düşer ve söylenir.
  const [missing, setMissing] = useState(false);
  const [incoming, setIncoming] = useState<readonly RefItem[]>(NONE);
  const applied = useRef(false);
  useEffect(() => {
    if (!draft.ready || applied.current) return;
    applied.current = true;
    const filled = { ...values, ...prefill?.values };
    const refs = prefill?.refs ?? [];
    const footage = filled.source === "footage";
    // Karakter ya da sahne resmi konudan videoda kullanılır: başka kaynak açıkken gelirse konuya dönülür.
    const toTopic = prefill?.values?.source === undefined && Boolean(prefill?.picks?.length || refs.length);
    const picked = withPicks(filled, prefill?.picks ?? [], characters);
    const sceneRefs = [...filled.sceneRefs.filter((item) => !refs.some((ref) => ref.id === item.id)), ...refs].slice(-SCENE_REFS_MAX);
    const patch: Partial<VideoValues> = {
      ...prefill?.values,
      ...picked.patch,
      ...(toTopic ? { source: "topic" as const } : {}),
      ...(refs.length && (toTopic || !footage) ? { sceneRefs } : {}),
    };
    // Seri sayfasından gelindiyse o serinin yeni bölümü: yazılan diyalog kalır, kadro seçimleri seriye döner.
    const seriesId = prefill?.seriesId;
    if (seriesId && filled.dialogue.series !== seriesId) patch.dialogue = withSeries(filled.dialogue, seriesId, sources.series.find((one) => one.id === seriesId));
    if (Object.keys(patch).length) set(patch);
    if (refs.length && footage && !toTopic) setIncoming(refs);
    setMissing(picked.missing);
    if (prefill?.values?.topic === "") setFocusTopic(true);
    if (prefill) onPrefilled?.();
  }, [draft.ready]);
  // Konusu boşaltılmış dolguda imleç konu alanında başlar.
  const [focusTopic, setFocusTopic] = useState(false);
  useEffect(() => {
    if (focusTopic) document.querySelector<HTMLElement>('[data-part="konu"] textarea')?.focus();
  }, [focusTopic]);

  const [rights, setRights] = useState(false);
  const [uploads, setUploads] = useState(0);
  const onBusy = (change: 1 | -1) => setUploads((count) => count + change);

  const topic = values.source === "topic";
  const { estimates, failed: estimateFailed } = useVideoEstimates(topic && draft.ready ? JSON.stringify(videoEstimateBody(values, characters)) : undefined);
  const motion = motionOf(values);
  const estimate = estimates?.[values.look === "drawing" ? "vector" : motion];
  const problem = videoProblem(values, { characters, uploading: uploads > 0, rights, dialogue: sources });
  // Diyalogda tek tutar seslerindir: konuşanların sesi ve söyleyeceği metinle sorulur.
  const written = values.source === "dialogue";
  const voices = useQuote<Estimate>(written && draft.ready ? dialogueQuoteBody(values.dialogue, sources) : undefined, "/api/series/voice");

  const [failure, setFailure] = useState<Failure>();
  const sending = useRef(false);
  async function submit() {
    // Panelin kilidi çift tıklamayı durdurur; hata satırındaki "Tekrar dene" de aynı kilitten geçer.
    if (sending.current || problem) return;
    sending.current = true;
    setFailure(undefined);
    try {
      const body = videoBody(values, characters, project, rights, sources);
      const response = await fetch("/api/episodes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const answer = (await response.json().catch(() => ({}))) as { id?: string; workId?: string; projectId?: string; error?: string };
      if (!response.ok || !answer.id) {
        const known = answer.error ? errorKey(answer.error) : undefined;
        setFailure({ sentence: known ? t(known.key, known.vars) : answer.error || t("video-panel.failed"), action: response.status >= 500 ? "retry" : "wait" });
        return;
      }
      onStarted({ id: answer.workId ?? answer.id, projectId: answer.projectId ?? "", kind: "video", input: { topic: body.topic } });
      // Sunucu gönderilen dosyaları bekleme alanından videoya taşır: taslakta kalsalar sonraki video "dosya yok" diye düşer.
      if (values.source === "footage") set({ files: without(latest.current.files, values.files) });
      if (values.source === "motion") set({ filmFiles: without(latest.current.filmFiles, values.filmFiles) });
      // Bölüm açıldı: aynı sözler ikinci kez gönderilmesin; kadro ve ayarlar sonraki bölüme kalır. Onay Senaryo durağında.
      if (values.source === "dialogue") {
        set({ dialogue: { ...latest.current.dialogue, title: "", text: "", names: {}, who: {}, notes: {}, elements: [] } });
        router.push(videoHref(answer.id));
      }
    } catch {
      setFailure({ sentence: t("video-panel.failed"), action: "retry" });
    } finally {
      sending.current = false;
    }
  }

  const fields = { values, set };
  return (
    <AracPaneli
      title={t("video-panel.title")}
      submitLabel={t(`video-panel.submit.${values.source}`)}
      onSubmit={submit}
      disabled={Boolean(problem)}
      blocked={problem && t(problem.key, problem.vars)}
      note={estimateFailed || voices.failed ? t("common.cost.failed") : t(lacksImageService(estimate) ? "video-panel.noImages" : `video-panel.note.${values.source}`)}
      cost={written ? voices.value : estimate && totalCost(estimate, values.look !== "drawing" && motion !== "still" && values.motionBrief.trim() !== "")}
      costDetail={estimate && costDetail(estimate, t, locale)}
      failure={failure}
      onFailureAction={() => submit()}
      draftUnsaved={draft.unsaved}
      staleDraft={draft.stale ? { onReload: draft.reload } : undefined}
      onClose={onClose}
    >
      <Satir title={t("video-panel.source")}>
        <Secenek
          label={t("video-panel.source")}
          columns={2}
          stacked
          value={values.source}
          onChange={(source) => { setFailure(undefined); set({ source }); }}
          part="kaynak"
          options={VIDEO_SOURCES.map((source) => ({ value: source, label: t(`video-panel.source.${source}`), icon: <KaynakSimgesi source={source} /> }))}
        />
      </Satir>
      {missing && <p role="status" className="text-kit-small text-kit-soft">{t("video-panel.who.missing")}</p>}
      {topic && <KonuAlanlari {...fields} project={current} characters={characters} choices={choices} estimates={estimates} />}
      {values.source === "footage" && <CekimAlanlari {...fields} project={project} incoming={incoming} onIncomingTaken={() => setIncoming(NONE)} onBusy={onBusy} />}
      {values.source === "youtube" && <YoutubeAlanlari {...fields} rights={rights} onRights={setRights} />}
      {values.source === "motion" && <FilmAlanlari {...fields} project={project} onBusy={onBusy} />}
      {written && <DiyalogAlanlari value={values.dialogue} onChange={(dialogue) => set({ dialogue })} choices={sources} services={sources.services} />}
    </AracPaneli>
  );
}
