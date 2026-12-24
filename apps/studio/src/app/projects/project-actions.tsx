"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { GalleryItem } from "@ys/core";
import type { ProjectDeleteImpact, ProjectDeleteMode } from "@ys/pipeline/light";
import type { MessageKey } from "../../lib/i18n";
import { pictureSrc, projectHref } from "../../lib/routes";
import { Dugme } from "../../ui/kit/button";
import { Pencere } from "../../ui/kit/dialog";
import { useI18n } from "../locale-provider";

async function readBody<T>(res: Response): Promise<Partial<T>> {
  try {
    return (await res.json()) as Partial<T>;
  } catch {
    return {};
  }
}

/** İngilizcede sayıya göre değişen cümle: anahtarın ".one" ya da ".other" hâli. */
export const countKey = (base: string, n: number) => `${base}.${n === 1 ? "one" : "other"}` as MessageKey;

/** İsteği gönderir; başarısızsa sunucunun cümlesini (yoksa genel cümleyi) taşıyan hata fırlatır. */
async function send<T>(url: string, init: RequestInit, fallback: string): Promise<Partial<T>> {
  const res = await fetch(url, { headers: { "content-type": "application/json" }, ...init });
  const body = await readBody<T & { error?: string }>(res);
  if (!res.ok) throw new Error(body.error ?? fallback);
  return body;
}

const fieldClass = "kit-focus min-h-11 w-full rounded-xl border border-kit-line bg-kit-field px-3 text-kit text-kit-text placeholder:text-kit-dim";

export interface ProjectDeleteDialogProps {
  open: boolean;
  projectId: string;
  projectName: string;
  /** Sunucunun önceden hesapladığı sayılar (proje sayfası); yoksa pencere açılınca istenir. */
  initialImpact?: ProjectDeleteImpact;
  onClose: () => void;
  /** Silme bitti; çağıran sayfayı yeniler ya da başka yere gider. */
  onDeleted: () => void;
}

/**
 * Proje silme penceresi (K2, §7.2). İki seçenek de önceden seçili değildir; odak "Vazgeç"te açılır, Esc ve Enter hiçbir şey silmez.
 * Taşınan, silinen ve başka projede kalan sayılar her zaman yazılır; süren iş varken iki seçenek de kapalıdır. F23 aynı pencereyi kullanır.
 */
export function ProjectDeleteDialog(props: ProjectDeleteDialogProps) {
  return props.open ? <DeleteDialog {...props} /> : null;
}

function DeleteDialog({ projectId, projectName, initialImpact, onClose, onDeleted }: ProjectDeleteDialogProps) {
  const { t } = useI18n();
  const [impact, setImpact] = useState(initialImpact);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (initialImpact) return;
    const controller = new AbortController();
    fetch(`/api/projects/${encodeURIComponent(projectId)}?impact=1`, { signal: controller.signal })
      .then(async (res) => {
        const body = await readBody<{ impact?: ProjectDeleteImpact; error?: string }>(res);
        if (!res.ok || !body.impact) throw new Error(body.error ?? t("common.actionFailed"));
        setImpact(body.impact);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : t("common.actionFailed"));
      });
    return () => controller.abort();
  }, [projectId, initialImpact, t]);

  async function remove(mode: ProjectDeleteMode) {
    setBusy(true);
    setError("");
    try {
      await send(`/api/projects/${encodeURIComponent(projectId)}?mode=${mode}`, { method: "DELETE", body: "{}" }, t("common.actionFailed"));
      onDeleted();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("common.actionFailed"));
      setBusy(false);
    }
  }

  const blocked = busy || !impact || impact.hasRunningWork;
  const option = "kit-focus flex w-full cursor-pointer flex-col items-start gap-1 rounded-[14px] border px-4 py-3 text-left disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <Pencere open title={t("projects.remove.title", { name: projectName })} onClose={() => { if (!busy) onClose(); }} part="silme-penceresi">
      {!impact && !error && <p role="status" className="text-kit-soft">{t("projects.remove.loading")}</p>}
      {impact && (
        <div className="flex flex-col gap-2">
          <button type="button" disabled={blocked} onClick={() => void remove("keep")} className={`${option} border-kit-line bg-kit-field text-kit-text hover:border-kit-dashed`}>
            <span className="font-semibold">{t("projects.remove.keep")}</span>
            <span className="text-kit-small text-kit-soft">{t(countKey("projects.remove.keepHint", impact.keep.moved), { n: impact.keep.moved })}</span>
          </button>
          <button type="button" disabled={blocked} onClick={() => void remove("with-works")} className={`${option} border-kit-red/60 bg-kit-badge-red text-kit-red hover:border-kit-red`}>
            <span className="flex items-center gap-2 font-semibold"><Trash2 size={15} aria-hidden="true" />{t("projects.remove.withWorks")}</span>
            <span className="text-kit-small">{t(countKey("projects.remove.withWorksHint", impact.withWorks.deleted), { n: impact.withWorks.deleted })}</span>
            <span className="text-kit-small text-kit-soft">{t(countKey("projects.remove.shared", impact.withWorks.shared), { n: impact.withWorks.shared })}</span>
          </button>
          {impact.hasRunningWork && <p className="text-kit-small text-kit-red">{t("projects.remove.busy")}</p>}
        </div>
      )}
      {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
      <div className="flex justify-end">
        <Dugme onClick={onClose} disabled={busy} part="vazgec" autofocus>{t("common.cancel")}</Dugme>
      </div>
    </Pencere>
  );
}

