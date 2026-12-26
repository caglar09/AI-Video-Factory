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
    const writer = fake({ lines: [{ speaker: "sp1", text: "Merhaba" }, { speaker: "bad", text: "Yabancı" }, { speaker: "sp1", text: "Yine ben" }], elements: [{ kind: "card", text: "Başlık" }] });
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
    const writer = fake({ lines: [{ id: "l1", speaker: "sp1", text: "Yeni", reason: "Açık" }, { id: "l2", speaker: "sp1", text: "Yıkım", removed: true }, { id: "l3", speaker: "sp1", text: " " }, { id: "unknown", speaker: "sp1", text: "Yok" }, { speaker: "sp1", text: "Ek" }] });
    const out = await assistDialogue({ ...base, mode: "revise", lines, selectedIds: ["l1", "l3"] }, { store, ledger, writer });
    expect(out.dialogue.lines.map((l) => l.text)).toEqual(["Yeni", "  İki  ", "Üç"]);
    expect(out.suggestions.map((s) => s.kind)).toEqual(["changed", "unchanged", "unchanged"]);
  });

  it("geçersiz girdiyi çağrıdan önce reddeder", async () => {
    const writer = fake({ lines: [] });
    const deps = { store: new MemStore(), ledger: new InMemoryLedger(), writer };
    for (const data of [{ ...base, lang: "TR" }, { ...base, speakers: [] }, { ...base, mode: "revise" }, { ...base, mode: "revise", lines: [{ id: "l1", speaker: "sp1", text: "X" }], selectedIds: ["no"] }]) await expect(assistDialogue(data, deps)).rejects.toThrow();
    expect(writer).not.toHaveBeenCalled();
  });
});
