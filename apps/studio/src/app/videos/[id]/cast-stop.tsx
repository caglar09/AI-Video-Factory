"use client";

import { lookForMotion, lookOf } from "@ys/core/look";
import { stylePackOf } from "@ys/core/styles";
import type { EstimateRow } from "@ys/pipeline/light";
import { useEffect, useRef, useState } from "react";
import { blockingMembers, castMembers, otherChecks } from "../../../lib/cast-members";
import { gateSentence } from "../../../lib/gate-sentence";
import { unpricedRows } from "../../../lib/limit";
import { videoStopHref } from "../../../lib/routes";
import type { EpisodeResponse } from "../../../lib/types";
import { OnayKarti } from "../../../ui/kit/approve-card";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { costText, money, type Estimate } from "../../../ui/kit/cost-line";
import { Pencere } from "../../../ui/kit/dialog";
import { HareketSecici, type MotionChoice } from "../../../ui/kit/motion-choice";
import { SecimKutusu } from "../../../ui/kit/select-box";
import { Anahtar } from "../../../ui/kit/switch";
import { useI18n } from "../../locale-provider";
import { AFTER_CONCEPT, approved as isApproved, asset, modeOf, type Act } from "../../episodes/[id]/parts";
import { AddCast } from "./add-cast";
import { CastCardView } from "./cast-card";
import { ChangeMember } from "./change-member";

type Mode = ReturnType<typeof modeOf>;
const CHOICES: readonly MotionChoice[] = ["animated", "mixed", "still"];
/** Deneme klibinin süresi (pipeline `TRIAL_CLIP_SEC`). */
const TRIAL_SEC = 5;
/** Hareket notu yazılırken kayıt bu kadar bekler. */
const BRIEF_DELAY = 700;

const sum = (rows: readonly EstimateRow[]): Estimate => ({
  usd: rows.reduce((n, r) => n + r.costUsd, 0),
  priceKnown: unpricedRows(rows) === 0,
  unknownProviders: [...new Set(rows.filter((r) => r.priceKnown === false && !r.reason).map((r) => r.providerId ?? r.stage))],
  minutes: rows.reduce((n, r) => n + r.seconds, 0) / 60,
});
const rowsOf = (data: EpisodeResponse, mode: Mode) => data.estimates[mode].rows.filter((r) => AFTER_CONCEPT.includes(r.stage));

/**
 * Hareket notu yazıldıkça gecikmeyle kaydedilir; tutarlar kayıttan sonra tazelenir. `flush` onaydan önce bekleyen metni
 * yazar. Sayfadan çıkılırken bekleyen metin de gönderilir.
 */
function useBrief(saved: string, mode: Mode, act: Act) {
  const [draft, setDraft] = useState<string>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<string>(undefined);
  const live = useRef({ saved, mode, act });
  useEffect(() => { live.current = { saved, mode, act }; });
  const stop = () => {
    clearTimeout(timer.current);
    pending.current = undefined;
  };
  const save = async (text: string) => {
    stop();
    const { saved: old, mode: current, act: send } = live.current;
    if (text.trim() !== old && !(await send({ type: "set-motion", motionMode: current, motionBrief: text }))) return false;
    setDraft((now) => (now === text ? undefined : now));
    return true;
  };
  const write = (text: string) => {
    setDraft(text);
    stop();
    pending.current = text;
    timer.current = setTimeout(() => void save(text), BRIEF_DELAY);
  };
  useEffect(() => () => {
    if (pending.current !== undefined) void save(pending.current);
  }, []);
  return {
    brief: draft ?? saved,
    write,
    /** Başka bir hareket seçildi: not onunla birlikte hemen kaydedilir. */
    choose: async (motionMode: Mode, text: string) => {
      stop();
      setDraft(text);
      if (await live.current.act({ type: "set-motion", motionMode, motionBrief: text })) setDraft(undefined);
      // Kaydedilemeyen not onaydan önce yeniden denenir.
      else pending.current = text;
    },
    flush: async () => (pending.current === undefined ? true : save(pending.current)),
  };
}

