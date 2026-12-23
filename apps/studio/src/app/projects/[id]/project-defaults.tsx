"use client";

import { useEffect, useRef, useState } from "react";
import { customStyleIdOf, STYLE_AUTO, STYLE_CUSTOM } from "@ys/core/styles";
import type { VideoProjectDefaults } from "@ys/core";
import { VIDEO_LANGS } from "../../studio/video-values";
import { VOICES } from "../../../lib/voices";
import { StilSatiri, type CustomStyleOption, type StyleSamples } from "../../../ui/kit/style-picker";
import { useI18n } from "../../locale-provider";

import type { ProjectCharacter } from "../../../lib/project-screen";

type Character = Pick<ProjectCharacter, "id" | "name" | "image" | "status">;
type Values = { style: string; characters: string[]; lang: string; voiceId: string; aspect: string; look: string };
type Field = keyof Values;

export function ProjectDefaults({ projectId, stylePackId, characterIds, characters, picked, samples, defaults, customs }: {
  projectId: string; stylePackId?: string; characterIds?: string[]; characters: Character[]; picked?: string; samples?: StyleSamples; defaults?: VideoProjectDefaults; customs?: readonly CustomStyleOption[];
}) {
  const { t, locale } = useI18n();
  const initial: Values = { style: stylePackId ?? "", characters: characterIds ?? [], lang: defaults?.lang ?? "", voiceId: defaults?.voiceId ?? "__unset", aspect: defaults?.aspect ?? "", look: defaults?.look ?? "" };
  const [values, setValues] = useState(initial);
  const [message, setMessage] = useState("");
  const current = useRef(initial);
  const saved = useRef(initial);
  const versions = useRef<Record<Field, number>>({ style: 0, characters: 0, lang: 0, voiceId: 0, aspect: 0, look: 0 });
  const queue = useRef(Promise.resolve());

  function change<K extends Field>(field: K, value: Values[K]) {
    const version = ++versions.current[field];
    current.current = { ...current.current, [field]: value };
    setValues(current.current);
    setMessage(t("projects.defaults.saving"));
    const body = field === "style" ? { defaultStylePackId: value || null }
      : field === "characters" ? { defaultCharacterIds: value }
        : { defaults: { [field]: value === "__unset" || (field !== "voiceId" && !value) ? null : value } };
    // İstekler sırayla yazılır; eski yanıt, daha yeni seçimi geri alamaz.
    queue.current = queue.current.then(async () => {
      try {
        const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error ?? t("common.actionFailed"));
        saved.current = { ...saved.current, [field]: value };
        if (versions.current[field] === version) setMessage(t("projects.defaults.saved"));
      } catch (error) {
        if (versions.current[field] === version) {
          current.current = { ...current.current, [field]: saved.current[field] };
          setValues(current.current);
          setMessage(error instanceof Error ? error.message : t("common.actionFailed"));
        }
      }
    });
  }
  // Karakter kurmadan dönüş (§7.8): adresteki karakter bir kez seçilir, sorgu silinir ki yenileme geri seçmesin.
  const applied = useRef(false);
  useEffect(() => {
    if (applied.current || !picked || !characters.some((character) => character.id === picked)) return;
    applied.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    if (!current.current.characters.includes(picked)) change("characters", [...current.current.characters, picked]);
  });
  const toggle = (id: string) => change("characters", current.current.characters.includes(id) ? current.current.characters.filter((other) => other !== id) : [...current.current.characters, id]);
  const names = new Intl.DisplayNames([locale], { type: "language" });
  const fieldClass = "field min-h-11 w-full min-w-0";
  return <section className="card grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3" aria-label={t("projects.defaults.title")}>
    <h2 className="font-semibold">{t("projects.defaults.title")}</h2>
    <div role="group" aria-label={t("projects.defaults.style")}><span className="label">{t("projects.defaults.style")}</span><StilSatiri value={{ stylePack: customStyleIdOf(values.style) ? STYLE_CUSTOM : values.style || STYLE_AUTO, customStyleId: customStyleIdOf(values.style) }} customs={customs} onChange={(pick) => change("style", pick.stylePack === STYLE_CUSTOM && pick.customStyleId ? `custom:${pick.customStyleId}` : pick.stylePack === STYLE_AUTO ? "" : pick.stylePack)} allowNone title={t("tools.style.projectTitle")} sub={t("tools.style.projectSub")} samples={samples} /></div>
    <fieldset className="grid min-w-0 gap-2"><legend className="label">{t("projects.defaults.characters")}</legend>
      {characters.map((character) => <label key={character.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-2 ${values.characters.includes(character.id) ? "border-kit-accent bg-kit-selected" : "border-kit-line"}`}>
        {character.image ? <img className="size-11 flex-none rounded-lg object-cover" src={`/api/assets/${character.image}`} alt="" /> : <span className="size-11 flex-none rounded-lg bg-kit-field" />}
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{character.name}</span><span className="block truncate text-kit-tiny text-kit-soft">{t(`projects.detail.character.${character.status}`)}</span></span>
        <input type="checkbox" aria-label={character.name} checked={values.characters.includes(character.id)} onChange={() => toggle(character.id)} />
      </label>)}
    </fieldset>
    <div className="grid grid-cols-2 gap-2">
      <label className="grid gap-1"><span>{t("video-panel.lang")}</span><select className={fieldClass} value={values.lang} onChange={(e) => change("lang", e.target.value)}><option value="">{t("projects.defaults.inherit")}</option>{VIDEO_LANGS.map((lang) => <option key={lang} value={lang}>{names.of(lang)}</option>)}</select></label>
      <label className="grid gap-1"><span>{t("video-panel.voice")}</span><select className={fieldClass} value={values.voiceId} onChange={(e) => change("voiceId", e.target.value)}><option value="__unset">{t("projects.defaults.inherit")}</option>{VOICES.map((voice) => <option key={voice.id} value={voice.id}>{t(voice.label)}</option>)}</select></label>
      <label className="grid gap-1"><span>{t("video-panel.format")}</span><select className={fieldClass} value={values.aspect} onChange={(e) => change("aspect", e.target.value)}><option value="">{t("projects.defaults.inherit")}</option>{["16:9", "9:16", "1:1"].map((aspect) => <option key={aspect}>{aspect}</option>)}</select></label>
      <label className="grid gap-1"><span>{t("look.title")}</span><select className={fieldClass} value={values.look} onChange={(e) => change("look", e.target.value)}><option value="">{t("projects.defaults.inherit")}</option>{(["animation", "drawing", "realistic"] as const).map((look) => <option key={look} value={look}>{t(`look.${look}`)}</option>)}</select></label>
    </div>
    <p role="status" className="text-xs text-muted">{message || t("projects.defaults.auto")}</p>
  </section>;
}
