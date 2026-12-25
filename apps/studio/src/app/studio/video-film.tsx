"use client";

import { IMAGE_FILES } from "../../lib/footage-upload";
import { GelismisBolum } from "../../ui/kit/advanced";
import { Anahtar } from "../../ui/kit/switch";
import { useI18n } from "../locale-provider";
import { DosyaAlani } from "./upload-field";
import { BicimSecimi, DilSecimi, SaniyeSecimi, SesAnahtarlari, SesSecimi, SinirAlani, YaziAlani, YaziTipiSecimi, type FieldProps } from "./video-fields";
import { colorsOf, FILM_FILES_MAX } from "./video-values";

/** Kaynak "Yazı ve grafik": tarif, süre, biçim, renkler ve logo önde; anlatım, dil ve ses Gelişmiş'te. */
export function FilmAlanlari({ values, set, project, onBusy }: FieldProps & { project?: string; onBusy: (change: 1 | -1) => void }) {
  const { t } = useI18n();
  return (
    <>
      <YaziAlani rows={4} label={t("video-panel.film.topic")} value={values.topic} maxLength={2000} placeholder={t("video-panel.film.placeholder")} onChange={(topic) => set({ topic })} part="konu" />
      <SaniyeSecimi values={values} set={set} />
      <BicimSecimi values={values} set={set} />
      <div className="flex flex-col gap-2">
        <YaziAlani label={t("video-panel.colors")} hint={t("video-panel.colors.hint")} value={values.colors} placeholder={t("video-panel.colors.placeholder")} onChange={(colors) => set({ colors })} part="renkler" />
        <div data-part="renk-ornekleri" className="flex gap-1.5">
          {colorsOf(values.colors).map((color) => <span key={color} role="img" aria-label={color} className="size-7 rounded-lg border border-kit-line" style={{ background: color }} />)}
        </div>
      </div>
      <DosyaAlani
        label={t("video-panel.images")}
        drop={t("video-panel.images.drop")}
        hint={t("video-panel.images.hint", { max: FILM_FILES_MAX })}
        accept={IMAGE_FILES}
        max={FILM_FILES_MAX}
        files={values.filmFiles}
        onChange={(filmFiles) => set({ filmFiles })}
        onBusy={onBusy}
        project={project}
        library
        part="dosyalar"
      />
      <YaziTipiSecimi values={values} set={set} />
      <GelismisBolum part="gelismis">
        <DilSecimi values={values} set={set} />
        <Anahtar checked={values.filmNarration} label={t("video-panel.narration")} hint={t("video-panel.narration.film")} onChange={(filmNarration) => set({ filmNarration })} />
        {values.filmNarration && <SesSecimi values={values} set={set} />}
        <SesAnahtarlari values={values} set={set} />
        <SinirAlani values={values} set={set} />
      </GelismisBolum>
    </>
  );
}
