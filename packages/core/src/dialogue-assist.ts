import { z } from "zod";
import { DIALOGUE_LIMITS as LIMIT, LANG_KEY, VoicePick } from "./dialogue.ts";
import { SeriesTempo } from "./series.ts";

const nonblank = (max: number) => z.string().trim().min(1).max(max);
const id = nonblank(20).regex(/^[a-z0-9_-]+$/i);
const speaker = z.object({ id, name: nonblank(LIMIT.nameMax), role: z.string().max(300).optional(), character: z.string().max(64).optional(), voice: VoicePick.optional() });
const line = z.object({ id, speaker: id, text: z.string().max(LIMIT.textMax).refine((value) => value.trim().length > 0), note: z.string().max(LIMIT.noteMax).optional() });
export const DialogueAssistSchema = z.object({
  mode: z.enum(["compose", "revise"]), request: nonblank(10000), seriesId: z.string().optional(),
  speakers: z.array(speaker).min(1).max(LIMIT.speakers).optional(), lang: z.string().regex(LANG_KEY).optional(),
  noteLang: z.string().regex(LANG_KEY), targetSec: z.number().finite().min(5).max(1800),
  location: z.string().max(LIMIT.locationMax).optional(), tempo: SeriesTempo.optional(),
  lines: z.array(line).min(1).max(LIMIT.lines).optional(), selectedIds: z.array(id).max(LIMIT.lines).optional(),
});
