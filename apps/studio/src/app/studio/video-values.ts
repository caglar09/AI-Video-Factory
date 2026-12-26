import { fontChoiceOf } from "../../lib/font-choice";
import type { AgentRole, ModelChoice } from "@ys/core";
import { inputForLook, KEY_MOMENTS_RATIO, LOOK_MODES, lookOf, styleForLook, type VideoLook } from "@ys/core/look";
import { STYLE_AUTO, STYLE_CUSTOM, stylePackOf } from "@ys/core/styles";
import { VIDEO_PRESETS, type VideoPresetId, type VideoWorkInput } from "@ys/core/video-presets";
import type { EpisodeInput, SeriesSummary } from "@ys/pipeline/light";
import { dialogueDraftOf, dialogueProblem, dialogueRequest, EMPTY_DIALOGUE, type DialogueChoices } from "../../lib/dialogue-draft";
import { limitOf } from "../../lib/limit";
import { VOICES } from "../../lib/voices";
import type { MotionChoice } from "../../ui/kit/motion-choice";
import { refItemOf, type RefItem } from "../../ui/kit/reference-drop";
import type { StudioCharacter, StudioProject, UploadedFile, VideoAspect, VideoSource, VideoValues } from "./types";

/*
 * Video panelinin alanları ve sunucuya giden istek gövdesi. Tarayıcı bileşeni değildir: sayfa (sunucu) dolgu değerlerini,
 * panel gönderilecek gövdeyi buradan kurar. Gövde eski dört formunkiyle aynıdır (`video-panel.test.tsx` karşılaştırır);
 * yalnız yeni alanlar eklenir: `look`, `motionBrief`, `aiClipRatio`, `aspect` (kare), `fallbackProviderIds`, `sceneImages`.
 */

export const VIDEO_SOURCES: readonly VideoSource[] = ["topic", "footage", "youtube", "motion", "dialogue"];
export const VIDEO_LANGS = ["tr", "en", "es", "pt-BR", "de", "fr", "ar", "hi", "ja", "id"] as const;
/** Sunucunun sınırları: Animasyon ve Gerçekçi'de 4 karakter; Çizgi'de anlatan bir kişi ve 5 kişilik kadro. */
export const CARD_MAX = 4;
export const DRAWN_CAST_MAX = 5;
export const SCENE_REFS_MAX = 6;
export const SCENE_NOTE_MAX = 200;
export const FOOTAGE_FILES_MAX = 20;
export const FILM_FILES_MAX = 12;
/** Alan sınırları; sunucu da denetler, panel düğmeyi kapatıp nedenini yazar. */
export const MINUTES = { min: 1, max: 20 } as const;
export const SECONDS = { footage: { min: 15, max: 180 }, motion: { min: 10, max: 180 } } as const;
export const SHORTS = { min: 1, max: 12, minSec: 15, maxSec: 180 } as const;

/** Panel açılırken görünen değerler: projenin varsayılanları, yoksa uygulamanınkiler (§7.14). */
export function videoDefaults(project: StudioProject | undefined, characters: readonly StudioCharacter[]): VideoValues {
  const saved = project?.defaultCustomStyleId ? STYLE_CUSTOM : project?.defaultStylePackId && stylePackOf(project.defaultStylePackId) ? project.defaultStylePackId : STYLE_AUTO;
  const look = project?.look ?? lookOf({ motionMode: "mixed", stylePack: saved });
  const aspect = project?.aspect ?? "16:9";
  const preset: VideoPresetId = aspect === "9:16" ? "youtube-shorts" : "youtube";
  return {
    source: "topic",
    topic: "",
    minutes: "1",
    look,
    motion: "",
    motionBrief: "",
    ratio: KEY_MOMENTS_RATIO,
    characterIds: (project?.defaultCharacterIds ?? []).filter((id) => characters.some((character) => character.id === id)).slice(0, CARD_MAX),
    presenter: "",
    sceneRefs: [],
    sceneNotes: {},
    style: styleForLook(look, saved),
    customStyleId: project?.defaultCustomStyleId ?? "",
    styleHint: "",
    lineStyle: "",
    aspect,
    preset,
    lang: project?.lang ?? "tr",
    voiceId: project?.voiceId ?? VOICES[0]!.id,
    headingFont: "",
    bodyFont: "",
    captionLook: "",
    quality: "standard",
    limit: "",
    captions: true,
    music: true,
    sfx: true,
    short: VIDEO_PRESETS[preset].short,
    qa: true,
    realism: true,
    sideViews: false,
    reverseViews: true,
    setDressing: true,
    world: false,
    series: "",
    model: "",
    backups: [],
    planModel: "",
    sec: "30",
    files: [],
    texts: "",
    footageNarration: true,
    transcribe: true,
    url: "",
    count: "6",
    minSec: "20",
    maxSec: "60",
    note: "",
    colors: "",
    filmFiles: [],
    filmNarration: false,
    dialogue: EMPTY_DIALOGUE,
  };
}

