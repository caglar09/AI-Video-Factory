import { createHash } from "node:crypto";
import { applyRoute, BudgetExceededError, CostApprovalRequiredError, UnknownResultError, type GenerationRequest, type MediaGateway, type RunOptions } from "@ys/media-gateway";
import { LocalizedError, msg, TEMPO_GAP_MS, type WordTiming } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import { alignWords } from "./align.ts";
import { decodePcm, joinLines, levelLine, msOfSamples } from "./dialogue-audio.ts";
import { speakerOf } from "./dialogue.ts";
import { detectSilences } from "./media.ts";
import { restoreWords, sayPlan } from "./pronounce.ts";
import type { EpisodeState, SceneVoice, ScriptScene, VoicedLine } from "./state.ts";
import { outdatedVoice, QuotaError, voiceFields, voicePolicy } from "./voice-choice.ts";

/*
 * Diyalog sahnesinin seslendirmesi: replik başına bir istek (konuşanın sesiyle, başka sese düşülmez), sonra tek sahne
 * sesi. Değişmeyen replik aynı istek olduğu için ağ geçidi önbelleğinden gelir: yalnız değişen replik ya da sesi
 * değişen konuşanın replikleri yeniden üretilir.
 */

export interface DialogueVoiceContext {
  store: AssetStore;
  gateway: MediaGateway;
  runOptions: (refId?: string) => RunOptions;
  log: (text: ReturnType<typeof msg>) => void;
  save: () => Promise<void>;
  errorText: (e: unknown) => ReturnType<typeof msg> | string;
}

type Terms = Parameters<typeof sayPlan>[1];
type Language = Parameters<typeof sayPlan>[2];

const EXTENSIONS: Record<string, string> = { "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/ogg": "ogg", "audio/flac": "flac", "audio/aac": "aac", "audio/mp4": "m4a" };

/** Sahnenin elindeki ses bu repliklere, konuşanlara ve seslere ait mi. */
export function dialogueOutdated(state: EpisodeState, scene: ScriptScene, previous: SceneVoice | undefined, terms: Terms, language: Language): boolean {
  if (outdatedVoice(scene.narration, previous, terms, language)) return true;
  const key = (id: string, speaker: string, text: string, voice: { providerId: string; voiceId?: string } | undefined) => [id, speaker, text, voice?.providerId, voice?.voiceId];
  const now = scene.lines!.map((l) => key(l.id, l.speaker, l.text, speakerOf(state, l.speaker)?.voice));
  return JSON.stringify(now) !== JSON.stringify(previous!.lines?.map((l) => key(l.id, l.speaker, l.text, l.voice)));
}

