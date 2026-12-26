/**
 * Çekim geçişlerinin türü ve süresi: sunucu tarafı da (zaman çizelgesi) okur, bu yüzden hiçbir çizim ya da altyazı
 * kitaplığı içe aktarmaz. Tarayıcı paketine de girer: Node modülü içe aktarmaz.
 */

/** Sahne içinde ardışık çekimler bu kadar kare üst üste biner (crossfade). */
export const CROSSFADE = 8;

/**
 * Sahne geçişi (4 Kas, kullanıcı: "sahneler arası geçişler lazım bize ... daha video olduğu belli edecek şeyler"; her kesme
 * aynı 8 karelik çapraz geçişti, sahne değişince de): sahne değişirken frames kare (30 fps'te 0,6 sn) süren belirgin geçiş.
 * Türler gelen çekimin üstünde oynar (giden altında durur): wipe (perde gibi bir yandan silinir), slide (gelen yandan
 * kayarak üstüne gelir, kenarında gölge), iris (ortadan daire açılır), zoom (gelen biraz yakından yerine oturarak belirir).
 */
export const SCENE_CUT = { frames: 18, kinds: ["wipe", "slide", "iris", "zoom"] } as const;
/**
 * Hareketli grafik filminin geçişleri (motion-film): whip savrulma (gelen yandan çok hızlı gelir, yatay bulanıklığı
 * HyperFrames whip-pan-cut gibi en çok FILM_CUT.whipBlur px), push içinden geçme (gelen büyükten yerine oturur). Kısa
 * sürerler: kesme vuruşta kalsın. flash, flood ve flip sahnenin kendi örtüsüdür (Film.tsx), kesme serttir.
 */
export const FILM_CUT = { whip: 8, push: 9, iris: 10, whipBlur: 16 } as const;
export type CutKind = "dissolve" | (typeof SCENE_CUT.kinds)[number] | "whip" | "push";
export interface Cut {
  kind: CutKind;
  frames: number;
  /** wipe ve slide yönü: 1 soldan sağa (slide sağdan gelir), −1 tersi. */
  dir: 1 | -1;
}

/** Çekimin sahnesi: kimliğin sahne öneki ("s3-sh2" → "s3"); başka biçimde kimliğin kendisi. */
export const sceneOf = (shotId: string) => shotId.replace(/-sh\d+$/, "");

/** Tohumdan küçük, kararlı bir sayı (FNV-1a; tarayıcı paketinde Node modülü yok). */
function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h;
}

/**
 * Her çekime girişin geçişi (ilk çekimde yok: video siyahtan açılmasın). Sahne içinde kısa çapraz geçiş; sahne değişince
 * tür bölüm kimliğinden başlayıp sahne sırasıyla döner (art arda aynısı gelmez), yön her sahnede değişir. Episode ve render
 * önbelleği (chunks.ts) aynı hesabı kullanır.
 */
export function cutsOf(visuals: readonly { shotId: string; carried?: string[]; stylePack?: string; film?: { transition: string } }[], seed: string): (Cut | undefined)[] {
  const start = seedOf(seed) % SCENE_CUT.kinds.length;
  let n = 0;
  return visuals.map((v, i) => {
    if (i === 0 || v.stylePack === "paper-poster") return undefined;
    // Film sahnesi kendi geçişini taşır; yön her savrulmada değişir.
    if (v.film) {
      const t = v.film.transition;
      return t === "whip" || t === "push" || t === "iris" ? { kind: t, frames: FILM_CUT[t], dir: n++ % 2 ? -1 : 1 } : undefined;
    }
    if (v.carried?.length || sceneOf(v.shotId) === sceneOf(visuals[i - 1]!.shotId)) return { kind: "dissolve", frames: CROSSFADE, dir: 1 };
    const k = n++;
    return { kind: SCENE_CUT.kinds[(start + k) % SCENE_CUT.kinds.length]!, frames: SCENE_CUT.frames, dir: k % 2 ? -1 : 1 };
  });
}
