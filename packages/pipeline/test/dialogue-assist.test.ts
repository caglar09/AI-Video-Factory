import { describe, expect, it, vi } from "vitest";
import { InMemoryLedger } from "@ys/media-gateway";
import type { DialogueWriterOut } from "@ys/agents";
import { assistDialogue } from "../src/dialogue-assist.ts";
import { MemStore } from "./pipeline-harness.ts";

const base = { mode: "compose" as const, request: "Bir hikâye", lang: "tr", noteLang: "tr", targetSec: 30, speakers: [{ id: "sp1", name: "Ada" }] };
const fake = (data: DialogueWriterOut) => vi.fn(async () => ({ name: "dialogue-writer", model: "fake", costUsd: 0.02, durationMs: 2, data }));

describe("diyalog yardımcısı", () => {
  it("tek konuşanla öneri ve süre verir, yabancı konuşanı atar ve gideri kaydeder", async () => {
    const store = new MemStore(), ledger = new InMemoryLedger();
    const writer = fake({ lang: "tr", lines: [{ speaker: "sp1", text: "Merhaba" }, { speaker: "bad", text: "Yabancı" }, { speaker: "sp1", text: "Yine ben" }], elements: [{ kind: "card", text: "Başlık" }] });
    const out = await assistDialogue(base, { store, ledger, writer });
    expect(out.dialogue.lines.map((l) => l.text)).toEqual(["Merhaba", "Yine ben"]);
    expect(out.dialogue.elements?.[0]?.id).toBe("e1");
    expect(out.seconds).toBe(5);
    expect(await ledger.list()).toHaveLength(1);
    expect(await ledger.spent("anything")).toBe(0);
  });

  it("seçilmeyen veya bilinmeyen replikleri değiştirmez, boş ve aynı öneriyi saymaz", async () => {
    const store = new MemStore(), ledger = new InMemoryLedger();
    const lines = [{ id: "l1", speaker: "sp1", text: "Bir" }, { id: "l2", speaker: "sp1", text: "  İki  " }, { id: "l3", speaker: "sp1", text: "Üç" }];
    const writer = fake({ lang: "tr", lines: [{ id: "l1", speaker: "sp1", text: "Yeni", reason: "Açık" }, { id: "l2", speaker: "sp1", text: "Yıkım", removed: true }, { id: "l3", speaker: "sp1", text: " " }, { id: "unknown", speaker: "sp1", text: "Yok" }, { speaker: "sp1", text: "Ek" }] });
    const out = await assistDialogue({ ...base, mode: "revise", lines, selectedIds: ["l1", "l3"] }, { store, ledger, writer });
    expect(out.dialogue.lines.map((l) => l.text)).toEqual(["Yeni", "  İki  ", "Üç"]);
    expect(out.suggestions.map((s) => s.kind)).toEqual(["changed", "unchanged", "unchanged"]);
  });

  it("geçersiz girdiyi çağrıdan önce reddeder", async () => {
    const writer = fake({ lang: "tr", lines: [] });
    const deps = { store: new MemStore(), ledger: new InMemoryLedger(), writer };
    for (const data of [{ ...base, lang: "TR" }, { ...base, speakers: [] }, { ...base, mode: "revise" }, { ...base, mode: "revise", lines: [{ id: "l1", speaker: "sp1", text: "X" }], selectedIds: ["no"] }]) await expect(assistDialogue(data, deps)).rejects.toThrow();
    expect(writer).not.toHaveBeenCalled();
  });
});

