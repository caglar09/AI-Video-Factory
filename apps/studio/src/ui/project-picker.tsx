"use client";

import { useState } from "react";
import { useI18n } from "../app/locale-provider";

export interface ProjectOption { id: string; name: string; defaultStylePackId?: string; defaultCharacterIds?: string[] }

/** Proje seçimini ve satır içi proje oluşturmayı ortaklaştırır. */
export function ProjectPicker({ projects, value, onChange, onCreated, disabled = false }: {
  projects: ProjectOption[];
  value: string;
  onChange: (id: string) => void;
  onCreated: (project: ProjectOption) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
      const body = await response.json() as { project?: ProjectOption; error?: string };
      if (!response.ok || !body.project) throw new Error(body.error ?? t("projects.createFailed"));
      onCreated(body.project); onChange(body.project.id); setName(""); setCreating(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("projects.createFailed")); }
    finally { setBusy(false); }
  }

  return <div className="grid gap-2">
    <label className="label" htmlFor="project-picker">{t("projects.picker")}</label>
    {!creating && projects.length > 0 && <div className="flex gap-2"><select id="project-picker" className="field" value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled}><option value="">{t("projects.choose")}</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select><button type="button" className="btn shrink-0 px-3" onClick={() => setCreating(true)} disabled={disabled}>{t("projects.new")}</button></div>}
    {(creating || projects.length === 0) && <div className="flex gap-2"><input id="project-picker" className="field" value={name} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void create(); } }} required maxLength={100} placeholder={t("projects.namePlaceholder")} aria-label={t("projects.name")} disabled={disabled || busy} /><button type="button" className="btn shrink-0 px-3" onClick={() => void create()} disabled={disabled || busy || !name.trim()}>{busy ? t("projects.creating") : t("projects.createProject")}</button>{projects.length > 0 && <button type="button" className="btn px-3" onClick={() => setCreating(false)} disabled={busy}>{t("projects.cancel")}</button>}</div>}
    {error && <p role="alert" className="text-sm text-bad">{error}</p>}
  </div>;
}
