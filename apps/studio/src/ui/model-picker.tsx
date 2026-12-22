"use client";

import { useEffect, useState } from "react";
import { MODEL_CHOICES, taskOfRole, type AgentRole } from "@ys/core";
import type { MessageKey } from "../lib/i18n";
import { useI18n } from "../app/locale-provider";

interface ProviderOption { id: string; name?: string; group?: string; local: boolean; billing: "free" | "subscription" | "paid" | "unknown"; price: { unit: string; usd?: number }; verified: boolean; priceSource?: { url: string } }
interface Options {
  providers: ProviderOption[];
  unavailable: string[];
  agentChoices?: string[];
  agentOptions?: { value: string; label: string; group: string }[];
  effectiveDefaults?: Record<string, string>;
}

/** Rolün kısa adı: "models.role.<rol>" metninin iki noktadan önceki kısmı. */
export function plainRoleName(role: AgentRole, t: (key: MessageKey) => string): string {
  return t(`models.role.${role}` as MessageKey).split(":")[0]!.trim();
}

/** Rolün düz dildeki adı: görevin adı; aynı görevde birden çok rol varsa rolün kendi kısa adı ("Yönetmen", iki noktadan önceki kısım). */
export function roleName(role: AgentRole, all: readonly AgentRole[], t: (key: MessageKey) => string): string {
  const task = taskOfRole(role);
  const name = t(`task.${task.id}.name` as MessageKey);
  if (all.filter((other) => taskOfRole(other).id === task.id).length <= 1) return name;
  return plainRoleName(role, t);
}

/** Boş seçim ("Otomatik") rolü haritadan siler; sunucuya boş model gitmez. */
export function withRoleModel<M extends string>(current: Partial<Record<AgentRole, M>>, role: AgentRole, model: string): Partial<Record<AgentRole, M>> {
  if (model) return { ...current, [role]: model as M };
  const { [role]: _removed, ...rest } = current;
  return rest;
}

function groupBy<T>(items: T[], key: (item: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const item of items) map.set(key(item), [...(map.get(key(item)) ?? []), item]);
  return [...map];
}

export function ModelPicker({ note, capability, providerId, onProviderChange, roles = [], agentModels = {}, onAgentModelChange }:
  { note?: string; capability?: string; providerId?: string; onProviderChange?: (id: string) => void; roles?: AgentRole[]; agentModels?: Partial<Record<AgentRole, string>>; onAgentModelChange?: (role: AgentRole, model: string) => void }) {
  const { t, locale } = useI18n();
  const [options, setOptions] = useState<Options>();
  useEffect(() => {
    if (!capability && roles.length === 0) return;
    let active = true;
    void fetch(`/api/model-options?capability=${encodeURIComponent(capability ?? "")}&locale=${locale}`).then((response) => response.json()).then((body: Partial<Options>) => {
      if (active) setOptions({ providers: body.providers ?? [], unavailable: body.unavailable ?? [], agentChoices: body.agentChoices, agentOptions: body.agentOptions, effectiveDefaults: body.effectiveDefaults });
    }).catch(() => {});
    return () => { active = false; };
  }, [capability, locale, roles.length]);
  const price = (row: ProviderOption) => row.price.unit === "free" ? t("modelPicker.free") : row.price.unit === "unknown" ? t("modelPicker.unknownPrice") : row.price.usd === undefined ? row.price.unit : `$${row.price.usd}/${row.price.unit === "per_output" ? t("modelPicker.output") : row.price.unit}`;
  const modelList = options?.agentChoices?.length ? options.agentChoices : MODEL_CHOICES;
  const flat = options?.agentOptions?.length ? options.agentOptions : modelList.map((m) => ({ value: m as string, label: m as string, group: "Claude" }));
  const groupedModels = groupBy(flat, (o) => o.group);
  // Kapalı bölümün başlığı, seçim yapıldıysa kaç seçim olduğunu söyler.
  const chosen = (providerId ? 1 : 0) + roles.filter((role) => agentModels[role]).length;
  // Model ve yapay zekâ seçimi ilk bakışta gerekmez: kapalı gelir, "Otomatik" önerilen seçimdir.
  return <details className="rounded-lg border border-line p-3"><summary className="label cursor-pointer">{t("modelPicker.title")} · {chosen > 0 ? t("modelPicker.selected", { n: chosen }) : t("modelPicker.advanced")}</summary><fieldset className="mt-3 grid gap-3"><legend className="sr-only">{t("modelPicker.title")}</legend>
    {capability && onProviderChange && <div><label className="label" htmlFor={`provider-${capability}`}>{t("modelPicker.provider")}</label><select id={`provider-${capability}`} className="field" value={providerId ?? ""} onChange={(event) => onProviderChange(event.target.value)}>
      <option value="">{t("modelPicker.auto")}</option>{providerId && options && !options.providers.some((p) => p.id === providerId) && <option value={providerId} disabled>{providerId} · {t("modelPicker.notAvailable")}</option>}{groupBy(options?.providers ?? [], (p) => p.group ?? p.id).map(([group, list]) => <optgroup key={group} label={group}>{list.map((provider) => <option key={provider.id} value={provider.id}>{provider.name ?? provider.id} · {price(provider)} · {provider.verified ? t("modelPicker.verified") : t("modelPicker.unverified")} · {t(`modelPicker.${provider.billing}`)}</option>)}</optgroup>)}
    </select>{providerId && options?.providers.find((provider) => provider.id === providerId)?.priceSource?.url && <a className="text-xs text-accent underline" href={options.providers.find((provider) => provider.id === providerId)?.priceSource?.url} target="_blank" rel="noreferrer">{t("modelPicker.priceSource")}</a>}
    {options?.unavailable.length ? <details className="mt-1 text-xs text-muted"><summary>{t("modelPicker.unavailable")}</summary><ul>{options.unavailable.map((reason, index) => <li key={index}>{reason}</li>)}</ul></details> : null}</div>}
    {roles.map((role) => {
      const def = options?.effectiveDefaults?.[role];
      return <div key={role}><label className="label" htmlFor={`agent-${role}`}>{t("modelPicker.agent", { role: roleName(role, roles, t) })}</label><select id={`agent-${role}`} className="field" value={agentModels[role] ?? ""} onChange={(event) => onAgentModelChange?.(role, event.target.value)}><option value="">{def ? `${t("modelPicker.auto")} (${def})` : t("modelPicker.auto")}</option>{groupedModels.map(([group, list]) => <optgroup key={group} label={group}>{list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup>)}</select></div>;
    })}
    {note && <p className="text-xs text-muted">{note}</p>}
  </fieldset></details>;
}
