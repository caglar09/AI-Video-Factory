/**
 * Ekran yazısı söylendiği kelimeyi bekler (25 Ara, Evliya Çelebi: yönetmen yazıların zamanını anlatımı bilmeden veriyor;
 * "ŞEFAAT" ve "SEYAHAT" bir sonraki sahnede söylenecekken rüyanın başında duruyordu). Yazının anlamlı kelimeleri o ana
 * kadar hiç söylenmemişse: aynı sahnede söylenecekse yazı o ana ertelenir, ilk kez sonraki bir sahnede söylenecekse
 * kaldırılır. Hiç söylenmeyen yazı (tarih, başlık) ve ad etiketleri (label) olduğu gibi kalır.
 */
import type { VectorAnim, VectorText, WordTiming } from "@ys/core";

export type SceneWord = Pick<WordTiming, "text" | "startMs"> & { sceneId: string };

/** Ertelenen yazının okunması için çekimde kalan en az süre: taban + kelime başına (sn). */
const HOLD = { base: 1, word: 0.25 } as const;
/** Bu animasyonlar başlamadan önce yazıyı gizler; yazıda hiçbiri yoksa belirme eklenir. */
const ENTRANCES = new Set<VectorAnim["type"]>(["fade_in", "pop", "slide_in", "kinetic", "typewriter"]);
const FADE_SEC = 0.4;
const STOP = new Set(["the", "and", "for", "from", "with", "ile", "bir", "için"]);
/** Türkçe ünsüz yumuşaması: "kitap" → "kitabı", "ağaç" → "ağacı". */
const SOFT: Record<string, string> = { p: "b", ç: "c", t: "d", k: "ğ" };

const tokensOf = (text: string, lang: string): string[] =>
  // Düzeltme işareti ve İngilizce küçültmede "İ"nin bıraktığı nokta eşleşmeyi bozmasın.
  text.toLocaleLowerCase(lang).normalize("NFD").replace(/[\u0302\u0307]/g, "").normalize("NFC").replace(/['’]/g, "").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** Söylenen kelime yazıdaki kelimenin kendisi mi, ek almış ya da yumuşamış hali mi. */
function says(spoken: string, key: string): boolean {
  if (spoken === key) return true;
  // Sayı ancak ek alır: "16", "1630" değildir.
  if (/\p{N}/u.test(key)) return spoken.startsWith(key) && !/^\p{N}/u.test(spoken.slice(key.length));
  const soft = SOFT[key.at(-1)!];
  if (spoken.startsWith(key) || (soft !== undefined && spoken.startsWith(key.slice(0, -1) + soft))) return true;
  return spoken.length >= 4 && key.length - spoken.length <= 3 && key.startsWith(spoken);
}

function delayed(text: VectorText, start: number, fade: number): VectorText {
  const anims = text.anims.map((a) => {
    const from = Math.max(a.start, start);
    return { ...a, start: from, end: Math.min(1, Math.max(a.end, from + (a.end - a.start))) };
  });
  return { ...text, anims: anims.some((a) => ENTRANCES.has(a.type)) ? anims : [{ type: "fade_in", start, end: Math.min(1, start + fade) }, ...anims] };
}

/** Çekimin yazıları, anlatıma göre ertelenmiş ya da ayıklanmış. words: bütün bölümün kelimeleri, sırayla. */
export function spokenTexts(texts: VectorText[], shot: { sceneId: string; startMs: number; endMs: number }, words: SceneWord[], lang: string): VectorText[] {
  const spoken = words.map((w) => ({ ...w, forms: tokensOf(w.text, lang) }));
  const sceneIds = [...new Set(words.map((w) => w.sceneId))];
  const here = sceneIds.indexOf(shot.sceneId);
  const dur = (shot.endMs - shot.startMs) / 1000;
  return texts.flatMap((text) => {
    const all = tokensOf(text.text, lang);
    const keys = all.filter((k) => /\p{N}/u.test(k) || (k.length >= 3 && !STOP.has(k)));
    if (text.style === "label" || !keys.length) return [text];
    const first = spoken.find((w) => w.forms.some((form) => keys.some((key) => says(form, key))));
    if (!first) return [text];
    const planned = Math.min(1, ...text.anims.filter((a) => ENTRANCES.has(a.type)).map((a) => a.start));
    const appear = text.anims.some((a) => ENTRANCES.has(a.type)) ? planned : 0;
    if (first.startMs <= shot.startMs + appear * dur * 1000) return [text];
    if (sceneIds.indexOf(first.sceneId) > here) return [];
    const latest = dur - HOLD.base - HOLD.word * all.length;
    const start = Math.max(appear, Math.min((first.startMs - shot.startMs) / 1000, latest) / dur);
    return start > appear ? [delayed(text, start, FADE_SEC / dur)] : [text];
  });
}
