import { describe, expect, it } from "vitest";
import { VectorText } from "@ys/core";
import { spokenTexts } from "../src/text-timing.ts";

/** Sahne başına kelimeler: her kelime 1 sn, sahneler art arda. */
const narration = (...scenes: string[]) => {
  let at = 0;
  return scenes.flatMap((scene, i) =>
    scene.split(" ").map((text) => ({ sceneId: `s${i + 1}`, text, startMs: (at += 1000) - 1000 })),
  );
};

const text = (raw: string, more: Record<string, unknown> = {}) => VectorText.parse({ text: raw, x: 100, y: 100, style: "title", ...more });
const WORDS = narration("Bir gece rüyasında Ahi Çelebi Camii'nde İstanbul'u gördü", "Peygamber'den şefaat yerine seyahat diledi ve kitabı yazdı");
/** s1'in ilk 8 sn'lik çekimi. */
const shot = { sceneId: "s1", startMs: 0, endMs: 8000 };
const at = (texts: VectorText[], words = WORDS, where = shot, lang = "tr") => spokenTexts(texts, where, words, lang);
const starts = (t: VectorText | undefined, dur = 8) => t!.anims.map((a) => [a.type, Math.round(a.start * dur * 100) / 100]);

describe("ekran yazısı söylendiği kelimeyi bekler", () => {
  it("aynı sahnede sonra söylenen yazı o ana ertelenir; girişi yoksa belirerek gelir", () => {
    const [out] = at([text("İSTANBUL")]);
    expect(starts(out)).toEqual([["fade_in", 6]]);
    expect(out!.anims[0]!.end).toBeGreaterThan(out!.anims[0]!.start);
  });

  it("girişi olan yazının bütün animasyonları birlikte kayar, süreleri korunur", () => {
    const [out] = at([text("İstanbul", { anims: [{ type: "kinetic", start: 0, end: 0.25 }, { type: "shake", start: 0.9, end: 1 }] })]);
    expect(starts(out)).toEqual([["kinetic", 6], ["shake", 7.2]]);
    expect(out!.anims[0]!.end - out!.anims[0]!.start).toBeCloseTo(0.25);
    expect(out!.anims[1]!.end).toBeLessThanOrEqual(1);
  });

  it("söylenmiş, hiç söylenmeyen, ad etiketi ve anlamlı kelimesi olmayan yazıya dokunulmaz", () => {
    const early = narration("İstanbul uykuda ve sessiz", "Sonra şefaat");
    const texts = [text("İstanbul", { anims: [{ type: "pop", start: 0.5, end: 0.6 }] }), text("1630, Bursa"), text("Şefaat", { style: "label" }), text("vs."), text("?!")];
    expect(at(texts, early)).toEqual(texts);
  });

  it("ilk kez sonraki sahnede söylenen yazı kaldırılır", () => {
    expect(at([text("ŞEFAAT · SEYAHAT"), text("Bir Rüya")]).map((t) => t.text)).toEqual(["Bir Rüya"]);
  });

  it("Türkçe ek, yumuşama, düzeltme işareti ve İ/ı tutar", () => {
    for (const [shown, spoken] of [["Kitap", "kitabı"], ["Ağaç", "ağacın"], ["Rüyası", "rüya"], ["HİKÂYE", "hikayesi"], ["ISPARTA", "ısparta'da"], ["1630", "1630'da"]] as const) {
      const out = at([text(shown)], narration(`önce söz ${spoken}`));
      expect(starts(out[0]), shown).toEqual([["fade_in", 2]]);
    }
    // Sayı başka sayının başı değildir.
    expect(at([text("16")], narration("bir 1630"))).toEqual([text("16")]);
  });

  it("İngilizce videoda da eşleşir", () => {
    const out = at([text("Istanbul")], narration("We reach istanbul"), shot, "en");
    expect(starts(out[0])).toEqual([["fade_in", 2]]);
  });

  it("okunacak süre kalmıyorsa (ya da söz sonraki çekimdeyse) çekimin sonuna, okunacak kadar öncesine konur", () => {
    const late = narration("bir iki üç dört beş altı yedi sekiz dokuz kalem");
    expect(starts(at([text("Kalem")], late)[0])).toEqual([["fade_in", 6.75]]);
    // Çok kelimeli yazıya daha uzun bekleme.
    expect(starts(at([text("Kalem ve Kâğıt Dolu Masa")], late)[0])).toEqual([["fade_in", 5.75]]);
  });

  it("planlanan andan erkene çekilmez", () => {
    const planned = text("Kalem", { anims: [{ type: "fade_in", start: 0.95, end: 1 }] });
    expect(at([planned], narration("bir iki üç dört beş altı yedi sekiz kalem"))).toEqual([planned]);
  });
});
