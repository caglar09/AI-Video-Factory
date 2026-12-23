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
 * İşin takıldığı görev. Yazı işinde model, resim ve klip işinde servis seçtirilir. Videoda işe özel servis yalnız klip
 * çizimine verilebilir; öteki medya görevlerinde servis Görev modelleri'nden değişir.
 */
export function retryTarget(item: Pick<HubItem, "kind">, attempts: readonly AttemptRecord[] | null): RetryTarget | undefined {
  const failed = attempts?.findLast((attempt) => attempt.outcome === "failed");
  if (!failed) return undefined;
  if (failed.agent && failed.agent in AGENT_ROLES) return { role: failed.agent, current: failed.model };
  const { capability } = failed;
  const open = item.kind === "video"
    ? capability === "i2v"
    : item.kind !== "model3d" && (capability === "t2i" || capability === "i2i_multiref");
  return capability && open ? { capability, current: failed.providerId } : undefined;
}

/** Seçilen model görevin bütün rollerine verilir: aynı servise bağlı öteki rol de aynı yerde takılmasın. */
export function choiceOf(target: RetryTarget, value: string): ModelChoice {
  if (!target.role) return { providerId: value };
  const task = taskOfRole(target.role);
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
            <ul className="flex max-h-64 w-full flex-col gap-1 overflow-y-auto">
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
