import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import * as core from "../packages/core/src/index.ts";
import { alignWords } from "../packages/pipeline/src/align.ts";
import { decodePcm, joinLines, levelLine, msOfSamples } from "../packages/pipeline/src/dialogue-audio.ts";
import { layoutDialoguePlan } from "../packages/pipeline/src/dialogue-layout.ts";
import { detectSilences } from "../packages/pipeline/src/media.ts";
import type { EpisodeState, SceneVoice } from "../packages/pipeline/src/state.ts";
import { buildTimeline, resolveShotTimes } from "../packages/pipeline/src/timing.ts";

const run = promisify(execFile);
const VOICES = { s1: "Samantha", s2: "Daniel" } as const;
const SCENES = [
  { id: "sc1", lines: [
    { id: "l1", speaker: "s1", text: "We ship the new app on Friday, and three things are still open." },
    { id: "l2", speaker: "s2", text: "Only three? Tell me what they are." },
  ] },
  { id: "sc2", lines: [
    { id: "l3", speaker: "s1", text: "The login screen, the payment test, and the store photos." },
    { id: "l4", speaker: "s2", text: "Fine. I will take the payment test today." },
  ] },
];
const ELEMENTS = [
  { id: "e1", kind: "strip" as const, text: "Release: Friday", line: "l1" },
  { id: "e2", text: "Still open", items: ["Login screen", "Payment test", "Store photos"], speaker: "s1", line: "l3" },
  { id: "e3", kind: "card" as const, text: "I will take the payment test today.", speaker: "s2", line: "l4" },
];

/** Bir repliği `say` ile okur, üretimdeki gibi düzeyler ve kelime zamanlarını sesten hizalar. */
async function spoken(dir: string, id: string, voice: string, text: string) {
  const aiff = join(dir, `${id}.aiff`);
  const wav = join(dir, `${id}.wav`);
  await run("say", ["-v", voice, "-o", aiff, text]);
  await run("ffmpeg", ["-y", "-loglevel", "error", "-i", aiff, "-ar", "44100", "-ac", "1", wav]);
  const bytes = new Uint8Array(await readFile(wav));
  const samples = await decodePcm(bytes, "wav");
  const durationMs = msOfSamples(samples.length);
  const words = alignWords(text, durationMs, await detectSilences(bytes, "wav", durationMs));
  return { ...levelLine(samples), words };
}

export async function dialogueClip(o: { publicDir: string; assets: Record<string, core.VectorAsset>; fps: number }): Promise<core.Timeline> {
  const voice: Record<string, SceneVoice> = {};
  const scratch = join(o.publicDir, "lines");
  await mkdir(scratch, { recursive: true });
  for (const scene of SCENES) {
    const parts = [];
    for (const line of scene.lines) parts.push({ line, ...(await spoken(scratch, line.id, VOICES[line.speaker as keyof typeof VOICES], line.text)) });
    const joined = joinLines(parts.map((p) => p.samples));
    const words = parts.flatMap((part, i) => {
      const from = joined.offsetsMs[i]!;
      const to = from + msOfSamples(part.samples.length);
      const at = (ms: number) => Math.max(from, Math.min(to, from + ms - part.trimmedMs));
      return part.words.map((w) => ({ ...w, startMs: at(w.startMs), endMs: at(w.endMs), speaker: part.line.speaker }));
    });
    const key = `assets/voice/clip/${createHash("sha256").update(joined.wav).digest("hex").slice(0, 32)}.wav`;
    await mkdir(dirname(join(o.publicDir, key)), { recursive: true });
    await writeFile(join(o.publicDir, key), joined.wav);
    voice[scene.id] = { key, mimeType: "audio/wav", durationMs: joined.durationMs, words, estimatedTiming: true,
      text: scene.lines.map((l) => l.text).join(" "), lines: scene.lines.map((l) => ({ ...l, voice: { providerId: "local:say", voiceId: VOICES[l.speaker as keyof typeof VOICES] } })) };
  }
  /** Sahnede repliğin ilk kelimesi (yönetmenin çekim başlangıcı). */
  const firstWord = (scene: string, line: number) => SCENES.find((s) => s.id === scene)!.lines.slice(0, line).reduce((n, l) => n + l.text.split(/\s+/).length, 0);
  const layer = (asset: string, x: number, expression: core.VectorExpression) => ({ asset, x, depth: 0.3, expression, anims: [] });
  const shot = (startWord: number, layout: core.DialogueLayout, layers: ReturnType<typeof layer>[], labels = false) => ({
    kind: "still_motion" as const, startWord, description: "dialogue", imagePrompt: "", motionPrompt: "", camera: "static" as const, ambience: "none" as const,
    vector: core.VectorShot.parse({ dialogueLayout: layout, background: "room", layers,
      texts: labels ? [{ text: "June", style: "label", x: 660, y: 300 }, { text: "Walt", style: "label", x: 1260, y: 300 }] : [] }),
  });
  const state = {
    id: "dialogue-clip",
    input: { lang: "en", fps: o.fps, width: 1080, height: 1920, motionMode: "vector", captions: true,
      dialogue: { speakers: [
        { id: "s1", name: "June", characterId: "june", voice: { providerId: "local:say", voiceId: VOICES.s1 } },
        { id: "s2", name: "Walt", characterId: "walt", voice: { providerId: "local:say", voiceId: VOICES.s2 } },
      ], scenes: SCENES, elements: ELEMENTS } },
    script: { scenes: SCENES.map((s) => ({ ...s, narration: voice[s.id]!.text, visualIntent: "" })) },
    cast: { characters: [{ id: "c1", name: "June", reuse: "june" }, { id: "c2", name: "Walt", reuse: "walt" }], locations: [] },
    style: { pack: "office-comedy", palette: ["#20243f", "#513b68", "#238c87", "#df8557", "#f4c76a", "#f4e7ce"] },
    voice,
    keyframes: {},
    shotPlan: { scenes: [
      { sceneId: "sc1", shots: [
        shot(0, "wide", [layer("c1", 660, "happy"), layer("c2", 1260, "worried")], true),
        shot(firstWord("sc1", 1), "close", [layer("c2", 960, "surprised")]),
      ] },
      { sceneId: "sc2", shots: [
        shot(0, "card_speaker", [layer("c1", 960, "neutral"), layer("c2", 1500, "neutral")]),
        shot(firstWord("sc2", 1), "wide", [layer("c1", 660, "worried"), layer("c2", 1260, "happy")]),
      ] },
    ] },
  } as unknown as EpisodeState;
  layoutDialoguePlan(state);
  state.shots = resolveShotTimes(state.shotPlan as never, SCENES.map((s) => s.id), voice);
  const timeline = buildTimeline(state, (key) => key, o.assets);
  console.log(JSON.stringify({ seconds: timeline.durationInFrames / o.fps, shots: timeline.visuals.map((v) => ({ id: v.shotId, from: v.fromFrame, layout: v.vector?.dialogueLayout, room: v.vector?.elementRoom })), elements: timeline.elements }));
  return core.Timeline.parse(timeline);
}
