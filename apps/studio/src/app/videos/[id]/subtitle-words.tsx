"use client";

import type { PronunciationImpact, ListenCost } from "@ys/pipeline/light";
import type { Timeline } from "@ys/core";
import { captionPages } from "@ys/video/cut";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FocusEvent } from "react";
import { videoHref } from "../../../lib/routes";
import type { EpisodeResponse } from "../../../lib/types";
import { Dugme } from "../../../ui/kit/button";
import { Pencere } from "../../../ui/kit/dialog";
import { useI18n } from "../../locale-provider";
import type { Act } from "../../episodes/[id]/parts";
import { OkunusPenceresi, post, priceText, termOf, useReadings } from "./reads-as";

type Impact = PronunciationImpact & { voiceCost?: ListenCost };

/** "Videoyu kopyala": aynı senaryo ve kadroyla yeni bölüm; ses ve sonrası yeniden üretilir. Yeni bölümün kimliğini döndürür. */
export async function copyVideo(id: string, voice: { providerId?: string; voiceId?: string; speaker?: string }, projectId?: string): Promise<string> {
  const response = await fetch(`/api/episodes/${id}/action`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "copy-voice", ...voice, ...(projectId ? { projectId } : {}) }) });
  const body = (await response.json().catch(() => ({}))) as { ids?: string[]; error?: string };
  if (!response.ok || !body.ids?.[0]) throw new Error(body.error ?? `HTTP ${response.status}`);
  return body.ids[0];
}

