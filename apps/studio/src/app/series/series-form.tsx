"use client";

import type { VoicesByLang } from "@ys/core";
import { voiceForLang } from "@ys/core/dialogue";
import { activeMembers, SERIES_LIMITS, type SeriesRecord, type SeriesTempo } from "@ys/core/series";
import type { VoiceService } from "@ys/pipeline/light";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorKey } from "../../lib/errors";
import { fontChoiceOf, type FontValue } from "../../lib/font-choice";
import { seriesHref, toolHref } from "../../lib/routes";
import { Dugme } from "../../ui/kit/button";
import { Kart } from "../../ui/kit/card";
import { Secenek } from "../../ui/kit/choice-group";
import { YaziTipiSatiri } from "../../ui/kit/font-picker";
import { SecimKutusu } from "../../ui/kit/select-box";
import { Anahtar } from "../../ui/kit/switch";
import { MetinKutusu } from "../../ui/kit/text-field";
import { SesDinle, SesSecici, type VoiceValue } from "../../ui/kit/voice-pick";
import { useI18n } from "../locale-provider";
import { VIDEO_LANGS } from "../studio/video-values";
import type { CastCharacter } from "./types";

/*
 * Seri kurulumu (yeni ve düzenleme). Sunucu listede olmayan eski oyuncuyu pasif saklar; bu yüzden istek yalnız etkin
 * konuşmacıları ve bu ekranda değiştirilen sesleri gönderir.
 */

interface Member {
  key: number;
  characterId: string;
  name: string;
  role: string;
  /** Kayıttaki ya da karakterdeki sesler. */
  voices: VoicesByLang;
  /** Bu ekranda seçilen; `null` o dilin sesini kaldırır. */
  edits: Record<string, VoiceValue | null>;
}

const ASPECTS = ["9:16", "16:9", "1:1"] as const;
const TEMPOS: readonly SeriesTempo[] = ["relaxed", "normal", "brisk"];

export function voiceOf(member: Pick<Member, "voices" | "edits">, lang: string): VoiceValue | undefined {
  const edit = member.edits[lang];
  return edit === undefined ? voiceForLang(member.voices, lang) : edit ?? undefined;
}

const fold = (name: string) => name.trim().toLocaleLowerCase("tr");

