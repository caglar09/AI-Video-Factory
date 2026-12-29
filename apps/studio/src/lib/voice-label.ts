import type { VoiceService } from "@ys/pipeline/light";
import type { Translate } from "./i18n";
import { VOICES } from "./voices";

/* Ses servisinin ve seçilen sesin ekranda yazan adı. */

const BUILT_IN = ["omniroute", "gemini", "fal", "elevenlabs", "voyslity", "say", "comfy"] as const;

export function serviceName(service: VoiceService, t: Translate): string {
  if (service.name) return service.name;
  const known = BUILT_IN.find((one) => one === service.service);
  return known ? t(`connections.name.${known}`) : service.service;
}

/** "George · ElevenLabs" gibi; servis artık bağlı değilse kimliği yazılır. */
export function voiceName(pick: { providerId: string; voiceId?: string }, services: readonly VoiceService[], t: Translate, names: Readonly<Record<string, string>> = {}): string {
  const service = services.find((one) => one.id === pick.providerId);
  const preset = service?.service === "elevenlabs" ? VOICES.find((voice) => voice.id && voice.id === pick.voiceId) : undefined;
  const voice = preset ? t(preset.label) : (pick.voiceId && names[pick.voiceId]) || pick.voiceId;
  const at = service ? serviceName(service, t) : pick.providerId;
  return voice ? `${voice} · ${at}` : at;
}
