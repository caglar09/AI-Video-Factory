"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "./locale-provider";

interface Counts { running: number; waiting: number; error: number }
const POLL_MS = 5000;

/** Üst çubukta her sayfada görünen sayaç: kaç iş çalışıyor, kaçı senden onay bekliyor, kaçı takıldı. Tıklayınca İşler açılır. */
export function JobsIndicator() {
  const { t } = useI18n();
  const [counts, setCounts] = useState<Counts>();
  const inFlight = useRef(false);
  const load = useCallback(async () => {
    // Önceki yoklama bitmeden yenisi gönderilmez.
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const res = await fetch("/api/jobs/hub?summary=1");
      if (res.ok) setCounts(((await res.json()) as { counts: Counts }).counts);
    } catch { /* ağ kesintisi: bir sonraki turda yeniden denenir */ } finally { inFlight.current = false; }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [load]);
  if (!counts || counts.running + counts.waiting + counts.error === 0) return null;
  return <Link href="/jobs" className="flex shrink-0 items-center gap-2 rounded-full border border-line px-3 py-1 text-xs hover:border-accent" title={t("jobs.indicator.label", { running: counts.running, waiting: counts.waiting, error: counts.error })} aria-label={t("jobs.indicator.label", { running: counts.running, waiting: counts.waiting, error: counts.error })}>
    <span className="font-medium">{t("jobs.indicator.text")}</span>
    {counts.running > 0 && <span className="text-accent">● {counts.running}</span>}
    {counts.waiting > 0 && <span className="text-warn">◐ {counts.waiting}</span>}
    {counts.error > 0 && <span className="text-bad">! {counts.error}</span>}
  </Link>;
}
