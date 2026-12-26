import type { ShotPlanOut } from "@ys/agents";
import { typographyForStyle } from "@ys/core";
import { carriedObjects, styleCraftOf, LocalizedError, msg, stylePackOf, type Timeline, type TimelineElement, type VectorAsset, type VectorShot, type WordTiming } from "@ys/core";
import type { EpisodeState, PlannedShotState, SceneVoice } from "./state.ts";
import { lineStyleOf } from "./state.ts";
import { spokenTexts } from "./text-timing.ts";
import { speakerAssets, speakerOf } from "./dialogue.ts";
import { elementScenes, scheduleElements } from "./dialogue-elements.ts";
import { cutsOf } from "@ys/video/transitions";

/** Sahneler arasında bırakılan nefes payı. */
export const SCENE_GAP_MS = 400;

/**
 * Sağlayıcı kelime zamanlaması vermediğinde (Gemini TTS) harf sayısıyla orantılı tahmin.
 * Yerel WhisperX hizalaması gelene kadar altyazı ve kesim için yeterli doğrulukta.
 */
export function estimateWordTimings(text: string, durationMs: number): WordTiming[] {
  const words = text.split(/\s+/).filter(Boolean);
  const weights = words.map((w) => w.length + 1);
  const total = weights.reduce((a, b) => a + b, 0);
  let cursor = 0;
  return words.map((w, i) => {
    const len = (weights[i]! / total) * durationMs;
    const word = { text: w, startMs: Math.round(cursor), endMs: Math.round(cursor + len) };
    cursor += len;
    return word;
  });
}

/** Her sahnenin bölüm içindeki başlangıç zamanı (ms). */
export function sceneOffsets(sceneIds: string[], voice: Record<string, SceneVoice>): Record<string, number> {
  const offsets: Record<string, number> = {};
  let t = 0;
  for (const id of sceneIds) {
    offsets[id] = t;
    t += (voice[id]?.durationMs ?? 0) + SCENE_GAP_MS;
  }
  return offsets;
}

/**
 * Director'ın kelime indeksli planını mutlak zamanlara çevirir.
 * Çekim, başlangıç kelimesinin başladığı anda başlar; bir sonrakine kadar sürer.
 * Bozuk indeksler (azalan, aralık dışı) düzeltilir, plan reddedilmez.
 */
export function resolveShotTimes(
  plan: ShotPlanOut,
  sceneIds: string[],
  voice: Record<string, SceneVoice>,
): PlannedShotState[] {
  const offsets = sceneOffsets(sceneIds, voice);
  const shots: PlannedShotState[] = [];

  for (const sceneId of sceneIds) {
    const v = voice[sceneId];
    const planned = plan.scenes.find((s) => s.sceneId === sceneId)?.shots ?? [];
    if (!v || planned.length === 0) continue;
    const sceneStart = offsets[sceneId]!;
    const sceneEnd = sceneStart + v.durationMs + SCENE_GAP_MS;

    const kept: { startMs: number; shot: (typeof planned)[number] }[] = [];
    let lastIdx = -1;
    for (const [i, shot] of planned.entries()) {
      const idx = i === 0 ? 0 : Math.min(Math.max(shot.startWord, lastIdx + 1), v.words.length - 1);
      if (idx <= lastIdx) continue; // kelime kalmadı; bu çekimi düşür
      lastIdx = idx;
      // idx burada 0 < idx < words.length: kelime her zaman vardır.
      kept.push({ startMs: i === 0 ? sceneStart : sceneStart + v.words[idx]!.startMs, shot });
    }

    kept.forEach(({ startMs, shot }, i) => {
      shots.push({
        id: `${sceneId}-sh${i + 1}`,
        sceneId,
        kind: shot.kind,
        startMs,
        endMs: kept[i + 1]?.startMs ?? sceneEnd,
        description: shot.description,
        ...(shot.intent ? { intent: shot.intent } : {}),
        imagePrompt: shot.imagePrompt,
        motionPrompt: shot.motionPrompt,
        camera: shot.camera,
        ambience: shot.ambience,
        // Vektör modunda yönetmen sahne tarifini çekimle birlikte verir.
        ...("vector" in shot && shot.vector ? { vector: shot.vector as VectorShot } : {}),
        characterIds: shot.characterIds?.slice(0, 3),
        locationId: shot.locationId || undefined,
        ...(shot.sceneImage !== undefined ? { sceneImage: shot.sceneImage } : {}),
      });
    });
  }
  return shots;
}

