"use client";

import { formatText } from "@ys/core/messages";
import type { CostGroup } from "@ys/media-gateway";
import { AlertTriangle } from "lucide-react";
import { providerText, quantityText } from "../../../lib/text";
import type { EpisodeResponse } from "../../../lib/types";
import { useI18n } from "../../locale-provider";
import { Stat, StatusIcon, stageKey, modeOf } from "./parts";
import { spentText, unpricedOf, unpricedRows } from "../../../lib/limit.ts";

export function CostsTab({ data }: { data: EpisodeResponse }) {
  const { t, fmt, locale } = useI18n();
  const { usd, duration, number } = fmt;
  const { state } = data;
  const est = data.estimates[modeOf(state.input)];
  const actual = new Map<string, CostGroup>(data.actual.byStage.map((g) => [g.key, g]));
  const actualUsd = data.actual.byStage.reduce((n, g) => n + g.micros, 0) / 1_000_000;
  const unpriced = unpricedOf(data.actual.byStage);
  const estUnpriced = unpricedRows(est.rows);
  const actualSec = Object.values(state.stats ?? {}).reduce((n, s) => n + (s?.durationMs ?? 0), 0) / 1000;
  // Aynı aşamanın birden çok tahmin satırı olabilir (ör. vektör kareler + taslak denetimi); gerçek değer ilk satırda.
  const seen = new Set<string>();

  return (
    <div className="grid gap-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("ct.col.estUsd")} value={spentText(t, usd, est.totalUsd, estUnpriced)} sub={`~${duration(est.totalSeconds)}`} />
        <Stat label={t("ct.col.actUsd")} value={spentText(t, usd, actualUsd, unpriced)} sub={actualSec > 0 ? duration(actualSec) : "—"} />
        <Stat label={t("ct.remaining")} value={`~${spentText(t, usd, est.remainingUsd, unpricedRows(est.rows.filter((r) => !r.done)))}`} sub={`~${duration(est.remainingSeconds)}`} />
        <Stat label={t("ep.spentCap")} value={`${spentText(t, usd, data.spentUsd, unpriced)} / ${state.input.budgetUsd === undefined ? t("limit.none") : usd(state.input.budgetUsd)}`} sub={t("ep.claude", { usd: usd(data.claudeUsd) })} />
      </div>

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="kit-cards w-full text-sm">
          <thead className="bg-panel-2/60 text-left text-[11px] tracking-wide text-muted uppercase">
            <tr>
              <th className="px-3 py-2.5 font-medium">{t("ct.col.stage")}</th>
              <th className="px-3 py-2.5 font-medium">{t("ct.col.model")}</th>
              <th className="px-3 py-2.5 text-right font-medium">{t("ct.col.qty")}</th>
              <th className="px-3 py-2.5 text-right font-medium">{t("ct.col.estUsd")}</th>
              <th className="px-3 py-2.5 text-right font-medium">{t("ct.col.actUsd")}</th>
              <th className="px-3 py-2.5 text-right font-medium">{t("ct.col.estTime")}</th>
              <th className="px-3 py-2.5 text-right font-medium">{t("ct.col.actTime")}</th>
              <th className="px-3 py-2.5 font-medium">{t("ct.col.basis")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/50">
            {est.rows.map((r, i) => {
              const first = !seen.has(r.stage);
              seen.add(r.stage);
              const a = first ? actual.get(r.stage) : undefined;
              const stat = first ? state.stats?.[r.stage] : undefined;
              const running = stat && !stat.endedAt;
              const over = a && r.priceKnown !== false && a.micros / 1_000_000 > r.costUsd * 1.5 && a.micros > 10_000;
              return (
                <tr key={`${r.stage}-${r.providerId ?? ""}-${i}`} className="hover:bg-panel-2/40">
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <StatusIcon status={r.done ? "done" : running ? "running" : "pending"} />
                      {t(stageKey(r.stage))}
                    </span>
                  </td>
                  <td data-label={t("ct.col.model")} className="px-3 py-2 text-muted">{providerText(locale, r)}</td>
                  <td data-label={t("ct.col.qty")} className="px-3 py-2 text-right whitespace-nowrap text-muted tabular-nums">
                    {r.quantity && r.unit ? quantityText(locale, r.quantity, r.unit, number) : "—"}
                  </td>
                  <td data-label={t("ct.col.estUsd")} className="px-3 py-2 text-right tabular-nums">{r.reason ? "—" : r.priceKnown === false ? t("limit.unpriced") : usd(r.costUsd)}</td>
                  <td
                    data-label={t("ct.col.actUsd")}
                    className={`px-3 py-2 text-right tabular-nums ${over ? "text-accent" : ""}`}
                    title={
                      a
                        ? t("ct.calls", {
                            calls: a.calls,
                            cache: a.cacheHits,
                            fail: a.failures,
                          })
                        : ""
                    }
                  >
                    {a ? (
                      <span className="inline-flex items-center gap-1">
                        {over && <AlertTriangle size={12} />}
                        {spentText(t, usd, a.micros / 1_000_000, a.unpriced)}
                        {a.failures > 0 && <span className="text-bad">{t("ct.failures", { n: a.failures })}</span>}
                      </span>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td data-label={t("ct.col.estTime")} className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{duration(r.seconds)}</td>
                  <td data-label={t("ct.col.actTime")} className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                    {stat?.durationMs !== undefined ? duration(stat.durationMs / 1000) : "—"}
                  </td>
                  <td data-label={t("ct.col.basis")} className="px-3 py-2 text-xs text-muted">{formatText(locale, r.basis)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {est.warnings.length > 0 && (
        <ul className="grid gap-1 rounded-xl border border-bad/40 bg-bad/8 px-4 py-3 text-sm text-bad">
          {est.warnings
            .map((w) => formatText(locale, w))
            .map((w) => (
              <li key={w} className="flex items-center gap-2">
                <AlertTriangle size={14} /> {w}
              </li>
            ))}
        </ul>
      )}

      {data.actual.byProvider.length > 0 && (
        <div className="grid gap-2">
          <div className="label">{t("costs.byProvider")}</div>
          <div className="flex flex-wrap gap-2 text-xs">
            {data.actual.byProvider.map((g) => (
              <span key={g.key} className="rounded-lg border border-line bg-panel-2 px-2.5 py-1.5 text-muted">
                {g.key}: <span className="font-medium text-white">{spentText(t, usd, g.micros / 1_000_000, g.unpriced)}</span> · {t("ct.callCount", { n: g.calls })}
                {g.calls > 0 &&
                  g.durationMs > 0 &&
                  t("ct.avg", {
                    time: duration(g.durationMs / g.calls / 1000),
                  })}
                {g.cacheHits > 0 && t("ct.cache", { n: g.cacheHits })}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
