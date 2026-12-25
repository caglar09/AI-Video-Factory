"use client";

import { useId, useState, type ReactNode } from "react";
import { limitOf } from "../../lib/limit";
import { VOICES } from "../../lib/voices";
import { Secenek } from "../../ui/kit/choice-group";
import { YaziTipiSatiri } from "../../ui/kit/font-picker";
import { SecimKutusu } from "../../ui/kit/select-box";
import { Anahtar } from "../../ui/kit/switch";
import { LimitNote } from "../../ui/limit-note";
import { useI18n } from "../locale-provider";
import type { VideoValues } from "./types";
import { aspectValues, VIDEO_LANGS } from "./video-values";

/* Video panelinin dört kaynağının ortak alanları. */

export type SetVideo = (patch: Partial<VideoValues>) => void;
export interface FieldProps { values: VideoValues; set: SetVideo }

const FIELD = "kit-focus w-full rounded-xl border border-kit-line bg-kit-field px-3 text-kit-text placeholder:text-kit-dim";

/** Etiketli yazı kutusu. `rows` 1 ise tek satır. `type` yalnız tek satırda geçerlidir. */
export function YaziAlani({ label, value, onChange, placeholder, hint, rows = 1, maxLength, type = "text", list, part }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  rows?: number;
  maxLength?: number;
  type?: "text" | "url" | "number";
  /** Öneri listesi (`datalist`). */
  list?: readonly string[];
  part?: string;
}) {
  const id = useId();
  const shared = { id, value, placeholder, maxLength, "aria-describedby": hint ? `${id}-hint` : undefined };
  return (
    <div data-part={part} className="flex flex-col gap-2">
      <label htmlFor={id} className="font-medium">{label}</label>
      {rows > 1
        ? <textarea {...shared} rows={rows} onChange={(event) => onChange(event.target.value)} className={`${FIELD} block resize-y py-3 text-kit/[21px]`} />
        : <input {...shared} type={type} step="any" inputMode={type === "number" ? "decimal" : undefined} list={list ? `${id}-list` : undefined} onChange={(event) => onChange(event.target.value)} className={`${FIELD} min-h-11`} />}
      {list && <datalist id={`${id}-list`}>{list.map((name) => <option key={name} value={name} />)}</datalist>}
      {hint && <p id={`${id}-hint`} className="text-kit-tiny text-kit-soft">{hint}</p>}
    </div>
  );
}

/** Başlığı olan seçim satırı. */
export function Satir({ title, children }: { title: string; children: ReactNode }) {
  return <div className="flex flex-col gap-2.5"><div className="font-medium">{title}</div>{children}</div>;
}

const SECOND_CHOICES = ["15", "30", "60"];

/** Süre, saniye: 15, 30, 60 ya da "Başka" (yazılır). */
export function SaniyeSecimi({ values, set }: FieldProps) {
  const { t } = useI18n();
  const [other, setOther] = useState(false);
  const free = other || !SECOND_CHOICES.includes(values.sec);
  const pick = (choice: string) => {
    setOther(choice === "other");
    if (choice !== "other") set({ sec: choice });
  };
  return (
    <Satir title={t("video-panel.duration")}>
      <Secenek
        label={t("video-panel.duration")}
        value={free ? "other" : values.sec}
        onChange={pick}
        part="sure"
        options={[...SECOND_CHOICES.map((n) => ({ value: n, label: t("video-panel.seconds", { n }) })), { value: "other", label: t("video-panel.other") }]}
      />
      {free && <YaziAlani type="number" label={t("video-panel.otherSeconds")} value={values.sec} onChange={(sec) => set({ sec })} />}
    </Satir>
  );
}

export function DilSecimi({ values, set }: FieldProps) {
  const { t, locale } = useI18n();
  const names = new Intl.DisplayNames([locale], { type: "language" });
  // Seriden ya da önceki videodan listede olmayan bir dil gelebilir; o da görünür.
  const langs = [...new Set<string>([...VIDEO_LANGS, values.lang])];
  return (
    <SecimKutusu label={t("video-panel.lang")} value={values.lang} onChange={(lang) => set({ lang })}>
      {langs.map((code) => <option key={code} value={code}>{names.of(code)}</option>)}
    </SecimKutusu>
  );
}

export function SesSecimi({ values, set }: FieldProps) {
  const { t } = useI18n();
  const known = VOICES.some((voice) => voice.id === values.voiceId);
  return (
    <SecimKutusu label={t("video-panel.voice")} value={values.voiceId} onChange={(voiceId) => set({ voiceId })}>
      {VOICES.map((voice) => <option key={voice.id} value={voice.id}>{t(voice.label)}</option>)}
      {!known && <option value={values.voiceId}>{values.voiceId}</option>}
    </SecimKutusu>
  );
}

/** Harcama sınırı, isteğe bağlı (§7.10). `services`: fiyat bildirmeyen servisler, sınır onları durdurmaz. */
export function SinirAlani({ values, set, services = [], over = false }: FieldProps & { services?: readonly string[]; over?: boolean }) {
  const { t } = useI18n();
  return (
    <div>
      <YaziAlani type="number" label={t("video-panel.limit")} value={values.limit} placeholder={t("video-panel.limit.none")} onChange={(limit) => set({ limit })} />
      {over && <p role="status" className="mt-1 text-kit-small text-kit-red">{t("video-panel.limit.over")}</p>}
      {limitOf(values.limit) !== undefined && <LimitNote services={services} />}
    </div>
  );
}

/** Altyazı, müzik ve ses efektleri. */
export function SesAnahtarlari({ values, set, sfx = true }: FieldProps & { sfx?: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <Anahtar checked={values.captions} label={t("video-panel.captions")} onChange={(captions) => set({ captions })} />
      <Anahtar checked={values.music} label={t("video-panel.music")} onChange={(music) => set({ music })} />
      {sfx && <Anahtar checked={values.sfx} label={t("video-panel.sfx")} onChange={(next) => set({ sfx: next })} />}
    </>
  );
}

/** Biçim. Kare yalnız projeden ya da önceki videodan geldiyse listede durur; grafik film kareyi yatay çeker. */
export function BicimSecimi({ values, set, square = false }: FieldProps & { square?: boolean }) {
  const { t } = useI18n();
  const shape = "rounded-[3px] border-[1.5px] border-current";
  return (
    <Satir title={t("video-panel.format")}>
      <Secenek
        label={t("video-panel.format")}
        value={values.aspect === "1:1" && !square ? "16:9" : values.aspect}
        onChange={(aspect) => set(aspectValues(aspect))}
        part="bicim"
        options={[
          { value: "16:9", label: t("video-panel.format.landscape"), icon: <span aria-hidden="true" className={`h-3 w-5 ${shape}`} /> },
          { value: "9:16", label: t("video-panel.format.portrait"), icon: <span aria-hidden="true" className={`h-5 w-3 ${shape}`} /> },
          ...(square ? [{ value: "1:1" as const, label: t("video-panel.format.square"), icon: <span aria-hidden="true" className={`size-[15px] ${shape}`} /> }] : []),
        ]}
      />
    </Satir>
  );
}

/** Yazı tipi satırı: konudan, çekimden ve filmden videoda aynı. */
export function YaziTipiSecimi({ values, set }: FieldProps) {
  return (
    <YaziTipiSatiri
      value={{ heading: values.headingFont, body: values.bodyFont, captionLook: values.captionLook }}
      lang={values.lang}
      onChange={({ heading, body, captionLook }) => set({ headingFont: heading, bodyFont: body, captionLook })}
    />
  );
}
