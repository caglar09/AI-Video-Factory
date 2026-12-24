"use client";

import { STYLE_CUSTOM, stylePackOf } from "@ys/core/styles";
import { VIDEO_PRESETS, type VideoPresetId } from "@ys/core/video-presets";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { limitOf } from "../../lib/limit";
import type { MessageKey } from "../../lib/i18n";
import { withReturn } from "../../lib/return-to";
import { characterBuildHref, toolHref } from "../../lib/routes";
import { GelismisBolum } from "../../ui/kit/advanced";
import { Dugme } from "../../ui/kit/button";
import { KarakterKutulari } from "../../ui/kit/character-boxes";
import { Secenek } from "../../ui/kit/choice-group";
import { costText } from "../../ui/kit/cost-line";
import { Pencere } from "../../ui/kit/dialog";
import { GorunumKutusu } from "../../ui/kit/look-cards";
import { ModelSecici } from "../../ui/kit/model-select";
import { HareketSecici } from "../../ui/kit/motion-choice";
import { ReferansAlani, refItemOf } from "../../ui/kit/reference-drop";
import { SecimKutusu } from "../../ui/kit/select-box";
import { StilSatiri, type StylePick, type StyleSamples } from "../../ui/kit/style-picker";
import { Anahtar } from "../../ui/kit/switch";
import { useI18n } from "../locale-provider";
import type { StudioCharacter, StudioProject, VideoChoices, VideoValues } from "./types";
import { clipEstimates, lacksClipService, type VideoEstimates } from "./video-estimate";
import { BicimSecimi, DilSecimi, Satir, SesAnahtarlari, SesSecimi, SinirAlani, YaziAlani, type FieldProps } from "./video-fields";
import { castOf, charactersFor, checksLocked, motionOf, planRole, presetValues, sameName, SCENE_NOTE_MAX, SCENE_REFS_MAX, seriesValues, videoDefaults } from "./video-values";
import { isProjectStyle } from "./panel-common";

/** Panelde görünen en çok karakter kutusu; fazlası "Bütün karakterler" penceresinde. */
const VISIBLE_CHARACTERS = 3;
const MINUTE_CHOICES = ["1", "3", "5", "10"] as const;
/** "Önemli anlar"ın payı; varsayılan %20. */
const RATIOS = [0.1, 0.2, 0.3, 0.5];
const LINES = ["outline", "flat", "sketch", "ink"] as const;

export interface TopicProps extends FieldProps {
  project?: StudioProject;
  characters: readonly StudioCharacter[];
  choices: VideoChoices;
  samples?: StyleSamples;
  estimates?: VideoEstimates;
}

