"use client";

import { GelismisBolum } from "../../ui/kit/advanced";
import { Anahtar } from "../../ui/kit/switch";
import { useI18n } from "../locale-provider";
import { DilSecimi, SesAnahtarlari, SinirAlani, YaziAlani, type FieldProps } from "./video-fields";

/** Kaynak "YouTube videosu": adres, haklar ve kaç Short önde; kalanı Gelişmiş'te. Haklar işareti taslakta saklanmaz. */
export function YoutubeAlanlari({ values, set, rights, onRights }: FieldProps & { rights: boolean; onRights: (rights: boolean) => void }) {
  const { t } = useI18n();
  return (
    <>
      {/* Adres değişince onay yeniden istenir: işaret önceki video içindi. */}
      <YaziAlani type="url" label={t("video-panel.url")} value={values.url} placeholder={t("video-panel.url.placeholder")} onChange={(url) => { set({ url }); onRights(false); }} part="adres" />
      <Anahtar checked={rights} label={t("video-panel.rights")} hint={t("video-panel.rights.hint")} onChange={onRights} part="haklar" />
      <YaziAlani type="number" label={t("video-panel.count")} value={values.count} onChange={(count) => set({ count })} part="adet" />
      <GelismisBolum part="gelismis">
        <YaziAlani rows={2} label={t("video-panel.youtube.note")} value={values.note} placeholder={t("video-panel.youtube.notePlaceholder")} onChange={(note) => set({ note })} />
        <DilSecimi values={values} set={set} />
        <YaziAlani type="number" label={t("video-panel.minSec")} value={values.minSec} onChange={(minSec) => set({ minSec })} />
        <YaziAlani type="number" label={t("video-panel.maxSec")} value={values.maxSec} onChange={(maxSec) => set({ maxSec })} />
        <Anahtar checked={values.transcribe} label={t("video-panel.transcribe")} hint={t("video-panel.transcribe.hint")} onChange={(transcribe) => set({ transcribe })} />
        <SesAnahtarlari values={values} set={set} />
        <SinirAlani values={values} set={set} />
      </GelismisBolum>
    </>
  );
}
