// Yeni diyalog bölümünün saf yarısı: satırların okunması, eksikler, istek gövdesi ve önceki videodan dolgu.
import type { SeriesRecord } from "@ys/core/series";
import type { EpisodeInput } from "@ys/pipeline/light";
import { describe, expect, it } from "vitest";
import type { CastCharacter } from "../../src/app/series/types.ts";
import { videoBody, videoDefaults, videoProblem, videoValuesOf } from "../../src/app/studio/video-values.ts";
import { dialogueDraftOf, dialogueProblem, dialogueQuoteBody, dialogueRequest, dialogueView, EMPTY_DIALOGUE, EMPTY_ELEMENT, withSeries, type DialogueChoices, type DialogueDraft, elementDraftOf, elementRequest } from "../../src/lib/dialogue-draft.ts";
import { nameAndWords, PART_OF_LINE, resolveDialogue, unknownNames } from "../../src/lib/dialogue-text.ts";
import { translator } from "../../src/lib/i18n.ts";
import { serviceName, voiceName } from "../../src/lib/voice-label.ts";

const voice = (voiceId: string) => ({ providerId: "tts:x", voiceId });
const character = (id: string, name: string, over: Partial<CastCharacter> = {}): CastCharacter => ({ id, name, image: `/c/${id}.svg`, pack: "p", lineStyle: "flat", voices: { tr: voice(id) }, ...over });
const cast = [character("a", "Ada"), character("b", "Bora"), character("c", "Cem", { pack: "q" }), character("d", "Derya", { voices: {} })];

const series = (over: Partial<SeriesRecord> = {}): SeriesRecord => ({
  id: "s1", name: "Seri", version: 1, lang: "en", aspect: "16:9",
  cast: ["a", "b", "c", "d", "e"].map((id) => ({ characterId: id, name: `N${id}`, voices: id === "d" ? {} : { en: voice(id) }, active: true })),
  look: {}, format: { tempo: "normal" }, captions: true, music: true, sfx: true, createdAt: "", updatedAt: "",
  ...over,
} as SeriesRecord);

const choices: DialogueChoices = { cast, series: [series()] };
const draft = (over: Partial<DialogueDraft> = {}): DialogueDraft => ({ ...EMPTY_DIALOGUE, cast: [{ characterId: "a", name: "Ada" }, { characterId: "b", name: "Bora" }], text: "Ada: Merhaba.\nBora: Selam.", ...over });
const problem = (over: Partial<DialogueDraft> = {}, where: DialogueChoices = choices) => dialogueProblem(draft(over), where)?.key.replace("dialogue-new.", "");

describe("diyalog yazısı", () => {
  it("satırın başındaki ad ayrılır; cümle, sayı, adres ve uzun başlık ad sayılmaz", () => {
    expect(nameAndWords("Ada: Gel.")).toEqual({ name: "Ada", words: "Gel." });
    expect(nameAndWords("Ada： gel")).toEqual({ name: "Ada", words: "gel" });
    for (const line of ["Dedi ki. Bak: olmaz", "12: on iki", "https://x", "Bu dört kelimeden uzun olan: söz", "Sözde ad yok"]) expect(nameAndWords(line)).toEqual({ words: line });
  });

  it("adlar, sorulan adlar, sahibi seçilen satırlar ve yalnız ad yazan satır", () => {
    const speakers = [{ key: "0", name: "Ada" }, { key: "1", name: "Bora Bey" }];
    const text = "ada: bir\n\nbora  bey: iki\nAda:\nKim: üç\nDikkat: dört\nbeş\nbeş\nYok: altı\nBoş:";
    const lines = resolveDialogue(text, speakers, { kim: "1", dikkat: PART_OF_LINE, yok: "9" }, { "beş#2": "0", "beş#1": "yok" });
    expect(lines.map((l) => [l.text, l.speaker, l.unknown])).toEqual([
      ["bir", "0", undefined], ["iki", "1", undefined], ["üç", "1", undefined], ["Dikkat: dört", undefined, undefined],
      ["beş", undefined, undefined], ["beş", "0", undefined], ["altı", undefined, "Yok"], ["Boş:", undefined, "Boş"],
    ]);
    expect(unknownNames([...lines, ...lines])).toEqual(["Yok", "Boş"]);
    expect(resolveDialogue("tek satır", [speakers[0]!])[0]!.speaker).toBe("0");
  });
});