it("seriden ayarları alır, boş ve bilinmeyen önerileri atar", async () => {
  const store = new MemStore(), ledger = new InMemoryLedger();
  store.putJsonSync("series/abcdefgh.json", { id: "abcdefgh", version: 1, name: "Series", aliases: [], cast: [{ characterId: "abc", name: "Ada", role: "calm", voices: { en: { providerId: "fake" } }, active: true }], look: {}, lang: "en", aspect: "16:9", setting: "Garden", captions: true, music: false, sfx: false, format: { tempo: "brisk", layout: "auto" }, createdAt: "t", updatedAt: "t" });
  const writer = fake({ lang: "en", lines: [{ speaker: "sp1", text: " Hi ", note: " Meaning " }, { speaker: "sp1", text: " " }, { speaker: "sp1", text: "remove", removed: true }], elements: [{ kind: "list", text: "a", items: ["one"] }, { kind: "card", text: " " }, { kind: "list", text: "bad", items: [" "] }] });
  const out = await assistDialogue({ ...base, lang: undefined, seriesId: "abcdefgh" }, { store, ledger, writer });
  expect(out.dialogue).toMatchObject({ speakers: [{ id: "sp1", character: "abc", voice: { providerId: "fake" } }], scenes: [{ location: "Garden" }], tempo: "brisk", elements: [{ text: "a" }] });
  expect(out.dialogue.lines).toEqual([{ id: "l1", speaker: "sp1", text: "Hi", note: "Meaning" }]);
});

it("seçim olmadan ekleme ve silmeyi işaretler; dil uyuşmazlığını reddeder", async () => {
  const deps = { store: new MemStore(), ledger: new InMemoryLedger() };
  const lines = [{ id: "l1", speaker: "sp1", text: "Bir" }, { id: "l2", speaker: "sp1", text: "İki" }];
  const writer = fake({ lang: "tr", lines: [{ id: "l1", speaker: "sp1", text: "", removed: true, reason: "kısa" }, { id: "l2", speaker: "sp1", text: "Değişti", note: "not" }, { id: "unknown", speaker: "sp1", text: "yok" }, { speaker: "sp1", text: "Ek", note: "bilgi" }] });
  const out = await assistDialogue({ ...base, mode: "revise", lines, location: "Park", tempo: "relaxed" }, { ...deps, writer });
  expect(out.suggestions.map((s) => s.kind)).toEqual(["removed", "changed", "added"]);
  expect(out.dialogue.scenes[0]?.location).toBe("Park");
  expect(out.dialogue.lines[1]?.id).toBe("l3");
  await expect(assistDialogue(base, { ...deps, writer: fake({ lang: "en", lines: [{ speaker: "sp1", text: "Hello" }] }) })).rejects.toThrow();
  await expect(assistDialogue(base, { ...deps, writer: fake({ lang: "tr", lines: [] }) })).rejects.toThrow();
  await expect(assistDialogue({ ...base, mode: "revise", lines }, { ...deps, writer: fake({ lang: "tr", lines: lines.map((l) => ({ ...l, removed: true })) }) })).rejects.toThrow();
});

it("kimlik, ad ve konuşan uyuşmazlıklarını çağrıdan önce reddeder", async () => {
  const deps = { store: new MemStore(), ledger: new InMemoryLedger(), writer: fake({ lang: "tr", lines: [] }) };
  for (const req of [
    { ...base, lang: undefined }, { ...base, speakers: undefined },
    { ...base, speakers: [base.speakers[0], base.speakers[0]] },
    { ...base, speakers: [base.speakers[0], { id: "sp2", name: "ADA" }] },
    { ...base, mode: "revise", lines: [{ id: "l1", speaker: "sp2", text: "a" }] },
    { ...base, mode: "revise", lines: [{ id: "l1", speaker: "sp1", text: "a" }, { id: "l1", speaker: "sp1", text: "b" }] },
  ]) await expect(assistDialogue(req, deps)).rejects.toThrow();
});

it("varsayılan yazarı sahte modelle çalıştırır ve hatalı çağrının giderini kaydeder", async () => {
  const { AgentError } = await import("@ys/agents");
  const store = new MemStore(), ledger = new InMemoryLedger();
  const queryFn = (() => (async function* () { yield { type: "result", subtype: "success", is_error: false, structured_output: { lang: "tr", lines: [{ speaker: "sp1", text: "Merhaba" }] }, total_cost_usd: 0.01, duration_ms: 1 }; })()) as any;
  const out = await assistDialogue(base, { store, ledger, agentDeps: { queryFn } });
  expect(out.dialogue.lines).toHaveLength(1);
  const writer = vi.fn(async () => { throw new AgentError("failed", 0.03, "fake", "dialogue-writer"); });
  await expect(assistDialogue(base, { store, ledger, writer })).rejects.toThrow();
  expect(await ledger.list()).toHaveLength(2);
});

