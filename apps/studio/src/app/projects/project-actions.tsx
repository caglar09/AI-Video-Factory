"use client";

import { ArrowUpRight, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { ProjectDeleteImpact } from "@ys/pipeline/light";
import { useI18n } from "../locale-provider";

export interface ProjectActionsProps {
  projectId: string;
  projectName: string;
  autoVideo: boolean;
  running: boolean;
  initialImpact?: ProjectDeleteImpact;
  redirectAfterDelete?: string;
}

async function readBody<T>(res: Response): Promise<Partial<T>> {
  try {
    return (await res.json()) as Partial<T>;
  } catch {
    return {};
  }
}

/** Proje için satır içi yeniden adlandırma, normal projeye taşıma ve etki özetli silme onayı. */
export function ProjectActions({
  projectId,
  projectName,
  autoVideo,
  running,
  initialImpact,
  redirectAfterDelete,
}: ProjectActionsProps) {
  const { t } = useI18n();
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [nameInput, setNameInput] = useState(projectName);
  const [askingDelete, setAskingDelete] = useState(false);
  const [impact, setImpact] = useState<ProjectDeleteImpact | undefined>(initialImpact);
  const [loadingImpact, setLoadingImpact] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submitRename(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/projects/${projectId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: nameInput, ...(autoVideo ? { promote: true } : {}) }),
      });
      const body = await readBody<{ error?: string }>(res);
      if (!res.ok) throw new Error(body.error ?? t("common.actionFailed"));
      setRenaming(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("common.actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function promoteOnly() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/projects/${projectId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ promote: true }),
      });
      const body = await readBody<{ error?: string }>(res);
      if (!res.ok) throw new Error(body.error ?? t("common.actionFailed"));
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("common.actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function openDelete() {
    setAskingDelete(true);
    setRenaming(false);
    setError("");
    if (impact) return;
    setLoadingImpact(true);
    try {
      const res = await fetch(`/api/projects/${projectId}?impact=1`);
      const body = await readBody<{ impact?: ProjectDeleteImpact; error?: string }>(res);
      if (!res.ok || !body.impact) throw new Error(body.error ?? t("common.actionFailed"));
      setImpact(body.impact);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("common.actionFailed"));
    } finally {
      setLoadingImpact(false);
    }
  }

  async function confirmDelete() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/projects/${projectId}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      const body = await readBody<{ error?: string }>(res);
      if (!res.ok) throw new Error(body.error ?? t("common.actionFailed"));
      setAskingDelete(false);
      if (redirectAfterDelete) router.push(redirectAfterDelete);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("common.actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-ghost px-3 py-1.5 text-xs"
          disabled={busy}
          onClick={() => {
            setNameInput(projectName);
            setRenaming((v) => !v);
            setAskingDelete(false);
            setError("");
          }}
        >
          <Pencil size={13} /> {t("projects.rename")}
        </button>
        {autoVideo && (
          <button type="button" className="btn-ghost px-3 py-1.5 text-xs" disabled={busy} onClick={() => void promoteOnly()}>
            <ArrowUpRight size={13} /> {t("projects.promote")}
          </button>
        )}
        <button
          type="button"
          className="btn-ghost px-3 py-1.5 text-xs text-bad hover:border-bad"
          disabled={busy || running}
          title={running ? t("projects.deleteBusy") : t("projects.delete")}
          onClick={() => void openDelete()}
        >
          <Trash2 size={13} /> {t("projects.delete")}
        </button>
      </div>

      {renaming && (
        <form onSubmit={submitRename} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel-2 p-2.5">
          <input
            aria-label={t("projects.renamePlaceholder")}
            className="field min-w-0 flex-1"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            maxLength={100}
            required
            placeholder={t("projects.renamePlaceholder")}
          />
          <button type="submit" className="btn-primary px-3 py-1.5 text-xs" disabled={busy}>
            {t("projects.save")}
          </button>
          <button type="button" className="btn-ghost px-3 py-1.5 text-xs" disabled={busy} onClick={() => setRenaming(false)}>
            {t("projects.cancel")}
          </button>
        </form>
      )}

      {askingDelete && (
        <div role="alertdialog" aria-label={t("projects.delete")} className="grid gap-2 rounded-xl border border-bad/50 bg-panel-2 p-3 text-xs">
          <p className="font-medium text-white">{t("projects.deleteAsk", { name: projectName })}</p>
          {loadingImpact && <p className="text-muted">{t("projects.deleteLoadingImpact")}</p>}
          {impact && (
            <ul className="grid gap-1 text-muted">
              <li>{t("projects.deleteImpactWorks", { n: impact.worksCount })}</li>
              <li>{t("projects.deleteImpactGallery", { n: impact.galleryItemsCount })}</li>
              <li>{t("projects.deleteImpactBlobs")}</li>
              <li>
                {impact.videoWorksCount > 0
                  ? t("projects.deleteImpactVideoWarn", { n: impact.videoWorksCount })
                  : t("projects.deleteImpactEpisodes")}
              </li>
            </ul>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              className="btn-ghost px-3 py-1 text-xs"
              disabled={busy}
              onClick={() => {
                setAskingDelete(false);
                setError("");
              }}
            >
              {t("projects.cancel")}
            </button>
            <button
              type="button"
              className="btn bg-bad px-3 py-1 text-xs text-white hover:brightness-110"
              disabled={busy || loadingImpact || Boolean(impact?.hasRunningWork)}
              onClick={() => void confirmDelete()}
            >
              <Trash2 size={13} /> {t("projects.deleteConfirm")}
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
