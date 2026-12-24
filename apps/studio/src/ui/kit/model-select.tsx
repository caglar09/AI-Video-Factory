"use client";

import { isClaudeModel, MODEL_CHOICES, type AgentRole, type Capability } from "@ys/core";
import { useEffect, useState } from "react";
import { useI18n } from "../../app/locale-provider";
import { SecimKutusu } from "./select-box";

/** Boş model "Otomatik" demektir: servis kendisi seçer. backups denenecek sıradadır; boşsa görevin kendi sırası geçerlidir. */
export interface ModelValue { model: string; backups: string[] }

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

/** Bir işin modeli ve olmazsa denenecek ilk yedeği; sıranın kalanı değişmeden taşınır. capability (resim, ses, klip) ya da role (yazı işi) verilir. */
export function ModelSecici({ capability, role, value, onChange, label, part, backups = true, hint }: Target & {
  value: ModelValue;
  onChange: (value: ModelValue) => void;
  label?: string;
  part?: string;
  /** false: yalnız model seçilir (bir işe yedek sırası verilemeyen yazı modelleri). */
  backups?: boolean;
  /** Seçimlerin altındaki açıklama. Yedekli seçicide yalnız model seçilince görünür (ör. ücretli yedek izni kapalıyken de denenir). */
  hint?: string;
}) {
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
  const [backup = "", ...rest] = value.backups;
  // Kayıtlı seçim listede yoksa sessizce silinmez. Claude modeli listede olmasa da çalışır; diğerleri "bağlı değil" görünür.
  const missing = (id: string) => {
    if (!id || choices.some((choice) => choice.value === id)) return null;
    const works = Boolean(role) && isClaudeModel(id);
    return <option value={id} disabled={!works}>{loaded && !works ? t("common.model.notConnected", { name: id }) : id}</option>;
  };
  return (
    <div data-part={part} className="flex flex-col gap-2">
      <SecimKutusu label={label ?? t("common.model.pick")} value={value.model} onChange={(model) => onChange({ model, backups: model ? value.backups.filter((id) => id !== model) : [] })}>
        <option value="">{loaded?.auto ? t("common.autoNow", { name: loaded.auto }) : t("common.auto")}</option>
        {missing(value.model)}
        <Options choices={choices} />
      </SecimKutusu>
      {/* Model otomatikken yedek sırası görevin kendi sırasıdır; ayrıca seçilmez. */}
      {backups && <SecimKutusu label={t("common.model.backup")} value={backup} disabled={!value.model} onChange={(next) => onChange({ ...value, backups: next ? [next, ...rest.filter((id) => id !== next)] : [] })}>
        <option value="">{t("common.auto")}</option>
        {missing(backup)}
        <Options choices={choices.filter((choice) => choice.value !== value.model)} />
      </SecimKutusu>}
      {hint && (!backups || value.model) && <p className="text-kit-tiny text-kit-soft">{hint}</p>}
      {failed && <p role="status" className="text-kit-small text-kit-red">{t("common.model.loadFailed")}</p>}
    </div>
  );
}
