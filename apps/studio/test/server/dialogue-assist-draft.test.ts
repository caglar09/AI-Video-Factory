// Yeni bölüm formunda yapay zekâ önerisinin saf yarısı: istek, kabul, geri alma ve elle değişen satırın korunması.
import type { SeriesRecord } from "@ys/core/series";
import type { DialogueAssistResult, DialogueSuggestion } from "@ys/pipeline/light";
import { describe, expect, it } from "vitest";
import type { CastCharacter } from "../../src/app/series/types.ts";
import { acceptAll, acceptElement, acceptLine, assistBlocker, assistRequest, draftSeconds, proposalOf, undoElement, undoLine, type DraftProposal, type Step } from "../../src/lib/dialogue-assist-draft.ts";
import { dialogueView, EMPTY_DIALOGUE, EMPTY_ELEMENT, type DialogueChoices, type DialogueDraft } from "../../src/lib/dialogue-draft.ts";

const character = (id: string, name: string): CastCharacter => ({ id, name, image: `/c/${id}.svg`, pack: "p", lineStyle: "flat", voices: {} });
const series = {
  id: "s1", name: "Seri", version: 1, lang: "en", aspect: "16:9",
  cast: ["a", "b", "c", "d", "e"].map((id) => ({ characterId: id, name: `N${id}`, voices: {}, active: true })),
  look: {}, format: { tempo: "normal" }, captions: true, music: true, sfx: true, createdAt: "", updatedAt: "",
} as unknown as SeriesRecord;
const choices: DialogueChoices = { cast: [character("a", "Ada"), character("b", "Bora")], series: [series] };
const two = [{ characterId: "a", name: "Ada" }, { characterId: "", name: "Bora" }];
const draft = (over: Partial<DialogueDraft> = {}): DialogueDraft => ({ ...EMPTY_DIALOGUE, cast: two, text: "Ada: Bir.\nBora: İki.", ...over });
const solo = (over: Partial<DialogueDraft> = {}) => draft({ cast: [two[0]!], text: "", ...over });

/** Sahte sunucu cevabı: gönderilen kimlikler üstünden öneriler. */
function propose(from: DialogueDraft, lines: (sent: { id: string; speaker: string; text: string; note: string }[]) => DialogueSuggestion[], elements: DialogueAssistResult["elements"] = [], where = choices): DraftProposal {
  const asked = assistRequest(from, where, { mode: "revise", request: "x", noteLang: "tr", targetSec: 30 });
  const sent = asked.sent.map((s) => ({ id: s.id, speaker: asked.body.speakers!.find((one) => asked.keys.get(one.id) === s.speaker)!.id, text: s.text, note: s.note }));
  return proposalOf({ mode: "revise", suggestions: lines(sent), elements, seconds: 12, costUsd: 0, dialogue: { speakers: [], lines: [], scenes: [] } }, asked);
}
const line = (id: string, speaker: string, text: string, note?: string) => ({ id, speaker, text, ...(note ? { note } : {}) });
const changed = (id: string, speaker: string, oldText: string, text: string, note?: string): DialogueSuggestion => ({ kind: "changed", line: line(id, speaker, text, note), oldText, reason: "r" });
const noted = (id: string, speaker: string, text: string, note: string): DialogueSuggestion => ({ kind: "note", line: line(id, speaker, text, note), reason: "r" });
const removed = (id: string, speaker: string, text: string): DialogueSuggestion => ({ kind: "removed", line: line(id, speaker, text), reason: "r" });
const added = (id: string, speaker: string, text: string, note?: string): DialogueSuggestion => ({ kind: "added", line: line(id, speaker, text, note), reason: "r" });
const same = (id: string, speaker: string, text: string): DialogueSuggestion => ({ kind: "unchanged", line: line(id, speaker, text) });

const must = (step: Step | undefined): Step => {
  expect(step).toBeDefined();
  return step!;
};
const said = (value: DialogueDraft) => dialogueView(value, choices).lines.map((l) => `${l.speaker}:${l.text}`);

