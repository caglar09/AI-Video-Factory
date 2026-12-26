import { VectorShot, type DialogueElement, type DialogueLayout } from "@ys/core";
import { describe, expect, it } from "vitest";
import { layoutDialoguePlan, sceneElements, layoutShots, type LayoutLine } from "../src/dialogue-layout.ts";
import type { EpisodeState } from "../src/state.ts";

const people = ["c1", "c2", "c3", "c4"];
const lines: LayoutLine[] = people.map((asset, i) => ({ id: `l${i + 1}`, from: i * 2, to: i * 2 + 1, asset }));
const shot = (startWord: number, ids: string[], dialogueLayout?: DialogueLayout) => ({
  startWord,
  characterIds: ids,
  vector: VectorShot.parse({ layers: ids.map((asset, i) => ({ asset, x: 600 + i * 200 })), ...(dialogueLayout ? { dialogueLayout } : {}) }),
});
const ids = (s: ReturnType<typeof shot>) => s.vector.layers.map((l) => l.asset);

describe("diyalog çekim yerleşimleri", () => {
  it.each([true, false])("tek konuşanda planlar değişir ve tekrar uygulamak aynı sonucu verir (dikey=%s)", (vertical) => {
    const source = [shot(0, ["c1"]), shot(2, ["c1"]), shot(4, ["c1"])];
    const one = [{ id: "l1", from: 0, to: 5, asset: "c1" }];
    const result = layoutShots(source, people, one, [], vertical);
    expect(result.map((s) => s.vector.dialogueLayout)).toEqual(["close", "wide", "close"]);
    expect(layoutShots(result, people, one, [], vertical)).toEqual(result);
    expect(source.every((s) => s.vector.dialogueLayout === undefined)).toBe(true);
  });

  it.each([true, false])("iki ve üç konuşanı kurallara göre gösterir (dikey=%s)", (vertical) => {
    const two = layoutShots([shot(0, ["c1", "c2"], "close")], people, lines.slice(0, 2), [], vertical);
    expect(two[0]!.vector.dialogueLayout).toBe("split");
    expect(ids(two[0]!)).toEqual(["c1", "c2"]);
    const three = layoutShots([shot(0, people.slice(0, 3), "split")], people, lines.slice(0, 3), [], vertical);
    expect(three[0]!.vector.dialogueLayout).toBe("wide");
    expect(ids(three[0]!)).toEqual(people.slice(0, 3));
  });

  it("dört konuşanı replik başlangıcında böler; hiçbir konuşan düşmez ve her karede en çok üç kişi olur", () => {
    const source = [shot(0, people, "wide")];
    const out = layoutShots(source, people, lines, [], true);
    expect(out.map((s) => s.startWord)).toEqual([0, 6]);
    expect(out[0]!.characterIds).toEqual(["c1", "c2", "c3"]);
    expect(out[1]!.characterIds).toContain("c4");
    expect(out.every((s) => s.characterIds.length <= 3)).toBe(true);
    expect(layoutShots(out, people, lines, [], true)).toEqual(out);
  });

  it("eksik konuşanı ekler, ardından gelecek konuşana öncelik verir ve katman başvurularını yeniden eşler", () => {
    const vector = VectorShot.parse({
      layers: [{ asset: "c3", x: 10 }, { asset: "p-chair", x: 100 }, { asset: "c2", x: 200, on: 1 }, { asset: "p-held", x: 200, heldBy: 2 }, { asset: "c4", x: 300, anims: [{ type: "point", target: 2 }] }], key: 3, callout: 0,
      dialogueLayout: "split",
    });
    const l = [{ id: "l1", from: 0, to: 1, asset: "c1" }, { id: "l2", from: 2, to: 3, asset: "c2" }];
    const out = layoutShots([{ startWord: 0, characterIds: [], vector }, shot(2, ["c2"])], people, l, [], true);
    const first = out[0]!;
    expect(first.characterIds).toEqual(["c2", "c1"]);
    expect(first.vector.layers[1]!.on).toBe(0);
    expect(first.vector.layers[2]!.heldBy).toBe(1);
    expect(first.vector.key).toBe(2);
    expect(first.vector.callout).toBeUndefined();
    expect(layoutShots(out, people, l, [], true)).toEqual(out);
  });

  it("hitap edilen kişiyi sıradaki konuşandan önce tutar", () => {
    const vector = VectorShot.parse({ layers: [
      { asset: "c1", x: 1, anims: [{ type: "point", target: 3 }] },
      { asset: "c2", x: 2 }, { asset: "c3", x: 3 }, { asset: "c4", x: 4 },
    ], dialogueLayout: "split" });
    const out = layoutShots([{ startWord: 0, vector, characterIds: people }, shot(2, ["c2"])], people,
      [{ id: "l1", from: 0, to: 1, asset: "c1" }, { id: "l2", from: 2, to: 3, asset: "c2" }], [], true);
    expect(out[0]!.characterIds).toEqual(["c1", "c4"]);
    expect(out[0]!.vector.layers[0]!.anims[0]!.target).toBe(1);
    expect(layoutShots(out, people, [{ id: "l1", from: 0, to: 1, asset: "c1" }, { id: "l2", from: 2, to: 3, asset: "c2" }], [], true)).toEqual(out);
  });

  it("bölüm planını sahneler arasında değiştirir, yinelenen işlem sabittir ve diyalogsuz plana dokunmaz", () => {
    const state = {
      input: { width: 1080, height: 1920, dialogue: { speakers: [{ id: "sp1", name: "A", characterId: "bank1", voice: { providerId: "local:say" } }], scenes: [] } },
      cast: { characters: [{ id: "c1", reuse: "bank1" }] },
      script: { scenes: [{ id: "s1", lines: [{ id: "l1", speaker: "sp1", text: "bir" }] }, { id: "s2", lines: [{ id: "l2", speaker: "sp1", text: "iki" }] }] },
      shotPlan: { scenes: [{ sceneId: "s1", shots: [shot(0, ["c1"])] }, { sceneId: "s2", shots: [shot(0, ["c1"])] }] },
    } as unknown as EpisodeState;
    layoutDialoguePlan(state);
    expect(state.shotPlan!.scenes.map((s) => (s.shots[0] as unknown as ReturnType<typeof shot>).vector.dialogueLayout)).toEqual(["close", "wide"]);
    const saved = structuredClone(state);
    layoutDialoguePlan(state);
    expect(state).toEqual(saved);
    delete state.input.dialogue;
    const old = structuredClone(state);
    layoutDialoguePlan(state);
    expect(state).toEqual(old);
  });

  it("eksik plan durumlarını atlar; vektörü olmayan diyalog çekiminde konuşanı ekler", () => {
    const input = { width: 1080, height: 1920, dialogue: { speakers: [{ id: "sp1", name: "A", characterId: "bank1", voice: { providerId: "local:say" } }], scenes: [] } };
    const cast = { characters: [{ id: "c1", reuse: "bank1" }] };
    const script = { scenes: [{ id: "s1", lines: [{ id: "l1", speaker: "sp1", text: "bir" }] }] };
    const shotPlan = { scenes: [{ sceneId: "s1", shots: [{ startWord: 0, characterIds: [] }] }, { sceneId: "missing", shots: [] }] };
    for (const partial of [{ input }, { input, shotPlan }, { input, shotPlan, script }, { input, script, cast }]) {
      expect(() => layoutDialoguePlan(partial as unknown as EpisodeState)).not.toThrow();
    }
    const state = { input, cast, script, shotPlan } as unknown as EpisodeState;
    layoutDialoguePlan(state);
    expect((state.shotPlan!.scenes[0]!.shots[0] as unknown as ReturnType<typeof shot>).vector.layers.map((l) => l.asset)).toEqual(["c1"]);
  });

  it("anlatıcı görünmez; öğe düzenleri yalnız doğru çekimde ve geçerli kişi sayısıyla seçilir", () => {
    const narration = [{ id: "l1", from: 0, to: 1 }, { id: "l2", from: 2, to: 3, asset: "c1" }];
    const moments = sceneElements([{ id: "e1", text: "x", scene: "s1", line: "l2" }, { id: "e2", text: "y", scene: "s2" }, { id: "e3", text: "z", line: "unknown" }] as DialogueElement[], "s1", narration);
    expect(moments).toEqual([{ id: "e1", text: "x", from: 2, to: 3 }]);
    expect(sceneElements([{ id: "e1", text: "x", kind: "list", items: ["a"], note: "gizli" }], "s1", narration)).toEqual([{ id: "e1", text: "x", kind: "list", items: ["a"], from: 0, to: 3 }]);
    expect(sceneElements([{ id: "e1", text: "x" }], "s1", [])).toEqual([{ id: "e1", text: "x", from: 0, to: 0 }]);
    const out = layoutShots([shot(0, ["c2"], "card_speaker"), shot(2, ["c1", "c2"], "card_speaker")], people, narration, moments, true);
    expect(out.map((s) => s.vector.dialogueLayout)).toEqual(["wide", "card_speaker"]);
    expect(out[1]!.characterIds).toEqual(["c1"]);
    const full = layoutShots([shot(0, people, "full_element")], people, lines, [{ from: 0, to: 7 }], true);
    expect(full).toHaveLength(1);
    expect(full[0]!.characterIds).toEqual([]);
    expect(layoutShots(full, people, lines, [{ from: 0, to: 7 }], true)).toEqual(full);
    expect(layoutShots([shot(0, ["c1"], "full_element")], people, lines.slice(0, 1), [], false)[0]!.vector.dialogueLayout).toBe("close");
    expect(layoutShots([shot(0, ["c1"], "split")], people, lines.slice(0, 1), [], false)[0]!.vector.dialogueLayout).toBe("close");
    expect(layoutShots([shot(0, ["c1", "c2"], "card_speaker")], people, lines.slice(0, 2), [{ from: 0, to: 3 }], false)[0]!.vector.dialogueLayout).toBe("split");
    const repeat = layoutShots([shot(0, ["c1"], "card_speaker"), shot(2, ["c1"], "card_speaker")], people, [{ id: "l1", from: 0, to: 3, asset: "c1" }], [{ from: 0, to: 3 }], true);
    expect(repeat.map((s) => s.vector.dialogueLayout)).toEqual(["card_speaker", "full_element"]);
    expect(layoutShots(repeat, people, [{ id: "l1", from: 0, to: 3, asset: "c1" }], [{ from: 0, to: 3 }], true)).toEqual(repeat);
  });

  it("geçersiz seçimleri düzeltir; aynı yerleşimi gereksiz tekrarlamaz", () => {
    const invalid = shot(0, ["c1", "c2"]);
    Object.assign(invalid.vector, { dialogueLayout: "unknown" });
    const l = [{ id: "l1", from: 0, to: 3, asset: "c1" }];
    const out = layoutShots([invalid, shot(2, ["c1", "c2"], "split")], people, l, [], true);
    expect(out.map((s) => s.vector.dialogueLayout)).toEqual(["split", "wide"]);
    expect(layoutShots(out, people, l, [], true)).toEqual(out);
    const still = layoutShots([shot(0, people.slice(0, 3), "wide"), shot(2, people.slice(0, 3), "wide")], people, lines.slice(0, 3), [], true);
    expect(still[0]!.vector.dialogueLayout).toBe("wide");
  });

  it("repliksiz sahnede tek çekim kalır; geçersiz ya da kişi olmayan işaret hedefi kişi sayılmaz", () => {
    const vector = VectorShot.parse({ layers: [
      { asset: "c1", x: 1, anims: [{ type: "point", target: 9 }, { type: "point", target: 1 }, { type: "point" }] },
      { asset: "p-desk", x: 2 },
    ] });
    const out = layoutShots([{ startWord: 0, characterIds: ["c1"], vector }], people, lines.slice(0, 1), [], true);
    expect(out[0]!.characterIds).toEqual(["c1"]);
    expect(layoutShots([shot(0, ["c1"]), shot(3, ["c1"])], people, [], [], true).map((s) => s.startWord)).toEqual([0]);
  });

  it("sahnedeki çekimlerin zamanı öğe için kelimeden bulunur; başka sahnenin öğesi ve çekimsiz sahne atlanır", () => {
    const voice = (n: number) => ({ key: "v.wav", durationMs: n * 1000, words: Array.from({ length: n }, (_, i) => ({ text: "a", startMs: i * 1000, endMs: i * 1000 + 800 })) });
    const text = Array(8).fill("a").join(" ");
    const state = {
      input: { width: 1080, height: 1920, dialogue: { speakers: [{ id: "sp1", name: "A", characterId: "bank1", voice: { providerId: "local:say" } }], scenes: [], elements: [{ id: "e1", text: "x", scene: "s1" }] } },
      cast: { characters: [{ id: "c1", reuse: "bank1" }] },
      script: { scenes: ["s1", "s2", "s3"].map((id, i) => ({ id, narration: text, lines: [{ id: `l${i + 1}`, speaker: "sp1", text }] })) },
      voice: { s1: voice(8), s2: voice(8), s3: voice(8) },
      shotPlan: { scenes: [{ sceneId: "s1", shots: [shot(0, ["c1"]), shot(4, ["c1"])] }, { sceneId: "s2", shots: [shot(0, ["c1"])] }, { sceneId: "s3", shots: [] }] },
    } as unknown as EpisodeState;
    layoutDialoguePlan(state);
    const planned = state.shotPlan!.scenes.map((s) => s.shots.map((x) => (x as unknown as ReturnType<typeof shot>).vector));
    expect(planned.flat().flatMap((v) => (v.elements ?? []).map((e) => e.id))).toEqual(["e1"]);
    expect(planned[2]).toEqual([]);
  });

  it("bozuk kelime başlangıçlarını zamanlama koduyla aynı sıraya getirir", () => {
    const bad = [shot(9, ["c1"]), shot(0, ["c1"]), shot(0, ["c1"]), shot(99, ["c1"]), shot(99, ["c1"])];
    const l = [{ id: "l1", from: 0, to: 3, asset: "c1" }];
    const out = layoutShots(bad, people, l, [], true);
    expect(out.map((s) => s.startWord)).toEqual([0, 1, 2, 3]);
    expect(layoutShots(out, people, l, [], true)).toEqual(out);
  });

  it("kişi, konuşma sırası ve yerleşim birleşimlerinde tekrar uygulama sonucu değiştirmez", () => {
    const choices: (DialogueLayout | undefined)[] = [undefined, "wide", "close", "split", "card_speaker", "full_element"];
    for (let n = 1; n <= 4; n++) for (const first of choices) for (const second of choices) {
      const group = people.slice(0, n);
      const said = Array.from({ length: 4 }, (_, i) => ({ id: `l${i + 1}`, from: i, to: i, asset: group[i % n] }));
      const original = [shot(0, group, first), shot(2, group, second)];
      const moments = [{ from: 0, to: 3 }];
      const result = layoutShots(original, people, said, moments, true);
      expect(layoutShots(result, people, said, moments, true)).toEqual(result);
      expect(result.every((s) => s.characterIds.length <= 3)).toBe(true);
    }
  });
});