/** Yeni proje: adı sorar, oluşturur ve projenin sayfasını açar. */
export function NewProjectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <NewProject onClose={onClose} /> : null;
}

function NewProject({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = await send<{ project: { id: string } }>("/api/projects", { method: "POST", body: JSON.stringify({ name }) }, t("projects.createFailed"));
      router.push(projectHref(body.project!.id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("projects.createFailed"));
      setBusy(false);
    }
  }

  return (
    <Pencere open title={t("projects.add.title")} onClose={() => { if (!busy) onClose(); }} part="yeni-proje">
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        <label className="flex flex-col gap-2">
          <span className="text-kit-soft">{t("projects.add.name")}</span>
          <input data-autofocus className={fieldClass} value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required placeholder={t("projects.add.placeholder")} />
        </label>
        {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
        <div className="flex justify-end gap-2">
          <Dugme onClick={onClose} disabled={busy}>{t("common.cancel")}</Dugme>
          <Dugme type="submit" look="primary" busy={busy} disabled={!name.trim()}>{t("projects.add.submit")}</Dugme>
        </div>
      </form>
    </Pencere>
  );
}

export interface ProjectNameDialogProps {
  open: boolean;
  projectId: string;
  name: string;
  onClose: () => void;
  onSaved: () => void;
}

/** "Adını değiştir" penceresi. */
export function ProjectNameDialog(props: ProjectNameDialogProps) {
  return props.open ? <NameDialog {...props} /> : null;
}

function NameDialog({ projectId, name, onClose, onSaved }: ProjectNameDialogProps) {
  const { t } = useI18n();
  const [value, setValue] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await send(`/api/projects/${encodeURIComponent(projectId)}`, { method: "PATCH", body: JSON.stringify({ name: value }) }, t("common.actionFailed"));
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("common.actionFailed"));
      setBusy(false);
    }
  }

  return (
    <Pencere open title={t("projects.naming.title")} onClose={() => { if (!busy) onClose(); }} part="ad-penceresi">
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        <label className="flex flex-col gap-2">
          <span className="text-kit-soft">{t("projects.naming.name")}</span>
          <input data-autofocus className={fieldClass} value={value} onChange={(event) => setValue(event.target.value)} maxLength={100} required />
        </label>
        {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
        <div className="flex justify-end gap-2">
          <Dugme onClick={onClose} disabled={busy}>{t("common.cancel")}</Dugme>
          <Dugme type="submit" look="primary" busy={busy} disabled={!value.trim() || value.trim() === name.trim()}>{t("common.save")}</Dugme>
        </div>
      </form>
    </Pencere>
  );
}

export interface ProjectCoverDialogProps {
  open: boolean;
  projectId: string;
  /** Şu anki kapağın galeri kimliği; yoksa kart kolaj gösteriyordur. */
  current?: string;
  onClose: () => void;
  onSaved: () => void;
}

const isPicture = (item: Pick<GalleryItem, "media">) => item.media === "image" || item.media === "svg" || item.media === "model3d";