describe("engel", () => {
  it("sunucunun reddedeceği taslakta nedeni söyler", () => {
    const why = (value: DialogueDraft) => assistBlocker(value, choices)?.key;
    expect(why(draft())).toBeUndefined();
    expect(why(solo())).toBeUndefined();
    expect(why(draft({ series: "yok" }))).toBe("dialogue-new.series.missing");
    expect(why(draft({ series: "s1", out: ["a", "b", "c", "d", "e"] }))).toBe("dialogue-assist.need.speakers");
    expect(why(draft({ series: "s1" }))).toBe("dialogue-assist.need.speakers");
    expect(why(draft({ cast: [{ characterId: "", name: "" }] }))).toBe("dialogue-assist.need.speakers");
    expect(why(draft({ cast: [two[0]!, { characterId: "", name: "ada" }] }))).toBe("dialogue-new.need.duplicate");
    expect(why(draft({ text: "Kim: x" }))).toBe("dialogue-new.need.unknown");
    expect(why(draft({ text: "adsız" }))).toBe("dialogue-new.need.who");
    expect(why(draft({ series: "s1", out: ["a", "c", "d", "e"], text: "Na: x\nNb: y" }))).toBe("dialogue-new.need.excluded");
    expect(why(solo({ text: Array(201).fill("x").join("\n") }))).toBe("dialogue-new.need.tooMany");
    expect(why(solo({ text: "x".repeat(1001) }))).toBe("dialogue-new.need.tooLong");
  });
});

describe("istek", () => {
  it("serisiz taslakta konuşan kimlikleri, notlar, seçim ve dolu ekran metinleri gider", () => {
    const from = draft({
      notes: { "Ada: Bir.#1": " anlam " },
      elements: [{ ...EMPTY_ELEMENT, text: "Liste", kind: "list", items: "a\n\n b " }, { ...EMPTY_ELEMENT, text: "Kart" }, { ...EMPTY_ELEMENT, text: " " }],
    });
    const { body, keys, names } = assistRequest(from, choices, { mode: "revise", request: " kısalt ", noteLang: "en", targetSec: 20, only: ["Bora: İki.#1"] });
    expect(body).toEqual({
      mode: "revise", request: "kısalt", lang: "tr", noteLang: "en", targetSec: 20,
      speakers: [{ id: "sp1", name: "Ada", character: "a" }, { id: "sp2", name: "Bora" }],
      lines: [{ id: "l1", speaker: "sp1", text: "Bir.", note: "anlam" }, { id: "l2", speaker: "sp2", text: "İki." }],
      selectedIds: ["l2"],
      elements: [{ text: "Liste", kind: "list", items: ["a", "b"] }, { text: "Kart" }],
    });
    expect([...keys]).toEqual([["sp1", "0"], ["sp2", "1"]]);
    expect(names).toEqual({ "0": "Ada", "1": "Bora" });
    // Hepsi seçiliyse seçim gönderilmez.
    expect(assistRequest(from, choices, { mode: "revise", request: "x", noteLang: "en", targetSec: 20, only: ["Ada: Bir.#1", "Bora: İki.#1"] }).body).not.toHaveProperty("selectedIds");
  });

  it("serili taslakta seri kimliği ve karakterler gider; yazarken replik yollanmaz", () => {
    const { body } = assistRequest(draft({ series: "s1", out: ["b", "c", "d", "e"], text: "" }), choices, { mode: "compose", request: "x", noteLang: "tr", targetSec: 30 });
    expect(body).toEqual({ mode: "compose", request: "x", seriesId: "s1", speakers: [{ id: "sp1", name: "Na", character: "a" }], lang: "en", noteLang: "tr", targetSec: 30 });
  });
});