describe("yeni bölüm taslağı", () => {
  it("serisiz: karakterin sesi alınır, seçilen ses öne geçer; dil ve biçim varsayılanlıdır", () => {
    const view = dialogueView(draft({ voices: { "1": voice("z") }, cast: [{ characterId: "a", name: " Ada " }, { characterId: "", name: "Bora" }] }), choices);
    expect(view).toMatchObject({ lang: "tr", aspect: "9:16", missingSeries: false });
    expect(view.speakers).toEqual([
      { key: "0", name: "Ada", characterId: "a", own: voice("a"), voice: voice("a"), included: true },
      { key: "1", name: "Bora", own: undefined, voice: voice("z"), included: true },
    ]);
    expect(dialogueView(draft({ series: "yok" }), choices).missingSeries).toBe(true);
  });

  it("seri: kayıttaki kadro, dil ve biçim; dörtten büyük kadroda ilk dördü seçili gelir", () => {
    const picked = withSeries(draft({ lang: "tr", voices: { a: voice("z") }, elements: [{ ...EMPTY_ELEMENT, speaker: "0" }] }), "s1", series());
    expect(picked).toMatchObject({ series: "s1", out: ["e"], voices: {}, lang: "", aspect: "", elements: [{ speaker: "" }] });
    expect(picked.text).toContain("Ada");
    const view = dialogueView(picked, choices);
    expect(view).toMatchObject({ lang: "en", aspect: "16:9" });
    expect(view.speakers.map((s) => [s.name, s.included])).toEqual([["Na", true], ["Nb", true], ["Nc", true], ["Nd", true], ["Ne", false]]);
    expect(withSeries(picked, "").out).toEqual([]);
  });

  it("eksikler sırasıyla söylenir", () => {
    expect(problem()).toBeUndefined();
    expect(problem({ series: "yok" })).toBe("series.missing");
    expect(problem({ cast: [] })).toBe("need.speakers");
    expect(problem({ series: "s1", out: [] })).toBe("need.speakers");
    expect(problem({ cast: [{ characterId: "", name: "" }] })).toBe("need.character");
    expect(problem({ cast: [{ characterId: "a", name: "Ada" }, { characterId: "a", name: "Bora" }] })).toBe("need.duplicate");
    expect(problem({ cast: [{ characterId: "a", name: "Ada" }, { characterId: "b", name: "ada" }] })).toBe("need.duplicate");
    expect(problem({ cast: [{ characterId: "a", name: "Ada" }, { characterId: "c", name: "Bora" }] })).toBe("need.style");
    // Kütüphaneden silinmiş karakterin stili bilinmez, sesi de yoktur.
    expect(problem({ cast: [{ characterId: "gitti", name: "Ada" }], text: "a" })).toBe("need.voice");
    expect(problem({ text: "  " })).toBe("need.lines");
    expect(problem({ text: "Kim: ne" })).toBe("need.unknown");
    expect(dialogueProblem(draft({ text: "adsız\nadsız iki" }), choices)).toEqual({ key: "dialogue-new.need.who", vars: { n: 2 } });
    expect(dialogueProblem(draft({ series: "s1", out: ["b", "c", "d", "e"], text: "Na: a\nNb: b" }), choices)).toEqual({ key: "dialogue-new.need.excluded", vars: { name: "Nb" } });
    expect(problem({ text: Array(201).fill("Ada: a").join("\n") })).toBe("need.tooMany");
    expect(problem({ text: `Ada: ${"a".repeat(1001)}` })).toBe("need.tooLong");
    expect(dialogueProblem(draft({ cast: [{ characterId: "d", name: "Derya" }], text: "söz" }), choices)).toEqual({ key: "dialogue-new.need.voice", vars: { name: "Derya" } });
    expect(problem({ elements: [{ ...EMPTY_ELEMENT, text: " " }] })).toBe("need.element");
  });

  it("gövde: serisizde sesler gider; not ve öğeler replik numarasıyla", () => {
    const value = draft({
      notes: { "Ada: Merhaba.#1": " selamlaşma ", "Bora: Selam.#1": " " },
      elements: [
        { text: "Başlık", kind: "list", items: "bir\n\n iki ", speaker: "1", line: "Bora: Selam.#1", note: " n " },
        { text: "Sade", kind: "", items: "x", speaker: "9", line: "yok", note: "" },
        // Liste olmayan belirli biçimde maddeler gitmez.
        { text: "Kart", kind: "card", items: "y", speaker: "", line: "", note: "" },
      ],
    });
    expect(dialogueRequest(value, choices)).toEqual({
      topic: "Merhaba.", lang: "tr", aspect: "9:16",
      dialogue: {
        speakers: [{ name: "Ada", character: "a", voice: voice("a") }, { name: "Bora", character: "b", voice: voice("b") }],
        lines: [{ speaker: "Ada", text: "Merhaba.", note: "selamlaşma" }, { speaker: "Bora", text: "Selam." }],
        elements: [{ text: "Başlık", kind: "list", items: ["bir", "iki"], speaker: "Bora", line: "l2", note: "n" }, { text: "Sade", items: ["x"] }, { text: "Kart", kind: "card" }],
      },
    });
    expect(dialogueRequest(draft({ title: " Ad " }), choices).topic).toBe("Ad");
    expect(dialogueRequest(draft({ text: `Ada: ${"a".repeat(100)}` }), choices).topic).toBe(`${"a".repeat(79)}…`);
    expect(dialogueRequest(draft({ text: "" }), choices).topic).toBe("");
    // Anlatıcının karakteri ve sesi yoksa gövdede de yoktur.
    expect(dialogueRequest(draft({ cast: [{ characterId: "", name: "Ses" }], text: "a" }), choices).dialogue.speakers).toEqual([{ name: "Ses" }]);
  });

  it("gövde: seride seri kimliği gider, ses yalnız bu bölüm için seçilirse", () => {
    const value = draft({ series: "s1", out: ["c", "d", "e"], text: "Na: a\nNb: b", voices: { b: voice("z") } });
    expect(dialogueRequest(value, choices)).toMatchObject({ seriesId: "s1", lang: "en", aspect: "16:9", dialogue: { speakers: [{ name: "Na", character: "a" }, { name: "Nb", character: "b", voice: voice("z") }] } });
    expect(dialogueRequest(value, choices).dialogue.speakers[0]).not.toHaveProperty("voice");
  });

  it("ses tutarı sorusu yalnız sesi ve sözü olan konuşanları taşır", () => {
    expect(JSON.parse(dialogueQuoteBody(draft({ cast: [{ characterId: "a", name: "Ada" }, { characterId: "d", name: "Bora" }] }), choices)!))
      .toEqual({ type: "dialogue", lang: "tr", parts: [{ providerId: "tts:x", voiceId: "a", text: "Merhaba." }] });
    expect(JSON.parse(dialogueQuoteBody(draft({ voices: { "0": { providerId: "tts:y" } }, text: "Ada: a" }), choices)!).parts).toEqual([{ providerId: "tts:y", voiceId: "", text: "a" }]);
    expect(dialogueQuoteBody(draft({ text: "" }), choices)).toBeUndefined();
  });

  it("kayıtlı öğe düzeltme satırına ve geri isteğe kimliklerini korur", () => {
    const full = { id: "e1", text: "T", kind: "list" as const, items: ["a", "b"], speaker: "sp1", line: "l2", scene: "s1", note: "n" };
    expect(elementDraftOf(full)).toEqual({ text: "T", kind: "list", items: "a\nb", speaker: "sp1", line: "l2", note: "n" });
    expect(elementRequest(elementDraftOf(full))).toEqual({ text: "T", kind: "list", items: ["a", "b"], speaker: "sp1", line: "l2", note: "n" });
    // Repliği olmayan öğenin sahnesi korunur.
    expect(elementRequest(elementDraftOf({ id: "e2", text: "S", scene: "s2" }))).toEqual({ text: "S", scene: "s2" });
    expect(elementRequest(elementDraftOf({ id: "e3", text: "S" }))).toEqual({ text: "S" });
  });

  it("video panelinin gövdesi ve eksiği diyalog kaynağında taslaktan gelir", () => {
    const values = { ...videoDefaults(undefined, []), source: "dialogue" as const, limit: "3", dialogue: draft() };
    expect(videoBody(values, [], "p1", false, choices)).toMatchObject({ projectId: "p1", budgetUsd: 3, lang: "tr", topic: "Merhaba.", dialogue: { lines: [{ speaker: "Ada" }, { speaker: "Bora" }] } });
    expect(videoProblem(values, { characters: [], uploading: false, rights: false, dialogue: choices })).toBeUndefined();
    // Seçimler yoksa boş taslak gibi davranır.
    expect(videoProblem({ ...values, dialogue: { ...EMPTY_DIALOGUE } }, { characters: [], uploading: false, rights: false })).toEqual({ key: "dialogue-new.need.character" });
    expect(videoBody({ ...values, dialogue: EMPTY_DIALOGUE }, [], undefined)).toMatchObject({ topic: "" });
  });
});

