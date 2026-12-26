import { DIALOGUE_LIMITS, DialogueElement, LocalizedError, msg, narrationOf, SeriesTempo, voiceForLang, type DialogueLine, type DialogueSpeaker, type Msg, type VoicePick } from "@ys/core";
import type { StoryOut } from "@ys/agents";
import type { ProviderAdapter } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import { listLibraryCharacters } from "./library.ts";
import type { DialogueInput, DialogueSceneInput, EpisodeScript, EpisodeState } from "./state.ts";
import { readVoiceChoice } from "./voice-choice.ts";

/*
 * Diyaloglu videonun girdisi, senaryosu ve konuşanları. Replik metni yalnız kullanıcıdan gelir: burada kurulan
 * senaryoyu hiçbir ajan yeniden yazmaz. Metin ve `narration` birlikte yalnız buradaki `narrationOf` ile ve
 * actions.ts `editLine` ile değişir.
 */

const SPEAKER_ID = /^[a-z0-9_-]{1,20}$/i;

const invalid = (what: string): never => {
  throw new LocalizedError(msg("err.dialogue.invalid", { what }));
};

/** İstemciden gelen kısa yazı: verilmemişse boş; uzun ya da yazı değilse hata. */
function text(value: unknown, max: number, what: string): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || value.trim().length > max) return invalid(what);
  return value.trim();
}

const record = (value: unknown, what: string): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : invalid(what);

export interface DialogueContext {
  store: AssetStore;
  /** Videonun dili: karakterin bu dildeki varsayılan sesi alınır. */
  lang: string;
  /** Bağlı servisler: seçilen her ses bunlardan biri olmalı. */
  providers: readonly ProviderAdapter[];
}

/**
 * Stüdyo, CLI ve MCP'den gelen diyaloğu denetler ve bölümün kopyasını kurar. Her konuşanın sesi burada belirlenir
 * (istekteki ses, yoksa karakterin videonun dilindeki varsayılanı); bulunamazsa durulur, başka ses seçilmez.
 * `scenes` yerine `lines` verilirse tek sahne olur.
 */
export async function readDialogue(raw: unknown, ctx: DialogueContext): Promise<DialogueInput> {
  const body = record(raw, "dialogue");
  const list = body.speakers;
  if (!Array.isArray(list) || list.length < 1 || list.length > DIALOGUE_LIMITS.speakers) throw new LocalizedError(msg("err.dialogue.speakers"));
  const library = await listLibraryCharacters(ctx.store);
  const speakers: DialogueSpeaker[] = [];
  for (const [i, entry] of list.entries()) {
    const s = record(entry, "speaker");
    const id = text(s.id, 20, "speaker.id") || `sp${i + 1}`;
    if (!SPEAKER_ID.test(id)) invalid("speaker.id");
    const asked = text(s.character, 64, "speaker.character");
    let character;
    if (asked) {
      // Kimlik ya da en az 6 haneli başı (bankada tek eşleşiyorsa).
      const hits = library.filter((c) => c.id === asked || (asked.length >= 6 && c.id.startsWith(asked)));
      if (hits.length !== 1) throw new LocalizedError(msg("err.bank.notFound", { id: asked }));
      character = hits[0]!;
    }
    const name = text(s.name, DIALOGUE_LIMITS.nameMax, "speaker.name") || character?.name.slice(0, DIALOGUE_LIMITS.nameMax) || invalid("speaker.name");
    if (speakers.some((x) => x.id === id || x.name.toLowerCase() === name.toLowerCase())) throw new LocalizedError(msg("err.dialogue.duplicate", { name }));
    if (character && speakers.some((x) => x.characterId === character.id)) throw new LocalizedError(msg("err.dialogue.sameCharacter", { name: character.name }));
    const own = s.voice === undefined ? {} : record(s.voice, "speaker.voice");
    const explicit = own.providerId !== undefined || own.voiceId !== undefined;
    const fallback = voiceForLang(character?.voices, ctx.lang);
    const wanted = explicit ? own : fallback;
    if (!wanted?.providerId) throw new LocalizedError(msg("err.dialogue.noVoice", { speaker: name, lang: ctx.lang }));
    const { providerId, voiceId } = readVoiceChoice(wanted, ctx.providers);
    const voice: VoicePick = { providerId: providerId!, ...(voiceId ? { voiceId } : {}) };
    speakers.push({ id, name, ...(character ? { characterId: character.id } : {}), voice });
  }

  const findSpeaker = (who: string) => speakers.find((s) => s.id === who || s.name.toLowerCase() === who.toLowerCase());
  const sceneList = body.scenes ?? (body.lines === undefined ? undefined : [{ lines: body.lines }]);
  if (!Array.isArray(sceneList) || sceneList.length < 1 || sceneList.length > DIALOGUE_LIMITS.scenes) throw new LocalizedError(msg("err.dialogue.lines", { max: DIALOGUE_LIMITS.lines }));
  let count = 0;
  const scenes = sceneList.map((entry): DialogueSceneInput => {
    const scene = record(entry, "scene");
    if (!Array.isArray(scene.lines) || !scene.lines.length) throw new LocalizedError(msg("err.dialogue.lines", { max: DIALOGUE_LIMITS.lines }));
    count += scene.lines.length;
    if (count > DIALOGUE_LIMITS.lines) throw new LocalizedError(msg("err.dialogue.lines", { max: DIALOGUE_LIMITS.lines }));
    const location = text(scene.location, DIALOGUE_LIMITS.locationMax, "scene.location");
    const lines = scene.lines.map((item) => {
      const line = record(item, "line");
      const who = text(line.speaker, DIALOGUE_LIMITS.nameMax, "line.speaker");
      // Konuşan adıyla da verilebilir; tek konuşanlı diyalogda hiç yazılmayabilir.
      const speaker = !who && speakers.length === 1 ? speakers[0] : findSpeaker(who);
      if (!speaker) throw new LocalizedError(msg("err.dialogue.speaker", { name: who || "?" }));
      const said = text(line.text, DIALOGUE_LIMITS.textMax, "line.text") || invalid("line.text");
      const note = text(line.note, DIALOGUE_LIMITS.noteMax, "line.note");
      return { speaker: speaker.id, text: said, ...(note ? { note } : {}) };
    });
    return { ...(location ? { location } : {}), lines };
  });
  const tempo = body.tempo === undefined ? undefined : SeriesTempo.safeParse(body.tempo);
  if (tempo && !tempo.success) invalid("tempo");
  // "normal" saklanmaz: alanı olmayan bölümle aynıdır.
  const extra = tempo && tempo.data !== "normal" ? { tempo: tempo.data } : {};
  if (body.elements === undefined) return { speakers, scenes, ...extra };
  let n = 0;
  const elements = readElements(body.elements, findSpeaker, scenes.map((scene) => scene.lines.map(() => `l${++n}`)));
  return { speakers, scenes, elements, ...extra };
}