/** Kaynak "Bir konu": eski yeni video formunun bütün alanları yeni yerlerinde (§5.1). */
export function KonuAlanlari({ values, set, project, characters, choices, samples, estimates }: TopicProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const motion = motionOf(values);
  const drawing = values.look === "drawing";
  const { cast } = castOf(values, characters);
  // Çizgi olmayan videoda serinin çizim karakterleri kadroya girmez (yerine resim çizdirilmez): düğmeden önce söylenir.
  const leftOut = drawing || !values.series.trim() ? [] : characters.filter((character) => character.drawn?.mascotOf.some((name) => sameName(name, values.series)) && !cast.some((chosen) => chosen.id === character.id));
  const clips = clipEstimates(estimates);
  const noService = lacksClipService(estimates);
  // Klip tutarı ayrı yazılır: beş katlık fark düğmeye basmadan görünsün (§7.6). Servis yoksa HareketSecici söyler.
  const clip = !drawing && motion !== "still" && !noService ? clips?.[motion] : undefined;
  const noted = values.motionBrief.trim() !== "";
  // Animasyon'dayken gerçekçi bir stil seçilince görünüm değişti: neden olduğu yazılır.
  const [switched, setSwitched] = useState(false);

  const pickStyle = ({ stylePack, customStyleId = "" }: StylePick) => {
    const realistic = values.look === "animation" && Boolean(stylePackOf(stylePack)?.realistic);
    setSwitched(realistic);
    set({ style: stylePack, customStyleId, ...(realistic ? { look: "realistic" as const } : {}) });
  };
  const series = choices.series.find((entry) => sameName(entry.name, values.series));
  const styleHint = drawing && cast.length ? t("video-panel.style.fromCharacters")
    : values.style !== STYLE_CUSTOM && series && series.defaults.stylePack === values.style ? t("video-panel.style.fromSeries")
      : isProjectStyle(project, values.style, values.customStyleId) ? t("tools.style.fromProject") : undefined;

  return (
    <>
      <YaziAlani rows={3} label={t("video-panel.topic")} value={values.topic} maxLength={4000} placeholder={t("video-panel.topic.placeholder")} onChange={(topic) => set({ topic })} part="konu" />
      <Satir title={t("video-panel.duration")}>
        <Secenek
          label={t("video-panel.duration")}
          value={values.minutes}
          onChange={(minutes) => set({ minutes })}
          part="sure"
          options={MINUTE_CHOICES.map((n) => ({ value: n as string, label: t("video-panel.minutes", { n }) }))}
        />
      </Satir>
      <Satir title={t("look.title")}>
        <GorunumKutusu
          value={values.look}
          onChange={(look) => { setSwitched(false); set({ look }); }}
          style={values.style}
          onStyleSuggest={(style) => set({ style, customStyleId: "" })}
          part="gorunum"
        />
        {switched && <p role="status" className="text-kit-small text-kit-soft">{t("video-panel.lookChanged")}</p>}
      </Satir>
      {!drawing && (
        <div className="flex flex-col gap-1.5">
          <HareketSecici
            look={values.look}
            value={motion}
            brief={values.motionBrief}
            estimates={clips}
            noService={noService}
            // Not yazmak seçim sayılmaz: görünüm değişince varsayılan hareket yine gelir.
            onChange={(next) => set({ motionBrief: next.brief, ...(next.value !== motion ? { motion: next.value } : {}) })}
            part="hareket"
          />
          {clip && <p data-part="klip-tutari" className="text-kit-small text-kit-soft">{t("video-panel.clipCost", { cost: costText({ ...clip, ceiling: noted }, t, locale) })}</p>}
        </div>
      )}
      <KisiSecimi values={values} set={set} project={project} characters={characters} />
      {leftOut.length > 0 && <p role="status" data-part="seri-uyarisi" className="text-kit-small text-kit-soft">{t("video-panel.series.drawnSkipped", { names: leftOut.map((character) => character.name).join(", ") })}</p>}
      <SahneResimleri values={values} set={set} project={project} />
      <StilSatiri
        value={{ stylePack: values.style, ...(values.customStyleId ? { customStyleId: values.customStyleId } : {}) }}
        onChange={pickStyle}
        // Animasyon'da gerçekçi stiller de görünür: seçilince görünüm Gerçekçi'ye geçer.
        look={values.look === "animation" ? undefined : values.look}
        allowNone={values.look !== "realistic"}
        noneKind="auto"
        customs={choices.customs}
        onCreated={() => router.refresh()}
        samples={samples}
        hint={styleHint}
      />
      <GelismisBolum summary={values.model ? t("video-panel.summary.model", { name: values.model }) : t("video-panel.summary.auto")} part="gelismis">
        <BicimSecimi values={values} set={set} square={values.aspect === "1:1" || project?.aspect === "1:1"} />
        <DilSecimi values={values} set={set} />
        <SecimKutusu label={t("video-panel.platform")} value={values.preset} onChange={(preset) => set(presetValues(preset as VideoPresetId))}>
          {(Object.keys(VIDEO_PRESETS) as VideoPresetId[]).map((id) => <option key={id} value={id}>{t(`video-panel.platform.${id}`)}</option>)}
        </SecimKutusu>
        <YaziAlani type="number" label={t("video-panel.otherMinutes")} value={values.minutes} onChange={(minutes) => set({ minutes })} />
        <SesSecimi values={values} set={set} />
        <SecimKutusu label={t("video-panel.quality")} value={values.quality} onChange={(quality) => set({ quality: quality as VideoValues["quality"] })}>
          {(["economy", "standard", "premium"] as const).map((id) => <option key={id} value={id}>{t(`video-panel.quality.${id}`)}</option>)}
        </SecimKutusu>
        <YaziAlani
          label={t("video-panel.series")}
          value={values.series}
          maxLength={80}
          placeholder={t("video-panel.series.placeholder")}
          hint={t(series ? "video-panel.series.matched" : "video-panel.series.hint")}
          list={choices.series.map((entry) => entry.name)}
          onChange={(name) => {
            const match = choices.series.find((entry) => sameName(entry.name, name));
            // Yeni eşleşen seri alanları doldurur; aynı seride yazmaya devam etmek kullanıcının değiştirdiğini ezmez.
            set(match && match !== series ? { ...seriesValues(match, characters), series: name } : { series: name });
          }}
        />
        <ProjeFarki values={values} set={set} project={project} characters={characters} hidden={Boolean(series)} />
        <SinirAlani values={values} set={set} services={estimates?.[drawing ? "vector" : motion].unknownProviders} over={overLimit(values.limit, estimates?.[drawing ? "vector" : motion].totalUsd)} />
        <SesAnahtarlari values={values} set={set} sfx={drawing} />
        <Anahtar checked={values.short} label={t("video-panel.short")} onChange={(short) => set({ short })} />
        <KareDenetimi values={values} set={set} cast={cast} />
        <Anahtar checked={values.realism} label={t("video-panel.real")} hint={t("video-panel.real.hint")} onChange={(realism) => set({ realism })} />
        {drawing && (
          <>
            <Anahtar checked={values.sideViews} label={t("video-panel.side")} onChange={(sideViews) => set({ sideViews })} />
            <Anahtar checked={values.reverseViews} label={t("video-panel.reverse")} onChange={(reverseViews) => set({ reverseViews })} />
            <Anahtar checked={values.setDressing} label={t("video-panel.dressing")} onChange={(setDressing) => set({ setDressing })} />
            <Anahtar checked={values.world} label={t("video-panel.world")} hint={t("video-panel.world.hint")} onChange={(world) => set({ world })} />
            <SecimKutusu label={t("video-panel.line")} value={values.lineStyle} onChange={(lineStyle) => set({ lineStyle })}>
              <option value="">{t("video-panel.line.pack")}</option>
              {LINES.map((line) => <option key={line} value={line}>{t(`video-panel.line.${line}`)}</option>)}
            </SecimKutusu>
          </>
        )}
        <YaziAlani label={t("video-panel.styleNote")} value={values.styleHint} maxLength={300} placeholder={t("video-panel.styleNote.placeholder")} onChange={(note) => set({ styleHint: note })} />
        {!drawing && motion === "mixed" && (
          <SecimKutusu label={t("video-panel.ratio")} value={String(values.ratio)} onChange={(ratio) => set({ ratio: Number(ratio) })}>
            {[...new Set([...RATIOS, values.ratio])].map((ratio) => <option key={ratio} value={String(ratio)}>{t("video-panel.ratio.option", { n: Math.round(ratio * 100) })}</option>)}
          </SecimKutusu>
        )}
        {!drawing && <ModelSecici capability="i2v" label={t("video-panel.clipModel")} value={{ model: values.model, backups: values.backups }} onChange={(next) => set({ model: next.model, backups: next.backups })} hint={t("studio.photo.backupNote")} />}
        <ModelSecici role={planRole(values.look)} backups={false} label={t("video-panel.planModel")} value={{ model: values.planModel, backups: [] }} onChange={(next) => set({ planModel: next.model })} />
      </GelismisBolum>
    </>
  );
}