describe("önceki diyalog videosundan dolgu", () => {
  const input = (over: Partial<EpisodeInput> = {}): EpisodeInput => ({
    topic: "Konu", lang: "de", targetSec: 10, tier: "standard", aiClipRatio: 0, width: 1080, height: 1920, fps: 30,
    dialogue: {
      speakers: [{ id: "sp1", name: "Ada", characterId: "a", voice: voice("1") }, { id: "sp2", name: "Ses", voice: voice("2") }],
      scenes: [{ lines: [{ speaker: "sp1", text: "Ja.", note: "evet" }, { speaker: "sp1", text: "Ja." }] }, { lines: [{ speaker: "sp9", text: "?" }] }],
      elements: [
        { id: "e1", text: "A", kind: "list", items: ["x", "y"], speaker: "sp2", line: "l2", note: "n" },
        { id: "e2", text: "B" },
      ],
    },
    ...over,
  });

  it("serisiz: kadro ve sesler; sözler yalnız 'Buna benzer üret'te", () => {
    expect(dialogueDraftOf(input(), false)).toMatchObject({ series: "", text: "", title: "", lang: "de", aspect: "9:16", cast: [{ characterId: "a", name: "Ada" }, { characterId: "", name: "Ses" }], voices: { "0": voice("1"), "1": voice("2") } });
    const again = dialogueDraftOf(input({ width: 1920, height: 1080 }), true);
    expect(again).toMatchObject({ title: "Konu", aspect: "16:9", text: "Ada: Ja.\nAda: Ja.\nsp9: ?", notes: { "Ada: Ja.#1": "evet" } });
    expect(again.elements).toEqual([
      { text: "A", kind: "list", items: "x\ny", speaker: "1", line: "Ada: Ja.#2", note: "n" },
      { text: "B", kind: "", items: "", speaker: "", line: "", note: "" },
    ]);
  });

  it("serinin bölümünde seri seçilir ve öğenin konuşanı karakter kimliğidir", () => {
    const bare = input({ width: 1000, height: 1000, seriesSetup: { id: "s1", version: 2 } });
    delete bare.dialogue!.elements;
    expect(dialogueDraftOf(bare, true)).toMatchObject({ series: "s1", aspect: "1:1", cast: EMPTY_DIALOGUE.cast, elements: [] });
    const values = videoValuesOf(input({ seriesSetup: { id: "s1", version: 2 } }), { again: true, characters: [], refOf: () => undefined });
    expect(values).toMatchObject({ source: "dialogue", dialogue: { series: "s1", elements: [{ speaker: "" }, { speaker: "" }] } });
  });
});

describe("ses adları", () => {
  const t = translator("tr");
  const services = [
    { id: "elevenlabs:eleven", service: "elevenlabs", model: "eleven", needsVoiceId: false, billing: "paid" as const },
    { id: "openai:x:tts", service: "openai", name: "Sunucum", model: "tts", needsVoiceId: false, billing: "paid" as const },
    { id: "other:m", service: "other", model: "m", needsVoiceId: true, billing: "paid" as const },
  ];
  it("bilinen servis adıyla, hazır ses adıyla; bağlı olmayan kimliğiyle", () => {
    expect(serviceName(services[0]!, t)).toBe("ElevenLabs");
    expect(serviceName(services[1]!, t)).toBe("Sunucum");
    expect(serviceName(services[2]!, t)).toBe("other");
    expect(voiceName({ providerId: "openai:x:tts", voiceId: "nova" }, services, t)).toBe("nova · Sunucum");
    expect(voiceName({ providerId: "gone:m" }, services, t)).toBe("gone:m");
    expect(voiceName({ providerId: "elevenlabs:eleven", voiceId: "JBFqnCBsd6RMkjVDRZzb" }, services, t)).toContain("· ElevenLabs");
  });
});
