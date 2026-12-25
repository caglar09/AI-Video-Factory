"use client";

import { FOOTAGE_FILES } from "../../lib/footage-upload";
import { GelismisBolum } from "../../ui/kit/advanced";
import type { RefItem } from "../../ui/kit/reference-drop";
import { Anahtar } from "../../ui/kit/switch";
import { useI18n } from "../locale-provider";
import { DosyaAlani } from "./upload-field";
import { DilSecimi, SaniyeSecimi, SesAnahtarlari, SesSecimi, SinirAlani, YaziAlani, YaziTipiSecimi, type FieldProps } from "./video-fields";
import { FOOTAGE_FILES_MAX } from "./video-values";

/** Kaynak "Kendi çekimlerim": dosyalar, kısa tarif ve süre önde; kalanı Gelişmiş'te (§5.2). */
export function CekimAlanlari({ values, set, project, incoming, onIncomingTaken, onBusy }: FieldProps & {
  project?: string;
  incoming: readonly RefItem[];
  onIncomingTaken: () => void;
  onBusy: (change: 1 | -1) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <DosyaAlani
        label={t("video-panel.files")}
        drop={t("video-panel.files.drop")}
        hint={t("video-panel.files.hint", { max: FOOTAGE_FILES_MAX })}
        accept={FOOTAGE_FILES}
        max={FOOTAGE_FILES_MAX}
        files={values.files}
        onChange={(files) => set({ files })}
        onBusy={onBusy}
        project={project}
        library
        incoming={incoming}
        onIncomingTaken={onIncomingTaken}
        part="dosyalar"
      />
      <YaziAlani rows={3} label={t("video-panel.footage.topic")} value={values.topic} maxLength={300} placeholder={t("video-panel.footage.placeholder")} onChange={(topic) => set({ topic })} part="konu" />
      <SaniyeSecimi values={values} set={set} />
      <YaziTipiSecimi values={values} set={set} />
      <GelismisBolum part="gelismis">
        <DilSecimi values={values} set={set} />
        <SesSecimi values={values} set={set} />
        <YaziAlani rows={3} label={t("video-panel.texts")} hint={t("video-panel.texts.hint")} value={values.texts} onChange={(texts) => set({ texts })} />
        <Anahtar checked={values.footageNarration} label={t("video-panel.narration")} onChange={(footageNarration) => set({ footageNarration })} />
        <Anahtar checked={values.transcribe} label={t("video-panel.transcribe")} hint={t("video-panel.transcribe.hint")} onChange={(transcribe) => set({ transcribe })} />
        <SesAnahtarlari values={values} set={set} />
        <SinirAlani values={values} set={set} />
      </GelismisBolum>
    </>
  );
}