describe("yeni replikler", () => {
  it("boş taslağa sırasız kabul edilse de sırayla girer; tek konuşana ad yazılmaz", () => {
    const from = solo();
    let now: Step = { draft: from, proposal: propose(from, () => [added("l1", "sp1", "Bir."), added("l2", "sp1", "Saat: beş.", "not"), added("l3", "sp1", "Üç.")]) };
    for (const index of [2, 0, 1]) now = must(acceptLine(now.draft, choices, now.proposal, index));
    // "Saat: …" ad gibi okunacağı için konuşanın adıyla yazılır.
    expect(now.draft.text).toBe("Bir.\nAda: Saat: beş.\nÜç.");
    expect(said(now.draft)).toEqual(["0:Bir.", "0:Saat: beş.", "0:Üç."]);
    expect(now.draft.notes).toEqual({ "Ada: Saat: beş.#1": "not" });
    // Geri alma: ortadaki gider, ötekiler kalır.
    const back = must(undoLine(now.draft, choices, now.proposal, 1));
    expect(back.draft.text).toBe("Bir.\nÜç.");
    expect(back.draft.notes).toEqual({});
    expect(back.proposal.lines[1]!.applied).toBe(false);
  });

  it("iki konuşanda ad yazılır; adı ayrılamayan konuşan için konuşan seçimi tutulur; sondaki boş satırlardan önce girer", () => {
    const from = draft({ cast: [{ characterId: "", name: "Dr. Ada" }, two[1]!], text: "Bora: İki.\n\n" });
    const proposal = propose(from, () => [same("l1", "sp2", "İki."), added("l2", "sp1", "Üç."), added("l3", "sp2", "Dört.")]);
    const first = must(acceptLine(from, choices, proposal, 2));
    expect(first.draft.text).toBe("Bora: İki.\nBora: Dört.\n\n");
    const second = must(acceptLine(first.draft, choices, first.proposal, 1));
    expect(second.draft.text).toBe("Bora: İki.\nÜç.\nBora: Dört.\n\n");
    expect(second.draft.who).toEqual({ "Üç.#1": "0" });
    expect(said(second.draft)).toEqual(["1:İki.", "0:Üç.", "1:Dört."]);
  });

  it("öndeki öneri yoksa sonrakinin önüne girer; replik sınırında eklenmez", () => {
    const from = draft({ text: "Ada: Bir." });
    const proposal = propose(from, () => [added("l2", "sp2", "Sıfır."), same("l1", "sp1", "Bir.")]);
    expect(must(acceptLine(from, choices, proposal, 0)).draft.text).toBe("Bora: Sıfır.\nAda: Bir.");
    const blank = solo({ text: " \n" });
    expect(must(acceptLine(blank, choices, propose(blank, () => [added("l1", "sp1", "X")]), 0)).draft.text).toBe("X\n \n");
    const full = solo({ text: Array(200).fill("x").join("\n") });
    expect(acceptLine(full, choices, propose(full, () => [added("l201", "sp1", "Y")]), 0)).toBeUndefined();
  });

  it("konuşanın adı değişir ya da bölümden çıkarsa öneri eski sayılır", () => {
    const from = draft();
    const proposal = propose(from, (s) => [same("l1", "sp1", "Bir."), changed("l2", "sp2", s[1]!.text, "Yeni."), added("l3", "sp2", "Üç.")]);
    const renamed = draft({ cast: [two[0]!, { characterId: "", name: "Cem" }], text: "Ada: Bir.\nCem: İki." });
    expect(acceptLine(renamed, choices, proposal, 1)).toBeUndefined();
    expect(acceptLine(renamed, choices, proposal, 2)).toBeUndefined();
  });
});