export async function voiceDialogue(
  ctx: DialogueVoiceContext,
  state: EpisodeState,
  todo: readonly ScriptScene[],
  o: { terms: Terms; language: Language; pronunciation: NonNullable<SceneVoice["pronunciation"]>; signal?: AbortSignal },
): Promise<void> {
  const { gateway } = ctx;
  const routes = new Map(await Promise.all((["tts_timestamps", "tts"] as const).map(async (c) => [c, await gateway.routeOf(c)] as const)));
  const voiceFor = (id: string) => {
    const speaker = speakerOf(state, id);
    if (!speaker) throw new LocalizedError(msg("err.dialogue.noSpeaker", { id }));
    return speaker;
  };
  const planned = (req: GenerationRequest, speaker: string) =>
    gateway.plan(req, applyRoute(req, voicePolicy({ voiceChoice: voiceFor(speaker).voice }, ctx.runOptions().policy), routes.get(req.capability as "tts")));
  const requestFor = (speaker: string, text: string, seed?: number): GenerationRequest => {
    const base: GenerationRequest = {
      capability: "tts_timestamps",
      quality: "standard",
      text,
      ...(seed === undefined ? {} : { seed }),
      ...voiceFields({ voiceChoice: voiceFor(speaker).voice }),
      language: state.input.lang,
    };
    return planned(base, speaker).length > 0 ? base : { ...base, capability: "tts" };
  };

  // Para harcamadan önce: her konuşanın servisi bağlı mı, karakter kotası yeter mi (yalnız yeni okunacak replikler).
  const chars = new Map<string, number>();
  for (const scene of todo) {
    const before = state.voice?.[scene.id]?.lines;
    for (const line of scene.lines!) {
      const speaker = voiceFor(line.speaker);
      if (planned(requestFor(line.speaker, line.text), line.speaker).length === 0) throw new LocalizedError(msg("err.voice.chosenMissing", { provider: speaker.voice.providerId }));
      const same = before?.some((l) => l.text === line.text && l.voice.providerId === speaker.voice.providerId && l.voice.voiceId === speaker.voice.voiceId);
      if (!same) chars.set(speaker.voice.providerId, (chars.get(speaker.voice.providerId) ?? 0) + line.text.length);
    }
  }
  for (const [provider, needed] of chars) {
    const quota = await gateway.quota(provider);
    if (quota && quota.unit === "chars" && quota.limit - quota.used < needed) {
      const reset = quota.resetsAt ? msg("err.voice.quotaReset", { date: new Date(quota.resetsAt).toLocaleDateString("tr-TR") }) : "";
      throw new QuotaError(
        msg("err.voice.quota", { provider, chars: needed.toLocaleString("tr-TR"), left: (quota.limit - quota.used).toLocaleString("tr-TR"), plan: quota.plan ?? "plan", reset }),
      );
    }
  }

  const said: Record<string, string> = {};
  for (const scene of todo) {
    const parts: { samples: Int16Array; words: WordTiming[]; trimmedMs: number; line: VoicedLine }[] = [];
    const providers = new Set<string>();
    let estimated = false;
    for (const line of scene.lines!) {
      const speaker = voiceFor(line.speaker);
      const plan = sayPlan(line.text, o.terms, o.language);
      Object.assign(said, plan.used);
      const request = requestFor(line.speaker, plan.spoken, state.voiceRedraws?.[scene.id]);
      // Her replik kendi sonuç kaydını tutar: sonucu bilinmeyen ücretli istek yalnız o repliği bekletir.
      const run = ctx.runOptions(`${scene.id}-${line.id}`);
      run.policy = voicePolicy({ voiceChoice: speaker.voice }, run.policy);
      const res = await gateway.generate(request, run).catch((e: unknown) => {
        if (o.signal?.aborted || e instanceof CostApprovalRequiredError || e instanceof UnknownResultError || e instanceof BudgetExceededError) throw e;
        throw new LocalizedError(msg("err.dialogue.voiceFailed", { speaker: speaker.name, provider: speaker.voice.providerId, error: ctx.errorText(e) }));
      });
      providers.add(res.providerId);
      const file = res.files[0]!;
      const bytes = await ctx.store.get(file.key);
      if (!bytes) throw new LocalizedError(msg("err.store.missing", { key: file.key }));
      const ext = EXTENSIONS[file.mimeType] ?? "bin";
      const samples = await decodePcm(bytes, ext);
      const durationMs = msOfSamples(samples.length);
      estimated ||= !res.words;
      const spokenWords = res.words ?? alignWords(plan.spoken, durationMs, await detectSilences(bytes, ext, durationMs));
      const leveled = levelLine(samples);
      parts.push({
        samples: leveled.samples,
        trimmedMs: leveled.trimmedMs,
        words: restoreWords(spokenWords, plan),
        line: { id: line.id, speaker: line.speaker, text: line.text, ...(plan.spoken === line.text ? {} : { spoken: plan.spoken }), voice: { ...speaker.voice } },
      });
    }
    const tempo = state.input.dialogue?.tempo;
    const joined = joinLines(parts.map((p) => p.samples), tempo ? TEMPO_GAP_MS[tempo] : undefined);
    const words = parts.flatMap((part, i) => {
      const from = joined.offsetsMs[i]!;
      const to = from + msOfSamples(part.samples.length);
      const at = (ms: number) => Math.max(from, Math.min(to, from + ms - part.trimmedMs));
      return part.words.map((w) => ({ ...w, startMs: at(w.startMs), endMs: at(w.endMs), speaker: part.line.speaker }));
    });
    const key = `assets/voice/${state.id}/${createHash("sha256").update(joined.wav).digest("hex").slice(0, 32)}.wav`;
    await ctx.store.put(key, joined.wav, "audio/wav");
    const spoken = parts.map((p) => p.line.spoken ?? p.line.text).join(" ");
    (state.voice ??= {})[scene.id] = {
      key,
      mimeType: "audio/wav",
      durationMs: joined.durationMs,
      words,
      estimatedTiming: estimated,
      text: scene.narration,
      pronunciation: o.pronunciation,
      ...(spoken === scene.narration ? {} : { spoken }),
      lines: parts.map((p) => p.line),
    };
    await ctx.save();
    ctx.log(msg("log.voice.scene", { scene: scene.id, sec: (joined.durationMs / 1000).toFixed(1), provider: [...providers].join(", ") }));
  }
  if (Object.keys(said).length) ctx.log(msg("log.voice.pronounce", { terms: Object.entries(said).map(([w, s]) => `${w} → ${s}`).join(", ") }));
}
