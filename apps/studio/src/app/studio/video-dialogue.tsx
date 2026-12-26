"use client";

import { DIALOGUE_LIMITS } from "@ys/core/dialogue";
import type { SeriesRecord } from "@ys/core/series";
import type { VoiceService } from "@ys/pipeline/light";
import Link from "next/link";
import { dialogueView, EMPTY_ELEMENT, withSeries, type DialogueChoices, type DialogueDraft, type ElementDraft, type ElementKind, type Speaker } from "../../lib/dialogue-draft";
import { foldName, PART_OF_LINE } from "../../lib/dialogue-text";
import { newSeriesHref, seriesHref } from "../../lib/routes";
import { voiceName } from "../../lib/voice-label";
import { Dugme } from "../../ui/kit/button";
import { Secenek } from "../../ui/kit/choice-group";
import { SecimKutusu } from "../../ui/kit/select-box";
import { SesDinle, SesSecici } from "../../ui/kit/voice-pick";
import { useI18n } from "../locale-provider";
import { VIDEO_LANGS } from "./video-values";
import { YaziAlani } from "./video-fields";

/*
 * Video aracının "diyalog" kaynağı: yeni bölüm. Sözler aynen gider; bölüm açılınca Senaryo durağında okunup
 * onaylanır. İleride "Konu anlat, ajan yazsın" seçeneği diyalog alanının yanına gelir; yazdığı metin yine bu
 * alana düşer.
 */

const ASPECTS = ["9:16", "16:9", "1:1"] as const;
const KINDS: readonly ElementKind[] = ["", "card", "strip", "list", "label"];
const LINK = "kit-focus rounded text-kit-small text-kit-accent hover:underline";

