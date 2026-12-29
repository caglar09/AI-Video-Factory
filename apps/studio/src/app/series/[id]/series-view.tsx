"use client";

import { voiceForLang } from "@ys/core/dialogue";
import type { SeriesRecord } from "@ys/core/series";
import type { VoiceService } from "@ys/pipeline/light";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { seriesEditHref, seriesHref, toolHref, videoHref } from "../../../lib/routes";
import { voiceName } from "../../../lib/voice-label";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { Pencere } from "../../../ui/kit/dialog";
import { useVoiceNames } from "../../../ui/kit/voice-library";
import { SesDinle } from "../../../ui/kit/voice-pick";
import { useI18n } from "../../locale-provider";
import type { CastCharacter, EpisodeStatus, SeriesEpisodeRow } from "../types";

const TONE: Record<EpisodeStatus, string> = {
  running: "border-kit-blue text-kit-blue",
  waiting: "border-kit-accent text-kit-accent",
  stopped: "border-kit-line text-kit-soft",
  error: "border-kit-red text-kit-red",
  done: "border-kit-line text-kit-text",
};

/** Bir serinin sayfası: bölümleri ve her bölüme kopyalanan kurulum. */
export function SeriesView({ record, episodes, characters, services, others }: {
  record: SeriesRecord;
  episodes: readonly SeriesEpisodeRow[];
  characters: readonly CastCharacter[];
  services: readonly VoiceService[];
  others: readonly { id: string; name: string }[];
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const names = new Intl.DisplayNames([locale], { type: "language" });
  const byId = new Map(characters.map((c) => [c.id, c]));
  const active = record.cast.filter((m) => m.active);
  const voiceNames = useVoiceNames(active.map((member) => voiceForLang(member.voices, record.lang)));
  const chips = [names.of(record.lang)!, t(`series.aspect.${record.aspect}`), ...(record.setting ? [record.setting] : []), t("series.page.tempo", { tempo: t(`series.tempo.${record.format.tempo}`) })];
  const newEpisode = toolHref("video", { source: "dialogue", seriesId: record.id });

  const remove = async () => {
    setWorking(true);
    setError("");
    try {
      const response = await fetch(`/api/series/${record.id}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: record.version }) });
      if (!response.ok) {
        const answer = (await response.json().catch(() => ({}))) as { error?: string };
        setError(answer.error || t("series.form.failed"));
        setWorking(false);
        return;
      }
      router.push(seriesHref());
      router.refresh();
    } catch {
      setError(t("series.form.failed"));
      setWorking(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold break-words">{record.name}</h1>
        <p className="text-kit-small text-kit-soft">{t("series.page.sub", { n: record.version })}</p>
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Kart part="bolumler">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">{t("series.page.episodes")}</h2>
            <Dugme look="primary" href={newEpisode}>{t("series.page.newEpisode")}</Dugme>
          </div>
          {episodes.length === 0 ? <p className="text-kit-soft">{t("series.page.noEpisodes")}</p> : (
            <ol className="flex flex-col divide-y divide-kit-line">
              {episodes.map((episode) => (
                <li key={episode.id}>
                  <Link href={videoHref(episode.id)} className="kit-focus flex items-center gap-3 rounded-lg py-3">
                    <span aria-hidden="true" className="flex size-7 flex-none items-center justify-center rounded-full bg-kit-field text-kit-tiny">{episode.number}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold break-words">{episode.title}</span>
                      {episode.version !== undefined && <span className="block text-kit-tiny text-kit-soft">{t("series.page.fromSetup", { n: episode.version })}</span>}
                    </span>
                    <span className={`flex-none rounded-full border px-2.5 py-0.5 text-kit-tiny ${TONE[episode.status]}`}>{t(`series.status.${episode.status}`)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          )}
          <p className="text-kit-small text-kit-soft">{t("series.page.approvalNote")}</p>
        </Kart>

        <div className="flex flex-col gap-4">
          <Kart part="kurulum">
            <h2 className="font-semibold">{t("series.page.setup")}</h2>
            <ul className="grid grid-cols-2 gap-3">
              {active.map((member) => {
                const voice = voiceForLang(member.voices, record.lang);
                return (
                  <li key={member.characterId} className="flex min-w-0 flex-col items-center gap-1 text-center">
                    <span className="aspect-[3/4] w-full overflow-hidden rounded-xl bg-kit-field">
                      {byId.get(member.characterId) && <img src={byId.get(member.characterId)!.image} alt="" className="size-full object-cover object-top" />}
                    </span>
                    <span className="w-full truncate font-semibold">{member.name}</span>
                    <span className="w-full text-kit-tiny break-words text-kit-soft">{voice ? voiceName(voice, services, t, voiceNames) : t("series.voice.none")}</span>
                    <SesDinle voice={voice} lang={record.lang} label={member.name} />
                  </li>
                );
              })}
            </ul>
            <ul className="flex flex-wrap gap-2">
              {chips.map((chip) => <li key={chip} className="rounded-full border border-kit-line bg-kit-field px-2.5 py-1 text-kit-tiny text-kit-soft">{chip}</li>)}
            </ul>
            <Dugme full href={seriesEditHref(record.id)}>{t("series.page.edit")}</Dugme>
            <p className="text-kit-tiny text-kit-soft">{t("series.page.editNote")}</p>
            <Dugme look="ghost" size={36} onClick={() => setDeleting(true)}>{t("series.page.delete")}</Dugme>
          </Kart>
          {others.length > 0 && (
            <Kart>
              <h2 className="font-semibold">{t("series.page.others")}</h2>
              <ul className="flex flex-col gap-2">
                {others.map((one) => (
                  <li key={one.id}><Link href={seriesHref(one.id)} className="kit-focus block rounded-xl border border-kit-line bg-kit-field px-3 py-2.5 break-words hover:border-kit-dashed">{one.name}</Link></li>
                ))}
              </ul>
            </Kart>
          )}
        </div>
      </div>
      <Pencere open={deleting} title={t("series.page.deleteTitle", { name: record.name })} sub={t("series.page.deleteDetails")} onClose={() => { if (!working) setDeleting(false); }}>
          {error && <p role="alert" className="text-kit-small break-words text-kit-red">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Dugme autofocus onClick={() => setDeleting(false)} disabled={working}>{t("series.form.cancel")}</Dugme>
            <Dugme look="primary" busy={working} onClick={() => void remove()}>{t("series.page.deleteConfirm")}</Dugme>
          </div>
      </Pencere>
    </div>
  );
}
