"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { VoiceImpact, VoiceQuote, VoiceService } from "@ys/pipeline/light";
import type { MessageKey } from "../../../lib/i18n";
import { videoHref } from "../../../lib/routes";
import type { EpisodeResponse } from "../../../lib/types";
import { serviceName } from "../../../lib/voice-label";
import { VOICES } from "../../../lib/voices";
import { Dugme } from "../../../ui/kit/button";
import { SecimKutusu } from "../../../ui/kit/select-box";
import { MetinKutusu } from "../../../ui/kit/text-field";
import { SesKutuphanesi } from "../../../ui/kit/voice-library";
import { asset, type Act } from "../../episodes/[id]/parts";
import { useI18n } from "../../locale-provider";
import { priceText } from "./reads-as";
import { copyVideo } from "./subtitle-words";

export interface VoiceView {
  impact: VoiceImpact;
  services: VoiceService[];
  choice?: { providerId: string; voiceId?: string };
  voiceId: string;
  sentence?: string;
}

/** Sunucudaki `voiceImpact` "none" ile aynı koşul: değiştirilecek ses yoksa bölüm hiç çizilmez. */
export const offersVoice = ({ input }: Pick<EpisodeResponse["state"], "input">): boolean =>
  // Diyalogda ses konuşan başınadır: tek ses seçimi yoktur.
  !input.dialogue && !input.youtube && input.footage?.narration !== false && input.motion?.narration !== false;

export const IMPACT: Record<Exclude<VoiceImpact, "none">, MessageKey> = {
  save: "video-stops.voice.impact.save",
  voice: "video-stops.voice.impact.voice",
  retime: "video-stops.voice.impact.retime",
  rebuild: "video-stops.voice.impact.rebuild",
  local: "video-stops.voice.impact.local",
};

const OWN = "__own";

async function post<T>(id: string, body: unknown, fallback: string): Promise<T> {
  const res = await fetch(`/api/episodes/${id}/voice`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? fallback);
  return data;
}

interface Props {
  data: EpisodeResponse;
  busy: boolean;
  act: Act;
  projectId?: string;
  defaultOpen?: boolean;
}

/** Videonun "Sesi değiştir" bölümü: servis, model ve ses seçimi, kendi cümlesiyle örnek dinleme ve uygulama. */
export function VoiceChange({ defaultOpen = true, ...props }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(defaultOpen);
  if (!offersVoice(props.data.state)) return null;
  return (
    <div data-part="ses-degistir" className="flex flex-col gap-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="kit-focus flex min-h-9 cursor-pointer items-center justify-between rounded-lg text-left font-semibold">
        <span>{t("video-stops.voice.title")}</span><span aria-hidden="true" className="text-kit-soft">{open ? "▴" : "▾"}</span>
      </button>
      {open && <VoiceForm {...props} />}
    </div>
  );
}

/** `GET …/voice`: servis listesi ve seçimin etkisi. Seçim, ses ya da video değişince yeniden okunur. */
export function useVoiceView(state: EpisodeResponse["state"]) {
  const [view, setView] = useState<VoiceView>();
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);
  const version = JSON.stringify([state.input.voiceChoice, state.input.voiceId, state.input.dialogue?.speakers, state.done, state.voice === undefined, state.script?.scenes.map((s) => s.narration)]);
  useEffect(() => {
    let active = true;
    setFailed(false);
    void fetch(`/api/episodes/${state.id}/voice`, { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as VoiceView) : undefined))
      .then((next) => { if (active) { if (next?.services) setView(next); else setFailed(true); } })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [state.id, version, turn]);
  return { view, failed, retry: () => setTurn((n) => n + 1) };
}

/** Servis listesi okunurken ve okunamayınca yazan satır. */
export function VoiceViewStatus({ failed, retry }: { failed: boolean; retry: () => void }) {
  const { t } = useI18n();
  if (!failed) return <p role="status" className="text-kit-small text-kit-soft">{t("video-stops.voice.loading")}</p>;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-kit-red">
      <p>{t("video-stops.voice.failed")}</p>
      <Dugme size={36} onClick={retry}>{t("common.retry")}</Dugme>
    </div>
  );
}

