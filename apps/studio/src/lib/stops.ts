import type { EpisodeInput, EpisodeState, Gate, RunStatus, Stage } from "@ys/pipeline/light";
import { approved } from "./gates";
import type { MessageKey } from "./i18n";

/**
 * Videonun durakları (plan §7.5, Q3). Durak yalnız gösterimdir: 14 aşama ve üç onay kapısı değişmez. Aşama listeleri
 * burada açık yazılır (istemci `STAGES`'i çalışma koduyla alamaz); her aşamanın her türde tam bir durağa düştüğünü
 * `apps/studio/test/server/stops.test.ts` kaynaktaki `STAGES` ile denetler.
 */
export type StopId = "script" | "cast" | "preview" | "done" | "edit" | "analysis" | "shorts";
export type VideoKind = "topic" | "footage" | "film" | "youtube";
export interface StopDef { id: StopId; stages: readonly Stage[]; gate?: Gate }
/**
 * done: geçilmiş; current: sırası gelen (sürüyor, onay ya da hata bekliyor); open: sırası gelmedi ama önceki video duruyor
 * (müzik ya da efekt değişti, yenisi çıkana dek Bitti'de izlenir); locked: henüz açılmaz.
 */
export type StopState = "done" | "current" | "open" | "locked";
export interface LiveStatus { status: RunStatus; stage?: Stage; cost?: true }

const WRITE: readonly Stage[] = ["style", "story", "script"];
const MAKE: readonly Stage[] = ["voice", "shots", "keyframes", "clips", "timeline"];
const FINISH: readonly Stage[] = ["render", "package", "short", "review"];

export const STOPS: Record<VideoKind, readonly StopDef[]> = {
  topic: [
    { id: "script", stages: WRITE, gate: "script" },
    { id: "cast", stages: ["cast", "concept"], gate: "concept" },
    { id: "preview", stages: MAKE, gate: "preview" },
    { id: "done", stages: FINISH },
  ],
  // Kendi çekimlerinde ve grafik filmde kadro yok: boş geçen cast ve concept Önizleme'ye sayılır.
  footage: [
    { id: "edit", stages: WRITE, gate: "script" },
    { id: "preview", stages: ["cast", "concept", ...MAKE], gate: "preview" },
    { id: "done", stages: FINISH },
  ],
  film: [
    { id: "script", stages: WRITE, gate: "script" },
    { id: "preview", stages: ["cast", "concept", ...MAKE], gate: "preview" },
    { id: "done", stages: FINISH },
  ],
  // YouTube analizinde bütün aşamalar Analiz'e sayılır (yalnız story ve script iş yapar); Short'ları kullanıcı seçer.
  youtube: [
    { id: "analysis", stages: [...WRITE, "cast", "concept", ...MAKE, ...FINISH] },
    { id: "shorts", stages: [] },
  ],
};

/** Bütün durak kimlikleri ve Ayrıntı; adres (`/videos/<id>/<durak>`) bunlardan biri olmalı. */
export const STOP_IDS: readonly StopId[] = ["script", "cast", "preview", "done", "edit", "analysis", "shorts"];
export const isStopId = (value: string): value is StopId => (STOP_IDS as readonly string[]).includes(value);

export const STOP_LABELS: Record<StopId, MessageKey> = {
  script: "video-stops.stop.script", cast: "video-stops.stop.cast", preview: "video-stops.stop.preview", done: "video-stops.stop.done",
  edit: "video-stops.stop.edit", analysis: "video-stops.stop.analysis", shorts: "video-stops.stop.shorts",
};

/** Dil seçiminin listesi; çekirdekteki `VIDEO_PROJECT_LANGS` ile aynı olduğunu test denetler (istemci çekirdek kökünü almaz). */
export const SCRIPT_LANGS = ["tr", "en", "es", "pt-BR", "de", "fr", "ar", "hi", "ja", "id"] as const;

