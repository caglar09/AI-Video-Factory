import { activeMembers, LocalizedError, msg, voiceForLang, type SeriesMember, type SeriesRecord } from "@ys/core";

/*
 * Seri kaydından bölüm açma: istek kurulumun KOPYASIYLA doldurulur ve her zamanki diyalog yolundan geçer. İstekte
 * yazan ayar kurulumunkinin önüne geçer (yalnız bu bölüm); konuşanlar serinin etkin kadrosundan olmalıdır.
 */

export interface SeriesEpisodeBody {
  lang?: unknown;
  aspect?: unknown;
  vertical?: unknown;
  captions?: unknown;
  music?: unknown;
  sfx?: unknown;
  fontChoice?: unknown;
  series?: unknown;
  stylePack?: unknown;
  setDressing?: unknown;
  dialogue?: unknown;
}

const objectOf = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const sameName = (a: string, b: string): boolean => a.toLocaleLowerCase("tr") === b.toLocaleLowerCase("tr");

interface Picked {
  id: string;
  name: string;
  character: string;
  voice: unknown;
  /** Replik ve öğelerin bu konuşanı gösterebileceği yazımlar. */
  refs: string[];
}

function memberOf(members: readonly SeriesMember[], character: string, name: string): SeriesMember | undefined {
  if (character) {
    const hits = members.filter((m) => m.characterId === character || (character.length >= 6 && m.characterId.startsWith(character)));
    return hits.length === 1 ? hits[0] : undefined;
  }
  return members.find((m) => sameName(m.name, name));
}

/** Konuşan listesi verilmişse onunki, verilmemişse repliklerdeki adlar kadroyla eşleşir. */
function pickSpeakers(raw: unknown, lines: readonly unknown[], members: readonly SeriesMember[], lang: string): Picked[] {
  const notInCast = (name: string): never => {
    throw new LocalizedError(msg("err.series.notInCast", { name: name || "?" }));
  };
  const voiceOf = (member: SeriesMember) => voiceForLang(member.voices, lang);
  if (Array.isArray(raw)) {
    return raw.map((entry, i) => {
      const data = objectOf(entry) ?? {};
      const asked = text(data.name);
      const member = memberOf(members, text(data.character), asked) ?? notInCast(asked || text(data.character));
      const id = text(data.id) || `sp${i + 1}`;
      return { id, name: member.name, character: member.characterId, voice: data.voice ?? voiceOf(member), refs: [id, asked, member.name].filter(Boolean) };
    });
  }
  const picked: Picked[] = [];
  for (const item of lines) {
    const who = text(objectOf(item)?.speaker);
    // Tek oyunculu seride repliğe ad yazmak gerekmez.
    const member = (!who && members.length === 1 ? members[0] : memberOf(members, "", who)) ?? notInCast(who);
    if (!picked.some((p) => p.character === member.characterId)) {
      const id = `sp${picked.length + 1}`;
      picked.push({ id, name: member.name, character: member.characterId, voice: voiceOf(member), refs: [id, member.name] });
    }
  }
  return picked;
}

export function fillFromSeries<T extends SeriesEpisodeBody>(body: T, series: SeriesRecord): T {
  const dialogue = objectOf(body.dialogue);
  if (!dialogue) throw new LocalizedError(msg("err.series.needsDialogue"));
  const lang = typeof body.lang === "string" && body.lang ? body.lang : series.lang;
  const scenes = Array.isArray(dialogue.scenes) ? dialogue.scenes : dialogue.lines === undefined ? [] : [{ lines: dialogue.lines }];
  const linesOf = (scene: unknown): unknown[] => {
    const lines = objectOf(scene)?.lines;
    return Array.isArray(lines) ? lines : [];
  };
  const speakers = pickSpeakers(dialogue.speakers, scenes.flatMap(linesOf), activeMembers(series), lang);
  /** Ad yerine konuşan kimliği; tanınmayan yazım olduğu gibi kalır ve `readDialogue` hata verir. */
  const refer = (entry: unknown): unknown => {
    const data = objectOf(entry);
    const who = text(data?.speaker);
    if (!data || !who) return entry;
    const hit = speakers.find((s) => s.refs.some((r) => sameName(r, who)));
    return hit ? { ...data, speaker: hit.id } : entry;
  };
  const filled = {
    ...dialogue,
    lines: undefined,
    speakers: speakers.map(({ refs: _refs, ...speaker }) => speaker),
    scenes: scenes.length
      ? scenes.map((scene) => {
          const data = objectOf(scene);
          if (!data || !Array.isArray(data.lines)) return scene;
          return { ...(series.setting ? { location: series.setting } : {}), ...data, lines: data.lines.map(refer) };
        })
      : undefined,
    ...(Array.isArray(dialogue.elements) ? { elements: dialogue.elements.map(refer) } : {}),
    tempo: dialogue.tempo ?? series.format.tempo,
  };
  return {
    ...body,
    lang,
    aspect: body.aspect ?? (body.vertical === undefined ? series.aspect : undefined),
    captions: body.captions ?? series.captions,
    music: body.music ?? series.music,
    sfx: body.sfx ?? series.sfx,
    fontChoice: body.fontChoice ?? series.look.fontChoice,
    series: series.name,
    // Stil oyuncuların çizildiği stildir (withBankChoice).
    stylePack: undefined,
    // Sabit mekânlı seride set her bölümde aynı kalsın: ek set eşyası seçilmez.
    setDressing: series.setting ? false : body.setDressing,
    dialogue: filled,
  };
}
