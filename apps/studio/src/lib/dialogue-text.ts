/*
 * Yeni bölüm formunun diyalog yazısı: her satır "Ad: söz". Saf işlevler. Bilinmeyen ad tahmin edilmez, sorulur;
 * sözler hiçbir zaman değiştirilmez.
 */

export interface DialogueSpeakerName { key: string; name: string }

export interface DraftLine {
  /** Satırın kendisinden çıkar: araya satır eklenince notu ve konuşanı kaymaz. */
  key: string;
  /** Söylenecek sözler. */
  text: string;
  speaker?: string;
  /** Kim olduğu henüz sorulan ad. */
  unknown?: string;
}

/** "Ad değil, sözün parçası" seçimi. */
export const PART_OF_LINE = "text";

export const foldName = (name: string): string => name.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr");

/** İki noktadan önceki kısım ad olabilir mi: kısa, en çok dört kelime, cümle noktalaması ve yalnız rakam değil. */
const PREFIX = /^([^:：.!?"“”]{1,60})[:：]\s*(.*)$/s;

export function nameAndWords(line: string): { name?: string; words: string } {
  const match = PREFIX.exec(line);
  const name = match?.[1]?.trim();
  if (!name || name.split(/\s+/).length > 4 || /^\d+$/.test(name) || match![2]!.startsWith("//")) return { words: line };
  return { name, words: match![2]!.trim() };
}

export function resolveDialogue(
  text: string,
  speakers: readonly DialogueSpeakerName[],
  /** Bilinmeyen ad → konuşanın anahtarı ya da `PART_OF_LINE`. */
  names: Readonly<Record<string, string>> = {},
  /** Adı yazılmamış satır → konuşanın anahtarı. */
  who: Readonly<Record<string, string>> = {},
  /** Adı yazılmamış satırların tek sahibi: bölümde tek konuşan varsa o. */
  sole: string | undefined = speakers.length === 1 ? speakers[0]!.key : undefined,
): DraftLine[] {
  const byName = new Map(speakers.map((s) => [foldName(s.name), s.key]));
  const keys = new Set(speakers.map((s) => s.key));
  const seen = new Map<string, number>();
  const lines: DraftLine[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const at = (seen.get(line) ?? 0) + 1;
    seen.set(line, at);
    const key = `${line}#${at}`;
    const { name, words } = nameAndWords(line);
    const said = name ? byName.get(foldName(name)) : undefined;
    const answer = name && !said ? names[foldName(name)] : undefined;
    const mapped = answer && keys.has(answer) ? answer : undefined;
    const speaker = said ?? mapped;
    if (speaker) {
      // Yalnız adın yazdığı satırda söz yoktur.
      if (words) lines.push({ key, text: words, speaker });
      continue;
    }
    if (name && answer !== PART_OF_LINE) {
      lines.push({ key, text: words || line, unknown: name });
      continue;
    }
    const chosen = sole ?? who[key];
    lines.push({ key, text: line, ...(chosen && keys.has(chosen) ? { speaker: chosen } : {}) });
  }
  return lines;
}

/** Sorulacak adlar, ilk geçtikleri yazımla. */
export function unknownNames(lines: readonly DraftLine[]): string[] {
  const found = new Map<string, string>();
  for (const line of lines) {
    if (line.unknown && !found.has(foldName(line.unknown))) found.set(foldName(line.unknown), line.unknown);
  }
  return [...found.values()];
}
