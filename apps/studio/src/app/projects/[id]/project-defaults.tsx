"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { customStyleIdOf, STYLE_AUTO, STYLE_CUSTOM } from "@ys/core/styles";
import type { VideoProjectDefaults } from "@ys/core";
import { VIDEO_LANGS } from "../../studio/video-values";
import { VOICES } from "../../../lib/voices";
import { TikSimgesi } from "../../../ui/kit/icons";
import { StilSatiri, type CustomStyleOption, type StyleSamples } from "../../../ui/kit/style-picker";
import { useI18n } from "../../locale-provider";

import type { ProjectCharacter } from "../../../lib/project-screen";

type Character = Pick<ProjectCharacter, "id" | "name" | "image" | "status">;
type Values = { style: string; characters: string[]; lang: string; voiceId: string; aspect: string; look: string };
type Field = keyof Values;

export function ProjectDefaults({ projectId, stylePackId, characterIds, characters, picked, samples, defaults, customs, newCharacterHref }: {
  projectId: string; stylePackId?: string; characterIds?: string[]; characters: Character[]; picked?: string; samples?: StyleSamples; defaults?: VideoProjectDefaults; customs?: readonly CustomStyleOption[]; newCharacterHref?: string;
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
  const own = customStyleIdOf(values.style);
  return <section className="min-w-0 overflow-hidden rounded-[20px] border border-kit-line bg-kit-card" aria-label={t("projects.defaults.title")}>
    <div role="group" aria-label={t("projects.defaults.style")}><StilSatiri cover={{ note: t(values.style ? "projects.defaults.note" : "projects.defaults.noneNote"), action: t("projects.defaults.changeStyle") }} value={{ stylePack: own ? STYLE_CUSTOM : values.style || STYLE_AUTO, customStyleId: own }} customs={customs} onChange={(pick) => change("style", pick.stylePack === STYLE_CUSTOM && pick.customStyleId ? `custom:${pick.customStyleId}` : pick.stylePack === STYLE_AUTO ? "" : pick.stylePack)} allowNone title={t("tools.style.projectTitle")} sub={t("tools.style.projectSub")} samples={samples} /></div>
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-[22px] p-5">
      <fieldset className="grid min-w-0 gap-2">
        <legend className="mb-2 flex w-full justify-between gap-2"><span className="font-medium">{t("projects.defaults.cast")}</span><span className="text-kit-soft">{t("projects.defaults.castNote")}</span></legend>
        {[...characters].sort((a, b) => Number(a.status === "drawn") - Number(b.status === "drawn")).map((character) => <label key={character.id} className={`flex cursor-pointer items-center gap-3 rounded-[14px] border p-2 pr-3 ${values.characters.includes(character.id) ? "border-kit-accent bg-kit-selected" : "border-kit-line"}`}>
          {character.image ? <img className="size-12 flex-none rounded-xl border border-kit-line object-cover object-top" src={`/api/assets/${character.image}`} alt="" /> : <span className="size-12 flex-none rounded-xl bg-kit-field" />}
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{character.name}</span><span className="block truncate text-kit-tiny text-kit-soft">{t(`projects.detail.character.${character.status}`)}</span></span>
          <input type="checkbox" className="size-6 flex-none cursor-pointer scheme-dark accent-(--color-kit-accent)" aria-label={character.name} checked={values.characters.includes(character.id)} onChange={() => toggle(character.id)} />
        </label>)}
        {newCharacterHref && <Link className="kit-focus flex min-h-11 items-center rounded-xl px-2 text-kit-soft hover:text-kit-text" href={newCharacterHref}>{t("projects.detail.newCharacter")}</Link>}
      </fieldset>
      <div className="grid gap-2">
        <span className="font-medium">{t("projects.defaults.videos")}</span>
        <div className="grid grid-cols-2 gap-2">
          <Kutu label={t("video-panel.lang")} value={values.lang} onChange={(value) => change("lang", value)}><option value="">{t("projects.defaults.inherit")}</option>{VIDEO_LANGS.map((lang) => <option key={lang} value={lang}>{names.of(lang)}</option>)}</Kutu>
          <Kutu label={t("video-panel.voice")} value={values.voiceId} onChange={(value) => change("voiceId", value)}><option value="__unset">{t("projects.defaults.inherit")}</option>{VOICES.map((voice) => <option key={voice.id} value={voice.id}>{t(voice.label)}</option>)}</Kutu>
          <Kutu label={t("video-panel.format")} value={values.aspect} onChange={(value) => change("aspect", value)}><option value="">{t("projects.defaults.inherit")}</option>{["16:9", "9:16", "1:1"].map((aspect) => <option key={aspect}>{aspect}</option>)}</Kutu>
          <Kutu label={t("projects.defaults.look")} value={values.look} onChange={(value) => change("look", value)}><option value="">{t("projects.defaults.inherit")}</option>{(["animation", "drawing", "realistic"] as const).map((look) => <option key={look} value={look}>{t(`look.${look}`)}</option>)}</Kutu>
        </div>
      </div>
      <p className="flex items-center gap-2 text-kit-small text-kit-soft"><span className="flex-none text-kit-green"><TikSimgesi /></span><span role="status">{message || t("projects.defaults.auto")}</span></p>
    </div>
  </section>;
}

/** 13. ekranın alan kutusu: ad üstte, seçili değer altta; liste tarayıcının kendi listesidir. */
function Kutu({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return <label className="relative block min-w-0 rounded-xl border border-kit-line bg-kit-field px-3 py-1.5">
    <span className="block text-kit-tiny text-kit-soft">{label}</span>
    <select className="kit-focus w-full min-w-0 cursor-pointer appearance-none truncate rounded bg-transparent pr-5" value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>
    <svg aria-hidden="true" viewBox="0 0 24 24" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 fill-none stroke-kit-soft stroke-2"><path d="M6 9l6 6 6-6" /></svg>
  </label>;
}
