"use client";

import type { CostRequest } from "@ys/core";
import { costQuestion } from "@ys/core/cost";
import { useState } from "react";
import { useI18n } from "../app/locale-provider";
import { OnayKarti } from "./kit/approve-card";
import { Dugme } from "./kit/button";
import { money } from "./kit/cost-line";
import { LimitNote } from "./limit-note";

/**
 * Ücretli adımdan önce bir kez sorulan tutar (§7.10). `onApprove` başarısız olursa hata kartta yazar.
 * Onaylanan tavan `ceilingUsd`; aşılacaksa iş yeniden durur ve yeniden sorar. Hareket notlu videoda klipler ayrı sorulur
 * (§7.18): ilk soru onları "en çok" diye haber verir, ikincisi kaç çekimin hareketli olduğunu yazar; `onSeeShots` çekimleri açar.
 */
export function CostApprovalCard({ request, onApprove, onSeeShots, disabled }: { request: CostRequest; onApprove: () => Promise<void>; onSeeShots?: () => void; disabled?: boolean }) {
  const { t, locale } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function approve() {
    setBusy(true);
    setError("");
    try {
      await onApprove();
    } catch (e) {
      setError((e instanceof Error && e.message) || t("cost.approve.failed"));
    } finally {
      setBusy(false);
    }
  }

  const amount = money(request.usd, locale);
  const { clips } = request;
  // Tutarın tamamı fiyat bildirmeyen serviste: "$0" ya da "ücretsiz" yazılmaz.
  const unpriced = !request.usd && request.unknownProviders.length > 0;
  return (
    <OnayKarti
      part="cost-approval"
      title={unpriced ? (clips ? t("cost.approve.clipsUnpriced", { total: clips.shots, n: clips.moving }) : t("cost.approve.unpriced")) : clips ? t("cost.approve.clips", { total: clips.shots, n: clips.moving, amount }) : t("cost.approve.title", { amount })}
      action={{ label: t("cost.approve.action"), busy, disabled, onClick: () => void approve() }}
      cost={unpriced ? { usd: null, priceKnown: false, unknownProviders: request.unknownProviders } : { usd: request.ceilingUsd, priceKnown: true, unknownProviders: [], ceiling: true }}
      note={t(unpriced ? "cost.approve.noteUnpriced" : "cost.approve.note")}
    >
      {/* Daha önce harcama varsa "en çok" tutarı yalnız yeni harcamadır: toplamı ayrıca söyle. */}
      {request.spentUsd > 0 && !unpriced && <p>{t("cost.spentSoFar", { usd: money(request.spentUsd, locale), total: money(request.spentUsd + request.ceilingUsd, locale) })}</p>}
      {request.clipUpperUsd !== undefined && <p>{t("cost.approve.clipsLater", { amount: money(request.clipUpperUsd, locale) })}</p>}
      {clips && onSeeShots && <Dugme size={40} onClick={onSeeShots}>{t("cost.approve.seeShots")}</Dugme>}
      {!unpriced && <LimitNote services={request.unknownProviders} />}
      {error && <p role="alert" className="text-bad">{error}</p>}
    </OnayKarti>
  );
}

/** Onay eylemi: ekranda görülen tutar ve sorunun kimliği; kayıttaki soru değiştiyse sunucu reddeder. */
export const costApprovalAction = (request: CostRequest) => ({ type: "approve-cost" as const, usd: request.usd, question: costQuestion(request) });

/** İş sayfalarındaki onay: isteği gönderir; sunucu işi yeniden başlatır. */
export async function approveWorkCostRequest(projectId: string, workId: string, request: CostRequest): Promise<void> {
  const res = await fetch(`/api/projects/${projectId}/works/${workId}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "approve-cost", usd: request.usd, question: costQuestion(request) }),
  });
  if (res.ok) return;
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  throw new Error(body.error);
}