/**
 * Ekran öğelerini denetler ve yeniden numaralar. `findSpeaker` kimlik ya da adla konuşanı bulur; `lineIds` sahne sahne
 * replik kimlikleridir (sahne `s1`…). Yeni bölümde ve Senaryo durağındaki düzeltmede aynı kurallar geçerlidir.
 */
export function readElements(
  raw: unknown,
  findSpeaker: (who: string) => { id: string } | undefined,
  lineIds: readonly (readonly string[])[],
): DialogueElement[] {
  const badElement = (message: Msg): never => { throw new LocalizedError(message); };
  if (!Array.isArray(raw)) return badElement(msg("err.dialogue.elementsList"));
  if (raw.length > DIALOGUE_LIMITS.elements) return badElement(msg("err.dialogue.elementsCount", { max: DIALOGUE_LIMITS.elements }));
  return raw.map((entry, i) => {
    const row = i + 1;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return badElement(msg("err.dialogue.elementRow", { row }));
    const data = entry as Record<string, unknown>;
    const parsed = DialogueElement.omit({ speaker: true }).safeParse({ ...data, id: `e${row}` });
    if (!parsed.success) {
      const errors: Record<string, Msg> = {
        text: msg("err.dialogue.elementText", { row, max: DIALOGUE_LIMITS.elementTextMax }),
        kind: msg("err.dialogue.elementKind", { row }),
        items: msg("err.dialogue.elementItems", { row, max: DIALOGUE_LIMITS.elementItems, length: DIALOGUE_LIMITS.elementTextMax }),
        note: msg("err.dialogue.elementNote", { row, max: DIALOGUE_LIMITS.noteMax }),
        scene: msg("err.dialogue.elementScene", { row }),
        line: msg("err.dialogue.elementLine", { row }),
      };
      // Şemanın bütün alanları yukarıda; id koddan, speaker ayrıca denetlenir.
      return badElement(errors[String(parsed.error.issues[0]!.path[0])]!);
    }
    const element = parsed.data;
    const who = typeof data.speaker === "string" ? data.speaker.trim() : "";
    const speaker = who.length <= DIALOGUE_LIMITS.nameMax ? findSpeaker(who) : undefined;
    if (data.speaker !== undefined && !speaker) return badElement(msg("err.dialogue.elementSpeaker", { row, name: who.slice(0, DIALOGUE_LIMITS.nameMax) || "?" }));
    const sceneIndex = element.scene === undefined ? undefined : lineIds.findIndex((_, index) => `s${index + 1}` === element.scene);
    if (sceneIndex === -1) return badElement(msg("err.dialogue.elementScene", { row }));
    if (element.line !== undefined && !(sceneIndex === undefined ? lineIds.flat() : lineIds[sceneIndex]!).includes(element.line)) return badElement(msg("err.dialogue.elementLine", { row }));
    return { ...element, ...(speaker ? { speaker: speaker.id } : {}) };
  });
}