/** Senaryo onaylandıktan (ya da sonraki bir aşama bittikten) sonra dil değişmez: pipeline'daki `langLocked`'ın istemci kopyası. */
export const langLocked = (state: Pick<EpisodeState, "approvals" | "done">): boolean =>
  Boolean(state.approvals?.script) || STOPS.topic.slice(1).some((stop) => stop.stages.some((stage) => state.done[stage]));

export function videoKindOf(input: Pick<EpisodeInput, "footage" | "motion" | "youtube">): VideoKind {
  return input.youtube ? "youtube" : input.footage ? "footage" : input.motion ? "film" : "topic";
}

export const stopsOf = (state: Pick<EpisodeState, "input">): readonly StopDef[] => STOPS[videoKindOf(state.input)];

/** Aşamanın bu türdeki durağı. */
export function stopOfStage(state: Pick<EpisodeState, "input">, stage: Stage): StopId {
  return stopsOf(state).find((stop) => stop.stages.includes(stage))!.id;
}

/** Bekleyen kapının durağı: render öncesi önizleme, ses öncesi kadro, kalanı senaryo (eski `gateTab` kuralı). */
const gateOfStage = (stage: Stage): Gate => (stage === "render" ? "preview" : stage === "voice" ? "concept" : "script");

/**
 * Sırası gelen durak. Süren, hata veren, takılan ya da tutar soran aşamanın durağı önce gelir; onay bekleyen bölümde
 * kapının durağı. Yoksa bitmemiş ilk aşamanın ya da onayı alınmamış kapının durağı; hepsi bittiyse son durak. Bitmiş video
 * onay kaydı olmasa da son duraktadır (kapılar sonradan eklendi): ardındaki aşama bitmiş kapı geçilmiş sayılır.
 */
export function currentStop(state: Pick<EpisodeState, "input" | "done" | "approvals" | "shots" | "draftReview">, status?: LiveStatus): StopId {
  const stops = stopsOf(state);
  const last = stops.at(-1)!;
  if (state.input.youtube) return state.done.review ? "shorts" : "analysis";
  if (status?.stage && (status.cost || ["running", "error", "stalled"].includes(status.status))) return stopOfStage(state, status.stage);
  if (status?.status === "waiting" && status.stage) {
    const gated = stops.find((stop) => stop.gate === gateOfStage(status.stage!));
    if (gated) return gated.id;
  }
  if (status?.status === "done") return last.id;
  for (const [index, stop] of stops.entries()) {
    if (stop.stages.some((stage) => !state.done[stage])) return stop.id;
    // Kapıdan sonraki ilk aşama, sonraki durağın ilk aşamasıdır.
    if (stop.gate && !state.done[stops[index + 1]!.stages[0]!] && !approved(state as EpisodeState, stop.gate)) return stop.id;
  }
  return last.id;
}

/**
 * Durağın hâli: geçilmiş ve sırası gelen açılır, ötesi kapalıdır; videosu duran bölümde Bitti hep açılır. Türde olmayan durak
 * kapalıdır. hasVideo: render kaydı panel yükünde olmayabilir, çatı cevaptaki `hasVideo`'yu verir.
 */
export function stopStatus(state: Parameters<typeof currentStop>[0] & { render?: unknown; keptDraft?: unknown }, stop: StopId, status?: LiveStatus, hasVideo = Boolean(state.render)): StopState {
  const ids = stopsOf(state).map((s) => s.id);
  const at = ids.indexOf(stop), now = ids.indexOf(currentStop(state, status));
  if (at > now && stop === "done" && hasVideo) return "open";
  // Saklanan taslak Önizleme'de izlenir: değişiklik senaryoya ya da kadroya döndürse de durak açık kalır.
  if (at > now && stop === "preview" && state.keptDraft) return "open";
  return at < 0 || at > now ? "locked" : at === now ? "current" : "done";
}
