"use client";

import type { AcpBackend, ModelSettings } from "@ys/core/models";
import { useState } from "react";
import { useI18n } from "../locale-provider";

export interface ClaudeStatus {
  models: { id: string; name: string }[];
  refreshedAt?: string;
  error?: string;
}

export interface RefreshResult {
  report: { id: string; label: string; ok: boolean; source: "live" | "cache" | "builtin"; count: number; error?: string; removed?: string[] }[];
  acp: { backends: AcpBackend[] };
  models: ModelSettings;
  claude: ClaudeStatus;
}

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString() : undefined);

/**
 * CLI model listeleri: Stüdyo açılırken bir kez çekilir; burada her CLI'ın durumu görünür ve elle yenilenir. Çekilemeyen
 * CLI'ın son bilinen listesi (ya da Claude için yerleşik yedek) kullanılır ve bu açıkça yazılır.
 */
export function ModelRefresh({ claude, backends, onRefreshed }: { claude: ClaudeStatus; backends: AcpBackend[]; onRefreshed: (r: RefreshResult) => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [removed, setRemoved] = useState<string[]>([]);

  const refresh = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const res = await fetch("/api/settings/models/refresh", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const body = (await res.json().catch(() => ({}))) as Partial<RefreshResult> & { error?: string };
      if (!res.ok || !body.acp || !body.claude || !body.models) throw new Error(body.error ?? String(res.status));
      setRemoved((body.report ?? []).flatMap((r) => r.removed ?? []));
      onRefreshed(body as RefreshResult);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const rows = [
    { id: "claude", label: "Claude Code", at: claude.refreshedAt, err: claude.error, builtin: claude.models.length === 0 },
    ...backends.map((b) => ({ id: b.id, label: b.label, at: b.refreshedAt, err: b.refreshError, builtin: false })),
  ];

  return (
    <section className="card grid gap-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-medium">{t("models.refresh.title")}</div>
          <div className="text-xs text-muted">{t("models.refresh.hint")}</div>
        </div>
        <button type="button" className="btn-primary py-1 text-xs" disabled={busy} onClick={() => void refresh()}>
          {busy ? t("models.refresh.busy") : t("models.refresh.button")}
        </button>
      </div>
      <ul className="grid gap-1 text-xs">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium">{r.label}</span>
            {r.builtin && !r.err ? <span className="text-muted">{t("models.refresh.builtin")}</span> : r.at && !r.err ? <span className="text-ok">{t("models.refresh.live", { at: when(r.at)! })}</span> : null}
            {r.err && <span role="alert" className="text-bad">{t(r.builtin ? "models.refresh.failedBuiltin" : "models.refresh.failedCache", { error: r.err })}</span>}
          </li>
        ))}
      </ul>
      {removed.length > 0 && (
        <p role="status" className="text-xs text-warn">{t("models.refresh.removed", { list: removed.join(", ") })}</p>
      )}
      {error && <p role="alert" className="text-xs text-bad">{t("models.acp.failed", { error })}</p>}
    </section>
  );
}
