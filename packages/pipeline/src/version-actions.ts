import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { plansShots } from "./actions.ts";
import { saveEpisodeState } from "./draft.ts";
import { motionModeOf, type EpisodeState } from "./state.ts";
import { composeTimeline, mathBoards, readVectorAssets, reverseShots, type BuildContext } from "./timeline-build.ts";
import { retimeShots } from "./timing.ts";
import { contentOf, voiceIdOf } from "./versions.ts";
import { checkVoiceSwitch, hasVideo, locked, type VersionDeps } from "./version-read.ts";

/*
 * Hazır sese geçiş. Bölüm kilidi altında çalışır, ajan ve ücretli servis çağırmaz, yeni sürüm yazar ve render
 * başlatmaz. Çizim kodunu yüklediği için CLI ve MCP süreçlerinde çalışır; Stüdyo bunu iş olarak başlatır.
 */

/** Kaynaktaki alanı olduğu gibi alır; kaynakta yoksa siler. */
function take<K extends keyof EpisodeState>(into: EpisodeState, from: EpisodeState, keys: readonly K[]): void {
  for (const key of keys) {
    if (from[key] === undefined) delete into[key];
    else into[key] = structuredClone(from[key]);
  }
}

function takeVoice(into: EpisodeState, from: EpisodeState): void {
  take(into, from, ["voice", "voiceProviderId", "voiceSalt", "voiceRedraws", "voiceAudit"]);
  delete into.input.voiceChoice;
  delete into.input.voiceId;
  if (from.input.voiceChoice) into.input.voiceChoice = structuredClone(from.input.voiceChoice);
  if (from.input.voiceId) into.input.voiceId = from.input.voiceId;
  // Diyalog: konuşanlar aynı kalır, sesleri o sürümdekine döner.
  for (const speaker of into.input.dialogue?.speakers ?? []) {
    const old = from.input.dialogue?.speakers.find((s) => s.id === speaker.id);
    if (old) speaker.voice = structuredClone(old.voice);
  }
}

/** Eldeki çizimlerle yeni sese göre taslağı yeniden kurar (kurgu aşamasının yerel yolu). */
async function rebuild(ctx: BuildContext, state: EpisodeState): Promise<void> {
  retimeShots(state.shots!, state.shotPlan!, state.script!.scenes.map((s) => s.id), state.voice!);
  const vector = motionModeOf(state.input) === "vector";
  if (vector) reverseShots(ctx, state);
  const assets = vector ? await readVectorAssets(ctx.store, state) : {};
  if (vector) await mathBoards(ctx, state, (hash) => join(tmpdir(), `ys-manim-${hash}`));
  state.timeline = await composeTimeline(ctx, state, assets);
}

/** Videosu duran sürüme dönünce videosu, Short'u ve paylaşım metni de gelir. */
function takeVideo(into: EpisodeState, from: EpisodeState): void {
  take(into, from, ["render", "review", "package"]);
  if (from.short && existsSync(from.short.path)) into.short = structuredClone(from.short);
  else delete into.short;
  for (const stage of ["render", "package", "short", "review"] as const) {
    if (from.done[stage] && (stage !== "short" || into.short || !from.short)) into.done[stage] = from.done[stage];
  }
}

/**
 * Hazır sese geçer: sürümün sesi alınır, zamanlar, altyazı, efekt ve müzik ona uyar; çizimler durur. TTS ve ajan
 * çağrılmaz. Sonuç aynı sesin videolu taslağıyla birebir aynıysa videosu da gelir; değilse önizleme onayı beklenir.
 */
export async function useVoice({ store, log = () => {} }: VersionDeps, id: string, n: number): Promise<EpisodeState> {
  return locked(store, id, async (state) => {
    const source = await checkVoiceSwitch(store, state, n);

    const next = structuredClone(state);
    takeVoice(next, source);
    const at = new Date().toISOString();
    if (plansShots(state.input)) await rebuild({ store, log }, next);
    else {
      take(next, source, ["shots", "timeline", "stills", "footageCuts", "footageAssets", "footageCheck", "motionTimed", "motionLint"]);
      // Zaman çizelgesi sürümden gelir; yazı tipi sesle değil videoyla ilgilidir, şimdiki seçim kalır.
      if (next.timeline && next.fonts) next.timeline.fonts = structuredClone(next.fonts);
    }
    Object.assign(next.done, { voice: at, shots: at, timeline: at });
    for (const stage of ["render", "package", "short", "review"] as const) delete next.done[stage];
    for (const key of ["lastError", "costRequest", "trialApproval", "retime", "pronunciationPlan", "stoppedAt", "renderPct", "waitingFor"] as const) delete next[key];
    delete next.approvals?.preview;
    if (hasVideo(source) && contentOf(next) === contentOf(source)) takeVideo(next, source);
    else next.waitingFor = "preview";
    await saveEpisodeState(store, next);
    return next;
  });
}