describe("değişen ve silinen replikler", () => {
  it("adın yazımını korur, notu taşır, geri alınca eski satıra döner", () => {
    const from = draft({ text: "ada :  Bir.\nBora: İki.", notes: { "ada :  Bir.#1": "eski" } });
    const proposal = propose(from, (s) => [changed("l1", "sp1", s[0]!.text, "Yeni.", "yeni not"), changed("l2", "sp2", "İki.", "İki buçuk.")]);
    const one = must(acceptLine(from, choices, proposal, 0));
    expect(one.draft.text).toBe("ada: Yeni.\nBora: İki.");
    expect(one.draft.notes).toEqual({ "ada: Yeni.#1": "yeni not" });
    // Notu değiştirmeyen öneri, sonradan yazılan notu korur.
    const noteKept = must(acceptLine({ ...one.draft, notes: { ...one.draft.notes, "Bora: İki.#1": "benim" } }, choices, one.proposal, 1));
    expect(noteKept.draft.notes["Bora: İki buçuk.#1"]).toBe("benim");
    const back = must(undoLine(noteKept.draft, choices, noteKept.proposal, 0));
    expect(back.draft.text).toBe("ada :  Bir.\nBora: İki buçuk.");
    expect(back.draft.notes["ada :  Bir.#1"]).toBe("eski");
    const back2 = must(undoLine(back.draft, choices, back.proposal, 1));
    expect(back2.draft.text).toBe("ada :  Bir.\nBora: İki.");
    expect(back2.draft.notes["Bora: İki.#1"]).toBe("benim");
  });

  it("adsız satırın konuşan seçimi durur; yalnız not önerisi satıra dokunmaz", () => {
    const from = draft({ text: "adsız söz\nBora: İki.", who: { "adsız söz#1": "0" } });
    const proposal = propose(from, (s) => [changed("l1", "sp1", s[0]!.text, "yeni söz"), noted("l2", "sp2", "İki.", "açıklama")]);
    const one = must(acceptLine(from, choices, proposal, 0));
    expect([one.draft.text, one.draft.who]).toEqual(["yeni söz\nBora: İki.", { "yeni söz#1": "0" }]);
    const two_ = must(acceptLine(one.draft, choices, one.proposal, 1));
    expect([two_.draft.text, two_.draft.notes]).toEqual(["yeni söz\nBora: İki.", { "Bora: İki.#1": "açıklama" }]);
    const back = must(undoLine(two_.draft, choices, two_.proposal, 0));
    expect([back.draft.text, back.draft.who]).toEqual(["adsız söz\nBora: İki.", { "adsız söz#1": "0" }]);
    expect(must(undoLine(back.draft, choices, back.proposal, 1)).draft.notes).toEqual({});
  });

  it("aynı yazılı satırlardan doğru olanı seçer", () => {
    const from = draft({ text: "Ada: Evet.\nBora: Hayır.\nAda: Evet." });
    const proposal = propose(from, () => [changed("l1", "sp1", "Evet.", "Bir."), same("l2", "sp2", "Hayır."), changed("l3", "sp1", "Evet.", "Üç.")]);
    const last = must(acceptLine(from, choices, proposal, 2));
    expect(last.draft.text).toBe("Ada: Evet.\nBora: Hayır.\nAda: Üç.");
    expect(must(acceptLine(last.draft, choices, last.proposal, 0)).draft.text).toBe("Ada: Bir.\nBora: Hayır.\nAda: Üç.");
  });

  it("silineni yerine geri koyar; bağlı ekran metni de geri bağlanır", () => {
    const from = draft({
      text: "Ada: Bir.\nBora: İki.\nAda: Üç.", notes: { "Bora: İki.#1": "n" },
      elements: [{ ...EMPTY_ELEMENT, text: "a", line: "Bora: İki.#1" }, { ...EMPTY_ELEMENT, text: "b", line: "Ada: Üç.#1" }, { ...EMPTY_ELEMENT, text: "c" }],
    });
    const proposal = propose(from, () => [same("l1", "sp1", "Bir."), removed("l2", "sp2", "İki."), same("l3", "sp1", "Üç.")]);
    const gone = must(acceptLine(from, choices, proposal, 1));
    expect(gone.draft.text).toBe("Ada: Bir.\nAda: Üç.");
    expect(gone.draft.elements.map((e) => e.line)).toEqual(["", "Ada: Üç.#1", ""]);
    const back = must(undoLine(gone.draft, choices, gone.proposal, 1));
    expect(back.draft.text).toBe(from.text);
    expect(back.draft.notes).toEqual(from.notes);
    expect(back.draft.elements).toEqual(from.elements);
  });

  it("elle değiştirilen satırın üstüne yazmaz: söz, konuşan ve not", () => {
    const from = draft({ text: "Bir.\nBora: İki.", who: { "Bir.#1": "0" }, notes: { "Bora: İki.#1": "n" } });
    const proposal = propose(from, (s) => [changed("l1", "sp1", s[0]!.text, "Yeni."), removed("l2", "sp2", "İki.")]);
    expect(acceptLine({ ...from, text: "Bir!\nBora: İki." }, choices, proposal, 0)).toBeUndefined();
    expect(acceptLine({ ...from, who: { "Bir.#1": "1" } }, choices, proposal, 0)).toBeUndefined();
    expect(acceptLine({ ...from, who: {} }, choices, proposal, 0)).toBeUndefined();
    expect(acceptLine({ ...from, notes: { "Bora: İki.#1": "başka" } }, choices, proposal, 1)).toBeUndefined();
    // Kabulden sonra elle değişen satır geri alınmaz.
    const done = must(acceptLine(from, choices, proposal, 0));
    expect(undoLine({ ...done.draft, text: "Benim.\nBora: İki." }, choices, done.proposal, 0)).toBeUndefined();
  });
});

