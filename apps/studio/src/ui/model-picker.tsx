"use client";

import { useEffect, useState } from "react";
import { MODEL_CHOICES, type AgentRole } from "@ys/core";
import { useI18n } from "../app/locale-provider";

interface ProviderOption { id: string; local: boolean; billing: "free" | "subscription" | "paid"; price: { unit: string; usd?: number }; verified: boolean; priceSource?: { url: string } }
interface Options {
  providers: ProviderOption[];
  unavailable: string[];
  agentChoices?: string[];
  effectiveDefaults?: Record<string, string>;
}

export function ModelPicker({ capability, providerId, onProviderChange, roles = [], agentModels = {}, onAgentModelChange }:
  { capability?: string; providerId?: string; onProviderChange?: (id: string) => void; roles?: AgentRole[]; agentModels?: Partial<Record<AgentRole, string>>; onAgentModelChange?: (role: AgentRole, model: string) => void }) {
  const { t, locale } = useI18n();
  const [options, setOptions] = useState<Options>();
  useEffect(() => {
    if (!capability && roles.length === 0) return;
    let active = true;
    void fetch(`/api/model-options?capability=${encodeURIComponent(capability ?? "")}&locale=${locale}`).then((response) => response.json()).then((body: Partial<Options>) => {
      if (active) setOptions({ providers: body.providers ?? [], unavailable: body.unavailable ?? [], agentChoices: body.agentChoices, effectiveDefaults: body.effectiveDefaults });
    }).catch(() => {});
    return () => { active = false; };
  }, [capability, locale, roles.length]);
  const price = (row: ProviderOption) => row.price.unit === "free" ? t("modelPicker.free") : row.price.usd === undefined ? row.price.unit : `$${row.price.usd}/${row.price.unit === "per_output" ? t("modelPicker.output") : row.price.unit}`;
  const modelList = options?.agentChoices?.length ? options.agentChoices : MODEL_CHOICES;
  return <fieldset className="grid gap-3 rounded-lg border border-line p-3"><legend className="label">{t("modelPicker.title")}</legend>
    {capability && onProviderChange && <div><label className="label" htmlFor={`provider-${capability}`}>{t("modelPicker.provider")}</label><select id={`provider-${capability}`} className="field" value={providerId ?? ""} onChange={(event) => onProviderChange(event.target.value)}>
      <option value="">{t("modelPicker.auto")}</option>{options?.providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.id} · {price(provider)} · {provider.verified ? t("modelPicker.verified") : t("modelPicker.unverified")} · {t(`modelPicker.${provider.billing}`)}</option>)}
    </select>{providerId && options?.providers.find((provider) => provider.id === providerId)?.priceSource?.url && <a className="text-xs text-accent underline" href={options.providers.find((provider) => provider.id === providerId)?.priceSource?.url} target="_blank" rel="noreferrer">{t("modelPicker.priceSource")}</a>}
    {options?.unavailable.length ? <details className="mt-1 text-xs text-muted"><summary>{t("modelPicker.unavailable")}</summary><ul>{options.unavailable.map((reason, index) => <li key={index}>{reason}</li>)}</ul></details> : null}</div>}
    {roles.map((role) => {
      const def = options?.effectiveDefaults?.[role];
      return <div key={role}><label className="label" htmlFor={`agent-${role}`}>{t("modelPicker.agent", { role })}</label><select id={`agent-${role}`} className="field" value={agentModels[role] ?? ""} onChange={(event) => onAgentModelChange?.(role, event.target.value)}><option value="">{def ? `${t("modelPicker.auto")} (${def})` : t("modelPicker.auto")}</option>{modelList.map((model) => <option key={model} value={model}>{model}</option>)}</select></div>;
    })}
  </fieldset>;
}
