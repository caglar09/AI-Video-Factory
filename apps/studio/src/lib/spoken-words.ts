import type { Timeline } from "@ys/core";

/** Altyazıdaki kelimeler: altyazı gömülmese de (`captions` boş) anlatımın kelimeleri (`speech`) kalır. Eski kayıtta yalnız altyazı vardır. */
export const spokenWords = (timeline: Partial<Pick<Timeline, "captions" | "speech">>): Timeline["captions"] =>
  timeline.speech?.length ? timeline.speech : (timeline.captions ?? []);
