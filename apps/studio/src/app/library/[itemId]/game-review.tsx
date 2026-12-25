"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../locale-provider";
import type { MessageKey } from "../../../lib/i18n";
import { workErrorDetailText } from "../../../lib/work-failure";
import { approveWorkCostRequest, CostApprovalCard } from "../../../ui/cost-approval-card";
import { Dugme } from "../../../ui/kit/button";
import { Secenek } from "../../../ui/kit/choice-group";
import type { GameReview, GameReviewItem } from "./result-types";

const POLL_MS = 3000;
type Ground = "checker" | "white" | "dark" | "original";
const GROUNDS: Record<Ground, string> = {
  checker: "bg-[repeating-conic-gradient(#2c2c31_0%_25%,#1f1f23_0%_50%)] bg-[length:16px_16px]",
  white: "bg-white",
  dark: "bg-[#0e0e10]",
  original: "bg-kit-card",
};
const ISSUES = new Set(["low-alpha", "background", "halo"]);
const asset = (key: string) => `/api/assets/${key.split("/").map(encodeURIComponent).join("/")}`;

/** Kusursuz ve çizilmiş öğe işaretli gelir (§6.13). */
const usual = (item: GameReviewItem) => !item.unfinished && !item.issues.length;

/**
 * Oyun varlığının öğe öğe incelemesi: her kutuda işaret ve "Yeniden çiz", altta "Seçtiklerimi onayla". İşaretsiz öğe tek
 * sayfaya girmez; kusurlu bir öğe kalanları durdurmaz.
 */
export function GameReviewGrid({ work, review, running }: { work: { projectId: string; id: string }; review: GameReview; running: boolean }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [ground, setGround] = useState<Ground>("checker");
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const sending = useRef(false);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [running, router]);

  const base = `/api/projects/${encodeURIComponent(work.projectId)}/works`;
  const selectable = (item: GameReviewItem) => review.approvable && !item.unfinished;
  // İşaret görselin kendisine bağlıdır: yeni gelen resim yeniden kendi denetimine göre işaretlenir.
  const choiceOf = (item: GameReviewItem) => `${item.index}:${item.key ?? ""}`;
  const checked = (item: GameReviewItem) => selectable(item) && (chosen[choiceOf(item)] ?? usual(item));
  const picked = review.items.filter(checked).map((item) => item.index);
  const locked = busy || running;

  const post = async (url: string, body: unknown) => {
    const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error || String(response.status));
  };
  const run = async (action: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setFailure("");
    try {
      await action();
    } catch (error) {
      setFailure((error as Error).message);
    } finally {
      sending.current = false;
      setBusy(false);
      router.refresh();
    }
  };

  const redraw = (index: number) => void run(async () => {
    await post(base, { workId: work.id, retryItems: [index] });
  });
  const approve = () => void run(async () => {
    await post(`${base}/${encodeURIComponent(work.id)}`, { action: "approve-items", indices: picked, seen: review.seen });
    await post(base, { workId: work.id });
  });

  return (
    <section aria-labelledby="result-items" className="flex w-full flex-col gap-4">
      <h2 id="result-items" className="font-semibold">{t("result.game.items")}</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {review.items.map((item) => {
          const shown = ground === "original" ? item.original : item.key ?? item.original;
          return (
            <li key={item.index} className={`flex flex-col gap-2 rounded-2xl border bg-kit-field p-3 ${checked(item) ? "border-kit-accent" : "border-kit-line"}`}>
              <span className={`flex aspect-square items-center justify-center rounded-xl p-2 ${GROUNDS[ground]}`}>
                {shown && <img src={asset(shown)} alt={item.name} className="max-h-full max-w-full object-contain" />}
              </span>
              <label className="flex min-h-9 cursor-pointer items-center gap-2 font-medium">
                <input type="checkbox" checked={checked(item)} disabled={!selectable(item) || locked} aria-label={t("result.game.pick", { name: item.name })} onChange={(event) => setChosen((old) => ({ ...old, [choiceOf(item)]: event.target.checked }))} className="kit-focus size-4 flex-none" />
                <span className="truncate" title={item.name}>{item.name}</span>
              </label>
              {item.unfinished && <span className="text-kit-small text-kit-red">{t("result.game.unfinished")}</span>}
              {item.issues.map((issue) => (
                <span key={issue} className="text-kit-small text-kit-red">{t((ISSUES.has(issue) ? `result.game.issue.${issue}` : "result.game.issue.other") as MessageKey)}</span>
              ))}
              <Dugme size={36} label={t("result.game.redrawItem", { name: item.name })} disabled={locked || !(review.waiting || item.unfinished)} onClick={() => redraw(item.index)}>{t("result.game.redraw")}</Dugme>
            </li>
          );
        })}
      </ul>
      {review.cost && !running && (
        <CostApprovalCard request={review.cost} disabled={busy} onApprove={async () => {
          // Reddedilse de sayfa yenilenir: kart güncel soruyu gösterir.
          try { await approveWorkCostRequest(work.projectId, work.id, review.cost!); } finally { router.refresh(); }
        }} />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-kit-small text-kit-soft">{t("result.game.background")}</span>
          <Secenek label={t("result.game.background")} value={ground} onChange={setGround} options={(Object.keys(GROUNDS) as Ground[]).map((value) => ({ value, label: t(`result.game.bg.${value}`) }))} />
        </div>
        {review.approvable && <span className="ml-auto"><Dugme look="primary" disabled={locked || !picked.length} onClick={approve}>{t("result.game.approve", { n: picked.length })}</Dugme></span>}
      </div>
      {review.error && !running && <p role="alert" className="text-kit-small text-kit-red">{t("result.game.failed", { reason: workErrorDetailText(review.error, locale) })}</p>}
      {running && <p role="status" className="text-kit-small text-kit-soft">{t("result.game.working")}</p>}
      {failure && <p role="alert" className="text-kit-small text-kit-red">{t("result.game.failed", { reason: failure })}</p>}
    </section>
  );
}
