/**
 * Anlatım esastır: elle düzenlenen metin anlatılanı değiştirdiyse senaristin eski "görsel niyet" tarifi yönetmene
 * talimat olarak gitmez (25 Ara, Evliya Çelebi: rüya sahnesinin anlatımı değiştirilmiş, yönetmen eski tarifi çizmişti).
 * Küçük düzeltme (yazım, noktalama, büyük harf, uzun metinde bir iki kelime) iyi bir görsel planı atmaz.
 */
import type { ScriptOut } from "@ys/agents";
import { briefedLines } from "./dialogue.ts";
import type { ScriptScene, EpisodeState } from "./state.ts";

type Scene = ScriptOut["scenes"][number];

/** Uzun metinde küçük sayılan en büyük değişen kelime payı (aşağı yuvarlanır: 6 kelimeden kısada hiç). */
export const SMALL_EDIT_SHARE = 0.15;
/** Bu uzunluktan kısa kelimede tek harf farkı anlam farkıdır ("at" / "ot"), yazım hatası sayılmaz. */
const TYPO_MIN = 4;

const wordsOf = (text: string, lang: string): string[] => text.toLocaleLowerCase(lang).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** Aynı kelime: birebir ya da tek yazım hatası (eksik, fazla, yanlış harf ya da yan yana iki harfin yer değiştirmesi). */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < TYPO_MIN || b.length < TYPO_MIN || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const rest = (x: number, y: number) => a.slice(i + x) === b.slice(i + y);
  if (a.length !== b.length) return a.length > b.length ? rest(1, 0) : rest(0, 1);
  return rest(1, 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(2, 2));
}

/** İki kelime dizisinin en uzun ortak alt dizisinin uzunluğu. */
function common(a: string[], b: string[]): number {
  let row = new Array<number>(b.length + 1).fill(0);
  for (const x of a) {
    const next = [0];
    b.forEach((y, j) => next.push(sameWord(x, y) ? row[j]! + 1 : Math.max(next[j]!, row[j + 1]!)));
    row = next;
  }
  return row[b.length]!;
}

/** Sayılar aynı kalmalı ve değişen kelime sayısı metnin SMALL_EDIT_SHARE payını geçmemeli. */
export function isSmallEdit(before: string, after: string, lang: string): boolean {
  const a = wordsOf(before, lang);
  const b = wordsOf(after, lang);
  const numbers = (list: string[]) => list.filter((w) => /\p{N}/u.test(w)).sort().join(" ");
  if (numbers(a) !== numbers(b)) return false;
  const longest = Math.max(a.length, b.length);
  return longest - common(a, b) <= Math.floor(SMALL_EDIT_SHARE * longest);
}

/** Elle düzenlemeden önce çağrılır: tarifin yazıldığı anlatım bir kez saklanır (art arda düzeltmeler onunla ölçülür). */
export function recordIntentSource(state: EpisodeState, scene: Scene): void {
  if (state.intentSources?.[scene.id]?.intent === scene.visualIntent) return;
  (state.intentSources ??= {})[scene.id] = { narration: scene.narration, intent: scene.visualIntent };
}

/**
 * Ajanlara gidecek sahne: tarif artık anlatılanı söylemiyorsa boş gider; diyalogda replikler konuşan adıyla gider.
 * Sahnenin kendisi değişmez.
 */
export function briefedScene(state: EpisodeState, scene: ScriptScene): Scene {
  const source = state.intentSources?.[scene.id];
  const stale = source !== undefined && source.intent === scene.visualIntent && !isSmallEdit(source.narration, scene.narration, state.input.lang);
  const briefed = stale ? { ...scene, visualIntent: "" } : scene;
  return scene.lines ? ({ ...briefed, lines: briefedLines(state, scene.lines) } as Scene) : briefed;
}

/** Senaryonun ajanlara gidecek hali (briefedScene). */
export function briefedScript(state: EpisodeState): ScriptOut {
  return { ...state.script!, scenes: state.script!.scenes.map((s) => briefedScene(state, s)) };
}