/** Hareket seçimi: kullanıcı seçmediyse görünümün varsayılanı (Animasyon "Önemli anlar", Gerçekçi "Hepsi"). */
export function motionOf(values: Pick<VideoValues, "look" | "motion">): MotionChoice {
  if (values.motion) return values.motion;
  return values.look === "realistic" ? LOOK_MODES.realistic : LOOK_MODES.animation;
}

/**
 * Görünüme uyan karakterler. Çizgi yalnız çizgi çizimi olanları, ötekiler önden görünümü olanları (ya da olacakları)
 * gösterir; yalnız çizgi çizimi olan karakter fotoğraf gibi videoda çizilemez.
 */
export function charactersFor(look: VideoLook, characters: readonly StudioCharacter[]): StudioCharacter[] {
  if (look !== "drawing") return characters.filter((character) => character.usable || !character.drawn);
  return characters.flatMap((character) => (character.drawn ? [{ ...character, state: "ready" as const, usable: true, image: character.drawn.image }] : []));
}

/** O görünümde sayılan seçim. Öbür görünümün karakterleri taslakta kalır, dönünce geri gelir. */
export function castOf(values: Pick<VideoValues, "look" | "characterIds" | "presenter">, characters: readonly StudioCharacter[]): { cast: StudioCharacter[]; presenter?: StudioCharacter; max: number } {
  const fitting = charactersFor(values.look, characters);
  const chosen = values.characterIds.flatMap((id) => fitting.find((character) => character.id === id) ?? []);
  const presenter = values.look === "drawing" ? chosen.find((character) => character.id === values.presenter) : undefined;
  const max = values.look === "drawing" ? DRAWN_CAST_MAX + (presenter ? 1 : 0) : CARD_MAX;
  return { cast: chosen.slice(0, max), ...(presenter ? { presenter } : {}), max };
}

/** Farklı stilde çizilmiş çizgi karakterler aynı videoda duramaz (sunucu da reddeder). */
export const mixedDrawings = (cast: readonly StudioCharacter[]): boolean => new Set(cast.map((character) => `${character.drawn?.pack}|${character.drawn?.lineStyle}`)).size > 1;

/** Kare denetimi kapatılamıyor mu: gerçekçi videoda hep, öteki görünümde karakter seçiliyse (§7.6). */
export const checksLocked = (look: VideoLook, cast: readonly unknown[]): boolean => look === "realistic" || (look === "animation" && cast.length > 0);