/**
 * Var olan çekimleri yeni ses sürelerine yerleştirir; resim, klip, not ve sahne tarifi olduğu gibi kalır. Kayıtlı plan
 * aynı çekim listesini vermiyorsa hiçbir şey değiştirmeden false döner.
 */
export function retimeShots(shots: PlannedShotState[], plan: ShotPlanOut, sceneIds: string[], voice: Record<string, SceneVoice>): boolean {
  const timed = new Map(resolveShotTimes(plan, sceneIds, voice).map((s) => [s.id, s]));
  if (timed.size !== shots.length || shots.some((s) => !timed.has(s.id))) return false;
  for (const shot of shots) {
    const { startMs, endMs } = timed.get(shot.id)!;
    Object.assign(shot, { startMs, endMs });
  }
  return true;
}

const CAMERA_MOTION: Record<PlannedShotState["camera"], { zoomFrom: number; zoomTo: number; panX: number }> = {
  push_in: { zoomFrom: 1.0, zoomTo: 1.15, panX: 0 },
  pull_out: { zoomFrom: 1.15, zoomTo: 1.0, panX: 0 },
  pan_left: { zoomFrom: 1.12, zoomTo: 1.12, panX: -1 },
  pan_right: { zoomFrom: 1.12, zoomTo: 1.12, panX: 1 },
  static: { zoomFrom: 1.03, zoomTo: 1.06, panX: 0 },
};