function VoiceForm({ data, busy, act, projectId }: Omit<Props, "defaultOpen">) {
  const { state } = data;
  const { view, failed, retry } = useVoiceView(state);

  if (failed || !view) return <VoiceViewStatus failed={failed} retry={retry} />;
  if (view.impact === "none") return null;
  const finished = Boolean(state.done.render);
  // Ayrı kopya yalnız konudan yazılan videoda (`voiceCopy`).
  const copyable = finished && Boolean(state.done.concept) && !state.input.footage && !state.input.motion;
  return <VoicePick id={state.id} lang={state.input.lang} view={view} impact={view.impact} finished={finished} copyable={copyable} busy={busy} act={act} projectId={projectId} />;
}

interface Selection { providerId: string; voiceId: string; own?: boolean }

function VoicePick({ id, lang, view, impact, finished, copyable, busy, act, projectId }: { id: string; lang: string; view: VoiceView; impact: Exclude<VoiceImpact, "none">; finished: boolean; copyable: boolean; busy: boolean; act: Act; projectId?: string }) {
  const { t, locale, fmt } = useI18n();
  const router = useRouter();
  const { services, sentence } = view;
  const saved: Selection = view.choice ? { providerId: view.choice.providerId, voiceId: view.choice.voiceId ?? "" } : { providerId: "", voiceId: view.voiceId };
  const missing = saved.providerId && !services.some((one) => one.id === saved.providerId) ? saved.providerId : "";
  const [picked, setPicked] = useState<Selection>();
  const value = picked ?? (missing ? { providerId: "", voiceId: "" } : saved);
  const current = services.find((one) => one.id === value.providerId);
  const service = current?.service ?? "";
  const groups = services.filter((one, index) => services.findIndex((other) => other.service === one.service) === index);
  const body = { providerId: value.providerId, voiceId: value.voiceId.trim() };
  const key = JSON.stringify(body);
  const needsId = Boolean(current?.needsVoiceId) && !body.voiceId;
  const changed = body.providerId !== saved.providerId || body.voiceId !== saved.voiceId;

  const [quoted, setQuoted] = useState<{ key: string; quote?: VoiceQuote; error?: string }>();
  const [sound, setSound] = useState<{ key: string; src: string; n: number }>();
  const [working, setWorking] = useState<"sample" | "apply" | "copy">();
  const [error, setError] = useState("");
  const [applied, setApplied] = useState(false);
  const quote = quoted?.key === key ? quoted.quote : undefined;
  const quoteError = quoted?.key === key ? quoted.error : undefined;

  // Tutar, düğmelere basılmadan önce yazılır; ses adı yazılırken her harfte sorulmaz.
  useEffect(() => {
    if (!sentence || needsId) return;
    let active = true;
    const timer = setTimeout(() => {
      post<VoiceQuote>(id, { type: "quote", ...(JSON.parse(key) as Selection) }, t("video-stops.voice.failed"))
        .then((next) => { if (active) setQuoted({ key, quote: next }); })
        .catch((cause: Error) => { if (active) setQuoted({ key, error: cause.message }); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [id, key, sentence, needsId, t]);

  const pick = (next: Selection) => {
    setPicked(next);
    setError("");
    setApplied(false);
  };
  // Ses adı servisine aittir: servis değişince eskisi taşınmaz; kayıtlı servise dönülünce kayıtlı ses geri gelir.
  const pickService = (name: string) => {
    const savedService = services.find((one) => one.id === saved.providerId)?.service ?? "";
    if (name === savedService && !missing) return pick(saved);
    if (!name) return pick({ providerId: "", voiceId: "" });
    const first = services.find((one) => one.service === name)!;
    pick({ providerId: first.id, voiceId: name === "elevenlabs" ? VOICES[0]!.id : "" });
  };

  const sample = async () => {
    setWorking("sample");
    setError("");
    try {
      const { key: file } = await post<{ key: string }>(id, { type: "sample", ...body, usd: quote!.sample.usd, unpriced: quote!.sample.unknownProviders }, t("video-stops.voice.failed"));
      setSound((old) => ({ key, src: asset(file), n: (old?.n ?? 0) + 1 }));
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setWorking(undefined);
    }
  };
  const apply = async (copy: boolean) => {
    setWorking(copy ? "copy" : "apply");
    setError("");
    try {
      if (copy) router.push(videoHref(await copyVideo(id, body, projectId)));
      else if (await act({ type: "set-voice", ...body })) setApplied(true);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setWorking(undefined);
    }
  };

  // ElevenLabs ve "Otomatik" hazır ses listesi sunar; öteki servislerde liste yoktur, ad elle yazılır.
  const presets = service === "" ? VOICES : service === "elevenlabs" ? VOICES.filter((voice) => voice.id) : [];
  const own = Boolean(value.own) || !presets.some((voice) => voice.id === value.voiceId);
  const locked = busy || working !== undefined;
  const price = (cost: VoiceQuote["sample"]) => priceText(cost, t, locale, fmt);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {missing && <p role="alert" className="text-kit-small break-words text-kit-red">{t("video-stops.voice.missing", { service: missing })}</p>}
      {services.length === 0 && (
        <div className="flex flex-wrap items-center gap-2 text-kit-small text-kit-soft">
          <p>{t("video-stops.voice.none")}</p>
          <Dugme size={36} href="/settings/connections">{t("video-stops.voice.connect")}</Dugme>
        </div>
      )}
      <SecimKutusu label={t("video-stops.voice.service")} value={service} disabled={locked} onChange={pickService}>
        <option value="">{t("video-stops.voice.auto")}</option>
        {groups.map((one) => <option key={one.service} value={one.service}>{serviceName(one, t)}</option>)}
      </SecimKutusu>
      {current && (
        <SecimKutusu label={t("video-stops.voice.model")} value={current.id} disabled={locked} onChange={(providerId) => pick({ ...value, providerId })}>
          {services.filter((one) => one.service === service).map((one) => <option key={one.id} value={one.id}>{one.model}</option>)}
        </SecimKutusu>
      )}
      {presets.length > 0 && (
        <SecimKutusu label={t("video-stops.voice.label")} value={own ? OWN : value.voiceId} disabled={locked} onChange={(voiceId) => pick(voiceId === OWN ? { ...value, own: true } : { providerId: value.providerId, voiceId })}>
          {presets.map((voice) => <option key={voice.id} value={voice.id}>{t(voice.label)}</option>)}
          <option value={OWN}>{t("video-stops.voice.own")}</option>
        </SecimKutusu>
      )}
      {(presets.length === 0 || own) && (
        <MetinKutusu label={t("video-stops.voice.id")} value={value.voiceId} disabled={locked} onChange={(voiceId) => pick({ ...value, voiceId })} hint={t(current?.needsVoiceId ? "video-stops.voice.idRequired" : "video-stops.voice.idHint")} />
      )}
      {service === "voyslity" && <SesKutuphanesi value={value.voiceId} lang={lang} disabled={locked} onPick={(voiceId) => pick({ ...value, voiceId })} />}

      {sentence ? (
        <div className="flex flex-col gap-1 text-kit-small text-kit-soft">
          <p className="break-words">{t("video-stops.voice.sentence", { text: sentence })}</p>
          {quote && <p>{t("video-stops.voice.samplePrice", { price: price(quote.sample) })}</p>}
          {quote && <p>{t("video-stops.voice.allPrice", { price: price(quote.all) })}</p>}
        </div>
      ) : (
        <p className="text-kit-small text-kit-soft">{t("video-stops.voice.noSentence")}</p>
      )}
      {quoteError && <p role="alert" className="text-kit-small break-words text-kit-red">{quoteError}</p>}

      <p className="text-kit-small text-kit-soft">{t(IMPACT[impact])}</p>
      {finished && <p className="text-kit-small text-kit-soft">{t("video-stops.voice.kept")}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {sentence && <Dugme size={40} busy={working === "sample"} disabled={locked || !quote} onClick={() => void sample()}>{t("video-stops.voice.sample")}</Dugme>}
        <Dugme size={40} look="primary" busy={working === "apply"} disabled={locked || !changed || needsId || (Boolean(sentence) && !quote)} onClick={() => void apply(false)}>
          {t("video-stops.voice.apply")}
        </Dugme>
        {copyable && (
          <Dugme size={40} busy={working === "copy"} disabled={locked || !changed || needsId || (Boolean(sentence) && !quote)} onClick={() => void apply(true)}>
            {t("video-stops.voice.copy")}
          </Dugme>
        )}
      </div>
      {copyable && <p className="text-kit-small text-kit-soft">{t("video-stops.voice.copyHint")}</p>}
      {sound?.key === key && <audio key={sound.n} controls autoPlay src={sound.src} aria-label={t("video-stops.voice.player")} className="w-full" />}
      {applied && !changed && <p role="status" className="text-kit-small text-kit-soft">{t("video-stops.voice.saved")}</p>}
      {error && <p role="alert" className="text-kit-small break-words text-kit-red">{error}</p>}
    </div>
  );
}
