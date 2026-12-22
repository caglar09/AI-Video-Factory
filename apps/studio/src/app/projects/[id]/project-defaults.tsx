"use client";

import { useState } from "react";
import { STYLE_AUTO } from "@ys/core/styles";
import { StilSatiri, type StyleSamples } from "../../../ui/kit/style-picker";
import { useI18n } from "../../locale-provider";

interface Character { id: string; name: string }

export function ProjectDefaults({ projectId, stylePackId, characterIds, characters, samples }: {
  projectId: string; stylePackId?: string; characterIds?: string[]; characters: Character[]; samples?: StyleSamples;
}) {
  const { t } = useI18n();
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
      {/* Stil penceresi (F9). Proje sayfasının yeni hâli (13. ekran) F23'te; o zamana kadar bu satır eski bölümdedir. */}
      <div role="group" aria-label={t("projects.defaults.style")}><span className="label">{t("projects.defaults.style")}</span><StilSatiri value={{ stylePack: style || STYLE_AUTO }} onChange={(pick) => setStyle(pick.stylePack === STYLE_AUTO ? "" : pick.stylePack)} allowNone title={t("tools.style.projectTitle")} sub={t("tools.style.projectSub")} samples={samples} /></div>
      <div><label className="label" htmlFor="project-default-characters">{t("projects.defaults.characters")}</label><select id="project-default-characters" multiple className="field min-h-24" value={selected} onChange={(event) => setSelected(Array.from(event.currentTarget.selectedOptions, (option) => option.value))}>{characters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}</select></div>
    </div>
    <div className="flex items-center gap-3"><button type="button" className="btn-primary px-3 py-1.5 text-xs" disabled={busy} onClick={() => void save()}>{busy ? t("projects.defaults.saving") : t("projects.save")}</button>{message && <p role="status" className="text-xs text-muted">{message}</p>}</div>
  </section>;
}