/** Kapak penceresi: projenin resimleri arasından biri seçilir ya da son resimlerin kolajına dönülür. */
export function ProjectCoverDialog(props: ProjectCoverDialogProps) {
  return props.open ? <CoverDialog {...props} /> : null;
}

function CoverDialog({ projectId, current, onClose, onSaved }: ProjectCoverDialogProps) {
  const { t } = useI18n();
  const [items, setItems] = useState<GalleryItem[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/gallery?project=${encodeURIComponent(projectId)}&kind=all&limit=100`, { signal: controller.signal })
      .then(async (res) => {
        const body = await readBody<{ items?: GalleryItem[]; error?: string }>(res);
        if (!res.ok || !body.items) throw new Error(body.error ?? t("common.actionFailed"));
        setItems(body.items.filter(isPicture));
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : t("common.actionFailed"));
      });
    return () => controller.abort();
  }, [projectId, t]);

  async function choose(cover: string | null) {
    setBusy(true);
    setError("");
    try {
      await send(`/api/projects/${encodeURIComponent(projectId)}`, { method: "PATCH", body: JSON.stringify({ cover }) }, t("common.actionFailed"));
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("common.actionFailed"));
      setBusy(false);
    }
  }

  return (
    <Pencere open title={t("projects.cover.title")} sub={t("projects.cover.sub")} onClose={() => { if (!busy) onClose(); }} size="large" part="kapak-penceresi">
      {!items && !error && <p role="status" className="text-kit-soft">{t("projects.cover.loading")}</p>}
      {items?.length === 0 && <p className="text-kit-soft">{t("projects.cover.none")}</p>}
      {items && items.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
          {items.map((item) => {
            const name = item.title?.trim() || t("projects.cover.untitled");
            return (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={item.id === current}
                  aria-label={t("projects.cover.pick", { name })}
                  onClick={() => void choose(item.id)}
                  className="kit-focus block aspect-square w-full cursor-pointer overflow-hidden rounded-[14px] border border-kit-line bg-kit-field aria-pressed:border-2 aria-pressed:border-kit-accent disabled:cursor-not-allowed"
                >
                  <img src={pictureSrc(item.key)} alt="" loading="lazy" className={`size-full ${item.media === "model3d" ? "object-contain" : "object-cover"}`} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {current && <Dugme onClick={() => void choose(null)} disabled={busy}>{t("projects.cover.collage")}</Dugme>}
        <Dugme onClick={onClose} disabled={busy} autofocus>{t("common.cancel")}</Dugme>
      </div>
    </Pencere>
  );
}

export interface ProjectActionsProps {
  projectId: string;
  projectName: string;
  autoVideo: boolean;
  running: boolean;
  initialImpact?: ProjectDeleteImpact;
  redirectAfterDelete?: string;
}

/** Proje sayfasının (13, F23 yeniden çizer) satır içi adı ve silme düğmesi; silme Projeler ekranındaki pencereyi açar. */
export function ProjectActions({ projectId, projectName, autoVideo, running, initialImpact, redirectAfterDelete }: ProjectActionsProps) {
  const { t } = useI18n();
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [nameInput, setNameInput] = useState(projectName);
  const [askingDelete, setAskingDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const deleteButton = useRef<HTMLButtonElement>(null);

  async function submitRename(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await send(`/api/projects/${encodeURIComponent(projectId)}`, {
        method: "PATCH",
        body: JSON.stringify({ name: nameInput, ...(autoVideo ? { promote: true } : {}) }),
      }, t("common.actionFailed"));
      setRenaming(false);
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
            setError("");
          }}
        >
          <Pencil size={13} /> {t("projects.rename")}
        </button>
        <button
          ref={deleteButton}
          type="button"
          className="btn-ghost px-3 py-1.5 text-xs text-bad hover:border-bad"
          disabled={busy || running}
          title={running ? t("projects.deleteBusy") : t("projects.delete")}
          onClick={() => { setRenaming(false); setAskingDelete(true); }}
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

      <ProjectDeleteDialog
        open={askingDelete}
        projectId={projectId}
        projectName={projectName}
        initialImpact={initialImpact}
        onClose={() => setAskingDelete(false)}
        onDeleted={() => {
          setAskingDelete(false);
          if (redirectAfterDelete) router.push(redirectAfterDelete);
          router.refresh();
        }}
      />

      {error && (
        <p role="alert" className="text-xs text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