/** Remotion'ın göreceği timeline. Varlık yolları render klasörünün public/ dizinine göreli. */
/** "00:01:02,345" (SRT zaman damgası). */
function srtTime(ms: number): string {
  const t = Math.max(0, Math.round(ms));
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(Math.floor(t / 3_600_000))}:${pad(Math.floor(t / 60_000) % 60)}:${pad(Math.floor(t / 1000) % 60)},${pad(t % 1000, 3)}`;
}

/**
 * Kelime zamanlamalarından SRT altyazı: kelimeler satıra toplanır (en çok 8 kelime ya da 3,5 sn; araya 0,7 sn'den uzun
 * sessizlik girerse ya da cümle bitince yeni satır). Boş liste boş metin verir.
 */
export function toSrt(words: WordTiming[]): string {
  const cues: WordTiming[][] = [];
  for (const w of words) {
    const cue = cues.at(-1);
    const prev = cue?.at(-1);
    if (cue && prev && cue.length < 8 && w.endMs - cue[0]!.startMs <= 3500 && w.startMs - prev.endMs <= 700 && !w.sceneStart && !/[.!?…]$/.test(prev.text)) cue.push(w);
    else cues.push([w]);
  }
  return cues
    .map((c, i) => `${i + 1}\n${srtTime(c[0]!.startMs)} --> ${srtTime(c.at(-1)!.endMs)}\n${c.map((w) => w.text).join(" ")}\n`)
    .join("\n");
}

/** Diyaloğun ekran öğeleri, kare zamanında (dialogue-elements.ts; plan da aynı hesabı kullanır). */
function dialogueElements(state: EpisodeState, offsets: Record<string, number>, totalMs: number, toFrame: (ms: number) => number): TimelineElement[] {
  const content = state.input.dialogue?.elements;
  if (!content?.length) return [];
  const shots = (state.shots ?? []).map((s) => ({ scene: s.sceneId, startMs: s.startMs, endMs: s.endMs, choices: s.vector?.elements ?? [] }));
  return scheduleElements(content, elementScenes(state, offsets), shots, totalMs).map(({ speaker, scene: _scene, word: _word, startMs, endMs, ...element }) => {
    const fromFrame = toFrame(startMs);
    const owner = speaker ? speakerOf(state, speaker)?.name : undefined;
    return { ...element, ...(owner ? { owner } : {}), fromFrame, durationInFrames: Math.max(1, toFrame(endMs) - fromFrame) };
  });
}

/** Çekimle birlikte açılan öğe geçişin bitmesini bekler: yoksa giden çekimdeki yüzün üstüne binerdi. */
function afterCuts(elements: TimelineElement[], visuals: Timeline["visuals"], seed: string): void {
  const cuts = cutsOf(visuals, seed);
  for (const element of elements) {
    const i = visuals.findIndex((v, i) => element.fromFrame >= v.fromFrame && element.fromFrame < v.fromFrame + (cuts[i]?.frames ?? 0));
    if (i < 0) continue;
    const from = visuals[i]!.fromFrame + cuts[i]!.frames;
    const left = element.fromFrame + element.durationInFrames - from;
    if (left > cuts[i]!.frames) Object.assign(element, { fromFrame: from, durationInFrames: left });
  }
}

/**
 * Öğenin göründüğü çekimlerde kişiler ona yer bırakır (@ys/video dialogue-regions.ts): bölünmüş ekran geniş olur, tek
 * kişi öğeli yerleşime geçer, yönetmenin kendi yazıları (ad etiketi dışında) ve ortayı kaplayan süsler kalkar. Öğesi
 * kalmayan öğeli çekim boş alan bırakmaz.
 */
function reserveRoom(visuals: Timeline["visuals"], elements: readonly TimelineElement[], assets: Record<string, VectorAsset>): void {
  for (const v of visuals) {
    const layout = v.vector?.dialogueLayout;
    if (!v.vector || !layout) continue;
    const shown = elements.some((e) => e.fromFrame < v.fromFrame + v.durationInFrames && e.fromFrame + e.durationInFrames > v.fromFrame);
    const alone = v.vector.layers.filter((l) => assets[l.asset]?.kind === "character").length <= 1;
    if (!shown) {
      if (layout === "card_speaker") v.vector = { ...v.vector, dialogueLayout: alone ? "close" : "wide" };
      continue;
    }
    const next = layout === "full_element" ? layout : layout === "wide" || layout === "split" || !alone ? "wide" : "card_speaker";
    const { three: _three, math: _math, callout: _callout, ...vector } = v.vector;
    v.vector = { ...vector, dialogueLayout: next, elementRoom: true, texts: vector.texts.filter((t) => t.style === "label") };
    delete v.overlay;
  }
}

export function buildTimeline(
  state: EpisodeState,
  assetPath: (key: string) => string,
  vectorAssets: Record<string, VectorAsset> = {},
): Timeline {
  const { input, script, voice, shots, keyframes } = state;
  if (!script || !voice || !shots || !keyframes) throw new LocalizedError(msg("err.timeline.missing"));

  const fps = input.fps;
  const toFrame = (ms: number) => Math.round((ms / 1000) * fps);
  const sceneIds = script.scenes.map((s) => s.id);
  const offsets = sceneOffsets(sceneIds, voice);
  const totalMs = shots.reduce((m, s) => Math.max(m, s.endMs), 0);

  // Diyalog: kelimedeki konuşan kimliği ekrandaki varlığa çevrilir (ağız ve bakış bunu izler).
  const onScreenAs = speakerAssets(state);
  const captions = sceneIds.flatMap((id) =>
    (voice[id]?.words ?? []).map((w, i) => ({
      text: w.text,
      // Okunuş yazılıştan farklıysa ağız şekilleri ve vurgu onu izler; altyazı yine yazılışı gösterir.
      ...(w.say ? { say: w.say } : {}),
      ...(w.speaker ? { speaker: onScreenAs[w.speaker]! } : {}),
      startMs: w.startMs + offsets[id]!,
      endMs: w.endMs + offsets[id]!,
      ...(i === 0 ? { sceneStart: true } : {}),
    })),
  );

  const sceneWords = sceneIds.flatMap((id) => (voice[id]?.words ?? []).map((w) => ({ sceneId: id, text: w.text, startMs: w.startMs + offsets[id]! })));

  const visuals: Timeline["visuals"] = shots.flatMap((shot, i): Timeline["visuals"] => {
    const archive = state.archives?.[shot.id];
    if (archive) {
      const fromFrame = toFrame(shot.startMs);
      return [{ shotId: shot.id, assetUrl: assetPath(archive.key), kind: "still_motion", fromFrame,
        ...(shot.intent ? { intent: shot.intent } : {}),
        durationInFrames: Math.max(1, toFrame(shot.endMs) - fromFrame), ambience: "none", playbackRate: 1,
        motion: { type: "none", zoomFrom: 1, zoomTo: 1, panX: 0 }, fit: "contain", archiveSource: archive.source }];
    }
    const picture = state.shotImages?.[shot.id];
    if (picture) {
      const fromFrame = toFrame(shot.startMs);
      return [{ shotId: shot.id, assetUrl: assetPath(picture.key), kind: "still_motion", fromFrame,
        ...(shot.intent ? { intent: shot.intent } : {}),
        durationInFrames: Math.max(1, toFrame(shot.endMs) - fromFrame), ambience: "none", playbackRate: 1,
        // Sığdırılan resim oynatılmaz: büyütme kenarlarını kırpardı.
        motion: picture.fit === "cover" ? { type: "ken_burns", ...CAMERA_MOTION[shot.camera] } : { type: "none", zoomFrom: 1, zoomTo: 1, panX: 0 }, fit: picture.fit }];
    }
    if (shot.vector) {
      const fromFrame = toFrame(shot.startMs);
      return [
        {
          shotId: shot.id,
          ...(shot.intent ? { intent: shot.intent } : {}),
          assetUrl: "",
          kind: "motion_graphic" as const,
          fromFrame,
          durationInFrames: Math.max(1, toFrame(shot.endMs) - fromFrame),
          ambience: shot.ambience ?? "none",
          // Yazılar söylendikleri kelimeyi bekler (text-timing.ts).
          vector: { ...shot.vector, texts: spokenTexts(shot.vector.texts, shot, sceneWords, input.lang) },
          ...((state.style?.craftPreset ?? state.style?.pack) ? { stylePack: state.style!.craftPreset ?? state.style!.pack } : {}),
          ...(state.mathBoards?.[shot.id] ? { overlay: assetPath(state.mathBoards[shot.id]!) } : {}),
          // Sahnenin ilk çekimi (bölümün ilki değil): katmanlar geçişten sonra sırayla belirir (@ys/video entrance.ts).
          ...(i > 0 && shots[i - 1]!.sceneId !== shot.sceneId ? { enter: true } : {}),
          playbackRate: 1,
        },
      ];
    }
    const clip = state.clips?.[shot.id];
    const still = keyframes[shot.id];
    const asset = clip ?? still;
    if (!asset) return [];
    const fromFrame = toFrame(shot.startMs);
    const durationInFrames = Math.max(1, toFrame(shot.endMs) - fromFrame);
    return [
      {
        shotId: shot.id,
        ...(shot.intent ? { intent: shot.intent } : {}),
        assetUrl: assetPath(asset.key),
        kind: clip ? ("ai_clip" as const) : ("still_motion" as const),
        fromFrame,
        durationInFrames,
        motion: clip ? undefined : { type: "ken_burns" as const, ...CAMERA_MOTION[shot.camera] },
        // Gerçek klipte hareket zaten var; katman yalnız durağan karelere.
        ambience: clip ? ("none" as const) : (shot.ambience ?? "none"),
        // Klip çekimden kısaysa yavaşlatılır (en fazla 2 kat); uzunsa kırpılır.
        playbackRate: clip ? Math.min(1, Math.max(0.5, clip.durationSec / ((shot.endMs - shot.startMs) / 1000))) : 1,
      },
    ];
  });

  for (let i = 1; i < visuals.length; i++) {
    const current = visuals[i]!;
    const previous = visuals[i - 1]!;
    if (previous.fromFrame + previous.durationInFrames !== current.fromFrame || !styleCraftOf(current.stylePack) || previous.stylePack !== current.stylePack || !current.vector || current.overlay || previous.overlay) continue;
    const carried = carriedObjects(previous.vector, current.vector).filter((id) => vectorAssets[id]?.kind === "prop");
    if (carried.length) current.carried = carried;
  }

  const audio: Timeline["audio"] = sceneIds.flatMap((id) => {
    const v = voice[id];
    if (!v) return [];
    return [
      {
        role: "voice" as const,
        assetUrl: assetPath(v.key),
        fromFrame: toFrame(offsets[id]!),
        durationInFrames: Math.max(1, toFrame(v.durationMs)),
        volume: 1,
      },
    ];
  });

  const durationInFrames = Math.max(1, toFrame(totalMs));
  const elements = dialogueElements(state, offsets, totalMs, toFrame);
  if (elements.length) {
    afterCuts(elements, visuals, state.id);
    reserveRoom(visuals, elements, vectorAssets);
  }

  return {
    episodeId: state.id,
    lang: input.lang,
    fps,
    width: input.width,
    height: input.height,
    durationInFrames,
    visuals,
    ...(elements.length ? { elements } : {}),
    audio,
    captions,
    speech: captions,
    vectorAssets,
    palette: state.style?.palette ?? [],
    typography: typographyForStyle(state.style, state.input.lang),
    ...(state.fonts ? { fonts: state.fonts } : {}),
    lineStyle: lineStyleOf(state),
    texture: state.style?.texture ?? stylePackOf(state.style?.pack ?? "")?.texture ?? "none",
    ...(state.input.world ? { world: true } : {}),
    ...(input.height > input.width ? { vertical: true } : {}),
  };
}

/**
 * İstenen klip süresi: çekimi kapsayan tam saniye, 3–15 sn. Kling v3 saniye başı faturalar; eski 5/10 sn yuvarlaması
 * 6 sn'lik çekime 10 sn ödetiyordu (31 Eki sağlayıcı incelemesi). Sağlayıcı kendi sınırına ayrıca sıkıştırır.
 */
export function clipSeconds(shotSec: number): number {
  return Math.min(15, Math.max(3, Math.ceil(shotSec - 1e-9)));
}
