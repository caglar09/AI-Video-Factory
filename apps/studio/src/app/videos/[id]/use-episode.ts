"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorKey } from "../../../lib/errors";
import type { EpisodePanel, EpisodeResponse, EpisodeStatusResponse } from "../../../lib/types";
import { useVisiblePoll } from "../../../ui/use-work-poll";
import { useI18n } from "../../locale-provider";
import type { Act } from "../../episodes/[id]/parts";

const TIMEOUT_MS = 30_000;

/**
 * Video çatısının tek yoklayıcısı (F16 riski: eski ve yeni çatı aynı durumu iki kez yoklamasın). Önce hafif durum
 * cevabı gelir; sürüm değişmediyse eski panel verisi korunur, değiştiyse yalnız durağın paneli istenir. Süren iş
 * varken 2,5 sn, yokken 15 sn; sekme gizliyken yoklamaz (§8.3).
 */
export function useEpisode(id: string, panel: EpisodePanel) {
  const { t } = useI18n();
  const [data, setData] = useState<EpisodeResponse>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const latest = useRef<EpisodeResponse | undefined>(undefined);
  const request = useRef(0);

  const load = useCallback(async (signal?: AbortSignal) => {
    const mine = ++request.current;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    signal?.addEventListener("abort", () => controller.abort());
    const abort = controller.signal;
    try {
      const head = await fetch(`/api/episodes/${id}`, { cache: "no-store", signal: abort, headers: { "x-ys-status": "1", "x-ys-panel": panel } });
      if (!head.ok) throw new Error("episode_status");
      const status = (await head.json()) as EpisodeStatusResponse;
      const cached = latest.current;
      let next: EpisodeResponse;
      if (cached && cached.revision === status.revision) next = { ...cached, status: status.status, progress: status.progress };
      else {
        const detail = await fetch(`/api/episodes/${id}`, { cache: "no-store", signal: abort, headers: { "x-ys-panel": panel } });
        if (!detail.ok) throw new Error("episode_panel");
        next = (await detail.json()) as EpisodeResponse;
        if (!next.state) throw new Error("episode_panel");
      }
      // Yerine yenisi istenmiş eski cevap ekranı geri götürmez.
      if (mine !== request.current) return;
      latest.current = next;
      setData(next);
      setLoadFailed(false);
    } catch {
      if (mine === request.current) setLoadFailed(true);
    } finally {
      clearTimeout(timer);
    }
  }, [id, panel]);

  useEffect(() => {
    void load();
    return () => { request.current++; };
  }, [load]);
  const live = data?.status.status === "running" || data?.status.status === "stalled" || data?.job?.status === "running";
  useVisiblePoll(load, live, `${id}:${panel}`);

  const act: Act = useCallback(async (action, onBody) => {
    setPending(true);
    setError(undefined);
    try {
      const res = await fetch(`/api/episodes/${id}/action`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(action) });
      if (!res.ok) {
        const message = ((await res.json().catch(() => ({}))) as { error?: string }).error;
        const known = message ? errorKey(message) : undefined;
        setError(known ? t(known.key, known.vars) : (message ?? t("common.actionFailed")));
      } else if (onBody) onBody((await res.json().catch(() => ({}))) as Record<string, unknown>);
      return res.ok;
    } catch {
      setError(t("common.actionFailed"));
      return false;
    } finally {
      await load();
      setPending(false);
    }
  }, [id, load, t]);

  return { data, loadFailed, pending, error, act, reload: load };
}