/** Kadro durağı (ekran 09, plan §4.9): her kişi, yer ve eşya bir kart; yanda onay, stil ve hareket ayarları. */
export function CastStop({ data, busy, act, projectId }: { data: EpisodeResponse; busy: boolean; act: Act; projectId?: string }) {
  const { t, locale, fmt } = useI18n();
  const { state } = data;
  const locked = isApproved(state, "concept");
  const mode = modeOf(state.input);
  const vector = mode === "vector";
  const [changing, setChanging] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [newLook, setNewLook] = useState<"drawing" | "raster">();
  const [approving, setApproving] = useState(false);
  const motion = useBrief(state.input.motionBrief ?? "", mode, act);

  const members = state.concept ? castMembers(state) : [];
  const blocking = blockingMembers(members, state);
  const failed = members.filter((member) => member.status === "failed");
  const waiting = members.filter((member) => member.status === "failed" || member.status === "choose" || member.status === "missing");
  const unselected = blocking.filter((member) => member.status !== "failed");
  const others = state.concept ? otherChecks(state, members) : [];
  const changed = members.find((member) => member.id === changing);
  const names = (list: typeof members) => new Intl.ListFormat(locale, { type: "conjunction" }).format(list.map((member) => member.name));

  const quota = data.quota;
  const quotaShort = Boolean(quota && quota.quota.limit - quota.quota.used < quota.needed && !state.done.voice);
  const noted = !vector && mode !== "still" && motion.brief.trim() !== "";
  const rows = rowsOf(data, mode);
  const cost = sum(noted ? rows.filter((r) => r.stage !== "clips") : rows);
  const clips = sum(rows.filter((r) => r.stage === "clips"));

  const look = lookOf(state.input);
  // Görsel moda dönülünce hangi görünüm olacağı (çizgiden çıkarken stile göre).
  const rasterLook = (look === "drawing" ? lookForMotion("drawing", "mixed", state.style?.pack ?? state.input.stylePack) : look) as "animation" | "realistic";
  const estimates = Object.fromEntries(CHOICES.filter((choice) => data.estimates[choice]).map((choice) => [choice, sum(rowsOf(data, choice))]));
  const animatedClips = data.estimates.animated?.rows.find((r) => r.stage === "clips");
  const noService = Boolean(animatedClips?.reason);
  // Deneme: tek klip, saniye fiyatından. Fiyatı bilinmeyen serviste sayı yazılmaz.
  const perSecond = animatedClips && animatedClips.quantity > 0 ? animatedClips.costUsd / animatedClips.quantity : null;
  const trialPriced = perSecond !== null && animatedClips?.priceKnown !== false;
  const trial: Estimate = {
    usd: trialPriced ? perSecond * TRIAL_SEC : null,
    priceKnown: trialPriced,
    unknownProviders: animatedClips?.priceKnown === false && animatedClips.providerId ? [animatedClips.providerId] : [],
  };

  const pack = stylePackOf(state.style?.pack ?? state.input.stylePack);
  const approve = async () => {
    setApproving(true);
    try {
      if (await motion.flush()) await act({ type: "approve-concept", seen: data.gateDigests?.concept });
    } finally {
      setApproving(false);
    }
  };
  const switchLook = async () => {
    const drawing = newLook === "drawing";
    setNewLook(undefined);
    // Çizgi ile görselli modların varlıkları farklıdır: kadro baştan çizilir.
    if (await act({ type: "set-motion", motionMode: drawing ? "vector" : "mixed" })) await act({ type: "regenerate-concept" });
  };

  const approvalBody = [
    unselected.length > 0 ? t("cast.approve.missing", { names: names(unselected) }) : failed.length > 0 ? t("cast.approve.failed", { names: names(failed) }) : t("cast.approve.readyBody"),
    ...(quotaShort ? [t("cast.approve.quota")] : []),
    ...(noted ? [clips.usd && clips.priceKnown ? t("cast.approve.clips", { amount: money(clips.usd, locale) }) : t("cast.approve.clipsUnknown")] : []),
  ];

  return (
    <>
      <div className="mx-auto box-border flex w-full max-w-[1360px] flex-wrap items-start gap-7 px-6 pt-7 pb-10 max-[1100px]:px-4">
        <div data-part="icerik" className="flex min-w-0 flex-[999_1_600px] flex-col gap-5">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-[20px]/[29px] font-semibold">{t("cast.title")}</h2>
            <p className="text-kit-soft">{t(locked ? "cast.approvedSub" : "cast.sub")}</p>
          </div>
          {members.length === 0 ? (
            <Kart part="kadro-bos">
              <p className="text-kit-soft">{t(busy ? "cast.preparing" : "cast.none")}</p>
              {!busy && !locked && state.script && <Dugme look="primary" size={44} onClick={() => void act({ type: "regenerate-concept" })}>{t("cast.prepare")}</Dugme>}
            </Kart>
          ) : (
            <div data-part="kadro-kartlari" className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-4">
              {members.map((member) => (
                <CastCardView key={member.id} member={member} videoId={state.id} projectId={projectId} card={data.castCards?.cards[member.id]} locked={locked} busy={busy} act={act} onChange={() => setChanging(member.id)} />
              ))}
            </div>
          )}
          {others.length > 0 && (
            <details className="rounded-[18px] border border-kit-line bg-kit-card p-5">
              <summary className="kit-focus cursor-pointer rounded font-medium">{t("cast.others", { n: others.length })}</summary>
              <ul className="mt-3 flex flex-col gap-3">
                {others.map(([key, check]) => (
                  <li key={key} className="flex flex-wrap items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={asset(check.rejectedKey ?? key)} alt="" className="size-16 rounded-lg bg-white object-contain p-1" />
                    <span className="min-w-0 flex-[1_1_200px]">
                      <span className="block font-medium">{check.name}</span>
                      <span className="block text-kit-small text-kit-soft">{gateSentence(t, check)}</span>
                    </span>
                    {!locked && <Dugme look="ghost" size={44} disabled={busy} onClick={() => void act({ type: "accept-asset", key })}>{t("cast.useAnyway")}</Dugme>}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {state.concept?.previews && state.concept.previews.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="font-semibold">{t("cast.previews")}</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                {state.concept.previews.map((preview) => (
                  <figure key={preview.key} className="overflow-hidden rounded-2xl border border-kit-line bg-kit-card">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={asset(preview.key)} alt="" className="aspect-video w-full object-cover" />
                    <figcaption className="line-clamp-2 p-2 text-kit-small text-kit-soft">{preview.caption}</figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside data-part="yan-panel" className="flex max-w-[460px] min-w-0 flex-[1_1_360px] flex-col gap-4 max-[1100px]:max-w-none">
          {locked ? (
            <Kart part="onay-karti">
              <h2 className="text-[16px]/[23px] font-semibold">{t("cast.approved")}</h2>
              <Dugme look="primary" size={48} full href={videoStopHref(state.id, "preview")}>{t("cast.toPreview")}</Dugme>
            </Kart>
          ) : (
            <OnayKarti
              part="onay-karti"
              title={!members.length ? t("cast.approve.notReady") : waiting.length ? t("cast.approve.waiting", { n: waiting.length }) : t("cast.approve.ready")}
              action={{ label: t("cast.approve.button"), onClick: () => void approve(), busy: approving, disabled: busy || !members.length || blocking.length > 0 || quotaShort }}
              cost={members.length ? cost : undefined}
              note={t("cast.approve.note")}
            >
              {members.length > 0 && approvalBody.map((line) => <p key={line}>{line}</p>)}
            </OnayKarti>
          )}
          <Kart part="stil-karti">
            <div className="flex items-center gap-3">
              <span className="h-[52px] w-16 flex-none overflow-hidden rounded-[10px]" style={{ background: state.style?.palette?.[0] ?? "var(--color-kit-field)" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {pack && data.styleSample && <img src={`/api/styles/${pack.id}/sample?kind=background&v=${encodeURIComponent(data.styleSample)}`} alt="" className="h-full w-full object-cover" onError={(event) => { event.currentTarget.hidden = true; }} />}
              </span>
              <span className="min-w-0">
                <span className="block font-medium">{pack ? pack.name[locale] : t("cast.ownStyle")}</span>
                <span className="block text-kit-small text-kit-soft">{t("cast.styleAll")}</span>
              </span>
            </div>
            {!locked && <Dugme size={48} full disabled={busy || !state.concept} onClick={() => setAdding(true)}>{t("cast.add")}</Dugme>}
          </Kart>
          <Kart part="ayarlar">
            {!locked && (
              <>
                <SecimKutusu label={t("cast.look")} value={vector ? "drawing" : "raster"} disabled={busy} onChange={(value) => setNewLook(value as "drawing" | "raster")}>
                  <option value="raster">{t(`look.${rasterLook}`)}</option>
                  <option value="drawing">{t("look.drawing")}</option>
                </SecimKutusu>
                <HareketSecici
                  part="hareket"
                  look={look}
                  value={vector ? "still" : mode}
                  brief={motion.brief}
                  estimates={estimates}
                  noService={noService}
                  onChange={(next) => (next.value === mode ? motion.write(next.brief) : void motion.choose(next.value, next.brief))}
                />
                {!vector && mode !== "still" && !noService && (
                  <div data-part="hareket-dene" className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span>
                        <span className="block font-medium">{t("cast.trial")}</span>
                        <span className="block text-kit-small text-kit-soft">{t("cast.trialCost", { cost: costText(trial, t, locale) })}</span>
                      </span>
                      <Dugme size={44} disabled={busy || blocking.length > 0 || !state.concept} onClick={() => void act({ type: "motion-trial" })}>{t("cast.trialRun")}</Dugme>
                    </div>
                    {state.concept?.trial && <video src={asset(state.concept.trial.key)} controls muted loop playsInline className="w-full rounded-xl" />}
                  </div>
                )}
                {!vector && <Dugme look="ghost" size={44} disabled={busy || blocking.length > 0 || !state.concept} onClick={() => void act({ type: "preview" })}>{t("cast.trialFrames")}</Dugme>}
                {vector && <Anahtar checked={state.input.realism !== false} label={t("cast.realism")} hint={t("cast.realismHint")} disabled={busy} onChange={(enabled) => void act({ type: "set-realism", enabled })} />}
              </>
            )}
            {quota && <p className={`text-kit-small ${quotaShort ? "text-kit-red" : "text-kit-soft"}`}>{t(quotaShort ? "video-stops.voice.quotaShort" : "video-stops.voice.quota", { left: fmt.number(Math.max(0, quota.quota.limit - quota.quota.used)), needed: fmt.number(quota.needed) })}</p>}
            <Dugme look="ghost" size={44} href={videoStopHref(state.id, "script")}>{t("cast.backToScript")}</Dugme>
          </Kart>
        </aside>
      </div>

      {changed && <ChangeMember data={data} member={changed} busy={busy} act={act} onClose={() => setChanging(undefined)} />}
      {adding && <AddCast data={data} vector={vector} busy={busy} act={act} onClose={() => setAdding(false)} />}
      {newLook && newLook !== (vector ? "drawing" : "raster") && (
        <Pencere open title={t("cast.lookConfirm.title")} onClose={() => setNewLook(undefined)} part="onay-penceresi">
          <div className="flex flex-col gap-4">
            <p>{t("cast.lookConfirm.body")}</p>
            <div className="flex flex-wrap gap-2">
              <Dugme look="primary" size={44} onClick={() => void switchLook()}>{t("cast.lookConfirm.yes")}</Dugme>
              <Dugme look="ghost" size={44} onClick={() => setNewLook(undefined)}>{t("cast.add.back")}</Dugme>
            </div>
          </div>
        </Pencere>
      )}
    </>
  );
}