export function DiyalogAlanlari({ value, onChange, choices, services }: {
  value: DialogueDraft;
  onChange: (value: DialogueDraft) => void;
  choices: DialogueChoices;
  services: readonly VoiceService[];
}) {
  const { t, locale } = useI18n();
  const view = dialogueView(value, choices);
  const { record, lang, aspect, speakers, lines, unknown } = view;
  const set = (patch: Partial<DialogueDraft>) => onChange({ ...value, ...patch });
  const names = new Intl.DisplayNames([locale], { type: "language" });
  const langs = [...new Set<string>([...VIDEO_LANGS, lang])];
  const cast = speakers.filter((s) => s.included && s.name);

  const voiceField = (speaker: Speaker) => {
    const { key, name, own, voice } = speaker;
    // Seride hazır ses varsa yalnız adı yazar; yoksa (ya da serisizde) bu bölüm için seçilir.
    const pick = !record || !own;
    return (
      <div className="flex min-w-0 flex-col gap-2">
        {record && own && <p className="text-kit-small break-words text-kit-soft">{t("dialogue-new.voiceOf", { voice: voiceName(own, services, t) })}</p>}
        {record && !own && <p role="status" className="text-kit-small text-kit-accent">{t("dialogue-new.voiceMissing", { name, lang: names.of(lang)! })}</p>}
        {pick && (
          <SesSecici
            value={value.voices[key]}
            services={services}
            empty={own ? t("dialogue-new.useDefault", { voice: voiceName(own, services, t) }) : t("series.voice.none")}
            onChange={(next) => {
              const voices = { ...value.voices };
              if (next) voices[key] = next;
              else delete voices[key];
              set({ voices });
            }}
          />
        )}
        <SesDinle voice={voice} lang={lang} label={name || key} />
      </div>
    );
  };

  const pickSeries = (series: string) => onChange(withSeries(value, series, choices.series.find((one) => one.id === series)));
  const setCast = (i: number, patch: Partial<DialogueDraft["cast"][number]>) => set({ cast: value.cast.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const setElement = (i: number, patch: Partial<ElementDraft>) => set({ elements: value.elements.map((e, j) => (j === i ? { ...e, ...patch } : e)) });

  return (
    <>
      <div className="flex flex-col gap-2">
        <SecimKutusu label={t("dialogue-new.series")} value={value.series} onChange={pickSeries} part="seri-secimi">
          <option value="">{t("dialogue-new.noSeries")}</option>
          {view.missingSeries && <option value={value.series}>{t("dialogue-new.series.missing")}</option>}
          {choices.series.map((one: SeriesRecord) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </SecimKutusu>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <Link className={LINK} href={newSeriesHref()}>{t("dialogue-new.newSeries")}</Link>
          <Link className={LINK} href={seriesHref()}>{t("dialogue-new.allSeries")}</Link>
        </div>
      </div>

      <div className="flex flex-col gap-3" data-part="diyalog-konusanlar">
        <div className="font-medium">{t("dialogue-new.speakers")}</div>
        {record
          ? speakers.map((speaker) => (
              <div key={speaker.key} className="flex flex-col gap-2 rounded-2xl border border-kit-line p-3">
                <label className="flex min-h-9 cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    className="kit-focus size-5 flex-none accent-(--color-kit-accent)"
                    aria-label={t("dialogue-new.inEpisodeNamed", { name: speaker.name })}
                    checked={speaker.included}
                    onChange={(event) => set({ out: event.target.checked ? value.out.filter((id) => id !== speaker.key) : [...value.out, speaker.key] })}
                  />
                  {speaker.characterId && choices.cast.some((c) => c.id === speaker.characterId) && (
                    <img src={choices.cast.find((c) => c.id === speaker.characterId)!.image} alt="" className="h-12 w-9 flex-none rounded-lg bg-kit-field object-cover object-top" />
                  )}
                  <span className="min-w-0 flex-1 font-semibold break-words">{speaker.name}</span>
                  <span aria-hidden="true" className="text-kit-tiny text-kit-soft">{t("dialogue-new.inEpisode")}</span>
                </label>
                {speaker.included && voiceField(speaker)}
              </div>
            ))
          : value.cast.map((entry, i) => (
              <fieldset key={i} className="m-0 flex min-w-0 flex-col gap-2 rounded-2xl border border-kit-line p-3">
                <legend className="sr-only">{t("series.cast.speaker", { n: i + 1 })}</legend>
                <div className="flex items-center justify-between gap-3">
                  <span aria-hidden="true" className="font-semibold">{t("series.cast.speaker", { n: i + 1 })}</span>
                  {value.cast.length > 1 && (
                    <Dugme look="ghost" size={36} label={t("series.cast.removeNamed", { name: entry.name || String(i + 1) })} onClick={() => set({ cast: value.cast.filter((_, j) => j !== i), voices: {}, who: {}, names: {} })}>{t("series.cast.remove")}</Dugme>
                  )}
                </div>
                <SecimKutusu
                  label={t("series.cast.character")}
                  value={entry.characterId || (entry.name ? "narrator" : "")}
                  onChange={(picked) => {
                    const voices = { ...value.voices };
                    delete voices[String(i)];
                    const characterId = picked === "narrator" ? "" : picked;
                    const name = picked === "narrator" ? t("dialogue-new.narratorName") : choices.cast.find((c) => c.id === picked)?.name.slice(0, DIALOGUE_LIMITS.nameMax) ?? "";
                    set({ cast: value.cast.map((c, j) => (j === i ? { characterId, name } : c)), voices });
                  }}
                >
                  <option value="">{t("series.cast.pick")}</option>
                  <option value="narrator">{t("dialogue-new.narrator")}</option>
                  {choices.cast.map((c) => <option key={c.id} value={c.id} disabled={c.id !== entry.characterId && value.cast.some((other) => other.characterId === c.id)}>{c.name}</option>)}
                </SecimKutusu>
                {(entry.characterId || entry.name) && <YaziAlani label={t("series.cast.name")} value={entry.name} maxLength={DIALOGUE_LIMITS.nameMax} onChange={(name) => setCast(i, { name })} />}
                {voiceField(speakers[i]!)}
              </fieldset>
            ))}
        {!record && value.cast.length < DIALOGUE_LIMITS.speakers && (
          <Dugme full onClick={() => set({ cast: [...value.cast, { characterId: "", name: "" }] })}>{t("dialogue-new.addSpeaker")}</Dugme>
        )}
        {!services.length && (
          <div className="flex flex-wrap items-center gap-2 text-kit-small text-kit-soft">
            <p>{t("series.voice.noService")}</p>
            <Dugme size={36} href="/settings/connections">{t("series.voice.connect")}</Dugme>
          </div>
        )}
      </div>

      <YaziAlani
        label={t("dialogue-new.text")}
        part="diyalog-metni"
        rows={10}
        value={value.text}
        placeholder={t("dialogue-new.textPlaceholder")}
        hint={`${t("dialogue-new.textHint", { names: cast.map((s) => s.name).join(", ") || "…" })} ${t("dialogue-new.verbatim")}`}
        onChange={(text) => set({ text })}
      />

      {unknown.length > 0 && (
        <div data-part="bilinmeyen-adlar" className="flex flex-col gap-2 rounded-2xl border border-kit-accent p-3">
          <div className="font-medium">{t("dialogue-new.unknown")}</div>
          {unknown.map((name) => (
            <SecimKutusu key={name} label={t("dialogue-new.unknownWho", { name })} value={value.names[foldName(name)] ?? ""} onChange={(who) => set({ names: { ...value.names, [foldName(name)]: who } })}>
              <option value="">{t("dialogue-new.unknownPick")}</option>
              {cast.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
              <option value={PART_OF_LINE}>{t("dialogue-new.unknownText")}</option>
            </SecimKutusu>
          ))}
        </div>
      )}

      {lines.length > 0 && (
        <div data-part="replikler" className="flex flex-col gap-2">
          <div className="font-medium">{t("dialogue-new.lines", { n: lines.length })}</div>
          <ol className="flex flex-col gap-2">
            {lines.map((line, i) => {
              const speaker = speakers.find((s) => s.key === line.speaker);
              // Adı satırda yazılı olmayan replik için konuşan burada seçilir; adlı satırın sahibi satırdadır.
              const ask = !line.unknown && cast.length > 1 && line.key.startsWith(line.text);
              const note = value.notes[line.key];
              return (
                <li key={line.key} className="flex flex-col gap-1.5 rounded-xl border border-kit-line bg-kit-field p-2.5">
                  <p className="min-w-0 text-kit-small break-words">
                    <span className={`font-semibold ${speaker ? "" : "text-kit-accent"}`}>{speaker?.name ?? line.unknown ?? t("dialogue-new.linePick")}</span> {line.text}
                  </p>
                  {ask && (
                    <select
                      aria-label={t("dialogue-new.lineSpeaker", { n: i + 1 })}
                      value={value.who[line.key] ?? ""}
                      onChange={(event) => set({ who: { ...value.who, [line.key]: event.target.value } })}
                      className="kit-focus min-h-9 rounded-lg border border-kit-line bg-kit-card px-2 text-kit-small"
                    >
                      <option value="">{t("dialogue-new.linePick")}</option>
                      {cast.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
                    </select>
                  )}
                  {note === undefined
                    ? <button type="button" className={`${LINK} self-start`} aria-label={t("dialogue-new.noteLabel", { n: i + 1 })} onClick={() => set({ notes: { ...value.notes, [line.key]: "" } })}>{t("dialogue-new.note")}</button>
                    : <input
                        aria-label={t("dialogue-new.noteLabel", { n: i + 1 })}
                        placeholder={t("dialogue-new.noteLabel", { n: i + 1 })}
                        value={note}
                        maxLength={DIALOGUE_LIMITS.noteMax}
                        onChange={(event) => set({ notes: { ...value.notes, [line.key]: event.target.value } })}
                        className="kit-focus min-h-9 w-full rounded-lg border border-kit-line bg-kit-card px-2 text-kit-small placeholder:text-kit-dim"
                      />}
                </li>
              );
            })}
          </ol>
        </div>
      )}

      <div data-part="ekran-ogeleri" className="flex flex-col gap-3">
        <div>
          <div className="font-medium">{t("dialogue-new.elements")} <span className="text-kit-small font-normal text-kit-soft">{t("dialogue-new.optional")}</span></div>
          <p className="text-kit-tiny text-kit-soft">{t("dialogue-new.elementsHint")}</p>
        </div>
        {value.elements.map((element, i) => (
          <fieldset key={i} className="m-0 flex min-w-0 flex-col gap-2 rounded-2xl border border-kit-line p-3">
            <legend className="sr-only">{t("dialogue-new.element", { n: i + 1 })}</legend>
            <YaziAlani label={t("dialogue-new.elementText")} rows={2} maxLength={DIALOGUE_LIMITS.elementTextMax} value={element.text} onChange={(text) => setElement(i, { text })} />
            <SecimKutusu label={t("dialogue-new.elementKind")} value={element.kind} onChange={(kind) => setElement(i, { kind: kind as ElementKind })}>
              {KINDS.map((kind) => <option key={kind} value={kind}>{t(`dialogue-new.kind.${kind || "auto"}`)}</option>)}
            </SecimKutusu>
            {element.kind === "list" && <YaziAlani label={t("dialogue-new.elementItems")} rows={3} value={element.items} onChange={(items) => setElement(i, { items })} />}
            <SecimKutusu label={t("dialogue-new.elementSpeaker")} value={element.speaker} onChange={(speaker) => setElement(i, { speaker })}>
              <option value="">{t("dialogue-new.elementNobody")}</option>
              {cast.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
            </SecimKutusu>
            <SecimKutusu label={t("dialogue-new.elementLine")} value={lines.some((l) => l.key === element.line) ? element.line : ""} onChange={(line) => setElement(i, { line })}>
              <option value="">{t("dialogue-new.elementAnyTime")}</option>
              {lines.map((line, n) => <option key={line.key} value={line.key}>{t("dialogue-new.elementLineN", { n: n + 1, text: line.text.slice(0, 40) })}</option>)}
            </SecimKutusu>
            <YaziAlani label={t("dialogue-new.elementNote")} maxLength={DIALOGUE_LIMITS.noteMax} value={element.note} onChange={(note) => setElement(i, { note })} />
            <Dugme look="ghost" size={36} label={t("dialogue-new.removeElement", { n: i + 1 })} onClick={() => set({ elements: value.elements.filter((_, j) => j !== i) })}>{t("dialogue-new.remove")}</Dugme>
          </fieldset>
        ))}
        {value.elements.length < DIALOGUE_LIMITS.elements && <Dugme full onClick={() => set({ elements: [...value.elements, { ...EMPTY_ELEMENT }] })}>{t("dialogue-new.addElement")}</Dugme>}
      </div>

      <SecimKutusu label={t("video-panel.lang")} value={lang} onChange={(next) => set({ lang: next })}>
        {langs.map((code) => <option key={code} value={code}>{names.of(code)}</option>)}
      </SecimKutusu>
      <Secenek label={t("series.settings.aspect")} value={aspect} onChange={(next) => set({ aspect: next })} options={ASPECTS.map((one) => ({ value: one, label: t(`series.aspect.${one}`) }))} />
      <YaziAlani label={t("dialogue-new.title")} value={value.title} maxLength={200} onChange={(title) => set({ title })} />
    </>
  );
}
