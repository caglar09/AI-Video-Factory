"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { VoiceImpact, VoiceService } from "@ys/pipeline/light";
import { videoHref } from "../../../lib/routes";
import type { EpisodeResponse } from "../../../lib/types";
import { Dugme } from "../../../ui/kit/button";
import { SesDinle, SesSecici, type VoiceValue } from "../../../ui/kit/voice-pick";
import type { Act } from "../../episodes/[id]/parts";
import { useI18n } from "../../locale-provider";
import { copyVideo } from "./subtitle-words";
import { IMPACT, useVoiceView, VoiceViewStatus } from "./voice-change";

/*
 * Diyaloglu videoda ses konuşan başınadır: her konuşanın servisi ve sesi, kendi ilk repliğiyle dinleme ve yalnız o
 * konuşanın repliklerini yeniden okutan uygulama. Senaryo durağı ve sürümlerin ses sekmesi kullanır.
 */

type Speaker = NonNullable<EpisodeResponse["state"]["input"]["dialogue"]>["speakers"][number];

export function KonusanSesleri({ data, busy, act, projectId }: { data: EpisodeResponse; busy: boolean; act: Act; projectId?: string }) {
  const { t } = useI18n();
  const { state } = data;
  const { view, failed, retry } = useVoiceView(state);
  const speakers = state.input.dialogue!.speakers;
  const lines = state.script?.scenes.flatMap((scene) => scene.lines!) ?? [];
  const finished = Boolean(state.done.render);
  return (
    <div data-part="konusan-sesleri" className="flex min-w-0 flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {speakers.map((speaker) => (
          <li key={speaker.id} className="flex min-w-0 flex-col gap-2 rounded-2xl border border-kit-line p-3">
            <p className="font-semibold break-words">{speaker.name}</p>
            {view && (
              <SpeakerVoice
                id={state.id}
                speaker={speaker}
                services={view.services}
                lang={state.input.lang}
                sentence={lines.find((line) => line.speaker === speaker.id)?.text}
                // Kopya yalnız bitmiş videoda: eski video eski sesle durur.
                copyable={finished && Boolean(state.done.concept)}
                busy={busy}
                act={act}
                projectId={projectId}
              />
            )}
          </li>
        ))}
      </ul>
      {view ? (
        <>
          {/* Diyaloglu video her zaman seslendirilir: etki "none" olmaz. */}
          <p className="text-kit-small text-kit-soft">{t("video-stops.speaker.only")} {t(IMPACT[view.impact as Exclude<VoiceImpact, "none">])}</p>
          {finished && <p className="text-kit-small text-kit-soft">{t("video-stops.voice.kept")}</p>}
        </>
      ) : <VoiceViewStatus failed={failed} retry={retry} />}
    </div>
  );
}

function SpeakerVoice({ id, speaker, services, lang, sentence, copyable, busy, act, projectId }: { id: string; speaker: Speaker; services: readonly VoiceService[]; lang: string; sentence?: string; copyable: boolean; busy: boolean; act: Act; projectId?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  // `null`: "Servis seçin" satırı; kayıtlı ses değişmeden seçim yok demektir.
  const [picked, setPicked] = useState<VoiceValue | null>();
  const [working, setWorking] = useState<"apply" | "copy">();
  const [error, setError] = useState("");
  const [applied, setApplied] = useState(false);
  const saved: VoiceValue = speaker.voice;
  const value = picked === undefined ? saved : picked ?? undefined;
  const body = { speaker: speaker.id, providerId: value?.providerId ?? "", voiceId: value?.voiceId?.trim() ?? "" };
  const changed = body.providerId !== "" && (body.providerId !== saved.providerId || body.voiceId !== (saved.voiceId ?? ""));
  const needsId = Boolean(services.find((one) => one.id === body.providerId)?.needsVoiceId) && !body.voiceId;
  const locked = busy || working !== undefined;

  const apply = async (copy: boolean) => {
    setWorking(copy ? "copy" : "apply");
    setError("");
    try {
      if (copy) router.push(videoHref(await copyVideo(id, body, projectId)));
      else if (await act({ type: "set-voice", ...body })) {
        setPicked(undefined);
        setApplied(true);
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setWorking(undefined);
    }
  };
  return (
    <>
      <SesSecici value={value} services={services} lang={lang} speaker={speaker.name} empty={t("video-stops.speaker.pick")} onChange={(next) => { setPicked(next ?? null); setError(""); setApplied(false); }} />
      <SesDinle voice={value} lang={lang} text={sentence} label={speaker.name} />
      {changed && (
        <div className="flex flex-wrap items-center gap-2">
          <Dugme size={40} look="primary" label={t("video-stops.speaker.applyNamed", { name: speaker.name })} busy={working === "apply"} disabled={locked || needsId} onClick={() => void apply(false)}>{t("video-stops.voice.apply")}</Dugme>
          {copyable && <Dugme size={40} label={t("video-stops.speaker.copyNamed", { name: speaker.name })} busy={working === "copy"} disabled={locked || needsId} onClick={() => void apply(true)}>{t("video-stops.voice.copy")}</Dugme>}
        </div>
      )}
      {applied && !changed && <p role="status" className="text-kit-small text-kit-soft">{t("video-stops.voice.saved")}</p>}
      {error && <p role="alert" className="text-kit-small break-words text-kit-red">{error}</p>}
    </>
  );
}
