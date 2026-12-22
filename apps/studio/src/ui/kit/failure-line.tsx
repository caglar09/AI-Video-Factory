"use client";

import { useI18n } from "../../app/locale-provider";
import { Dugme } from "./button";
import { CONNECTIONS_HREF } from "./links";

export type FailureAction = "retry" | "other-model" | "connections" | "approve-cost" | "wait";
/** Sunucunun hazırladığı tek cümle ve tek eylem (§7.9). */
export interface Failure { sentence: string; action: FailureAction }

/** Hata satırı. "wait" düğmesizdir, "connections" Bağlantılar'ı açar, kalanlar onAction'a gelir. */
export function HataSatiri({ failure, onAction, busy, part }: { failure: Failure; onAction: (action: Exclude<FailureAction, "wait" | "connections">) => void; busy?: boolean; part?: string }) {
  const { t } = useI18n();
  const { sentence, action } = failure;
  return (
    <div role="alert" data-part={part} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-kit text-kit-red">
      <p className="min-w-0 break-words">{sentence}</p>
      {action === "connections"
        ? <Dugme size={40} href={CONNECTIONS_HREF}>{t("common.failure.connections")}</Dugme>
        : action !== "wait" && <Dugme size={40} busy={busy} onClick={() => onAction(action)}>{t(`common.failure.${action}`)}</Dugme>}
    </div>
  );
}
