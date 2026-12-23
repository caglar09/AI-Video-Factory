"use client";

import { MODELS_HREF } from "../lib/routes";
import { MISSING_MODEL_PREFIX, TOOL_FLOWS, taskById, type Billing, type ModelTaskId, type TaskView, type ToolId } from "@ys/core/model-tasks";
import { useEffect, useState } from "react";
import { useI18n } from "../app/locale-provider";
import type { MessageKey } from "../lib/i18n";

/** Bir aracın adımları ve her adımda şu an hangi modelin kullanılacağı (görev yönlendirmesiyle aynı çözümleme). */
export function ToolFlow({ tool }: { tool: ToolId }) {
  const { t } = useI18n();
  const [views, setViews] = useState<TaskView[]>();
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const body = (await (await fetch("/api/settings/routing")).json()) as { tasks?: TaskView[] };
        if (active) setViews(body.tasks ?? []);
      } catch {
        /* adım şeridi yalnız bilgi: yüklenemezse modeller "…" kalır */
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  const viewOf = (task?: ModelTaskId) => views?.find((v) => v.id === task);
  return (
    <details className="rounded-lg border border-line p-3 text-sm">
      <summary className="cursor-pointer font-medium">{t("flow.title")}</summary>
      <div className="mt-2 grid gap-2">
        {TOOL_FLOWS[tool].map((step, i) => {
          const view = viewOf(step.task);
          const task = step.task ? taskById(step.task) : undefined;
          return (
            <div key={step.key} className="grid gap-0.5">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-muted">{i + 1}.</span>
                <span className="font-medium">{t(`flow.${tool}.${step.key}.name` as MessageKey)}</span>
                {step.optional && <span className="text-xs text-muted">({t("flow.optional")})</span>}
                <span className="ml-auto text-xs">
                  {!task ? (
                    <span className="text-muted">{t("flow.local")}</span>
                  ) : !view ? (
                    <span className="text-muted">…</span>
                  ) : view.mixed ? (
                    <span className="text-muted">{t("route.mixed")}</span>
                  ) : view.model?.startsWith(MISSING_MODEL_PREFIX) ? (
                    <span className="text-muted">{t("route.unavailable")}</span>
                  ) : (
                    <span>
                      <code>{view.model ?? t("route.auto")}</code>{" "}
                      <span className="text-muted">
                        {t(`source.${view.source}` as MessageKey)}
                        {view.billing ? ` · ${t(`billing.${view.billing as Billing}` as MessageKey)}` : ""}
                      </span>
                    </span>
                  )}
                </span>
              </div>
              <p className="text-xs text-muted">{t(`flow.${tool}.${step.key}.what` as MessageKey)}</p>
            </div>
          );
        })}
      </div>
      <a className="mt-2 inline-block text-xs text-accent underline" href={MODELS_HREF}>{t("flow.change")}</a>
    </details>
  );
}
