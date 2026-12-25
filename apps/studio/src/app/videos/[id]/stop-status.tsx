"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { AttemptRecord } from "@ys/pipeline/light";
import type { MessageKey } from "../../../lib/i18n";
import type { EpisodeResponse } from "../../../lib/types";
import { MODELS_HREF } from "../../../lib/routes";
import { explainStoredFailure } from "../../../lib/work-failure";
import { costApprovalAction, CostApprovalCard } from "../../../ui/cost-approval-card";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { HataSatiri } from "../../../ui/kit/failure-line";
import { useI18n } from "../../locale-provider";
import { stageKey, type Act } from "../../episodes/[id]/parts";

/** Ses kotası hatası: yalnız ses aşamasında başka sese geçmek anlamlıdır (başka aşamada bütün sesi ve sonrasını siler). Videoya servis seçilmişse kısayol yoktur: seçim Önizleme'deki "Sesi değiştir"den yenilenir. */
const voiceQuota = (error: EpisodeResponse["state"]["lastError"]) => error?.stage === "voice" && /kota|quota/i.test(error.message);

/** Hata kartının cümlesi son denemeye göre kurulur; denemeler yalnız hata görününce bir kez okunur. */
function useAttempts(id: string, at: string | undefined) {
  const [attempts, setAttempts] = useState<AttemptRecord[] | null>(null);
  useEffect(() => {
    if (!at) return;
    const controller = new AbortController();
    void fetch(`/api/jobs/logs?job=${encodeURIComponent(id)}&errors=1`, { cache: "no-store", signal: controller.signal })
      .then(async (res) => (res.ok ? ((await res.json()) as { attempts: AttemptRecord[] | null }).attempts : null))
      .then(setAttempts, () => setAttempts(null));
    return () => controller.abort();
  }, [id, at]);
  return attempts;
}

/**
 * Sırası gelen durağın üstündeki bekleme hâli: üretim sürerken ne olduğu, kalan süre ve "Durdur"; tutar sorusu; hata
 * tek cümle ve tek düğmeyle; duran iş "Devam et". Onay kapısında ve bitmiş videoda çizilmez: durağın kendisi onaydır.
 */
export function StopStatus({ data, busy, act, detailsHref, onSeeShots }: { data: EpisodeResponse; busy: boolean; act: Act; detailsHref: string; onSeeShots?: () => void }) {
  const { t, fmt, locale } = useI18n();
  const router = useRouter();
  const { state, status, progress, job } = data;
  const attempts = useAttempts(state.id, status.status === "error" ? state.lastError?.at : undefined);
  const stage = status.stage ? t(stageKey(status.stage)) : "";
  const studioJob = job?.status === "running";

  if (status.status === "waiting" && status.cost && state.costRequest) {
    const request = state.costRequest;
    return <Frame><CostApprovalCard request={request} disabled={busy} onSeeShots={onSeeShots} onApprove={async () => { await act(costApprovalAction(request)); }} /></Frame>;
  }
  if (status.status === "running") {
    const step = progress && progress.total > 0 ? progress : undefined;
    const started = status.stage ? state.stats?.[status.stage]?.startedAt : undefined;
    return (
      <Frame>
        <Kart part="durak-durumu">
          <div aria-live="polite" className="flex flex-col gap-1">
            <h2 className="text-[16px]/[23px] font-semibold text-kit-blue">{stage ? t("video-stops.live.now", { step: stage }) : t("video-stops.live.working")}</h2>
            {status.stage && <p className="text-kit-soft">{t(`hint.${status.stage}` as MessageKey)}</p>}
          </div>
          {step && (
            <div className="flex flex-col gap-1.5">
              <div role="progressbar" aria-label={t("video-stops.live.progress")} aria-valuemin={0} aria-valuemax={step.total} aria-valuenow={step.done} className="h-1.5 max-w-[360px] overflow-hidden rounded-full bg-kit-field">
                <span className="block h-full rounded-full bg-kit-blue motion-safe:transition-[width] motion-safe:duration-700" style={{ width: `${(step.done / step.total) * 100}%` }} />
              </div>
              {step.etaSec !== undefined && <p className="text-kit-small text-kit-soft">{t("video-stops.live.left", { time: fmt.duration(step.etaSec) })}</p>}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-kit-small text-kit-soft">
            {started && <span>{t("video-stops.live.elapsed", { time: fmt.duration((Date.now() - Date.parse(started)) / 1000) })}</span>}
            {!studioJob && <span>{t("video-stops.live.external")}</span>}
          </div>
          {studioJob && <div><Dugme size={40} onClick={() => void act({ type: "cancel" })}>{t("video-stops.live.stop")}</Dugme></div>}
        </Kart>
      </Frame>
    );
  }
  if (state.stoppedAt || status.status === "stalled") {
    const sentence = state.stoppedAt ? (stage ? t("video-stops.live.stopped", { step: stage }) : t("video-stops.live.stoppedAny")) : t("video-stops.live.stalled", { step: stage, ago: fmt.ago(state.heartbeatAt ?? state.createdAt) });
    return <Frame><Kart part="durak-durumu"><p>{sentence}</p><div><Dugme size={40} look="primary" busy={busy} onClick={() => void act({ type: "resume" })}>{t("video-stops.live.resume")}</Dugme></div></Kart></Frame>;
  }
  if (status.status === "error") {
    const error = state.lastError;
    const failure = error ? explainStoredFailure(error, attempts, locale) : { sentence: job?.log.at(-1) ?? t("video-stops.live.crashed"), action: "retry" as const };
    return (
      <Frame>
        <Kart part="durak-durumu" tone="error">
          <HataSatiri failure={failure} busy={busy} onAction={(action) => { if (action === "other-model") router.push(MODELS_HREF); else void act({ type: "resume" }); }} />
          <div className="flex flex-wrap gap-2">
            {voiceQuota(error) && !state.input.voiceChoice && !state.input.dialogue && <Dugme size={40} busy={busy} onClick={() => void act({ type: "change-voice", voiceId: "" })}>{t("video-stops.live.otherVoice")}</Dugme>}
            <Dugme size={40} look="ghost" href={detailsHref}>{t("video-stops.live.why")}</Dugme>
          </div>
        </Kart>
      </Frame>
    );
  }
  if (status.status === "idle") {
    // YouTube analizinde senaryo yoktur: yarım analiz "Devam et" ile sürer (senaryoda durmak analizi bitirmezdi).
    const resume = Boolean(state.script || state.input.youtube);
    return (
      <Frame>
        <Kart part="durak-durumu">
          <p>{resume ? t("video-stops.live.idle") : t("video-stops.live.noScript")}</p>
          <div><Dugme size={40} look="primary" busy={busy} onClick={() => void act(resume ? { type: "resume" } : { type: "generate-script" })}>{t(resume ? "video-stops.live.resume" : "video-stops.live.writeScript")}</Dugme></div>
        </Kart>
      </Frame>
    );
  }
  return null;
}

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-[1360px] px-6 pt-7 max-[1100px]:px-4">{children}</div>;
}
