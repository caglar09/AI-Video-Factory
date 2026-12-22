"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useI18n } from "../app/locale-provider";

/**
 * İş kaydını silen düğme (iş listesi satırı ve iş sayfası): önce yerinde sorar, onaylanınca siler.
 * `redirectTo` verilirse (iş sayfası) silinince oraya gider, yoksa listeyi yeniler. Çalışan iş silinmez; sunucu da reddeder.
 */
export function DeleteWorkButton({ projectId, workId, title, running, redirectTo, kind, onDeleted }: { projectId: string; workId: string; title: string; running: boolean; redirectTo?: string; kind?: string; onDeleted?: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  const remove = async () => {
    setPending(true);
    setError(undefined);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/works/${encodeURIComponent(workId)}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: "{}" });
      if (!res.ok) {
        setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? t("common.actionFailed"));
        return;
      }
      setAsking(false);
      onDeleted?.();
      const body = (await res.json().catch(() => ({}))) as { projectGone?: boolean };
      // Proje de silindiyse bu sayfa artık yok: liste yenilemek yerine projeler sayfasına gidilir (üst bileşen kendi işini yapıyorsa o karar verir).
      if (redirectTo) router.push(body.projectGone ? "/projects" : redirectTo);
      else if (body.projectGone && !onDeleted) router.push("/projects");
      else router.refresh();
    } catch {
      setError(t("common.actionFailed"));
    } finally {
      setPending(false);
    }
  };

  if (!asking) {
    return <button type="button" onClick={() => setAsking(true)} disabled={running} title={running ? t("work.delete.running") : undefined} className="btn-ghost inline-flex items-center gap-1.5 px-3 py-1.5 text-xs hover:text-bad disabled:cursor-not-allowed disabled:opacity-40"><Trash2 size={14} /> {t("work.delete")}</button>;
  }
  return <div role="alertdialog" aria-label={t("work.delete")} className="grid gap-2 rounded-xl border border-bad/50 bg-panel p-3 text-sm">
    <p>{t(kind === "game-asset" ? "work.delete.askAtlas" : "work.delete.ask", { title })}</p>
    {error && <p role="alert" className="text-xs text-bad">{error}</p>}
    <div className="flex justify-end gap-2">
      <button type="button" className="btn-ghost px-3 py-1" onClick={() => (setAsking(false), setError(undefined))} disabled={pending}>{t("home.delete.no")}</button>
      <button type="button" className="btn bg-bad px-3 py-1 text-white hover:brightness-110" onClick={() => void remove()} disabled={pending} autoFocus><Trash2 size={14} /> {t("home.delete.yes")}</button>
    </div>
  </div>;
}
