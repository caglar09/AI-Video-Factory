"use client";

import { CAPABILITY_TERMS, MODEL_TASKS, type Billing, type ModelTask, type ModelTaskId, type RoutingSettings, type TaskView } from "@ys/core/model-tasks";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { MessageKey } from "../../lib/i18n";
import { useI18n } from "../locale-provider";
import { ModelPicker, type PickerOption } from "./model-picker";

export interface RoutingSummary {
  routing: RoutingSettings;
  llmOptions: (PickerOption & { billing: Billing })[];
  mediaOptions: Record<string, { id: string; label: string; group: string; billing: Billing; local: boolean }[]>;
  tasks: TaskView[];
}

const SLOTS = 3; // birincil + 2 yedek

/** "Hangi görev hangi modelle çalışsın" ekranı: sade adlar, terim açıklamaları, sıralı yedekler, ücretli yedek izni. */
export function TaskRouting({ initial, onGoProviders }: { initial?: RoutingSummary; onGoProviders?: () => void }) {
  const { t } = useI18n();
  const [data, setData] = useState<RoutingSummary | undefined>(initial);
  const [draft, setDraft] = useState<RoutingSettings>(initial?.routing ?? { tasks: {} });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (initial) return;
    let active = true;
    void (async () => {
      try {
        const body = (await (await fetch("/api/settings/routing")).json()) as RoutingSummary;
        if (!active || !body.tasks) return;
        setData(body);
        setDraft(body.routing);
      } catch {
        /* yüklenemezse "yükleniyor" kalır */
      }
    })();
    return () => {
      active = false;
    };
  }, [initial]);

  const setSlot = useCallback((id: ModelTaskId, slot: number, value: string) => {
    setNote("");
    setDraft((cur) => {
      const old = cur.tasks[id] ?? { models: [], allowPaidFallback: false };
      const slots = Array.from({ length: SLOTS }, (_, i) => old.models[i] ?? "");
      slots[slot] = value;
      const models = slots.filter(Boolean);
      const tasks = { ...cur.tasks };
      if (!models.length) delete tasks[id];
      else tasks[id] = { ...old, models };
      return { tasks };
    });
  }, []);

  const setPaid = useCallback((id: ModelTaskId, allow: boolean) => {
    setNote("");
    // Anahtar yalnız yedek seçilmiş (yani kayıtlı) bir görevde görünür.
    setDraft((cur) => ({ tasks: { ...cur.tasks, [id]: { ...cur.tasks[id]!, allowPaidFallback: allow } } }));
  }, []);

  const save = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/settings/routing", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(draft) });
      const body = (await res.json()) as RoutingSummary & { error?: string };
      if (!res.ok) {
        setNote(body.error ?? "");
        return;
      }
      setData(body);
      setDraft(body.routing);
      setNote(t("route.saved"));
    } finally {
      setBusy(false);
    }
  };

  const billingOf = useMemo(() => {
    const map = new Map<string, Billing>();
    for (const o of data?.llmOptions ?? []) map.set(o.value, o.billing);
    for (const list of Object.values(data?.mediaOptions ?? {})) for (const o of list) map.set(o.id, o.billing);
    return (id: string): Billing => map.get(id) ?? "paid";
  }, [data]);

  if (!data) return <p className="text-sm text-muted">{t("flow.loading")}</p>;

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">{t("route.intro")}</p>
      <p className="text-xs text-muted">{t("route.fromCatalog")}</p>
      <details className="card p-3 text-sm" open>
        <summary className="cursor-pointer font-medium">{t("route.glossary")}</summary>
        <dl className="mt-2 grid gap-2">
          {CAPABILITY_TERMS.map((c) => (
            <div key={c}>
              <dt className="font-medium">{t(`cap.${c}.name` as MessageKey)}</dt>
              <dd className="text-muted">{t(`cap.${c}.what` as MessageKey)}</dd>
            </div>
          ))}
        </dl>
      </details>
      {(MODEL_TASKS as readonly ModelTask[]).map((task) => {
        const id = task.id as ModelTaskId;
        const view = data.tasks.find((v) => v.id === id);
        const route = draft.tasks[id];
        const models = route?.models ?? [];
        const terms = task.kind === "media" ? task.capabilities : task.vision ? (["llm", "vision"] as const) : (["llm"] as const);
        const paidBlocked = models.slice(1).some((m) => billingOf(m) === "paid") && !route?.allowPaidFallback;
        return (
          <section key={id} className="card grid gap-3 p-4" aria-labelledby={`task-${id}`}>
            <div>
              <h3 id={`task-${id}`} className="font-medium">{t(`task.${id}.name` as MessageKey)}</h3>
              <p className="text-sm text-muted">{t(`task.${id}.what` as MessageKey)}</p>
              <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted">
                <span className="rounded border border-line px-1.5 py-0.5">{t(task.kind === "llm" ? "route.kind.llm" : "route.kind.media")}</span>
                <span>{t("route.usedBy")}:</span>
                {task.tools.map((tool) => (
                  <span key={tool} className="rounded bg-panel-2 px-1.5 py-0.5">{tool}</span>
                ))}
              </p>
            </div>
            <ul className="grid gap-1 text-xs text-muted">
              {terms.map((c) => (
                <li key={c}>
                  <span className="font-medium text-white">{t(`cap.${c}.name` as MessageKey)}</span>: {t(`cap.${c}.what` as MessageKey)}
                </li>
              ))}
            </ul>
            {task.kind === "media" && (data.mediaOptions[id] ?? []).length === 0 && (
              <p className="text-xs text-amber-400">
                {t("route.noModels")}{" "}
                {onGoProviders && <button type="button" className="underline" onClick={onGoProviders}>{t("cat.goProviders")}</button>}
              </p>
            )}
            <div className="grid gap-2 md:grid-cols-3">
              {Array.from({ length: SLOTS }, (_, slot) => {
                const label = slot === 0 ? t("route.primary") : t("route.fallback", { n: slot });
                const value = models[slot] ?? "";
                return (
                  <div key={slot}>
                    <label className="label" htmlFor={`slot-${id}-${slot}`}>{label}</label>
                    <ModelPicker
                      id={`slot-${id}-${slot}`}
                      value={value}
                      options={task.kind === "llm" ? data.llmOptions : (data.mediaOptions[id] ?? []).map((o) => ({ value: o.id, label: `${o.label} · ${t(`billing.${o.billing}` as MessageKey)}`, group: o.group }))}
                      defaultLabel={slot === 0 ? t("route.auto") : t("route.none")}
                      onChange={(v) => setSlot(id, slot, v)}
                    />
                  </div>
                );
              })}
            </div>
            {models.length > 1 && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={Boolean(route?.allowPaidFallback)} onChange={(e) => setPaid(id, e.target.checked)} />
                <span>
                  {t("route.allowPaid")}
                  <span className="block text-xs text-muted">{t("route.allowPaid.hint")}</span>
                </span>
              </label>
            )}
            {paidBlocked && <p className="text-xs text-amber-400">{t("route.paidBlocked")}</p>}
            {view && (
              <p className="text-xs text-muted">
                {t("route.effective")}:{" "}
                {view.mixed ? t("route.mixed") : `${view.model ?? t("route.auto")} (${t(`source.${view.source}` as MessageKey)}${view.billing ? `, ${t(`billing.${view.billing}` as MessageKey)}` : ""})`}
              </p>
            )}
          </section>
        );
      })}
      <div className="flex items-center gap-3">
        <button className="btn" disabled={busy} onClick={save}>{t("route.save")}</button>
        {note && <span role="status" className="text-sm text-muted">{note}</span>}
      </div>
    </div>
  );
}
