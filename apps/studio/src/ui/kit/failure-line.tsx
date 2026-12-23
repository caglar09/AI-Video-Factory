"use client";

import { useI18n } from "../../app/locale-provider";
import { Dugme } from "./button";
import { CONNECTIONS_HREF, TASK_MODELS_HREF } from "./links";

export type FailureAction = "retry" | "other-model" | "connections" | "approve-cost" | "models" | "wait";
/** Sunucunun hazırladığı tek cümle ve tek eylem (§7.9). `button`, §10.4'te o cümleye özel düğme sözüdür; yoksa eylemin genel sözü yazılır. */
export interface Failure { sentence: string; action: FailureAction; button?: string }

/** Hata satırı. "wait" düğmesizdir, "connections" Bağlantılar'ı, "models" Görev modelleri'ni açar, kalanlar onAction'a gelir. */
export function HataSatiri({ failure, onAction, busy, part }: { failure: Failure; onAction: (action: Exclude<FailureAction, "wait" | "connections" | "models">) => void; busy?: boolean; part?: string }) {
  const { t } = useI18n();
  const { sentence, action, button } = failure;
  return (
    <div role="alert" data-part={part} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-kit text-kit-red">
      <p className="min-w-0 break-words">{sentence}</p>
      {action === "connections" || action === "models"
        ? <Dugme size={40} href={action === "models" ? TASK_MODELS_HREF : CONNECTIONS_HREF}>{button ?? t(`common.failure.${action}`)}</Dugme>
        : action !== "wait" && <Dugme size={40} busy={busy} onClick={() => onAction(action)}>{button ?? t(`common.failure.${action}`)}</Dugme>}
    </div>
  );
}
