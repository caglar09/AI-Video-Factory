"use client";

import { useEffect, useState } from "react";

const ESTIMATE_DELAY_MS = 300;

/**
 * `/api/estimate` sorusu: cevap soran gövdeyle birlikte tutulur, yalnız güncel girdinin cevabı gösterilir.
 * Güncel gövde için cevap alınamadıysa `failed`; eski tutar hiçbir durumda kalmaz. `body` yoksa sorulmaz.
 */
export function useQuote<T>(body: string | undefined, url = "/api/estimate"): { value?: T; failed: boolean } {
  const [answer, setAnswer] = useState<{ body: string; value?: T }>();
  useEffect(() => {
    if (!body) return;
    let live = true;
    const timer = setTimeout(() => {
      void fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body })
        .then(async (response) => {
          const value = response.ok ? (await response.json()) as T : undefined;
          if (live) setAnswer({ body, value });
        })
        .catch(() => { if (live) setAnswer({ body }); });
    }, ESTIMATE_DELAY_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [body, url]);
  const current = body && answer?.body === body ? answer : undefined;
  return { value: current?.value, failed: Boolean(current && current.value === undefined) };
}
