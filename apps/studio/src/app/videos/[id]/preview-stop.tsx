"use client";

import type { Fix, FixesView, MotionView, QualityIssue } from "@ys/pipeline/light";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { approved } from "../../../lib/gates";
import { spentText, unpricedRows } from "../../../lib/limit";
import { fontChoiceOf, videoFonts } from "../../../lib/font-choice";
import { issueShot } from "../../../lib/review";
import type { EpisodeResponse } from "../../../lib/types";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { Pencere } from "../../../ui/kit/dialog";
import { YaziTipiSatiri } from "../../../ui/kit/font-picker";
import { UyariSimgesi } from "../../../ui/kit/icons";
import { useI18n } from "../../locale-provider";
import { frameFor } from "../../../lib/footage-plan";
import { asset, modeOf, type Act } from "../../episodes/[id]/parts";
import { FixList, reasonText } from "./fix-list";
import { PictureWindow, type PictureChoice } from "./picture-window";
import { AltyaziKelimeleri } from "./subtitle-words";
import { OldRenderPlayer, VersionPanel } from "./version-panel";

/** Oynatıcı yalnız tarayıcıda yüklenir (three, pixi ve paper `window` ister). */
const TimelinePlayer = dynamic(() => import("../../episodes/[id]/timeline-player"), { ssr: false });

type State = EpisodeResponse["state"];
type FixesResponse = FixesView & { motion?: MotionView };
type Seek = { shot?: string; seconds?: number; seq: number };

/** Çekimin yerine geçen hazır görsel: arşiv ya da kullanıcının galeri resmi. */
const insertOf = (state: State, id: string) => state.archives?.[id] ?? state.shotImages?.[id];