/** Oynatıcı kelimeleri vermiyorsa (Bitti'de MP4) sunucudan yalnız kelime zamanları istenir. Okunamazsa satır çizilmez. */
function useWords(id: string, version: string | undefined, given: Timeline["captions"] | undefined) {
  const [fetched, setFetched] = useState<Timeline["captions"]>();
  const wanted = given === undefined;
  useEffect(() => {
    if (!wanted) return;
    let active = true;
    void fetch(`/api/episodes/${id}/timeline?words`, { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ words?: Timeline["captions"] }>) : undefined))
      .then((data) => { if (active) setFetched(data?.words); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [id, version, wanted]);
  return given ?? fetched;
}

interface Props {
  data: EpisodeResponse;
  /** Oynatıcının kelimeleri; verilmezse sunucudan okunur. */
  words?: Timeline["captions"];
  /** Oynatıcının bulunduğu an. */
  ms: number;
  pause: () => void;
  busy: boolean;
  act: Act;
  /** Video çıkmışsa kopya seçeneği de sunulur. */
  finished: boolean;
  projectId?: string;
}

/**
 * Önizleme ve Bitti'de altyazıdan okunuş düzeltme (plan §6.1). Altyazı tuvalde ya da videonun içinde çizildiği için o anki
 * altyazı satırı oynatıcının altında basılabilir kelimeler olarak yinelenir. Kelimeye basınca oynatma durur ve Senaryo
 * durağındaki pencere açılır. "Sesi yenile" neyin yeniden üretileceğini sorar; bitmiş videoda kopya da sunulur.
 * Satır odaktayken ya da pencere açıkken değişmez: basılacak kelime altından kaymaz.
 */
export function AltyaziKelimeleri({ data, words: given, ms, pause, busy, act, finished, projectId }: Props) {
  const { t, locale, fmt } = useI18n();
  const router = useRouter();
  const { state } = data;
  const { id, input } = state;
  const words = useWords(id, state.done.timeline, given);
  const { view, reload } = useReadings(id, data.sourceRevision ?? data.revision ?? "", busy);
  const pages = useMemo(() => captionPages(words ?? []), [words]);
  const [held, setHeld] = useState<number>();
  const [open, setOpen] = useState<{ word: string; key: number }>();
  const [saved, setSaved] = useState(false);
  const [ask, setAsk] = useState<Impact>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const anchor = useRef<HTMLButtonElement>(null);

  const close = useCallback((by: "escape" | "outside") => {
    setOpen(undefined);
    if (by === "escape") anchor.current?.focus();
    else setHeld(undefined);
  }, []);

  if (!view || !pages.length) return null;
  // Sessizlikte son satır kalır: duyulan kelime, durdurana kadar kaybolmaz.
  const index = Math.min(held ?? Math.max(0, pages.findLastIndex((p) => p.startMs <= ms)), pages.length - 1);
  // Footage ve film yeniden okununca resim üretmez; kopya yalnız konudan yazılan videoda çıkarılır.
  const own = Boolean(input.footage || input.motion || input.youtube);
  // Diyalogda ses konuşan başınadır: kopya tek sesle istenemez, okunuş yerinde yenilenir.
  const canCopy = !own && !input.dialogue && Boolean(state.done.concept);
  const outdated = view.outdated.length;

  const run = async (work: () => Promise<void>) => {
    setWorking(true);
    setError("");
    try {
      await work();
    } catch (cause) {
      setError((cause as Error).message);
      // Sürüm çakışmasında güncel görünüm okunur.
      reload();
    } finally {
      setWorking(false);
    }
  };
  const review = () => run(async () => {
    const impact = await post<Impact>(id, { type: "preview" }, t("video-stops.reads.failed"));
    if (impact.affected.length) setAsk(impact);
    else reload();
  });
  const redo = (impact: Impact) => {
    setAsk(undefined);
    void run(async () => {
      await post(id, { type: "apply", fingerprint: impact.fingerprint, revision: impact.revision, rulesFingerprint: impact.rulesFingerprint }, t("video-stops.reads.failed"));
      await act({ type: "resume" });
      reload();
    });
  };
  // Başarıda düğme meşgul kalır: yeni sayfa açılana kadar ikinci basış ikinci bir kopya (ve ücretli bir iş) açardı.
  const copy = async () => {
    setWorking(true);
    setError("");
    try {
      router.push(videoHref(await copyVideo(id, input.voiceChoice ?? { voiceId: input.voiceId ?? "" }, projectId)));
    } catch (cause) {
      setError((cause as Error).message);
      setWorking(false);
    }
  };
  const leave = (event: FocusEvent<HTMLDivElement>) => {
    if (!open && !event.currentTarget.contains(event.relatedTarget)) setHeld(undefined);
  };

  return (
    <div data-part="altyazi-kelimeleri" role="group" aria-label={t("video-stops.words.label")} className="flex flex-col gap-2" onFocus={() => setHeld(index)} onBlur={leave}>
      <div className="flex min-h-9 flex-wrap items-center gap-1.5">
        {pages[index]!.tokens.map((token) => {
          const word = token.text.trim();
          const now = ms >= token.fromMs && ms < token.toMs;
          return (
            <button key={token.fromMs} type="button" aria-haspopup="dialog" aria-label={t("video-stops.words.fix", { word })}
              className={`kit-focus min-h-9 cursor-pointer rounded-lg border bg-kit-field px-2.5 break-words hover:border-kit-dashed ${now ? "border-kit-accent" : "border-kit-line"}`}
              onClick={(event) => {
                anchor.current = event.currentTarget;
                pause();
                setHeld(index);
                setSaved(false);
                setOpen({ word: termOf(word), key: token.fromMs });
                reload();
              }}>
              {word}
            </button>
          );
        })}
      </div>
      <p className="text-kit-small text-kit-soft">{t(finished ? "video-stops.words.finished" : "video-stops.words.hint")}</p>
      <p role="status" className="text-kit-small">{saved && t("video-stops.words.saved")}</p>
      {outdated > 0 && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-kit-small text-kit-soft">{t("video-stops.words.outdated", { n: outdated })}{finished && canCopy && ` ${t("video-stops.words.copyNote")}`}</p>
          <Dugme size={40} busy={working} disabled={busy} onClick={() => void review()}>{t("video-stops.reads.redo")}</Dugme>
          {finished && canCopy && <Dugme size={40} busy={working} disabled={busy} onClick={() => void copy()}>{t("video-stops.words.copy")}</Dugme>}
        </div>
      )}
      {error && <p role="alert" className="text-kit-small break-words text-kit-red">{error}</p>}
      {open && (
        <OkunusPenceresi key={open.key} anchor={anchor} id={id} word={open.word} view={view} busy={busy} reload={reload} onClose={close}
          onDone={() => { setOpen(undefined); setSaved(true); reload(); anchor.current?.focus(); }} />
      )}
      {ask && (
        <Pencere open title={t("video-stops.words.redoTitle")} onClose={() => setAsk(undefined)}>
          <p className="text-kit-soft">{t(own ? "video-stops.words.redoVoiceOnly" : "video-stops.words.redoAll", { n: ask.affected.length })} {t(input.autoApprove ? "video-stops.words.noApproval" : "video-stops.words.approveAgain")}</p>
          <p className="text-kit-soft">{ask.voiceCost ? t("video-stops.words.voiceCost", { cost: priceText(ask.voiceCost, t, locale, fmt) }) : t("video-stops.words.voiceUnknown")}</p>
          {!own && <p className="text-kit-soft">{t("video-stops.words.restCost")}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Dugme onClick={() => setAsk(undefined)}>{t("common.cancel")}</Dugme>
            <Dugme look="primary" disabled={busy} onClick={() => redo(ask)}>{t("video-stops.reads.redo")}</Dugme>
          </div>
        </Pencere>
      )}
    </div>
  );
}