/** Marka renkleri: virgül ya da boşlukla ayrılmış #RRGGBB, en çok 6. */
export const colorsOf = (text: string): string[] => [...new Set(text.toLowerCase().split(/[\s,;]+/).filter((color) => /^#[0-9a-f]{6}$/.test(color)))].slice(0, 6);

const uploadsOf = (files: readonly UploadedFile[]) => files.map(({ key, name }) => ({ key, name }));

/** Çekim planını yazan modelin görevi: çizgi videoda ayrı bir görevdir. */
export const planRole = (look: VideoLook): AgentRole => (look === "drawing" ? "vector-director" : "director");

function topicBody(values: VideoValues, characters: readonly StudioCharacter[]) {
  const { cast, presenter } = castOf(values, characters);
  const drawing = values.look === "drawing";
  const motion = motionOf(values);
  const brief = values.motionBrief.trim();
  const drawn = cast.filter((character) => character !== presenter).flatMap((character) => character.drawn?.id ?? []);
  const scenes = values.sceneRefs.flatMap((item) => refItemOf(item) ?? []);
  const custom = values.style === STYLE_CUSTOM && values.customStyleId;
  const { motionMode, qa, stylePack } = inputForLook(values.look, { motionMode: drawing ? "vector" : motion, stylePack: values.style, qa: values.qa || checksLocked(values.look, cast) });
  return {
    minutes: Number(values.minutes),
    tier: values.quality,
    look: values.look,
    motionMode,
    ...(!drawing && brief ? { motionBrief: brief } : {}),
    ...(motionMode === "mixed" && values.ratio !== KEY_MOMENTS_RATIO ? { aiClipRatio: values.ratio } : {}),
    voiceId: values.voiceId,
    styleHint: values.styleHint,
    series: values.series,
    vertical: values.aspect === "9:16",
    ...(values.aspect === "1:1" ? { aspect: values.aspect } : {}),
    videoPreset: values.preset,
    // Çizgi videoda hareketli çekim yoktur; öbür görünümde seçilen model taslakta kalır, gönderilmez.
    ...(!drawing && values.model ? { providerId: values.model } : {}),
    ...(!drawing && values.model && values.backups.length ? { fallbackProviderIds: values.backups } : {}),
    ...(values.planModel ? { agentModels: { [planRole(values.look)]: values.planModel as ModelChoice } } : {}),
    qa,
    realism: values.realism,
    sideViews: drawing && values.sideViews,
    captions: values.captions,
    ...(drawing ? { sfx: values.sfx, reverseViews: values.reverseViews, setDressing: values.setDressing, world: values.world } : {}),
    music: values.music,
    short: values.short,
    ...(drawing && values.lineStyle ? { lineStyle: values.lineStyle } : {}),
    stylePack,
    ...(custom ? { customStyleId: values.customStyleId } : {}),
    ...(presenter?.drawn ? { presenter: presenter.drawn.id } : {}),
    ...(drawing && drawn.length ? { bankCast: drawn } : {}),
    ...(!drawing && cast.length ? { cardCharacters: cast.map((character) => character.id) } : {}),
    ...(scenes.length ? { sceneImages: scenes.map(({ id }) => ({ itemId: id, ...(values.sceneNotes[id]?.trim() ? { note: values.sceneNotes[id]!.trim() } : {}) })) } : {}),
  };
}

/** Yazı tipi alanları yalnız seçilince gider: seçim yoksa gövde eskisiyle aynıdır. */
function fontBody(values: VideoValues) {
  const choice = fontChoiceOf({ heading: values.headingFont, body: values.bodyFont, captionLook: values.captionLook });
  return Object.keys(choice).length ? { fontChoice: choice } : {};
}

const NO_DIALOGUE: DialogueChoices = { cast: [], series: [] };

/** `POST /api/episodes` gövdesi. Haklar onayı taslakta saklanmaz, gönderirken verilir. */
export function videoBody(values: VideoValues, characters: readonly StudioCharacter[], project: string | undefined, rights = false, dialogue: DialogueChoices = NO_DIALOGUE) {
  const limit = limitOf(values.limit);
  const shared = {
    ...(project ? { projectId: project } : {}),
    topic: (values.source === "youtube" ? values.note : values.topic).trim(),
    lang: values.lang,
    ...(limit !== undefined ? { budgetUsd: limit } : {}),
  };
  const sound = { captions: values.captions, music: values.music, sfx: values.sfx };
  switch (values.source) {
    case "topic": return { ...shared, ...fontBody(values), ...topicBody(values, characters) };
    case "footage": return {
      ...shared, ...fontBody(values), ...sound, voiceId: values.voiceId,
      footage: { uploads: uploadsOf(values.files), sec: Number(values.sec), narration: values.footageNarration, transcribe: values.transcribe, texts: values.texts.split("\n") },
    };
    case "youtube": return {
      ...shared, ...sound,
      youtube: { url: values.url.trim(), count: Number(values.count), minSec: Number(values.minSec), maxSec: Number(values.maxSec), transcribe: values.transcribe, rights },
    };
    case "motion": return {
      ...shared, ...fontBody(values), ...sound, voiceId: values.voiceId,
      motion: { uploads: uploadsOf(values.filmFiles), sec: Number(values.sec), vertical: values.aspect === "9:16", colors: colorsOf(values.colors), narration: values.filmNarration },
    };
    // Dil, biçim ve konu diyaloğun kendisinden gelir; altyazı, ses ve yazı tipi serinin (yoksa sunucunun) ayarıdır.
    case "dialogue": return { ...shared, ...dialogueRequest(values.dialogue, dialogue) };
  }
}

/** Tutar tahmininin isteği: yalnız tutarı değiştiren alanlar (yazarken her harfte istek gitmesin). */
export function videoEstimateBody(values: VideoValues, characters: readonly StudioCharacter[]) {
  const body = topicBody(values, characters);
  const limit = limitOf(values.limit);
  return {
    lang: values.lang,
    minutes: body.minutes,
    tier: body.tier,
    look: body.look,
    // Hareket seçimi gönderilmez: cevap her seçimin tutarını birlikte taşır.
    // Tutarı notun kendisi değil, var olması değiştirir.
    ...(body.motionBrief ? { motionBrief: "x" } : {}),
    ...(body.aiClipRatio !== undefined ? { aiClipRatio: body.aiClipRatio } : {}),
    voiceId: body.voiceId,
    ...(limit !== undefined ? { budgetUsd: limit } : {}),
    aspect: values.aspect,
    qa: body.qa,
    sideViews: body.sideViews,
    reverseViews: body.reverseViews ?? true,
    setDressing: body.setDressing ?? true,
    ...(body.providerId ? { providerId: body.providerId } : {}),
    ...(body.fallbackProviderIds ? { fallbackProviderIds: body.fallbackProviderIds } : {}),
    ...(body.agentModels ? { agentModels: body.agentModels } : {}),
  };
}

/** Seçilen biçimin ya da yayın yerinin birlikte getirdiği ayarlar (`VIDEO_PRESETS`). */
export function presetValues(preset: VideoPresetId): Pick<VideoValues, "preset" | "aspect" | "captions" | "short"> {
  const { vertical, captions, short } = VIDEO_PRESETS[preset];
  return { preset, aspect: vertical ? "9:16" : "16:9", captions, short };
}

/** Biçim değişince: yatay YouTube, dikey YouTube Shorts ayarıdır; altyazı seçimi olduğu gibi kalır. */
export function aspectValues(aspect: VideoAspect): Pick<VideoValues, "preset" | "aspect" | "short"> {
  const preset: VideoPresetId = aspect === "9:16" ? "youtube-shorts" : "youtube";
  return { preset, aspect, short: VIDEO_PRESETS[preset].short };
}

const isMotionChoice = (mode: string | undefined): mode is MotionChoice => mode === "animated" || mode === "mixed" || mode === "still";

/** Kayıttaki stil panelin alanlarına: kendi stilin kimliğiyle, tanınmayan paket "konuya göre". */
function styleValues(look: VideoLook, stylePack: string | undefined, customStyleId: string | undefined): Pick<VideoValues, "style" | "customStyleId"> {
  if (customStyleId) return { style: STYLE_CUSTOM, customStyleId };
  return { style: styleForLook(look, stylePackOf(stylePack)?.id ?? STYLE_AUTO), customStyleId: "" };
}

/** Serinin son bölümünden dolan ayarlar (§6.9): proje varsayılanından önce gelir; hareket notu alınmaz. */
export function seriesValues({ name, defaults }: Pick<SeriesSummary, "name" | "defaults">, characters: readonly StudioCharacter[]): Partial<VideoValues> {
  const faces = defaults.look === "drawing" ? characters.filter((character) => character.drawn?.mascotOf.some((series) => sameName(series, name))).map((character) => character.id) : [];
  return {
    series: name,
    lang: defaults.lang,
    minutes: String(defaults.minutes),
    quality: qualityOf(defaults.tier),
    look: defaults.look,
    motion: isMotionChoice(defaults.motionMode) ? defaults.motionMode : "",
    ...aspectValues(defaults.aspect),
    ...styleValues(defaults.look, defaults.stylePack, defaults.customStyleId),
    lineStyle: defaults.lineStyle ?? "",
    voiceId: defaults.voiceId ?? "",
    limit: defaults.budgetUsd === undefined ? "" : String(defaults.budgetUsd),
    ...(faces.length ? { characterIds: faces } : {}),
  };
}

/** Seri adı karşılaştırması: büyük küçük harf ve fazladan boşluk ayrı seri yapmaz (`sameSeries` ile aynı kural). */
export const sameName = (a: string, b: string): boolean => {
  const plain = (text: string) => text.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr");
  return plain(a) === plain(b);
};

const qualityOf = (tier: string): VideoValues["quality"] => (tier === "economy" || tier === "premium" ? tier : "standard");

/** Çizgi çiziminin ya da karakterin kimliğinden Stüdyo karakteri. */
export const characterOf = (id: string, characters: readonly StudioCharacter[]): StudioCharacter | undefined =>
  characters.find((character) => character.id === id) ?? characters.find((character) => character.drawn?.id === id);

/**
 * Önceki videodan dolan alanlar. "Aynı karakterle yeni video" (`from`) konuyu, notu ve sahne resimlerini almaz; "Buna
 * benzer üret" (`again`) hepsini alır. Yüklenmiş dosyalar alınmaz: bekleme alanındaki kopya bölüme taşınmıştır.
 */
export function videoValuesOf(input: EpisodeInput, options: { again: boolean; style?: string; preset?: VideoPresetId; characters: readonly StudioCharacter[]; refOf: (id: string) => RefItem | undefined }): Partial<VideoValues> {
  const { again, characters, refOf } = options;
  const stylePack = options.style ?? input.stylePack;
  const look = lookOf({ ...input, stylePack });
  const aspect: VideoAspect = input.width === input.height ? "1:1" : input.width > input.height ? "16:9" : "9:16";
  const shared: Partial<VideoValues> = {
    lang: input.lang,
    voiceId: input.voiceId ?? "",
    limit: input.budgetUsd === undefined ? "" : String(input.budgetUsd),
    captions: input.captions !== false,
    music: input.music !== false,
    sfx: input.sfx !== false,
    ...(again ? { topic: input.topic } : {}),
  };
  const sec = String(input.targetSec);
  if (input.dialogue) return { ...shared, source: "dialogue", dialogue: dialogueDraftOf(input, again) };
  if (input.youtube) {
    const { url, count, minSec, maxSec, transcribe } = input.youtube;
    return { ...shared, source: "youtube", topic: "", ...(again ? { url, note: input.topic } : {}), count: String(count), minSec: String(minSec), maxSec: String(maxSec), transcribe: transcribe !== false };
  }
  if (input.footage) return { ...shared, source: "footage", sec, footageNarration: input.footage.narration !== false, transcribe: input.footage.transcribe !== false, texts: again ? (input.footage.texts ?? []).join("\n") : "" };
  if (input.motion) return { ...shared, source: "motion", sec, ...aspectValues(aspect), colors: (input.motion.colors ?? []).join(", "), filmNarration: input.motion.narration === true };
  const idOf = (id: string) => characterOf(id, characters)?.id ?? [];
  const presenter = input.presenter ? characterOf(input.presenter, characters)?.id : undefined;
  const scenes = again ? (input.sceneImages ?? []).flatMap(({ itemId, note }) => { const item = refOf(itemId); return item ? [{ item, note }] : []; }) : [];
  return {
    ...shared,
    source: "topic",
    minutes: String(input.targetSec / 60),
    quality: qualityOf(input.tier),
    look,
    motion: isMotionChoice(input.motionMode) ? input.motionMode : "",
    motionBrief: again ? input.motionBrief ?? "" : "",
    ...(input.motionMode === "mixed" ? { ratio: input.aiClipRatio } : {}),
    characterIds: [...new Set([...(presenter ? [presenter] : []), ...(input.bankCast ?? []).flatMap(idOf), ...(input.cardCharacters ?? []).flatMap(idOf)])],
    presenter: presenter ?? "",
    sceneRefs: scenes.map(({ item }) => item),
    sceneNotes: Object.fromEntries(scenes.flatMap(({ item, note }) => (note ? [[item.id, note]] : []))),
    ...styleValues(look, stylePack, input.customStyleId),
    styleHint: input.styleHint ?? "",
    lineStyle: input.lineStyle ?? "",
    ...aspectValues(aspect),
    ...(options.preset ? { preset: options.preset } : {}),
    short: input.short !== false,
    qa: input.qa !== false,
    realism: input.realism !== false,
    sideViews: input.sideViews === true,
    reverseViews: input.reverseViews !== false,
    setDressing: input.setDressing !== false,
    world: input.world === true,
    series: input.series ?? "",
    model: input.providerId ?? "",
    backups: input.fallbackProviderIds ?? [],
    planModel: input.agentModels?.[planRole(look)] ?? "",
  };
}

/** Videonun kendisi silinmişse iş kaydında kalan ayarlar. */
export function videoValuesOfWork(work: VideoWorkInput, characters: readonly StudioCharacter[]): Partial<VideoValues> {
  const ids = (work.characterIds ?? []).flatMap((id) => characterOf(id, characters)?.id ?? []);
  const look: VideoLook = ids.length ? "drawing" : lookOf({ stylePack: work.stylePack });
  return {
    look,
    ...(ids.length ? { characterIds: ids, presenter: ids[0]! } : {}),
    ...styleValues(look, work.stylePack, undefined),
    lineStyle: work.lineStyle ?? "",
    ...(work.preset ? presetValues(work.preset) : {}),
    model: work.providerId ?? "",
    planModel: work.agentModels?.[planRole(look)] ?? "",
  };
}

/**
 * Adresle ya da dönüşte gelen karakterler seçime eklenir, sınır doluysa en eskisi düşer. Karakter o görünümde
 * kullanılamıyorsa görünüm ona uyar: yalnız çizgi çizimi varsa (ya da çizgi çiziminin kimliğiyle geldiyse) Çizgi, çizgi
 * çizimi yoksa Animasyon. Çizgi'de ilk gelen karakter anlatan olur (eski formdaki gibi). `missing`: artık olmayan var.
 */
export function withPicks(values: VideoValues, picks: readonly string[], characters: readonly StudioCharacter[]): { patch: Partial<VideoValues>; missing: boolean } {
  const known = values.characterIds.filter((id) => characterOf(id, characters));
  const found = picks.flatMap((id) => { const character = characterOf(id, characters); return character ? [{ character, asDrawing: character.drawn?.id === id }] : []; });
  const missing = found.length < picks.length || known.length < values.characterIds.length;
  if (!found.length) return { patch: missing ? { characterIds: known } : {}, missing };
  const fits = (look: VideoLook) => found.every(({ character }) => charactersFor(look, characters).some((other) => other.id === character.id));
  const look = found.some(({ asDrawing }) => asDrawing) && fits("drawing") ? "drawing"
    : fits(values.look) ? values.look
      : fits("animation") ? "animation"
        : "drawing";
  const added = found.map(({ character }) => character.id);
  const fresh = [...new Set(added)];
  const kept = known.filter((id) => !fresh.includes(id));
  const presenter = look !== "drawing" ? values.presenter : [...kept, ...fresh].includes(values.presenter) ? values.presenter : fresh[0]!;
  const others = kept.filter((id) => charactersFor(look, characters).some((character) => character.id === id));
  const { max } = castOf({ look, characterIds: [presenter], presenter }, characters);
  const drop = Math.max(0, others.length + fresh.length - max);
  const gone = new Set(others.filter((id) => id !== presenter).slice(0, drop));
  return {
    patch: {
      look,
      ...(look !== values.look ? { style: styleForLook(look, values.style) } : {}),
      characterIds: [...kept.filter((id) => !gone.has(id)), ...fresh],
      presenter,
    },
    missing,
  };
}

/** Yalnız sayı aralığı: boş ya da bozuk yazı aralık dışıdır. */
const within = (text: string, { min, max }: { min: number; max: number }): boolean => text.trim() !== "" && Number(text) >= min && Number(text) <= max;
const need = <K extends string>(key: K, vars: Record<string, string | number> = {}) => ({ key: `video-panel.need.${key}` as const, vars });

/** Ana düğmenin kapalı olma nedeni; hepsi tamamsa yok. */
export function videoProblem(values: VideoValues, { characters, uploading, rights, dialogue = NO_DIALOGUE }: { characters: readonly StudioCharacter[]; uploading: boolean; rights: boolean; dialogue?: DialogueChoices }) {
  switch (values.source) {
    case "topic": {
      if (values.topic.trim().length < 3) return need("topic");
      if (!within(values.minutes, MINUTES)) return need("minutes", MINUTES);
      const { cast } = castOf(values, characters);
      const waiting = cast.find((character) => !character.usable);
      if (waiting) return need(waiting.state === "preparing" ? "preparing" : "broken", { name: waiting.name });
      if (values.look !== "drawing" || !cast.length) return undefined;
      if (mixedDrawings(cast)) return need("sameStyle");
      return values.style === STYLE_CUSTOM ? need("ownStyle") : undefined;
    }
    case "footage":
      if (uploading) return need("upload");
      if (!values.files.length) return need("files");
      return within(values.sec, SECONDS.footage) ? undefined : need("seconds", SECONDS.footage);
    case "youtube":
      if (!values.url.trim()) return need("url");
      if (!within(values.count, SHORTS)) return need("count", { min: SHORTS.min, max: SHORTS.max });
      if (![values.minSec, values.maxSec].every((sec) => within(sec, { min: SHORTS.minSec, max: SHORTS.maxSec })) || Number(values.minSec) > Number(values.maxSec)) {
        return need("range", { min: SHORTS.minSec, max: SHORTS.maxSec });
      }
      return rights ? undefined : need("rights");
    case "motion":
      if (values.topic.trim().length < 3) return need("film");
      if (uploading) return need("upload");
      return within(values.sec, SECONDS.motion) ? undefined : need("seconds", SECONDS.motion);
    case "dialogue": return dialogueProblem(values.dialogue, dialogue);
  }
}