export function SeriesForm({ record, characters, services, name: suggested }: {
  record?: SeriesRecord;
  characters: readonly CastCharacter[];
  services: readonly VoiceService[];
  /** Yalnız adı olan eski seriden gelen ad. */
  name?: string;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [nextKey, setNextKey] = useState(100);
  const [name, setName] = useState(record?.name ?? suggested ?? "");
  const [members, setMembers] = useState<Member[]>(() =>
    record
      ? activeMembers(record).map((m, key) => ({ key, characterId: m.characterId, name: m.name, role: m.role ?? "", voices: m.voices, edits: {} }))
      : [{ key: 0, characterId: "", name: "", role: "", voices: {}, edits: {} }]);
  const [lang, setLang] = useState(record?.lang ?? "tr");
  const [voiceLang, setVoiceLang] = useState(record?.lang ?? "tr");
  const [aspect, setAspect] = useState<SeriesRecord["aspect"]>(record?.aspect ?? "9:16");
  const [setting, setSetting] = useState(record?.setting ?? "");
  const [tempo, setTempo] = useState<SeriesTempo>(record?.format.tempo ?? "normal");
  const [captions, setCaptions] = useState(record?.captions ?? true);
  const [music, setMusic] = useState(record?.music ?? true);
  const [sfx, setSfx] = useState(record?.sfx ?? true);
  const saved = record?.look.fontChoice;
  const [font, setFont] = useState<FontValue>({ heading: saved?.heading ?? "", body: saved?.body ?? "", captionLook: saved?.captionLook ?? "" });
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const names = new Intl.DisplayNames([locale], { type: "language" });
  const langs = [...new Set<string>([...VIDEO_LANGS, lang, voiceLang])];
  const byId = new Map(characters.map((c) => [c.id, c]));
  const chosen = members.flatMap((m) => byId.get(m.characterId) ?? []);
  const style = chosen[0] && `${chosen[0].pack}/${chosen[0].lineStyle}`;
  const mixed = chosen.some((c) => `${c.pack}/${c.lineStyle}` !== style);
  const removed = (record?.cast ?? []).filter((m) => !members.some((own) => own.characterId === m.characterId));
  const full = members.length >= SERIES_LIMITS.cast;

  const update = (key: number, patch: Partial<Member>) => setMembers((list) => list.map((m) => (m.key === key ? { ...m, ...patch } : m)));
  const add = (member: Omit<Member, "key">) => {
    setMembers((list) => [...list, { ...member, key: nextKey }]);
    setNextKey(nextKey + 1);
  };
  /** Serinin eski oyuncusu aynı adı ve sesiyle döner; yeni karakter kendi adı ve varsayılan sesleriyle gelir. */
  const memberFor = (characterId: string): Omit<Member, "key"> => {
    const old = record?.cast.find((m) => m.characterId === characterId);
    if (old) return { characterId, name: old.name, role: old.role ?? "", voices: old.voices, edits: {} };
    const character = byId.get(characterId);
    return { characterId, name: character?.name.slice(0, SERIES_LIMITS.memberName) ?? "", role: "", voices: character?.voices ?? {}, edits: {} };
  };

  const problem = !name.trim() ? "series.form.missingName"
    : !members.length ? "series.form.missingCast"
    : members.some((m) => !m.characterId || !m.name.trim()) ? "series.form.missingCharacter"
    : new Set(members.map((m) => m.characterId)).size < members.length || new Set(members.map((m) => fold(m.name))).size < members.length ? "series.form.duplicate"
    : mixed ? "series.cast.sameStyle"
    : undefined;

  const save = async () => {
    setWorking(true);
    setError("");
    const fontChoice = fontChoiceOf(font);
    const setup = {
      name: name.trim(),
      cast: members.map((m) => ({ characterId: m.characterId, name: m.name.trim(), role: m.role.trim(), ...(Object.keys(m.edits).length ? { voices: m.edits } : {}), active: true })),
      lang,
      aspect,
      setting: setting.trim(),
      captions,
      music,
      sfx,
      format: { tempo },
      fontChoice: Object.keys(fontChoice).length ? fontChoice : null,
    };
    try {
      const response = await fetch(record ? `/api/series/${record.id}` : "/api/series", {
        method: record ? "PUT" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(record ? { version: record.version, ...setup } : setup),
      });
      const answer = (await response.json().catch(() => ({}))) as { series?: SeriesRecord; error?: string };
      if (!response.ok || !answer.series) {
        const known = answer.error ? errorKey(answer.error) : undefined;
        setError(known ? t(known.key, known.vars) : answer.error || t("series.form.failed"));
        setWorking(false);
        return;
      }
      router.push(seriesHref(answer.series.id));
      router.refresh();
    } catch {
      setError(t("series.form.failed"));
      setWorking(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold break-words">{record ? t("series.form.edit", { name: record.name }) : t("series.form.new")}</h1>
        <p className="text-kit-small text-kit-soft">{t("series.form.sub")}</p>
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Kart>
            <MetinKutusu label={t("series.form.name")} value={name} onChange={setName} />
            <div className="flex flex-col gap-2">
              <h2 className="font-semibold">{t("series.form.tempo")}</h2>
              <Secenek label={t("series.form.tempo")} value={tempo} onChange={setTempo} options={TEMPOS.map((value) => ({ value, label: t(`series.tempo.${value}`), hint: t(`series.tempo.${value}.hint`) }))} />
            </div>
          </Kart>

          <Kart part="kadro">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-semibold">{t("series.cast.title")} <span className="text-kit-small font-normal text-kit-soft">{t("series.cast.max", { n: SERIES_LIMITS.cast })}</span></h2>
              <div className="w-full sm:w-64">
                <SecimKutusu label={t("series.cast.voiceLang")} value={voiceLang} onChange={setVoiceLang}>
                  {langs.map((code) => <option key={code} value={code}>{names.of(code)}</option>)}
                </SecimKutusu>
              </div>
            </div>
            {!characters.length && (
              <div className="flex flex-wrap items-center gap-2 text-kit-small text-kit-soft">
                <p>{t("series.cast.noCharacters")}</p>
                <Dugme size={36} href={toolHref("character")}>{t("series.cast.newCharacter")}</Dugme>
              </div>
            )}
            {!services.length && (
              <div className="flex flex-wrap items-center gap-2 text-kit-small text-kit-soft">
                <p>{t("series.voice.noService")}</p>
                <Dugme size={36} href="/settings/connections">{t("series.voice.connect")}</Dugme>
              </div>
            )}
            {members.map((member, i) => {
              const picture = byId.get(member.characterId)?.image;
              const voice = voiceOf(member, voiceLang);
              const others = Object.keys({ ...member.voices, ...member.edits }).filter((code) => code !== voiceLang && voiceOf(member, code));
              return (
                <fieldset key={member.key} data-part="konusmaci" className="m-0 flex min-w-0 flex-col gap-3 rounded-2xl border border-kit-line p-3">
                  <legend className="sr-only">{t("series.cast.speaker", { n: i + 1 })}</legend>
                  <div className="flex items-center justify-between gap-3">
                    <span aria-hidden="true" className="font-semibold">{t("series.cast.speaker", { n: i + 1 })}</span>
                    <Dugme look="ghost" size={36} label={t("series.cast.removeNamed", { name: member.name || String(i + 1) })} onClick={() => setMembers((list) => list.filter((m) => m.key !== member.key))}>{t("series.cast.remove")}</Dugme>
                  </div>
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <div aria-hidden="true" className="h-24 w-18 flex-none self-start overflow-hidden rounded-xl bg-kit-field">
                      {picture && <img src={picture} alt="" className="size-full object-cover object-top" />}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-3">
                      <SecimKutusu label={t("series.cast.character")} value={member.characterId} onChange={(id) => update(member.key, memberFor(id))}>
                        <option value="">{t("series.cast.pick")}</option>
                        {member.characterId && !byId.has(member.characterId) && <option value={member.characterId}>{member.name}</option>}
                        {characters.map((c) => <option key={c.id} value={c.id} disabled={c.id !== member.characterId && members.some((m) => m.characterId === c.id)}>{c.name}</option>)}
                      </SecimKutusu>
                      <MetinKutusu label={t("series.cast.name")} value={member.name} onChange={(value) => update(member.key, { name: value })} />
                      <MetinKutusu label={t("series.cast.role")} value={member.role} onChange={(role) => update(member.key, { role })} />
                      <SesSecici value={voice} services={services} lang={voiceLang} speaker={member.name || String(i + 1)} empty={t("series.voice.none")} onChange={(next) => update(member.key, { edits: { ...member.edits, [voiceLang]: next ?? null } })} />
                      <SesDinle voice={voice} lang={voiceLang} label={member.name || String(i + 1)} />
                      {others.length > 0 && <p className="text-kit-tiny text-kit-soft">{t("series.cast.otherLangs", { langs: others.map((code) => names.of(code)).join(", ") })}</p>}
                    </div>
                  </div>
                </fieldset>
              );
            })}
            <Dugme full disabled={full || !characters.length} onClick={() => add({ characterId: "", name: "", role: "", voices: {}, edits: {} })}>{t("series.cast.add")}</Dugme>
            {removed.length > 0 && (
              <div data-part="cikarilanlar" className="flex flex-col gap-2 border-t border-kit-line pt-3">
                <h3 className="text-kit-small font-semibold">{t("series.cast.removed")}</h3>
                <p className="text-kit-tiny text-kit-soft">{t("series.cast.removedHint")}</p>
                <div className="flex flex-wrap gap-2">
                  {removed.map((m) => <Dugme key={m.characterId} size={36} disabled={full} onClick={() => add(memberFor(m.characterId))}>{t("series.cast.restore", { name: m.name })}</Dugme>)}
                </div>
              </div>
            )}
          </Kart>

          <Kart>
            <h2 className="font-semibold">{t("series.settings.title")}</h2>
            <SecimKutusu label={t("series.settings.lang")} value={lang} onChange={(next) => { setLang(next); setVoiceLang(next); }}>
              {langs.map((code) => <option key={code} value={code}>{names.of(code)}</option>)}
            </SecimKutusu>
            <Secenek label={t("series.settings.aspect")} value={aspect} onChange={setAspect} options={ASPECTS.map((value) => ({ value, label: t(`series.aspect.${value}`) }))} />
            <MetinKutusu label={t("series.settings.setting")} hint={t("series.settings.settingHint")} value={setting} onChange={setSetting} />
            <div>
              <Anahtar label={t("series.settings.captions")} checked={captions} onChange={setCaptions} />
              <Anahtar label={t("series.settings.music")} checked={music} onChange={setMusic} />
              <Anahtar label={t("series.settings.sfx")} checked={sfx} onChange={setSfx} />
            </div>
            <YaziTipiSatiri value={font} lang={lang} onChange={setFont} />
          </Kart>
        </div>

        <aside className="lg:sticky lg:top-4">
          <Kart tone="attention">
            <h2 className="font-semibold">{t("series.preview.title")}</h2>
            <div data-part="kadro-onizleme" className={`mx-auto flex w-full items-end justify-center gap-2 overflow-hidden rounded-xl bg-kit-field p-3 ${aspect === "9:16" ? "aspect-[9/16] max-w-[220px]" : aspect === "1:1" ? "aspect-square" : "aspect-video"}`}>
              {chosen.length ? chosen.map((c) => <img key={c.id} src={c.image} alt={c.name} className="max-h-[60%] min-w-0 flex-1 object-contain object-bottom" />) : <p className="self-center text-center text-kit-small text-kit-soft">{t("series.preview.empty")}</p>}
            </div>
            <p className="text-kit-small text-kit-soft">{t("series.preview.same")}</p>
            {error && <p role="alert" className="text-kit-small break-words text-kit-red">{error}</p>}
            {problem && <p role="status" className="text-kit-small text-kit-soft">{t(problem)}</p>}
            <Dugme look="primary" size={48} full busy={working} disabled={Boolean(problem)} onClick={() => void save()}>{record ? t("series.form.save") : t("series.form.create")}</Dugme>
            <Link href={seriesHref(record?.id)} className="kit-focus rounded-lg py-2 text-center text-kit-soft hover:text-kit-text">{t("series.form.cancel")}</Link>
          </Kart>
        </aside>
      </div>
    </div>
  );
}