/** Çekimin küçük resmi: hazır görsel, çizilen kare, vektörde inceleme karesi, footage'da parçanın en yakın karesi. */
function thumbOf(state: State, id: string): string | undefined {
  const own = insertOf(state, id) ?? state.keyframes?.[id] ?? state.stills?.[id];
  if (own) return own.key;
  const cut = state.footageCuts?.find((c) => c.id === id);
  return cut && frameFor(state.footageScan, cut.source, cut.fromMs, cut.toMs);
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/**
 * Önizleme durağı (ekran 10, plan §4.10, §6.4, §6.5, §7.18): videoyu çıkarmadan izle, zayıf çekimleri tek listede gör,
 * notla düzelt, başka görsel koy, hangi çekimin hareketli olacağını değiştir. Kalite barajını değiştirmez.
 */
export function PreviewStop({ data, busy, act, issue, onScene, doneHref, projectId }: {
  data: EpisodeResponse; busy: boolean; act: Act; issue?: QualityIssue; onScene: (sceneId: string) => void; doneHref: string; projectId?: string;
}) {
  const { t, fmt } = useI18n();
  const { state } = data;
  const id = state.id;
  const shots = state.shots ?? [];
  // Footage ve grafik film çekimleri yeniden çizilmez: kullanıcının görüntüsü ve koddan çizilen sahneler.
  const plansShots = !state.input.footage && !state.input.motion && !state.input.youtube;
  const vector = modeOf(state.input) === "vector";
  const costWait = state.waitingFor === "cost" && Boolean(state.costRequest?.clips);

  const [view, setView] = useState<FixesResponse>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState<string>();
  const [openId, setOpenId] = useState<string>();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [seek, setSeek] = useState<Seek>({ seq: 0 });
  const [duration, setDuration] = useState<number>();
  const [picture, setPicture] = useState(false);
  const [voiceAsk, setVoiceAsk] = useState<string>();
  const [oldRender, setOldRender] = useState<string>();
  const [savedVersion, setSavedVersion] = useState<number>();
  const [listening, setListening] = useState(false);
  const typing = useRef(false);
  const touched = useRef(false);
  const audited = useRef(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  // Liste durum değiştikçe yenilenir; kalite raporları yoklama cevabına girmediği için ayrı uçtan gelir.
  const version = data.sourceRevision ?? data.revision;
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(`/api/episodes/${id}/fixes`, { cache: "no-store", signal: controller.signal });
        if (!res.ok) throw new Error("fixes");
        const body = (await res.json()) as FixesResponse;
        if (controller.signal.aborted) return;
        setView(body);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [id, version, attempt]);
  useEffect(() => () => audio.current?.pause(), []);

  const fixes = view?.fixes ?? [];
  const weak = fixes.flatMap((f) => (f.severity === "major" && f.shotId ? [f.shotId] : []));
  const fallback = weak[0] ?? shots[0]?.id;
  const current = shots.find((s) => s.id === (selected ?? fallback));
  const numberOf = (shotId: string) => shots.findIndex((s) => s.id === shotId) + 1;

  const jump = (target: Omit<Seek, "seq">) => setSeek((s) => ({ ...target, seq: s.seq + 1 }));
  const pick = (shotId: string) => {
    touched.current = true;
    setSelected(shotId);
    jump({ shot: shotId });
  };
  // İlk açılışta ilk zayıf çekim: oynatıcı oraya gider, kendiliğinden oynamaz.
  useEffect(() => {
    if (!view || touched.current || !weak[0]) return;
    touched.current = true;
    setSelected(weak[0]);
    jump({ shot: weak[0] });
  }, [view, weak]);
  // Bitti'de seçilen bulgu: ana videodaki saniyeye ya da çekime gidilir.
  useEffect(() => {
    if (!issue) return;
    touched.current = true;
    const shot = issueShot(issue, data);
    if (shot) {
      setSelected(shot.id);
      setOpenId(shot.id);
    }
    if (issue.target === "main" && issue.seconds !== undefined) jump({ seconds: issue.seconds });
    else if (shot) jump({ shot: shot.id });
    // Yalnız yeni bulguda: yoklama `data`'yı yenilese de yeniden atlamaz.
  }, [issue]);

  // Ses denetimi yerel ve ücretsizdir; durak açılınca bir kez kendiliğinden yapılır (§6.5).
  const stale = view?.voiceAudit === "missing" || view?.voiceAudit === "stale";
  useEffect(() => {
    if (!stale || busy || !state.done.timeline || audited.current) return;
    audited.current = true;
    void act({ type: "audit-voice" });
  }, [stale, busy, state.done.timeline, act]);

  // Oynarken şerit oynatıcıyı izler; not yazılırken seçim yerinde kalır (not başka çekime gitmesin).
  const follow = (shotId: string) => {
    if (typing.current || (current && notes[current.id]?.trim())) return;
    setSelected(shotId);
  };

  const reviewOf = (shotId: string) => state.review?.shots[shotId] ?? state.draftReview?.shots[shotId];
  const detailsOf = (shotId: string) => fixes.find((f) => f.shotId === shotId)?.reasons.map((r) => r.detail).filter(Boolean).join("; ") ?? "";
  // Çizgide yeniden kurma nota ya da bulguya dayanır; ikisi de yoksa yeniden çizecek bir kare de yoktur.
  const fixable = (shotId: string) => !vector || Boolean(reviewOf(shotId)?.issues.length || detailsOf(shotId));
  const canRedraw = (shotId: string) => fixable(shotId) || Boolean(notes[shotId]?.trim());

  /** Tek çekim: not, yoksa bulgular (vektörde sahne yeniden kurulur; öteki görünümlerde kare yeniden çizilir). */
  const redraw = async (shotId: string) => {
    const note = notes[shotId]?.trim() ?? "";
    const details = detailsOf(shotId);
    let action: Record<string, unknown>;
    if (vector) {
      const found = Boolean(reviewOf(shotId)?.issues.length);
      action = { type: "replan", shotIds: [shotId], note: note || (found ? "" : details.slice(0, 1500)) };
    } else {
      const text = note || details.slice(0, 300);
      action = { type: "redraw", shotIds: [shotId], ...(text ? { note: text } : {}) };
    }
    if (await act(action)) setNotes((all) => ({ ...all, [shotId]: "" }));
  };
  const redrawable = plansShots ? weak.filter((shotId) => !insertOf(state, shotId) && fixable(shotId)) : [];
  const fixAll = async () => {
    if (!vector) return void (await act({ type: "redraw", shotIds: redrawable }));
    const note = redrawable.filter((shotId) => !reviewOf(shotId)?.issues.length).map(detailsOf).filter(Boolean).join("; ").slice(0, 1500);
    await act({ type: "replan", shotIds: redrawable, note });
  };

  const sceneNumber = (sceneId: string) => (state.script?.scenes.findIndex((s) => s.id === sceneId) ?? -1) + 1;
  const nameOf = (fix: Fix) => fix.shotId ? t("preview.row.shot", { n: numberOf(fix.shotId) }) : fix.sceneId ? t("preview.row.scene", { n: sceneNumber(fix.sceneId) }) : t("preview.row.video");
  const toggle = (fix: Fix) => {
    if (openId === fix.id) return setOpenId(undefined);
    setOpenId(fix.id);
    const shotId = fix.shotId ?? shots.find((s) => s.sceneId === fix.sceneId)?.id;
    if (shotId) pick(shotId);
    else jump({ seconds: fix.atMs / 1000 });
  };
  const listen = (key: string) => {
    audio.current?.pause();
    audio.current = new Audio(asset(key));
    void audio.current.play();
  };

  const body = (fix: Fix) => {
    const shot = fix.shotId ? shots.find((s) => s.id === fix.shotId) : undefined;
    const voice = fix.sceneId ? state.voice?.[fix.sceneId] : undefined;
    return (
      <>
        <p className="text-kit-small font-medium">{t("preview.why")}</p>
        {(fix.score !== undefined || fix.identity !== undefined) && (
          <p className="text-kit-small text-kit-soft tabular-nums">
            {[fix.score === undefined ? "" : t("preview.score", { n: fix.score }), fix.identity === undefined ? "" : t("preview.identity", { n: fix.identity })].filter(Boolean).join(" · ")}
          </p>
        )}
        <ul className="flex list-disc flex-col gap-1 pl-4 text-kit-small text-kit-soft">
          {fix.reasons.map((r) => <li key={r.code}>{reasonText(t, r.code, r.detail)}</li>)}
        </ul>
        {shot && <p className="text-kit-small break-words text-kit-soft">{t("preview.shows", { text: shot.intent?.payoff ?? shot.description })}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {fix.action === "redraw" && plansShots && !insertOf(state, fix.shotId!) && (
            <Dugme size={40} disabled={busy || !canRedraw(fix.shotId!)} onClick={() => void redraw(fix.shotId!)}>{t("preview.redraw")}</Dugme>
          )}
          {fix.action === "voice" && voice && <Dugme size={40} onClick={() => listen(voice.key)}>{t("preview.listen")}</Dugme>}
          {fix.action === "voice" && plansShots && !state.done.render && (
            <Dugme size={40} disabled={busy} onClick={() => setVoiceAsk(fix.sceneId)}>{t("preview.revoice")}</Dugme>
          )}
          {fix.action === "script" && <Dugme size={40} onClick={() => onScene(fix.sceneId!)}>{t("preview.showScript")}</Dugme>}
          <Dugme look="ghost" size={40} disabled={busy} onClick={() => void act({ type: "accept-weak", id: fix.id })}>{t("preview.leave")}</Dugme>
        </div>
      </>
    );
  };

  const major = fixes.filter((f) => f.severity === "major");
  const count = major.length || fixes.length;
  const title = !view ? t("preview.list.loading")
    : !count ? t("preview.list.none")
    : major.length && major.every((f) => f.shotId) ? t(count === 1 ? "preview.weak.one" : "preview.weak.title", { n: count })
    : t(count === 1 ? "preview.list.titleOne" : "preview.list.title", { n: count });

  const row = data.estimates[modeOf(state.input)].rows.find((r) => r.stage === (vector ? "shots" : "keyframes"));
  const unit = row?.quantity ? row.costUsd / row.quantity : 0;
  const unpriced = unpricedRows(row ? [row] : []);
  const pending = Object.keys(state.replans ?? {});
  const inserted = current ? insertOf(state, current.id) : undefined;

  /** Görsel değişince zaman çizelgesi düşer: önizleme geri gelsin diye yerel aşamalar hemen sürdürülür. */
  const changePicture = async (action: Record<string, unknown>) => {
    if (!(await act(action))) return;
    setPicture(false);
    await act({ type: "resume" });
  };
  const usePicture = (choice: PictureChoice) => changePicture({ ...choice, shotId: current!.id });

  const strip = shots.length > 0 && (
    <div data-part="cekim-seridi" role="group" aria-label={t("preview.strip")} className="flex flex-wrap gap-2">
      {shots.map((shot, i) => {
        const weakShot = weak.includes(shot.id);
        const thumb = thumbOf(state, shot.id);
        const active = shot.id === current?.id;
        const motion = view?.motion?.shots[shot.id];
        const n = i + 1;
        const motionLabel = !motion ? "" : motion.moving ? t("preview.makeStill", { n })
          : motion.usd === undefined ? t("preview.makeMoving", { n }) : t("preview.makeMovingCost", { n, usd: fmt.usd(motion.usd) });
        return (
          <div key={shot.id} className={`flex min-w-0 flex-col gap-1 ${costWait ? "flex-[1_1_180px]" : "flex-[1_1_90px]"}`}>
            <button type="button" aria-current={active ? "true" : undefined} aria-label={t(weakShot ? "preview.shotWeak" : "preview.shot", { n })} onClick={() => pick(shot.id)}
              className={`kit-focus cursor-pointer overflow-hidden rounded-xl border-2 bg-kit-card ${active ? "border-kit-accent" : weakShot ? "border-kit-red" : "border-transparent"}`}>
              {thumb
                ? <img src={asset(thumb)} alt="" loading="lazy" className={`block w-full ${costWait ? "h-28" : "h-16"} ${insertOf(state, shot.id) ? "object-contain" : "object-cover"}`} />
                : <span className={`block w-full bg-kit-field ${costWait ? "h-28" : "h-16"}`} />}
              <span className="flex items-center justify-center gap-1.5 py-1 text-kit-small tabular-nums">
                {n}{weakShot && <span className="text-kit-red"><UyariSimgesi size={13} /></span>}
              </span>
            </button>
            {motion && (
              <button type="button" aria-label={motionLabel} aria-pressed={motion.moving} title={motion.blocked && !motion.moving ? t(`preview.blocked.${motion.blocked}`) : motionLabel}
                disabled={busy || (!motion.moving && Boolean(motion.blocked))} onClick={() => void act({ type: "set-shot-motion", shotIds: [shot.id], moving: !motion.moving })}
                className={`kit-focus min-h-9 cursor-pointer rounded-lg border px-1 text-[12px]/[16px] disabled:cursor-not-allowed disabled:opacity-40 ${motion.moving ? "border-kit-accent text-kit-text" : "border-kit-line text-kit-soft"}`}>
                {t(motion.moving ? "preview.moving" : "preview.still")}
                {!motion.moving && motion.usd !== undefined && <span className="block tabular-nums">+{fmt.usd(motion.usd)}</span>}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );

  const note = plansShots && current && (
    <div className="flex flex-col gap-2 border-t border-kit-line pt-3">
      {inserted ? (
        <>
          <p className="font-medium">{t(state.archives?.[current.id] ? "preview.archiveLabel" : "preview.galleryLabel")}</p>
          <p className="text-kit-small text-kit-soft">{t("preview.noRedraw")}</p>
          <Dugme full disabled={busy} onClick={() => void changePicture({ type: state.archives?.[current.id] ? "remove-archive" : "remove-image", shotId: current.id })}>{t("preview.restore")}</Dugme>
        </>
      ) : (
        <>
          <label className="flex flex-col gap-1.5">
            <span className="font-medium">{t("preview.note", { n: numberOf(current.id) })}</span>
            <textarea rows={2} maxLength={vector ? 1500 : 300} placeholder={t("preview.noteHint")} value={notes[current.id] ?? ""}
              onFocus={() => { typing.current = true; }} onBlur={() => { typing.current = false; }}
              onChange={(e) => { const text = e.target.value; setNotes((all) => ({ ...all, [current.id]: text })); }}
              className="kit-focus rounded-xl border border-kit-line bg-kit-field px-3 py-2" />
          </label>
          <Dugme size={48} full disabled={busy || !canRedraw(current.id)} onClick={() => void redraw(current.id)}>{t("preview.redraw")}</Dugme>
          {(unit > 0 || unpriced > 0) && <p className="text-[12px]/[17px] text-kit-soft">{t("preview.costHint", { usd: spentText(t, fmt.usd, unit, unpriced) })}</p>}
          {vector && <p className="text-[12px]/[17px] text-kit-soft">{t("preview.neighbours")}</p>}
        </>
      )}
      <button type="button" disabled={busy} onClick={() => setPicture(true)} className="kit-focus min-h-9 cursor-pointer self-start text-kit-small text-kit-accent underline disabled:opacity-40">{t("preview.picture")}</button>
    </div>
  );

  const approval = (
    <Kart>
      {state.done.render && approved(state, "preview") ? (
        <>
          <p>{t("preview.done")}</p>
          <Dugme look="primary" size={48} full href={doneHref}>{t("preview.toDone")}</Dugme>
        </>
      ) : approved(state, "preview") ? (
        <p>{t("preview.approved")}</p>
      ) : (
        <>
          <Dugme look="primary" size={48} full disabled={busy || !state.done.timeline} onClick={() => void act({ type: "approve-preview", seen: data.gateDigests?.preview })}>{t("preview.approve")}</Dugme>
          {redrawable.length > 0 && (
            <Dugme full disabled={busy} onClick={() => void fixAll()}>
              {redrawable.length === 1 ? t("preview.fixOne") : t("preview.fixAll", { n: redrawable.length })}
            </Dugme>
          )}
          {view && duration !== undefined && (
            <p className="text-kit-small text-kit-soft">
              {weak.length ? t(weak.length === 1 ? "preview.summaryOne" : "preview.summary", { time: clock(duration), weak: weak.length }) : t("preview.summaryClean", { time: clock(duration) })}
            </p>
          )}
          <p className="text-[12px]/[17px] text-kit-soft">{t("preview.free")}</p>
        </>
      )}
    </Kart>
  );

  return (
    <div className="mx-auto box-border flex w-full max-w-[1360px] flex-wrap items-start gap-7 px-6 pt-7 pb-10 max-[1100px]:px-4">
      <div data-part="icerik" className="flex min-w-0 flex-[999_1_600px] flex-col gap-5">
        {oldRender ? <OldRenderPlayer key={oldRender} episodeId={id} renderId={oldRender} onClose={() => setOldRender(undefined)} /> : savedVersion !== undefined ? <div className="flex flex-col gap-2"><div className="flex flex-wrap items-center justify-between gap-2"><p>{t(listening ? "video-stops.history.listening" : "video-stops.history.viewingVersion", { n: savedVersion })}</p><Dugme size={40} onClick={() => setSavedVersion(undefined)}>{t("video-stops.history.current")}</Dugme></div><TimelinePlayer id={id} savedVersion={savedVersion} {...(listening ? { seconds: 0, play: true } : {})} /></div> : costWait ? (
          <Kart><p>{t("preview.costWait")}</p></Kart>
        ) : state.done.timeline ? (
          <div data-part="oynatici">
            <TimelinePlayer id={id} shot={seek.shot} seconds={seek.seconds} seek={seek.seq} version={state.fonts ? `${state.done.timeline} ${JSON.stringify(videoFonts(state.fonts).value)}` : state.done.timeline} onDuration={setDuration} onShot={follow}>
              {({ words, ms, pause }) => <AltyaziKelimeleri data={data} words={words} ms={ms} pause={pause} busy={busy} act={act} finished={Boolean(state.done.render)} projectId={projectId} />}
            </TimelinePlayer>
          </div>
        ) : state.keptDraft ? (
          // Son çalışan taslak yalnız izlenir: altyazı kelimeleri yeni metne ait olmadığı için düzenlenmez.
          <div data-part="oynatici">
            <TimelinePlayer id={id} kept version={state.keptDraft.at} onDuration={setDuration} />
          </div>
        ) : (
          <Kart><p>{t("preview.notReady")}</p></Kart>
        )}
        {view?.motion?.reason && <p className="text-kit-small text-kit-soft">{t("preview.reason", { reason: view.motion.reason })}</p>}
        {!oldRender && savedVersion === undefined && strip}
      </div>
      <aside data-part="yan-panel" className="flex max-w-[460px] min-w-0 flex-[1_1_360px] flex-col gap-4 max-[1100px]:max-w-none">
        <VersionPanel data={data} busy={busy} act={act} projectId={projectId} onWatch={(render) => { setSavedVersion(undefined); setOldRender(render); }} onWatchVersion={(n) => { setListening(false); setOldRender(undefined); setSavedVersion(n); }} onListenVoice={(n) => { setListening(true); setOldRender(undefined); setSavedVersion(n); }} onRestored={() => { setSavedVersion(undefined); setOldRender(undefined); }} />
        <Kart>
          <h2 className="text-[16px]/[23px] font-semibold">{title}</h2>
          {failed && (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-kit-red">
              <p>{t("preview.list.failed")}</p>
              <Dugme size={36} onClick={() => setAttempt((n) => n + 1)}>{t("common.retry")}</Dugme>
            </div>
          )}
          <FixList fixes={fixes} openId={openId} onToggle={toggle} name={nameOf}>{body}</FixList>
          {pending.length > 0 && <p className="text-kit-small text-kit-soft">{t("preview.pending", { scenes: pending.map(sceneNumber).join(", ") })}</p>}
          {note}
        </Kart>
        {state.done.timeline && (
          <YaziTipiSatiri {...videoFonts(state.fonts)} lang={state.input.lang} disabled={busy} onChange={(value) => void act({ type: "set-fonts", fontChoice: fontChoiceOf(value) })} />
        )}
        {approval}
      </aside>
      {picture && current && (
        <PictureWindow number={numberOf(current.id)} description={current.description} project={projectId} busy={busy} onUse={(choice) => void usePicture(choice)} onClose={() => setPicture(false)} />
      )}
      {voiceAsk && (
        <Pencere open title={t("preview.revoiceTitle", { n: sceneNumber(voiceAsk) })} onClose={() => setVoiceAsk(undefined)}>
          <p className="text-kit-soft">{t("preview.revoiceWarn")}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Dugme onClick={() => setVoiceAsk(undefined)}>{t("common.cancel")}</Dugme>
            <Dugme look="primary" disabled={busy} onClick={() => { const sceneId = voiceAsk; setVoiceAsk(undefined); void act({ type: "revoice", sceneId }); }}>{t("preview.revoiceConfirm")}</Dugme>
          </div>
        </Pencere>
      )}
    </div>
  );
}
