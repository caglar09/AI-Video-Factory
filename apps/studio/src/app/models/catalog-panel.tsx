"use client";

import type { ModelCatalog } from "@ys/core/model-catalog";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CAPABILITY_TERMS } from "@ys/core/model-tasks";
import type { MessageKey } from "../../lib/i18n";
import { CONNECTIONS_HREF } from "../../lib/routes";
import { useI18n } from "../locale-provider";
import { authHint, useCatalog } from "./use-catalog";

const CAPS = ["llm", "vision", "t2i", "i2i_multiref", "tts_timestamps", "tts", "stt", "i2v"] as const;

/** Adım 2: tüm sağlayıcılardaki modellerin tek tablosu; görev yönlendirmesi yalnız buradan seçer. */
export function CatalogPanel({ initial }: { initial?: ModelCatalog }) {
  const { t } = useI18n();
  const capName = (c: string) => ((CAPABILITY_TERMS as readonly string[]).includes(c) ? t(`cap.${c}.name` as MessageKey) : c);
  const { catalog, error, reload } = useCatalog(initial);
  const [cap, setCap] = useState("");
  const [provider, setProvider] = useState("");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string>();
  const [failed, setFailed] = useState<Record<string, string>>({});

  const rows = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return (catalog?.models ?? []).filter(
      (m) => (!cap || m.capabilities.includes(cap)) && (!provider || m.providerId === provider) && words.every((w) => `${m.name} ${m.providerLabel} ${m.id}`.toLowerCase().includes(w)),
    );
  }, [catalog, cap, provider, query]);

  const discover = async (instanceId: string, providerId: string) => {
    setBusy(providerId);
    try {
      const res = await fetch("/api/settings/openai-providers/probe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ instanceId }) });
      const body = (await res.json().catch(() => ({}))) as { models?: unknown[]; error?: string };
      setFailed((cur) => ({ ...cur, [providerId]: res.ok ? "" : authHint(body.error ?? String(res.status), t("prov.keyHint")) }));
      setFound((cur) => ({ ...cur, [providerId]: (body.models ?? []).filter((m): m is string => typeof m === "string") }));
    } finally {
      setBusy(undefined);
      void reload();
    }
  };

  if (error) return <p className="text-sm text-bad" role="alert">{t("prov.loadFailed")}</p>;
  if (!catalog) return <p className="text-sm text-muted">{t("flow.loading")}</p>;
  const openai = catalog.providers.flatMap((p) => (p.probe?.type === "openai" ? [{ p, instanceId: p.probe.instanceId }] : []));

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">{t("cat.intro")}</p>
      <div className="flex flex-wrap gap-2">
        <input type="search" className="field w-56" aria-label={t("models.search")} placeholder={t("models.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="field w-56" aria-label={t("cat.filter.cap")} value={cap} onChange={(e) => setCap(e.target.value)}>
          <option value="">{t("cat.filter.allCaps")}</option>
          {CAPS.map((c) => <option key={c} value={c}>{capName(c)}</option>)}
        </select>
        <select className="field w-56" aria-label={t("cat.filter.provider")} value={provider} onChange={(e) => setProvider(e.target.value)}>
          <option value="">{t("cat.filter.allProviders")}</option>
          {catalog.providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </div>
      {catalog.models.length === 0 ? (
        <p className="text-sm text-muted">{t("cat.empty")} <Link className="text-accent underline" href={CONNECTIONS_HREF}>{t("cat.goProviders")}</Link></p>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="kit-cards w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="px-3 py-2">{t("cat.col.model")}</th>
                <th className="px-3 py-2">{t("cat.col.provider")}</th>
                <th className="px-3 py-2">{t("cat.col.caps")}</th>
                <th className="px-3 py-2">{t("cat.col.price")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id} className="border-t border-line/50">
                  <td className="px-3 py-1.5"><code>{m.name}</code></td>
                  <td data-label={t("cat.col.provider")} className="px-3 py-1.5">{m.providerLabel}</td>
                  <td data-label={t("cat.col.caps")} className="px-3 py-1.5 text-xs text-muted">{m.capabilities.map((c) => capName(c)).join(", ")}</td>
                  <td data-label={t("cat.col.price")} className="px-3 py-1.5 text-xs">{t(`billing.${m.billing}` as MessageKey)}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td className="px-3 py-3 text-muted" colSpan={4}>{t("models.noMatch")}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {openai.length > 0 && (
        <section className="card grid gap-2 p-4">
          <h3 className="font-medium">{t("cat.discover.title")}</h3>
          <p className="text-xs text-muted">{t("cat.discover.hint")}</p>
          {openai.map(({ p, instanceId }) => {
            const list = found[p.id];
            const known = new Set(catalog.models.filter((m) => m.providerId === p.id).map((m) => m.name));
            return (
              <div key={p.id} className="grid gap-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm">{p.label}</span>
                  <button type="button" className="btn-ghost py-1 text-xs" disabled={busy === p.id} onClick={() => void discover(instanceId, p.id)}>
                    {t(busy === p.id ? "config.action.testing" : "prov.discover")}
                  </button>
                </div>
                {failed[p.id] && <p role="alert" className="text-xs text-bad">{failed[p.id]}</p>}
                {list && !failed[p.id] && (
                  <ul className="flex flex-wrap gap-1 text-xs">
                    {list.length === 0 && <li className="text-muted">{t("cat.discover.none")}</li>}
                    {list.map((id) => (
                      <li key={id} className={`rounded px-1.5 py-0.5 ${known.has(id) ? "bg-ok/15" : "bg-panel-2"}`}>{id}{known.has(id) ? " ✓" : ""}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
