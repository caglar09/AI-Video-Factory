"use client";

import { useState } from "react";
import { STYLE_PACKS } from "@ys/core";
import { useI18n } from "../../locale-provider";

interface Character { id: string; name: string }

export function ProjectDefaults({ projectId, stylePackId, characterIds, characters }: {
  projectId: string; stylePackId?: string; characterIds?: string[]; characters: Character[];
}) {
  const { t, locale } = useI18n();
  const [style, setStyle] = useState(stylePackId ?? "");
  const [selected, setSelected] = useState(characterIds ?? []);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/projects/${projectId}`, {
        method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ defaultStylePackId: style || null, defaultCharacterIds: selected }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? t("common.actionFailed"));
      setMessage(t("projects.defaults.saved"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("common.actionFailed"));
    } finally { setBusy(false); }
  }

  return <section className="card grid gap-3" aria-label={t("projects.defaults.title")}>
    <h2 className="font-semibold">{t("projects.defaults.title")}</h2>
    <div className="grid gap-3 sm:grid-cols-2">
      <div><label className="label" htmlFor="project-default-style">{t("projects.defaults.style")}</label><select id="project-default-style" className="field" value={style} onChange={(event) => setStyle(event.target.value)}><option value="">{t("projects.defaults.none")}</option>{STYLE_PACKS.map((pack) => <option key={pack.id} value={pack.id}>{pack.name[locale]}</option>)}</select></div>
      <div><label className="label" htmlFor="project-default-characters">{t("projects.defaults.characters")}</label><select id="project-default-characters" multiple className="field min-h-24" value={selected} onChange={(event) => setSelected(Array.from(event.currentTarget.selectedOptions, (option) => option.value))}>{characters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}</select></div>
    </div>
    <div className="flex items-center gap-3"><button type="button" className="btn-primary px-3 py-1.5 text-xs" disabled={busy} onClick={() => void save()}>{busy ? t("projects.defaults.saving") : t("projects.save")}</button>{message && <p role="status" className="text-xs text-muted">{message}</p>}</div>
  </section>;
}