describe("ekran metni, hepsi ve süre", () => {
  const elements = [{ id: "e1", text: "Kart", kind: "card" as const }, { id: "e2", text: "Liste", kind: "list" as const, items: ["a", "b"] }, { id: "e3", text: "Serbest" }];

  it("tek tek eklenir ve geri alınır; dolu listeye ya da düzeltilmiş öğeye dokunmaz", () => {
    const from = draft();
    const proposal = propose(from, () => [], elements);
    const one = must(acceptElement(from, proposal, 1));
    expect(one.draft.elements).toEqual([{ ...EMPTY_ELEMENT, text: "Liste", kind: "list", items: "a\nb" }]);
    expect(must(undoElement(one.draft, one.proposal, 1)).draft.elements).toEqual([]);
    expect(undoElement({ ...one.draft, elements: [{ ...one.draft.elements[0]!, text: "benim" }] }, one.proposal, 1)).toBeUndefined();
    expect(must(acceptElement(from, proposal, 2)).draft.elements[0]!.kind).toBe("");
    expect(acceptElement({ ...from, elements: Array(100).fill(EMPTY_ELEMENT) }, proposal, 0)).toBeUndefined();
  });

  it("hepsini kabul eder; elle değişen satırı ve değişmeyeni atlar", () => {
    const from = draft();
    const proposal = propose(from, () => [changed("l1", "sp1", "Bir.", "Yeni."), same("l2", "sp2", "İki."), added("l3", "sp2", "Üç.")], elements.slice(0, 1));
    const all = acceptAll({ ...from, text: "Ada: Benim.\nBora: İki." }, choices, proposal);
    expect(all.draft.text).toBe("Ada: Benim.\nBora: İki.\nBora: Üç.");
    expect(all.draft.elements).toHaveLength(1);
    expect(all.proposal.lines.map((l) => l.applied)).toEqual([false, false, true]);
    // İkinci kez: uygulananlar yinelenmez.
    expect(acceptAll(all.draft, choices, all.proposal).draft).toEqual(all.draft);
    const full = { ...from, elements: Array(100).fill(EMPTY_ELEMENT) };
    expect(acceptAll(full, choices, propose(from, () => [], elements)).draft.elements).toHaveLength(100);
  });

  it("süre taslaktaki repliklerden; boşsa sıfır", () => {
    expect(draftSeconds(solo(), choices)).toBe(0);
    expect(draftSeconds(draft(), choices)).toBe(5);
  });
});
