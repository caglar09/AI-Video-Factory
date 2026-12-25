"use client";

import { useState } from "react";
import type { MessageKey } from "../../../lib/i18n";
import { currentStop } from "../../../lib/stops";
import type { EpisodeResponse } from "../../../lib/types";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { Pencere } from "../../../ui/kit/dialog";
import { useI18n } from "../../locale-provider";
import type { Act } from "../../episodes/[id]/parts";

/** Kartın cümlesi: yeni taslak henüz yoksa oynatılan eskisidir; varsa (videosu saklı) eski olan yalnız videodur. */
function sentence(status: EpisodeResponse["status"]["status"], ready: boolean): MessageKey {
  if (status === "running") return ready ? "preview.kept.videoRunning" : "preview.kept.running";
  if (status === "error") return ready ? "preview.kept.videoFailed" : "preview.kept.failed";
  return ready ? "preview.kept.videoPending" : "preview.kept.pending";
}

/**
 * Bir değişiklik henüz yeni taslağa (ya da videoya) dönüşmediyse: ne olduğunu söyler, yeniden denemeyi ve son çalışan
 * taslağa dönmeyi sunar. Önizleme'de, videosu saklıysa Bitti'de de durur.
 */
export function KeptDraftNotice({ data, busy, act }: { data: EpisodeResponse; busy: boolean; act: Act }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const { state, status } = data;
  const mark = state.keptDraft!;
  const running = status.status === "running";
  // Bu durak sıradaysa üstteki durum kartı zaten "Yeniden dene" / "Devam et" sunar.
  const retry = ["error", "stalled", "idle"].includes(status.status) && currentStop(state, status) !== "preview";

  return (
    <div className="mx-auto max-w-[1360px] px-6 pt-7 max-[1100px]:px-4">
      <Kart part="onceki-taslak" tone={status.status === "error" ? "error" : undefined}>
        <p>{t(sentence(status.status, Boolean(state.done.timeline)))}</p>
        <div className="flex flex-wrap items-center gap-2">
          {retry && <Dugme look="primary" size={40} disabled={busy} onClick={() => void act({ type: "resume" })}>{t(status.status === "error" ? "common.retry" : "video-stops.live.resume")}</Dugme>}
          <Dugme size={40} disabled={busy || running} onClick={() => setAsking(true)}>{t(mark.rendered ? "preview.kept.discardVideo" : "preview.kept.discard")}</Dugme>
        </div>
      </Kart>
      {asking && (
        <Pencere open title={t("preview.kept.askTitle")} onClose={() => setAsking(false)}>
          <p className="text-kit-soft">{t("preview.kept.askText")}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Dugme onClick={() => setAsking(false)}>{t("preview.kept.stay")}</Dugme>
            <Dugme look="primary" disabled={busy} onClick={() => { setAsking(false); void act({ type: "discard-change" }); }}>{t("preview.kept.askConfirm")}</Dugme>
          </div>
        </Pencere>
      )}
    </div>
  );
}