const seriesRecord = {
  id: "abcdefgh", version: 1, name: "Dizi", aliases: [],
  cast: ["Ada", "Can", "Ece", "Efe", "Su"].map((name, i) => ({ characterId: `char-${i}-abc`, name, role: `rol ${name}`, voices: { tr: { providerId: "seri" }, en: { providerId: "series-en" } }, active: true })),
  look: {}, lang: "tr", aspect: "16:9" as const, setting: "Bahçe", captions: true, music: false, sfx: false,
  format: { tempo: "brisk" as const, layout: "auto" as const }, createdAt: "t", updatedAt: "t",
};
const seriesDeps = () => {
  const store = new MemStore();
  store.putJsonSync("series/abcdefgh.json", seriesRecord);
  return { store, ledger: new InMemoryLedger() };
};
const one = (lines: DialogueWriterOut["lines"], extra: Partial<DialogueWriterOut> = {}) => fake({ lang: "tr", lines, ...extra });

describe("serili istek", () => {
  it("ekranın konuşanlarını ve kimliklerini korur, eksiği seriden tamamlar, istekteki ayar kazanır", async () => {
    const writer = fake({ lang: "en", lines: [{ speaker: "x2", text: "Hi" }] });
    const out = await assistDialogue({
      ...base, seriesId: "abcdefgh", lang: "en", location: "Park", tempo: "relaxed",
      speakers: [{ id: "x2", name: "can" }, { id: "x9", name: "Ece", role: "kendi rolü", character: "char-2-abc", voice: { providerId: "kendi" } }],
    }, { ...seriesDeps(), writer });
    expect(out.dialogue.speakers).toEqual([
      { id: "x2", name: "Can", role: "rol Can", character: "char-1-abc", voice: { providerId: "series-en" } },
      { id: "x9", name: "Ece", role: "kendi rolü", character: "char-2-abc", voice: { providerId: "kendi" } },
    ]);
    expect(out.dialogue).toMatchObject({ scenes: [{ location: "Park" }], tempo: "relaxed" });
    // Ses ve karakter kimliği modele gitmez.
    expect(writer.mock.calls[0]).toMatchObject([{ speakers: [{ id: "x2", name: "Can", role: "rol Can" }, { id: "x9", name: "Ece", role: "kendi rolü" }], lang: "en" }, {}]);
    expect(JSON.stringify((writer.mock.calls[0] as unknown[])[0])).not.toContain("providerId");
  });

  it("konuşan verilmezse etkin kadronun ilk dördünü, dili de seriden alır", async () => {
    const writer = one([{ speaker: "sp4", text: "Selam" }]);
    const out = await assistDialogue({ ...base, speakers: undefined, lang: undefined, seriesId: "abcdefgh" }, { ...seriesDeps(), writer });
    expect(out.dialogue.speakers.map((s) => s.name)).toEqual(["Ada", "Can", "Ece", "Efe"]);
    expect(out.dialogue).toMatchObject({ tempo: "brisk", scenes: [{ location: "Bahçe" }] });
  });

  it("kadroda olmayan konuşanı model çağrılmadan reddeder", async () => {
    const writer = one([]);
    for (const speaker of [{ id: "sp1", name: "Yabancı" }, { id: "sp1", name: "Ada", character: "başka" }]) {
      await expect(assistDialogue({ ...base, seriesId: "abcdefgh", speakers: [speaker] }, { ...seriesDeps(), writer })).rejects.toMatchObject({ text: { key: "err.series.notInCast" } });
    }
    expect(writer).not.toHaveBeenCalled();
  });
});

