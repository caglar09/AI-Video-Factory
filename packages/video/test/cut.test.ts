import { describe, expect, it } from "vitest";
import { captionPages, CROSSFADE, cutLook, cutsOf, cutStyle, MOTION_BLUR, SCENE_CUT, sceneOf } from "../src/cut.ts";

const shots = (...ids: string[]) => ids.map((shotId) => ({ shotId }));

describe("çekim geçişleri", () => {
  it("sahne, çekim kimliğinin sahne öneki; başka biçimde kimliğin kendisi", () => {
    expect(sceneOf("s3-sh2")).toBe("s3");
    expect(sceneOf("s12-sh10")).toBe("s12");
    expect(sceneOf("intro")).toBe("intro");
  });

  it("ilk çekime geçiş yok; sahne içinde kısa çapraz geçiş; sahne değişince tür döner, yön her sahnede değişir", () => {
    const cuts = cutsOf(shots("s1-sh1", "s1-sh2", "s2-sh1", "s3-sh1", "s3-sh2", "s4-sh1", "s5-sh1"), "ep");
    expect(cuts[0]).toBeUndefined();
    expect(cuts[1]).toEqual({ kind: "dissolve", frames: CROSSFADE, dir: 1 });
    expect(cuts[4]).toEqual({ kind: "dissolve", frames: CROSSFADE, dir: 1 });
    const scene = [cuts[2]!, cuts[3]!, cuts[5]!, cuts[6]!];
    expect(scene.every((c) => c.frames === SCENE_CUT.frames)).toBe(true);
    // Dört sahne geçişinde dört tür, art arda aynısı yok.
    expect(new Set(scene.map((c) => c.kind)).size).toBe(SCENE_CUT.kinds.length);
    expect(scene.map((c) => c.dir)).toEqual([1, -1, 1, -1]);
    // Aynı bölüm aynı geçişleri alır; başka bölüm başka türden başlayabilir.
    expect(cutsOf(shots("s1-sh1", "s2-sh1"), "ep")).toEqual(cutsOf(shots("s1-sh1", "s2-sh1"), "ep"));
    const firsts = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map((seed) => cutsOf(shots("s1-sh1", "s2-sh1"), seed)[1]!.kind));
    expect(firsts.size).toBeGreaterThan(1);
  });

  it("geçiş biçemi: her türün ortası görünür biçimde, sonu biçemsiz", () => {
    const cut = (kind: (typeof SCENE_CUT.kinds)[number] | "dissolve", dir: 1 | -1 = 1) => ({ kind, frames: 18, dir });
    expect(cutStyle(cut("dissolve"), 0.25)).toEqual({ opacity: 0.25 });
    expect(cutStyle(cut("wipe"), 0.25)).toEqual({ clipPath: "inset(0 75% 0 0)" });
    expect(cutStyle(cut("wipe", -1), 0.25)).toEqual({ clipPath: "inset(0 0 0 75%)" });
    expect(cutStyle(cut("slide"), 0.5)).toEqual({ transform: "translateX(50%)", boxShadow: "-24px 0 48px rgba(0,0,0,0.35)" });
    expect(cutStyle(cut("slide", -1), 0.5)).toEqual({ transform: "translateX(-50%)", boxShadow: "24px 0 48px rgba(0,0,0,0.35)" });
    expect(cutStyle(cut("iris"), 0.5)).toEqual({ clipPath: "circle(36% at 50% 50%)" });
    expect(cutStyle(cut("zoom"), 0.5)).toEqual({ opacity: 0.5, transform: "scale(1.09)" });
    for (const kind of [...SCENE_CUT.kinds, "dissolve" as const]) expect(cutStyle(cut(kind), 1)).toEqual({});
  });

  it("hareket bulanıklığı: kayma hızı kadar yatay iz, perde ve iris kenarı yumuşar, yakınlaşma hafif bulanık; yavaşken ve bitince yok", () => {
    const cut = (kind: (typeof SCENE_CUT.kinds)[number] | "dissolve", dir: 1 | -1 = 1) => ({ kind, frames: 18, dir });
    const [w, h] = [1920, 1080];
    // Kayma: kare başına 0,02 × 1920 = 38,4 px yer değiştirme → iz 19,2 px → σ 9,6; çok hızlıda tavan.
    expect(cutLook(cut("slide"), 0.5, 0.02, w, h)).toEqual({ style: cutStyle(cut("slide"), 0.5), sigmaX: 0.5 * 0.02 * 1920 * MOTION_BLUR.sigma });
    expect(cutLook(cut("slide"), 0.5, 0.2, w, h).sigmaX).toBe(MOTION_BLUR.max);
    expect(cutLook(cut("slide"), 0.02, 0.001, w, h).sigmaX).toBe(0);
    // Perde: kenarın iki yanında iz kadar geçiş; ters yönde soldan.
    const wipe = cutLook(cut("wipe"), 0.25, 0.05, w, h).style;
    expect(wipe).toEqual({ maskImage: "linear-gradient(to right, #000 456.0px, transparent 504.0px)", WebkitMaskImage: "linear-gradient(to right, #000 456.0px, transparent 504.0px)" });
    expect(String(cutLook(cut("wipe", -1), 0.25, 0.05, w, h).style.maskImage)).toMatch(/^linear-gradient\(to left, /);
    expect(cutLook(cut("wipe"), 0.25, 0.0001, w, h).style).toEqual(cutStyle(cut("wipe"), 0.25));
    // İris: daire kenarı yumuşar.
    expect(String(cutLook(cut("iris"), 0.5, 0.05, w, h).style.maskImage)).toMatch(/^radial-gradient\(circle at 50% 50%, #000 [\d.]+px, transparent [\d.]+px\)$/);
    // Yakınlaşma: genel bulanıklık en çok zoom px; yavaşta yok.
    expect(cutLook(cut("zoom"), 0.5, 0.2, w, h).style).toEqual({ ...cutStyle(cut("zoom"), 0.5), filter: `blur(${MOTION_BLUR.zoom.toFixed(1)}px)` });
    expect(cutLook(cut("zoom"), 0.5, 0.0001, w, h).style).toEqual(cutStyle(cut("zoom"), 0.5));
    // Çapraz geçiş ve biten geçiş.
    expect(cutLook(cut("dissolve"), 0.5, 0.1, w, h)).toEqual({ style: { opacity: 0.5 }, sigmaX: 0 });
    expect(cutLook(cut("slide"), 1, 0.1, w, h)).toEqual({ style: {}, sigmaX: 0 });
  });
});

describe("altyazı sayfaları", () => {
  /** Art arda kelimeler: her biri 400 ms. "|" sahne başı demektir. */
  const words = (text: string, step = 400) => {
    let scene = false;
    let at = 0;
    return text.split(" ").flatMap((t) => {
      if (t === "|") {
        scene = true;
        return [];
      }
      const word = { text: t, startMs: at, endMs: at + step, ...(scene ? { sceneStart: true } : {}) };
      scene = false;
      at += step;
      return [word];
    });
  };
  const texts = (text: string, step?: number) => captionPages(words(text, step)).map((p) => p.text);

  it("cümle sonunda ve sahne başında sayfa biter; noktasız sahne sonu da", () => {
    expect(texts("seyahati müjdeledi. Uyanınca yola çıktı")).toEqual(["seyahati müjdeledi.", "Uyanınca yola çıktı"]);
    expect(texts("gökyüzü mavi | peki neden")).toEqual(["gökyüzü mavi", "peki neden"]);
    expect(texts('Sordu: “Neden?” Kimse bilmedi… Sonra')).toEqual(["Sordu: “Neden?”", "Kimse bilmedi…", "Sonra"]);
  });

  it("sıra sayısı, kısaltma, baş harf ve küçük harfle süren nokta cümle bitirmez", () => {
    for (const text of ["II. Mehmed geldi", "19. Yüzyıl başı", "Dr. Kemal geldi", "M. Kemal geldi", "vb. şeyler oldu"]) expect(texts(text, 200)).toEqual([text]);
  });

  it("1,4 sn'yi geçen sayfa bölünür; tek kelimelik son sayfa önceki sayfadan kelime alır ya da ona katılır", () => {
    expect(texts("a b c d e f g h i")).toEqual(["a b c d", "e f g", "h i"]);
    expect(texts("a b c d son. Fakat")).toEqual(["a b c", "d son.", "Fakat"]);
    expect(texts("uzun sözcük son.", 800)).toEqual(["uzun sözcük son."]);
  });

  it("sayfa sıradaki sayfaya kadar ekranda kalır, kelimeler kendi anında vurgulanır", () => {
    const [first, second] = captionPages([
      { text: "Evet.", startMs: 0, endMs: 300 },
      { text: "Hayır.", startMs: 900, endMs: 1200 },
    ]);
    expect([first!.startMs, first!.durationMs]).toEqual([0, 900]);
    expect([second!.startMs, second!.durationMs]).toEqual([900, 300]);
    expect(second!.tokens).toEqual([{ text: "Hayır.", fromMs: 900, toMs: 1200, pageBreakAfter: true }]);
    expect(captionPages([])).toEqual([]);
  });
});