const overLimit = (limit: string, total: number | undefined): boolean => {
  const usd = limitOf(limit);
  return usd !== undefined && total !== undefined && total > usd;
};

function KareDenetimi({ values, set, cast }: FieldProps & { cast: readonly StudioCharacter[] }) {
  const { t } = useI18n();
  const locked = checksLocked(values.look, cast);
  return <Anahtar checked={locked || values.qa} disabled={locked} label={t("video-panel.check")} hint={locked ? t(values.look === "realistic" ? "video-panel.check.realistic" : "video-panel.check.cast") : undefined} onChange={(qa) => set({ qa })} />;
}

/** "Projeden farklı: dil, ses" ve "Projenin ayarına dön" (§7.14). Seri dolduysa görünmez: seri projeden önce gelir. */
function ProjeFarki({ values, set, project, characters, hidden }: FieldProps & { project?: StudioProject; characters: readonly StudioCharacter[]; hidden: boolean }) {
  const { t, locale } = useI18n();
  if (!project || hidden) return null;
  const saved = videoDefaults(project, characters);
  const fields = ([["look", "look", project.look], ["style", "style", project.defaultStylePackId], ["lang", "lang", project.lang], ["voiceId", "voice", project.voiceId], ["aspect", "format", project.aspect]] as const)
    .filter(([field, , own]) => own !== undefined && (values[field] !== saved[field] || (field === "style" && values.customStyleId !== saved.customStyleId)));
  if (!fields.length) return null;
  const names = new Intl.ListFormat(locale, { type: "conjunction" }).format(fields.map(([, name]) => t(`video-panel.fromProject.${name}` as MessageKey)));
  const reset = () => set({
    ...Object.fromEntries(fields.map(([field]) => [field, saved[field]])),
    // Biçimle birlikte yayın yeri ve Short da döner; stilin kimliği projeden alınır.
    ...(fields.some(([field]) => field === "aspect") ? { preset: saved.preset, short: saved.short } : {}),
    ...(fields.some(([field]) => field === "style" || field === "look") ? { style: saved.style, customStyleId: saved.customStyleId } : {}),
  });
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-kit-small text-kit-soft">
      <p>{t("video-panel.fromProject", { names })}</p>
      <button type="button" onClick={reset} className="kit-focus cursor-pointer rounded py-1 text-kit-accent hover:underline">{t("video-panel.fromProject.reset")}</button>
    </div>
  );
}