describe("düzeltme önerileri", () => {
  const deps = () => ({ store: new MemStore(), ledger: new InMemoryLedger() });
  const lines = [{ id: "l1", speaker: "sp1", text: "Bir", note: "eski not" }, { id: "l2", speaker: "sp1", text: "İki" }, { id: "l3", speaker: "sp1", text: "Üç" }];
  const revise = { ...base, mode: "revise" as const, lines };

  it("yeni repliği ajanın söylediği yere koyar; bilinmeyen yer sona düşer", async () => {
    const writer = one([
      { speaker: "sp1", text: "Son" },
      { speaker: "sp1", text: "Araya", after: "l1" },
      { speaker: "sp1", text: "Başa", after: "start" },
      { speaker: "sp1", text: "Kayıp", after: "l99" },
      { speaker: "sp1", text: "Araya\n iki", after: " l1 " },
    ]);
    const out = await assistDialogue(revise, { ...deps(), writer });
    expect(out.dialogue.lines.map((l) => l.text)).toEqual(["Başa", "Bir", "Araya", "Araya iki", "İki", "Üç", "Son", "Kayıp"]);
    expect(new Set(out.dialogue.lines.map((l) => l.id)).size).toBe(8);
    expect(out.suggestions.map((s) => s.kind)).toEqual(["added", "unchanged", "added", "added", "unchanged", "unchanged", "added", "added"]);
  });

  it("\"start\" adlı replik varsa yeni replik onun ardına gelir", async () => {
    const own = [{ id: "start", speaker: "sp1", text: "İlk" }, { id: "l2", speaker: "sp1", text: "Sonra" }];
    const out = await assistDialogue({ ...revise, lines: own }, { ...deps(), writer: one([{ speaker: "sp1", text: "Ek", after: "start" }]) });
    expect(out.dialogue.lines.map((l) => l.text)).toEqual(["İlk", "Ek", "Sonra"]);
  });

  it("yalnız not değişince ayrı öneri verir; söz ve not birlikte değişince eskisini de taşır", async () => {
    const writer = one([
      { id: "l1", speaker: "sp1", text: "Bir", note: "yeni not", reason: "not" },
      { id: "l2", speaker: "sp1", text: "İki", note: "açıklama" },
      { id: "l3", speaker: "sp1", text: "Üçüncü", note: " " },
    ]);
    const out = await assistDialogue(revise, { ...deps(), writer });
    expect(out.suggestions).toEqual([
      { kind: "note", line: { id: "l1", speaker: "sp1", text: "Bir", note: "yeni not" }, oldNote: "eski not", reason: "not" },
      { kind: "note", line: { id: "l2", speaker: "sp1", text: "İki", note: "açıklama" }, reason: "" },
      { kind: "changed", line: { id: "l3", speaker: "sp1", text: "Üçüncü" }, oldText: "Üç", reason: "" },
    ]);
    const both = await assistDialogue(revise, { ...deps(), writer: one([{ id: "l1", speaker: "sp1", text: "Başka", note: "başka not" }]) });
    expect(both.suggestions[0]).toEqual({ kind: "changed", line: { id: "l1", speaker: "sp1", text: "Başka", note: "başka not" }, oldText: "Bir", oldNote: "eski not", reason: "" });
    // Aynı not, boş metin ya da yalnız satır kırığı farkı öneri değildir.
    const same = await assistDialogue(revise, { ...deps(), writer: one([{ id: "l1", speaker: "sp1", text: "", note: "eski not" }, { id: "l2", speaker: "sp1", text: "İki\n" }]) });
    expect(same.suggestions.every((s) => s.kind === "unchanged")).toBe(true);
    expect(same.dialogue.lines).toEqual(lines);
  });

  it("tek repliği silmez, silme önerisindeki notu da uygulamaz", async () => {
    const out = await assistDialogue({ ...revise, lines: [lines[1]!] }, { ...deps(), writer: one([{ id: "l2", speaker: "sp1", text: "x", note: "n", removed: true }]) });
    expect(out.suggestions).toEqual([{ kind: "unchanged", line: lines[1] }]);
  });

  it("boş seçim hiçbir repliği değiştirmez ve replik eklemez; yalnız ekran metni önerilebilir", async () => {
    const writer = one([{ id: "l1", speaker: "sp1", text: "Yeni" }, { speaker: "sp1", text: "Ek" }], { elements: [{ kind: "card", text: "Kart" }] });
    const out = await assistDialogue({ ...revise, selectedIds: [] }, { ...deps(), writer });
    expect(out.dialogue.lines).toEqual(lines);
    expect(out.suggestions.every((s) => s.kind === "unchanged")).toBe(true);
    expect(out.elements).toEqual([{ id: "e1", kind: "card", text: "Kart" }]);
  });

  it("keepLines replik eklemez ve çıkarmaz; söz değişikliği durur", async () => {
    const writer = one([{ id: "l1", speaker: "sp1", text: "x", removed: true }, { id: "l2", speaker: "sp1", text: "Yeni" }, { speaker: "sp1", text: "Ek" }]);
    const out = await assistDialogue({ ...revise, keepLines: true }, { ...deps(), writer });
    expect(out.suggestions.map((s) => s.kind)).toEqual(["unchanged", "changed", "unchanged"]);
    expect((writer.mock.calls[0] as unknown[])[0]).toMatchObject({ keepLines: true });
  });

  it("duran ekran metinlerini korur, yalnız yenilerini önerir ve sınırı aşmaz", async () => {
    const kept = [{ id: "e7", text: "Duran  Metin", speaker: "sp1", line: "l1", note: "özel" }];
    const writer = one([], { elements: [{ kind: "strip", text: "duran metin" }, { kind: "card", text: "Yeni" }, { kind: "card", text: "yeni" }] });
    const out = await assistDialogue({ ...revise, elements: kept }, { ...deps(), writer });
    expect(out.elements).toEqual([{ id: "e2", kind: "card", text: "Yeni" }]);
    expect(out.dialogue.elements).toEqual([{ ...kept[0], id: "e1" }, { id: "e2", kind: "card", text: "Yeni" }]);
    expect((writer.mock.calls[0] as unknown[])[0]).toMatchObject({ existingElements: [{ text: "Duran  Metin" }] });
    expect(JSON.stringify((writer.mock.calls[0] as unknown[])[0])).not.toContain("özel");
    const full = Array.from({ length: 100 }, (_, i) => ({ text: `m${i}` }));
    const none = await assistDialogue({ ...revise, elements: full }, { ...deps(), writer });
    expect(none.elements).toEqual([]);
  });

  it("konuşanı adıyla yazan modeli eşler", async () => {
    const out = await assistDialogue(base, { ...deps(), writer: one([{ speaker: "ADA", text: "Merhaba" }, { speaker: "Kim", text: "?" }]) });
    expect(out.dialogue.lines).toEqual([{ id: "l1", speaker: "sp1", text: "Merhaba" }]);
  });

  it("hedef süreyi sözcük bütçesi olarak verir, ana dili karşılaştırır ve kullanılamaz çıktıyı ayrı söyler", async () => {
    const writer = fake({ lang: "en", lines: [{ speaker: "sp1", text: "Hello" }] });
    await expect(assistDialogue({ ...base, lang: "en-US", targetSec: 60 }, { ...deps(), writer })).resolves.toMatchObject({ mode: "compose" });
    expect((writer.mock.calls[0] as unknown[])[0]).toMatchObject({ targetSec: 60, wordBudget: 142 });
    for (const bad of [fake({ lang: "en", lines: [{ speaker: "sp1", text: "Hello" }] }), one([])]) {
      await expect(assistDialogue(base, { ...deps(), writer: bad })).rejects.toMatchObject({ text: { key: "err.dialogue.unusable" } });
    }
  });
});
