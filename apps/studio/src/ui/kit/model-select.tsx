"use client";

import { MODEL_CHOICES, type AgentRole, type Capability } from "@ys/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../app/locale-provider";
import { SecimKutusu } from "./select-box";

/** Boş metin "Otomatik" demektir: model için servis kendisi seçer, yedek için görevin sırası geçerlidir. */
export interface ModelValue { model: string; backup: string }

interface Choice { value: string; label: string; group: string }
interface Answer {
  providers?: { id: string; name?: string; group?: string }[];
  agentOptions?: Choice[];
  effectiveDefaults?: Record<string, string>;
}

type Target = { capability: Capability; role?: never } | { role: AgentRole; capability?: never };

/** /api/model-options cevabını tek listeye çevirir: medya işinde servisler, yazı işinde modeller. */
function choicesOf(answer: Answer, capability: Capability | undefined): Choice[] {
  if (capability) return (answer.providers ?? []).map((p) => ({ value: p.id, label: p.name ?? p.id, group: p.group ?? p.name ?? p.id }));
  return answer.agentOptions?.length ? answer.agentOptions : MODEL_CHOICES.map((model) => ({ value: model, label: model, group: "Claude" }));
}

function Options({ choices }: { choices: Choice[] }) {
  return [...Map.groupBy(choices, (choice) => choice.group)].map(([group, list]) => (
    <optgroup key={group} label={group}>{list.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</optgroup>
  ));
}

/** Bir işin modeli ve olmazsa denenecek yedeği. capability (resim, ses, klip) ya da role (yazı işi) verilir. */
export function ModelSecici({ capability, role, value, onChange, label, part }: Target & { value: ModelValue; onChange: (value: ModelValue) => void; label?: string; part?: string }) {
  const { t, locale } = useI18n();
  const [loaded, setLoaded] = useState<{ choices: Choice[]; auto?: string }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    void (async () => {
      try {
        const response = await fetch(`/api/model-options?capability=${encodeURIComponent(capability ?? "")}&locale=${locale}`);
        if (!response.ok) throw new Error(String(response.status));
        const answer = (await response.json()) as Answer;
        const choices = choicesOf(answer, capability);
        const auto = role && answer.effectiveDefaults?.[role];
        if (live) setLoaded({ choices, auto: choices.find((choice) => choice.value === auto)?.label ?? auto });
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => { live = false; };
  }, [capability, role, locale]);

  const choices = loaded?.choices ?? [];
  // Kayıtlı seçim listede yoksa sessizce silinmez; "bağlı değil" diye görünür.
  const missing = (id: string) => id && !choices.some((choice) => choice.value === id) && <option value={id} disabled>{loaded ? t("common.model.notConnected", { name: id }) : id}</option>;
  return (
    <div data-part={part} className="flex flex-col gap-2">
      <SecimKutusu label={label ?? t("common.model.pick")} value={value.model} onChange={(model) => onChange({ model, backup: model && model !== value.backup ? value.backup : "" })}>
        <option value="">{loaded?.auto ? t("common.autoNow", { name: loaded.auto }) : t("common.auto")}</option>
        {missing(value.model)}
        <Options choices={choices} />
      </SecimKutusu>
      {/* Model otomatikken yedek sırası görevin kendi sırasıdır; ayrıca seçilmez. */}
      <SecimKutusu label={t("common.model.backup")} value={value.backup} disabled={!value.model} onChange={(backup) => onChange({ ...value, backup })}>
        <option value="">{t("common.auto")}</option>
        {missing(value.backup)}
        <Options choices={choices.filter((choice) => choice.value !== value.model)} />
      </SecimKutusu>
      {failed && <p role="status" className="text-kit-small text-kit-red">{t("common.model.loadFailed")}</p>}
    </div>
  );
}
