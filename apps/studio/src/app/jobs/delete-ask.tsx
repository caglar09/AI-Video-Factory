"use client";

import type { HubItem } from "../../lib/jobs-hub-types";
import { Dugme } from "../../ui/kit/button";
import { useI18n } from "../locale-provider";

/** Silme sorusu: neyin gideceğini söyler. Tek iş ve toplu silme aynı sözleri kullanır. */
export function DeleteAsk({ items, busy, onKeep, onDelete }: { items: readonly HubItem[]; busy: boolean; onKeep: () => void; onDelete: () => void }) {
  const { t } = useI18n();
  const videos = items.filter((item) => item.kind === "video").length;
  const text = [
    t("jobs.view.delete.ask", { n: items.length }),
    videos ? t("jobs.view.delete.videos", { n: videos }) : "",
    items.some((item) => item.kind === "game-asset") ? t("jobs.view.delete.gameFiles") : "",
    items.some((item) => (item.projectIds?.length ?? 0) > 1) ? t("jobs.view.delete.shared") : "",
  ].filter(Boolean).join(" ");
  return (
    <div role="alertdialog" aria-label={text} className="flex flex-wrap items-center gap-2 rounded-[14px] border border-kit-red px-4 py-3 text-kit">
      <p className="basis-full">{text}</p>
      <Dugme size={40} disabled={busy} onClick={onKeep}>{t("jobs.view.delete.keep")}</Dugme>
      <Dugme size={40} busy={busy} onClick={onDelete}>{t("jobs.view.delete.confirm")}</Dugme>
    </div>
  );
}
