"use client";

import { useRef } from "react";
import type { EpisodeResponse } from "../../../lib/types";
import { VOICES } from "../../../lib/voices";
import { Dugme } from "../../../ui/kit/button";
import { SecimKutusu } from "../../../ui/kit/select-box";
import { asset, type Act } from "../../episodes/[id]/parts";
import { useI18n } from "../../locale-provider";

/** Yan kolonun ses seçimi: seçici, örnek dinleme ve kalan kota (Senaryo, Kurgu, film). */
export function VoiceField({ data, busy, act }: { data: EpisodeResponse; busy: boolean; act: Act }) {
  const { t, fmt } = useI18n();
  const { state, quota } = data;
  const player = useRef<HTMLAudioElement>(null);
  const voiceId = state.input.voiceId ?? "";
  const sample = Object.values(state.voice ?? {})[0];
  const left = quota ? quota.quota.limit - quota.quota.used : 0;
  return (
    <div className="flex flex-col gap-2">
      <SecimKutusu label={t("video-stops.voice.label")} value={voiceId} disabled={busy || Boolean(state.done.voice)} onChange={(value) => void act({ type: "change-voice", voiceId: value })}>
        {!VOICES.some((voice) => voice.id === voiceId) && <option value={voiceId}>{voiceId}</option>}
        {VOICES.map((voice) => <option key={voice.id} value={voice.id}>{t(voice.label)}</option>)}
      </SecimKutusu>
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
