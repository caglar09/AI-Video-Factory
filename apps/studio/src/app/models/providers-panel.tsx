"use client";

import type { CatalogProvider, ModelCatalog } from "@ys/core/model-catalog";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CAPABILITY_TERMS } from "@ys/core/model-tasks";
import type { MessageKey } from "../../lib/i18n";
import { useI18n } from "../locale-provider";

type Probe = { ok: boolean; text: string };

/** 401/403 geldiyse en olası neden: anahtar girilmemiş. Hatanın yanına ne yapılacağı eklenir. */
export const authHint = (error: string, hint: string): string => (/\b(401|403)\b|authentication|unauthorized/i.test(error) ? `${error} ${hint}` : error);

/** Katalog yükleyici: Sağlayıcılar ve Model kataloğu sekmeleri aynı veriyi gösterir. */
export function useCatalog(initial?: ModelCatalog) {
  const [catalog, setCatalog] = useState<ModelCatalog | undefined>(initial);
  const [error, setError] = useState(false);
  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/catalog");
      if (!res.ok) throw new Error(String(res.status));
      setCatalog((await res.json()) as ModelCatalog);
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    if (!initial) void reload();
  }, [initial, reload]);
  return { catalog, error, reload };
}

/** Adım 1: sağlayıcıları tek listede yönet (durum, tür, test, model sayısı); ayrıntılı düzenleme altta açılır. */
export function ProvidersPanel({ initial, children }: { initial?: ModelCatalog; children: ReactNode }) {
  const { t } = useI18n();
  const capName = (c: string) => ((CAPABILITY_TERMS as readonly string[]).includes(c) ? t(`cap.${c}.name` as MessageKey) : c);
  const { catalog, error, reload } = useCatalog(initial);
  const [probes, setProbes] = useState<Record<string, Probe>>({});
  const [busy, setBusy] = useState<string>();
  const [editOpen, setEditOpen] = useState(false);

  const test = async (id: string, probe: NonNullable<CatalogProvider["probe"]>) => {
    setBusy(id);
    try {
      const res = await fetch(probe.type === "target" ? "/api/settings/test" : "/api/settings/openai-providers/probe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(probe.type === "target" ? { target: probe.target } : { instanceId: probe.instanceId }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: string; detail?: string; models?: unknown[]; error?: string };
      if (!res.ok) setProbes((cur) => ({ ...cur, [id]: { ok: false, text: authHint(body.error ?? String(res.status), t("prov.keyHint")) } }));
      else if (probe.type === "target") setProbes((cur) => ({ ...cur, [id]: { ok: body.status === "ok", text: body.detail ?? "" } }));
      else setProbes((cur) => ({ ...cur, [id]: { ok: true, text: t("prov.discovered", { n: String(body.models?.length ?? 0) }) } }));
    } finally {
      setBusy(undefined);
      void reload();
    }
  };

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">{t("prov.intro")}</p>
      {error && <p className="text-sm text-bad" role="alert">{t("prov.loadFailed")}</p>}
      {!catalog && !error && <p className="text-sm text-muted">{t("flow.loading")}</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {catalog?.providers.map((p) => {
          const tone = p.ready ? "text-ok" : p.enabled ? "text-warn" : "text-muted";
          const probe = probes[p.id];
          return (
            <section key={p.id} className="card grid gap-2 p-4" aria-label={p.label}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{p.label}</h3>
                <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 text-[11px] text-muted">{t(`billing.${p.billing}` as MessageKey)}</span>
                <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 text-[11px] text-muted">{t(`prov.kind.${p.kind}` as MessageKey)}</span>
                <span className={`ml-auto text-xs font-medium ${tone}`}>{t(p.ready ? "config.status.ready" : p.enabled ? "config.status.missing" : "config.status.off")}</span>
              </div>
              <p className="text-xs text-muted">
                {t("prov.models", { n: String(p.modelCount) })}
                {p.capabilities.length > 0 && ` · ${p.capabilities.map((c) => capName(c)).join(", ")}`}
              </p>
              {probe && <p role="status" className={`text-xs ${probe.ok ? "text-ok" : "text-bad"}`}>{probe.text}</p>}
              <div className="flex gap-2">
                {p.probe && (
                  <button type="button" className="btn-ghost py-1 text-xs" disabled={busy === p.id} onClick={() => void test(p.id, p.probe!)}>
                    {t(busy === p.id ? "config.action.testing" : p.probe.type === "openai" ? "prov.discover" : "config.action.test")}
                  </button>
                )}
                <button type="button" className="btn-ghost py-1 text-xs" onClick={() => setEditOpen(true)}>{t("prov.edit")}</button>
              </div>
            </section>
          );
        })}
      </div>
      <details className="card p-3" open={editOpen} onToggle={(e) => setEditOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary className="cursor-pointer font-medium">{t("prov.manage")}</summary>
        <p className="mt-1 text-xs text-muted">{t("prov.manage.hint")}</p>
        <div className="mt-3">{children}</div>
      </details>
    </div>
  );
}
