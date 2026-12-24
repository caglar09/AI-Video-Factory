"use client";

import { useState } from "react";
import { AGENT_ROLES, taskOfRole, type AgentRole, type Capability } from "@ys/core";
import type { AttemptRecord } from "@ys/pipeline/light";
import type { HubItem } from "../../lib/jobs-hub-types";
import { buttonClass, Dugme } from "../../ui/kit/button";
import { TASK_MODELS_HREF } from "../../ui/kit/links";
import { useI18n } from "../locale-provider";

/** `resume` ile gönderilen seçim. */
export interface ModelChoice { providerId?: string; agentModels?: Record<string, string> }

export interface RetryTarget { role?: AgentRole; capability?: Capability; current?: string }

/**
 * Güncel takılma: işin durduğu adımda, aynı parça için sonradan başarı gelmemiş son hata. Yedek servisle ya da yeniden
 * denemeyle aşılmış ve önceki adımlarda kalmış hata suçlanmaz.
 */
export function currentFailure(item: Pick<HubItem, "stage">, attempts: readonly AttemptRecord[] | null): AttemptRecord | undefined {
  const steps = (attempts ?? []).filter((attempt) => !item.stage || attempt.stage === item.stage);
  return steps.findLast((failed, index) => failed.outcome === "failed" && !steps.slice(index + 1).some((later) =>
    (later.outcome === "ok" || later.outcome === "cached") && later.stage === failed.stage && later.item === failed.item
    && later.capability === failed.capability && later.agent === failed.agent));
}

/**
 * İşin takıldığı görev. Yazı işinde model, resim ve klip işinde servis seçtirilir. Videoda işe özel servis yalnız klip
 * çizimine verilebilir; öteki medya görevlerinde servis Görev modelleri'nden değişir. Oyun varlığında servis kayıtlı
 * öğelerin kimliğine girer; sonradan değişirse iş bir daha çalışmaz, bu yüzden servis seçtirilmez.
 */
export function retryTarget(item: Pick<HubItem, "kind" | "stage">, attempts: readonly AttemptRecord[] | null): RetryTarget | undefined {
  const failed = currentFailure(item, attempts);
  if (!failed) return undefined;
  if (failed.agent && failed.agent in AGENT_ROLES) return { role: failed.agent, current: failed.model };
  const { capability } = failed;
  const open = item.kind === "video"
    ? capability === "i2v"
    : (item.kind === "photo" || item.kind === "character") && (capability === "t2i" || capability === "i2i_multiref");
  return capability && open ? { capability, current: failed.providerId } : undefined;
}

/** Seçilen model görevin bütün rollerine verilir: aynı servise bağlı öteki rol de aynı yerde takılmasın. */
export function choiceOf(target: RetryTarget, value: string): ModelChoice {
  if (!target.role) return { providerId: value };
  const task = taskOfRole(target.role);
  /* v8 ignore next -- her ajan rolü bir yazı görevindedir (model-tasks testi denetler); medya görevi yalnız tür daraltması için. */
  const roles = task.kind === "llm" ? task.roles : [target.role];
  return { agentModels: Object.fromEntries(roles.map((role) => [role, value])) };
}

interface Choice { value: string; label: string }
interface Answer {
  providers?: { id: string; name?: string }[];
  agentOptions?: (Choice & { group?: string })[];
}

/** "Başka modelle dene": basınca o görev için bağlı modellerin küçük listesi açılır; seçince iş yeniden başlar. */
export function OtherModel({ target, busy, onPick }: { target: RetryTarget; busy: boolean; onPick: (choice: ModelChoice) => void }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Choice[]>();
  const [failed, setFailed] = useState(false);
  const toggle = async () => {
    setOpen(!open);
    if (open || choices) return;
    setFailed(false);
    try {
      const response = await fetch(`/api/model-options?capability=${encodeURIComponent(target.capability ?? "")}&locale=${locale}`);
      if (!response.ok) throw new Error(String(response.status));
      const answer = (await response.json()) as Answer;
      const all = target.capability
        ? (answer.providers ?? []).map((provider) => ({ value: provider.id, label: provider.name ?? provider.id }))
        : (answer.agentOptions ?? []).map(({ value, label, group }) => ({ value, label: group ? `${label} · ${group}` : label }));
      setChoices(all.filter((choice) => choice.value !== target.current));
    } catch {
      setFailed(true);
    }
  };
  return (
    <>
      <button type="button" aria-expanded={open} disabled={busy} onClick={() => void toggle()} className={buttonClass("secondary", 48)}>{t("job-failure.button.model")}</button>
      {open && (
        <div className="flex basis-full flex-col items-start gap-2 rounded-[14px] bg-kit-field p-4">
          <p className="text-kit font-semibold">{t("jobs.view.other.list")}</p>
          {failed && <p role="alert" className="text-kit text-kit-red">{t("jobs.view.other.loadFailed")}</p>}
          {!choices && !failed && <p role="status" className="text-kit text-kit-soft">{t("common.loading")}</p>}
          {choices && !choices.length && <>
            <p className="text-kit text-kit-soft">{t("jobs.view.other.none")}</p>
            <Dugme size={40} href={TASK_MODELS_HREF}>{t("job-failure.button.models")}</Dugme>
          </>}
          {choices && choices.length > 0 && (
            <ul className="flex max-h-64 w-full flex-col gap-1 no-scrollbar overflow-y-auto">
              {choices.map((choice) => (
                <li key={choice.value}>
                  <button type="button" disabled={busy} onClick={() => { setOpen(false); onPick(choiceOf(target, choice.value)); }} className="kit-focus min-h-10 w-full cursor-pointer rounded-lg px-3 text-left text-kit [overflow-wrap:anywhere] hover:bg-kit-card disabled:opacity-40">{choice.label}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}
