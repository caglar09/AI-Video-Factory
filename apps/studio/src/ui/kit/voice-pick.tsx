"use client";

import type { ListenCost, VoiceService } from "@ys/pipeline/light";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../app/locale-provider";
import { priceText } from "../../app/videos/[id]/reads-as";
import { serviceName } from "../../lib/voice-label";
import { VOICES } from "../../lib/voices";
import { Dugme } from "./button";
import { SecimKutusu } from "./select-box";
import { SesKutuphanesi } from "./voice-library";
import { MetinKutusu } from "./text-field";

/*
 * Bir konuşanın sesi: servis ve ses adı, yanında aynı ücret kuralıyla "Dinle" (henüz bölüm yokken). Seri formu ve
 * yeni diyalog bölümü kullanır.
 */

export interface VoiceValue { providerId: string; voiceId?: string }

const OWN = "__own";

export function SesSecici({ value, services, empty, lang, speaker, onChange, part }: {
  value: VoiceValue | undefined;
  services: readonly VoiceService[];
  /** Seçim yokken servis listesinde yazan satır. */
  empty: string;
  /** Ses listesinin açılacağı dil. */
  lang: string;
  /** Ekran okuyucu için konuşanın adı (ses listesi düğmesi). */
  speaker?: string;
  onChange: (value: VoiceValue | undefined) => void;
  part?: string;
}) {
  const { t } = useI18n();
  const providerId = value?.providerId ?? "";
  const voiceId = value?.voiceId ?? "";
  const current = services.find((one) => one.id === providerId);
  const presets = current?.service === "elevenlabs" ? VOICES.filter((voice) => voice.id) : [];
  const [own, setOwn] = useState(false);
  const typed = own || !presets.length || (voiceId !== "" && !presets.some((voice) => voice.id === voiceId));
  const pickService = (id: string) => {
    setOwn(false);
    if (!id) return onChange(undefined);
    const next = services.find((one) => one.id === id)!;
    onChange({ providerId: id, ...(next.service === "elevenlabs" ? { voiceId: VOICES[0]!.id } : {}) });
  };
  const write = (id: string) => onChange({ providerId, ...(id ? { voiceId: id } : {}) });
  return (
    <div data-part={part} className="flex min-w-0 flex-col gap-2">
      <SecimKutusu label={t("series.voice.service")} value={providerId} onChange={pickService}>
        <option value="">{empty}</option>
        {providerId && !current && <option value={providerId}>{providerId}</option>}
        {services.map((one) => <option key={one.id} value={one.id}>{`${serviceName(one, t)} · ${one.model}`}</option>)}
      </SecimKutusu>
      {current && presets.length > 0 && (
        <SecimKutusu label={t("series.voice.name")} value={typed ? OWN : voiceId} onChange={(id) => { setOwn(id === OWN); if (id !== OWN) write(id); }}>
          {presets.map((voice) => <option key={voice.id} value={voice.id}>{t(voice.label)}</option>)}
          <option value={OWN}>{t("series.voice.own")}</option>
        </SecimKutusu>
      )}
      {providerId !== "" && typed && (
        <MetinKutusu
          label={t(current?.needsVoiceId ? "series.voice.id" : "series.voice.idOptional")}
          value={voiceId}
          onChange={write}
        />
      )}
      {current?.service === "voyslity" && <SesKutuphanesi value={voiceId} lang={lang} speaker={speaker} onPick={write} />}
    </div>
  );
}

interface Quote { sentence: string; sample: ListenCost }

async function ask<T>(body: unknown, fallback: string): Promise<T> {
  const res = await fetch("/api/series/voice", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? fallback);
  return data;
}

/** "Dinle": tutar düğmeye basılmadan önce yazar; ücretli çağrı yalnız o tutarla yapılır. */
export function SesDinle({ voice, lang, label, text }: { voice: VoiceValue | undefined; lang: string; label: string; /** Verilmezse dilde hazır bir tanışma cümlesi okunur. */ text?: string }) {
  const { t, locale, fmt } = useI18n();
  const key = voice?.providerId ? JSON.stringify({ providerId: voice.providerId, voiceId: voice.voiceId ?? "", lang, ...(text ? { text } : {}) }) : "";
  const [quoted, setQuoted] = useState<{ key: string; quote?: Quote; error?: string }>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const player = useRef<HTMLAudioElement>(null);
  const quote = quoted?.key === key ? quoted.quote : undefined;

  useEffect(() => {
    setError("");
    if (!key) return;
    let active = true;
    const timer = setTimeout(() => {
      ask<Quote>({ type: "quote", ...(JSON.parse(key) as object) }, t("series.voice.failed"))
        .then((next) => { if (active) setQuoted({ key, quote: next }); })
        .catch((cause: Error) => { if (active) setQuoted({ key, error: cause.message }); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [key, t]);

  const listen = async () => {
    setWorking(true);
    setError("");
    try {
      const { key: file } = await ask<{ key: string }>({ type: "sample", ...(JSON.parse(key) as object), usd: quote!.sample.usd, unpriced: quote!.sample.unknownProviders }, t("series.voice.failed"));
      player.current!.src = `/api/assets/${file}`;
      await player.current!.play();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setWorking(false);
    }
  };
  if (!key) return null;
  const failure = error || (quoted?.key === key ? quoted.error : undefined);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <audio ref={player} preload="none" />
      <Dugme size={36} label={t("series.voice.listenTo", { name: label })} busy={working} disabled={!quote} onClick={() => void listen()}>{t("series.voice.listen")}</Dugme>
      {quote && <span className="text-kit-tiny text-kit-soft">{priceText(quote.sample, t, locale, fmt)}</span>}
      {failure && <p role="alert" className="basis-full text-kit-small break-words text-kit-red">{failure}</p>}
    </div>
  );
}