/** Konuşma hızı ve replik arası: süre tahmini ve sözcük bütçesi aynı hesabı kullanır. */
const WORDS_PER_SEC = 2.5;
const LINE_GAP_SEC = 0.22;

/** Bölümün hedef süresi (yaklaşık): saniyede 2,5 kelime ve replik araları. Gerçek süre sesten gelir. */
export function dialogueSeconds(dialogue: DialogueInput): number {
  const lines = dialogue.scenes.flatMap((s) => s.lines);
  const words = lines.reduce((n, l) => n + l.text.split(/\s+/).length, 0);
  return Math.min(1800, Math.max(5, Math.round(words / WORDS_PER_SEC + lines.length * LINE_GAP_SEC)));
}

/** Hedef süreye sığan yaklaşık sözcük sayısı (ortalama replik 10 sözcük sayılır). */
export const dialogueWordBudget = (targetSec: number): number => Math.round(targetSec / (1 / WORDS_PER_SEC + LINE_GAP_SEC / 10));

/** Senaryo kodla kurulur: sahneler ve replikler verildiği gibi, `narration` repliklerin birleşimi. */
export function dialogueScript(dialogue: DialogueInput): EpisodeScript {
  let n = 0;
  return {
    scenes: dialogue.scenes.map((scene, i) => {
      const lines: DialogueLine[] = scene.lines.map((line) => ({ id: `l${++n}`, ...line }));
      return { id: `s${i + 1}`, beatId: `b${i + 1}`, narration: narrationOf(lines), visualIntent: "", emotion: "neutral", location: scene.location ?? "", lines };
    }),
  };
}

/** Hikâye ajanı çalışmaz; sonraki aşamaların okuduğu kayıt sahnelerden kurulur. */
export function dialogueStory(topic: string, script: EpisodeScript): StoryOut {
  return {
    title: topic,
    logline: topic,
    premise: topic,
    hook: script.scenes[0]!.narration,
    beats: script.scenes.map((s) => ({ id: s.beatId, purpose: "dialogue", summary: s.narration, retentionHook: "", approxSec: 1 })),
  };
}

/**
 * Konuşan kimliği → ekrandaki varlık kimliği: karakterinden kurulan kadro üyesi (c1…). Karakteri olmayan (anlatıcı) ya
 * da kadroya girememiş konuşan `speaker:<kimlik>` olur; hiçbir katmanın ağzı onunla oynamaz.
 */
export function speakerAssets(state: Pick<EpisodeState, "input" | "cast">): Record<string, string> {
  return Object.fromEntries(
    (state.input.dialogue?.speakers ?? []).map((s) => {
      const member = s.characterId ? state.cast?.characters.find((c) => c.reuse === s.characterId) : undefined;
      return [s.id, member?.id ?? `speaker:${s.id}`];
    }),
  );
}

export const speakerOf = (state: Pick<EpisodeState, "input">, id: string): DialogueSpeaker | undefined =>
  state.input.dialogue?.speakers.find((s) => s.id === id);

/** Yönetmene: her repliğin sahne anlatımındaki kelime aralığı ve ekranda kimin söylediği (anlatıcıda yalnız adı). */
export function lineSpans(state: Pick<EpisodeState, "input" | "cast">, lines: readonly DialogueLine[]): { from: number; to: number; name: string; asset?: string }[] {
  const assets = speakerAssets(state);
  let at = 0;
  return lines.map((line) => {
    const from = at;
    at += line.text.split(/\s+/).filter(Boolean).length;
    const asset = assets[line.speaker]!;
    // Konuşanı olmayan replik seslendirmede durur: çekim planına gelmez.
    return { from, to: at - 1, name: speakerOf(state, line.speaker)!.name, ...(asset.startsWith("speaker:") ? {} : { asset }) };
  });
}

/** Ajanlara giden sahne: replikler konuşan adıyla, açıklamasız (açıklama yalnız yapımcı içindir). */
export function briefedLines(state: Pick<EpisodeState, "input">, lines: readonly DialogueLine[]): { speaker: string; text: string }[] {
  return lines.map((l) => ({ speaker: speakerOf(state, l.speaker)?.name ?? l.speaker, text: l.text }));
}
