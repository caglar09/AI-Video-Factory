import { characterBuildHref, studioHref, videoStopHref } from "./routes";

export interface NextStepData {
  projectId: string;
  pending: boolean;
  works: number;
  characters: { id: string; name: string; incomplete: boolean }[];
  videos: { id: string; finishedAt?: string; hasShort: boolean; series?: string }[];
  photos: { id: string; used: boolean }[];
}
export type NextStep = { kind: "first" | "character" | "short" | "series" | "photo" | "views"; href: string; name?: string };

/** Ücretli çağrı yapmadan ilk uyan öneriyi seçer. */
export function nextStep(data: NextStepData, now = Date.now()): NextStep | undefined {
  if (data.pending) return;
  const video = (query: Record<string, string> = {}) => studioHref({ tool: "video", project: data.projectId, ...query });
  if (!data.works && !data.characters.length && !data.photos.length) return { kind: "first", href: video() };
  const character = data.characters[0];
  if (character && !data.videos.length) return { kind: "character", name: character.name, href: video({ characterId: character.id }) };
  const withoutShort = data.videos.find((entry) => entry.finishedAt && !entry.hasShort);
  if (withoutShort) return { kind: "short", href: videoStopHref(withoutShort.id, "done") };
  const recent = data.videos.find((entry) => entry.series && entry.finishedAt && now - Date.parse(entry.finishedAt) >= 0 && now - Date.parse(entry.finishedAt) <= 14 * 86400000);
  if (recent?.series) return { kind: "series", href: video({ series: recent.series }) };
  const photo = data.photos.find((entry) => !entry.used);
  if (photo) return { kind: "photo", href: video({ ref: photo.id }) };
  const incomplete = data.characters.find((entry) => entry.incomplete);
  if (incomplete) return { kind: "views", name: incomplete.name, href: characterBuildHref(incomplete.id) };
}
