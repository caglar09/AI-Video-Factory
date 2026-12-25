"use client";

import { useRef } from "react";
import type { EpisodeResponse } from "../../../lib/types";
import { Dugme } from "../../../ui/kit/button";
import { asset, type Act } from "../../episodes/[id]/parts";
import { useI18n } from "../../locale-provider";
import { offersVoice, VoiceChange } from "./voice-change";

/** Yan kolonun ses bölümü (Senaryo, Kurgu, film): "Sesi değiştir", şimdiki sesi dinleme ve kalan kota. */
export function VoiceField({ data, busy, act }: { data: EpisodeResponse; busy: boolean; act: Act }) {
  const { t, fmt } = useI18n();
  const { state, quota } = data;
  const player = useRef<HTMLAudioElement>(null);
  const sample = Object.values(state.voice ?? {})[0];
  const left = quota ? quota.quota.limit - quota.quota.used : 0;
  if (!offersVoice(state)) return null;
  return (
    <div className="flex flex-col gap-2">
      <VoiceChange data={data} busy={busy} act={act} />
      {sample && (
        <div>
          <audio ref={player} src={asset(sample.key)} preload="none" />
          <Dugme look="ghost" size={36} onClick={() => void player.current?.play().catch(() => undefined)}>{t("video-stops.voice.listen")}</Dugme>
        </div>
      )}
      {quota && <p className={`text-kit-small ${left >= quota.needed ? "text-kit-soft" : "text-kit-red"}`}>{t(left >= quota.needed ? "video-stops.voice.quota" : "video-stops.voice.quotaShort", { left: fmt.number(Math.max(0, left)), needed: fmt.number(quota.needed) })}</p>}
    </div>
  );
}