/** Karakterler: Animasyon ve Gerçekçi'de en çok 4, Çizgi'de çizgi çizimi olanlar ve "Anlatan kim?" (§6.7). */
function KisiSecimi({ values, set, project, characters }: FieldProps & { project?: StudioProject; characters: readonly StudioCharacter[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [allOpen, setAllOpen] = useState(false);
  const fitting = charactersFor(values.look, characters);
  const { cast, max } = castOf(values, characters);
  const selected = cast.map((character) => character.id);
  // Projenin karakterleri önde, sonra son kullanılanlar; seçili olan her zaman görünür.
  const rank = (character: StudioCharacter) => {
    const at = project?.defaultCharacterIds?.indexOf(character.id) ?? -1;
    return at < 0 ? 1e6 + character.order : at;
  };
  const ordered = [...fitting].sort((a, b) => rank(a) - rank(b));
  const visible = [...cast, ...ordered.filter((character) => !selected.includes(character.id))].slice(0, Math.max(VISIBLE_CHARACTERS, cast.length));

  const back = { target: { kind: "tool" as const, tool: "video" as const }, ...(project ? { project: project.id } : {}) };
  const boxes = {
    value: selected,
    max,
    use: "video" as const,
    // Öbür görünümün seçimi taslakta kalır; burada yalnız görünenler değişir.
    onChange: (ids: string[]) => set({ characterIds: [...values.characterIds.filter((id) => !fitting.some((character) => character.id === id)), ...ids] }),
    onNew: () => router.push(withReturn(toolHref("character"), back)),
    onComplete: (id: string) => router.push(withReturn(characterBuildHref(id), { ...back, pick: id })),
  };
  return (
    <Satir title={t("video-panel.who")}>
      <KarakterKutulari characters={visible} auto={t("video-panel.who.auto")} part="karakterler" {...boxes} />
      {values.look === "drawing" && !fitting.length && <p className="text-kit-small text-kit-soft">{t("video-panel.who.noDrawing")}</p>}
      {fitting.length > visible.length && <span><Dugme look="ghost" size={36} onClick={() => setAllOpen(true)}>{t("video-panel.who.all", { n: fitting.length })}</Dugme></span>}
      {values.look === "drawing" && cast.length > 0 && (
        <SecimKutusu label={t("video-panel.narrator")} value={selected.includes(values.presenter) ? values.presenter : ""} onChange={(presenter) => set({ presenter })} part="anlatan">
          <option value="">{t("video-panel.narrator.none")}</option>
          {cast.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}
        </SecimKutusu>
      )}
      <Pencere open={allOpen} size="large" title={t("video-panel.who.allTitle")} onClose={() => setAllOpen(false)}>
        <KarakterKutulari characters={ordered} {...boxes} />
      </Pencere>
    </Satir>
  );
}

/** Hazır resimleri videoda sahne yapmak (§7.11): en çok 6 resim ve her birine isteğe bağlı "nerede çıksın?" notu. */
function SahneResimleri({ values, set, project }: FieldProps & { project?: StudioProject }) {
  const { t } = useI18n();
  const [asked, setAsked] = useState(false);
  const refs = values.sceneRefs.flatMap((item) => refItemOf(item) ?? []);
  if (!refs.length && !asked) return <span className="-my-2.5"><Dugme look="ghost" size={36} onClick={() => setAsked(true)}>{t("video-panel.scenes.add")}</Dugme></span>;
  return (
    <div data-part="sahne-resimleri" className="flex flex-col gap-2.5">
      <ReferansAlani label={t("video-panel.scenes")} value={refs} max={SCENE_REFS_MAX} project={project?.id} onChange={(sceneRefs) => set({ sceneRefs })} />
      <p className="text-kit-tiny text-kit-soft">{t("video-panel.scenes.hint")}</p>
      {refs.map((item) => (
        <YaziAlani
          key={item.id}
          label={t("video-panel.scenes.note", { name: item.title ?? t("tools.ref.untitled") })}
          value={values.sceneNotes[item.id] ?? ""}
          maxLength={SCENE_NOTE_MAX}
          placeholder={t("video-panel.scenes.notePlaceholder")}
          onChange={(note) => set({ sceneNotes: { ...values.sceneNotes, [item.id]: note } })}
        />
      ))}
    </div>
  );
}
