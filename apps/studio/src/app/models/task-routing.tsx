"use client";

import { CAPABILITY_TERMS, MODEL_TASKS, type Billing, type ModelTask, type ModelTaskId, type RoutingSettings, type TaskView } from "@ys/core/model-tasks";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import type { MessageKey } from "../../lib/i18n";
import { CONNECTIONS_HREF } from "../../lib/routes";
import { useI18n } from "../locale-provider";
import type { PickerOption } from "./model-picker";

export interface RoutingSummary {
  routing: RoutingSettings;
  llmOptions: (PickerOption & { billing: Billing })[];
  mediaOptions: Record<string, { id: string; label: string; group: string; billing: Billing; local: boolean }[]>;
  tasks: TaskView[];
}

const SLOTS = 3; // birincil + 2 yedek

/** Sağlayıcı seç → o sağlayıcının modellerinden seç. Değer katalog model kimliğidir (yönlendirmeye yazılan). */
function SlotPicker({ id, value, options, emptyLabel, providerLabel, modelLabel, onChange }: {
  id: string;
  value: string;
  options: PickerOption[];
  emptyLabel: string;
  providerLabel: string;
  modelLabel: string;
  onChange: (value: string) => void;
}) {
  const groups = useMemo(() => [...new Set(options.map((o) => o.group))], [options]);
  const known = options.find((o) => o.value === value)?.group;
  const [picked, setPicked] = useState(known ?? "");
  const group = known ?? picked;
  return (
    <div className="grid gap-1">
      <select id={`${id}-provider`} aria-label={providerLabel} className="field py-1 text-xs" value={group} onChange={(e) => { setPicked(e.target.value); onChange(""); }}>
        <option value="">{emptyLabel}</option>
        {groups.map((g) => <option key={g} value={g}>{g}</option>)}
      </select>
      {group && (
        <select id={id} aria-label={modelLabel} className="field py-1 text-xs" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{modelLabel}…</option>
          {options.filter((o) => o.group === group).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </div>
  );
}

/** "Hangi görev hangi modelle çalışsın" ekranı: sade adlar, terim açıklamaları, sıralı yedekler, ücretli yedek izni. */
export function TaskRouting({ initial }: { initial?: RoutingSummary }) {
  const { t } = useI18n();
  const [data, setData] = useState<RoutingSummary | undefined>(initial);
  const [moreOpen, setMoreOpen] = useState<Set<string>>(new Set());
  const toggleMore = (id: string) =>
    setMoreOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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
      <details className="card p-3 text-sm">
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
      {(["llm", "media"] as const).map((kind) => (
        <section key={kind} className="card overflow-x-auto p-0" aria-label={t(kind === "llm" ? "route.group.llm" : "route.group.media")}>
          <h3 className="border-b border-line px-3 py-2 text-sm font-semibold">{t(kind === "llm" ? "route.group.llm" : "route.group.media")}</h3>
          <table className="w-full min-w-[880px] text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="w-[22%] px-3 py-2">{t("route.col.task")}</th>
                <th className="px-2 py-2">{t("route.primary")}</th>
                <th className="px-2 py-2">{t("route.fallback", { n: 1 })}</th>
                <th className="px-2 py-2">{t("route.fallback", { n: 2 })}</th>
              </tr>
            </thead>
            <tbody>
              {(MODEL_TASKS as readonly ModelTask[]).filter((task) => task.kind === kind).map((task) => {
                const id = task.id as ModelTaskId;
                const view = data.tasks.find((v) => v.id === id);
                const route = draft.tasks[id];
                const models = route?.models ?? [];
                const terms = task.kind === "media" ? task.capabilities : task.vision ? (["llm", "vision"] as const) : (["llm"] as const);
                const paidBlocked = models.slice(1).some((m) => billingOf(m) === "paid") && !route?.allowPaidFallback;
                const options: PickerOption[] =
                  task.kind === "llm"
                    ? data.llmOptions
                    : (data.mediaOptions[id] ?? []).map((o) => ({ value: o.id, label: `${o.label} · ${t(`billing.${o.billing}` as MessageKey)}`, group: o.group }));
                return (
                  <Fragment key={id}>
                  <tr className="border-t border-line/50 align-top" aria-labelledby={`task-${id}`}>
                    <td className="px-3 py-2">
                      <div id={`task-${id}`} className="font-medium">{t(`task.${id}.name` as MessageKey)}</div>
                      <div className="mt-0.5 text-xs text-muted">
                        {view && (view.mixed ? t("route.mixed") : `${view.model ?? t("route.auto")} (${t(`source.${view.source}` as MessageKey)}${view.billing ? `, ${t(`billing.${view.billing}` as MessageKey)}` : ""})`)}
                      </div>
                      <button
                        type="button"
                        className="mt-1 text-xs text-muted underline"
                        aria-expanded={moreOpen.has(id)}
                        aria-controls={`more-${id}`}
                        onClick={() => toggleMore(id)}
                      >
                        {moreOpen.has(id) ? "▾" : "▸"} {t("route.more")}
                      </button>
                      {task.kind === "media" && options.length === 0 && (
                        <p className="mt-1 text-xs text-amber-400">
                          {t("route.noModels")}{" "}
                          <Link className="underline" href={CONNECTIONS_HREF}>{t("cat.goProviders")}</Link>
                        </p>
                      )}
                    </td>
                    {Array.from({ length: SLOTS }, (_, slot) => (
                      <td key={slot} className="px-2 py-2">
                        <SlotPicker
                          id={`slot-${id}-${slot}`}
                          value={models[slot] ?? ""}
                          options={options}
                          emptyLabel={slot === 0 ? t("route.auto") : t("route.none")}
                          providerLabel={t("route.provider")}
                          modelLabel={t("route.model")}
                          onChange={(v) => setSlot(id, slot, v)}
                        />
                      </td>
                    ))}
                  </tr>
                  {moreOpen.has(id) && (
                    <tr id={`more-${id}`} className="bg-panel-2/30 text-xs text-muted">
                      <td colSpan={4} className="px-3 pb-3">
                        <p>{t(`task.${id}.what` as MessageKey)}</p>
                        <p className="mt-1 flex flex-wrap items-center gap-1">
                          <span className="rounded border border-line px-1.5 py-0.5">{t(task.kind === "llm" ? "route.kind.llm" : "route.kind.media")}</span>
                          <span>{t("route.usedBy")}:</span>
                          {task.tools.map((tool) => <span key={tool} className="rounded bg-panel px-1.5 py-0.5">{tool}</span>)}
                        </p>
                        <ul className="mt-1 grid gap-1 sm:grid-cols-2">
                          {terms.map((c) => (
                            <li key={c}><span className="font-medium text-white">{t(`cap.${c}.name` as MessageKey)}</span>: {t(`cap.${c}.what` as MessageKey)}</li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  )}
                  {models.length > 1 && (
                    <tr>
                      <td />
                      <td colSpan={3} className="px-2 pb-2">
                        <label className="flex items-start gap-2 text-xs">
                          <input type="checkbox" checked={Boolean(route?.allowPaidFallback)} onChange={(e) => setPaid(id, e.target.checked)} />
                          <span>
                            {t("route.allowPaid")} <span className="text-muted">{t("route.allowPaid.hint")}</span>
                            {paidBlocked && <span className="block text-amber-400">{t("route.paidBlocked")}</span>}
                          </span>
                        </label>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
      <div className="flex items-center gap-3">
        <button className="btn" disabled={busy} onClick={save}>{t("route.save")}</button>
        {note && <span role="status" className="text-sm text-muted">{note}</span>}
      </div>
    </div>
  );
}
