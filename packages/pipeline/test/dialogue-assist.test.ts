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
  const out = await assistDialogue({ ...base, seriesId: "abcdefgh" }, { store, ledger, writer });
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
