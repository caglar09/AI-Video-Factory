import { z } from "zod";
import { AgentModelOverrides } from "./models.ts";

const VIDEO_PRESET_IDS = ["youtube", "youtube-shorts", "instagram-reels", "tiktok"] as const;
export const VideoPresetIdSchema = z.enum(VIDEO_PRESET_IDS);
export type VideoPresetId = z.infer<typeof VideoPresetIdSchema>;

// YouTube yatay videoya ek dikey Short üretir; dikey platformlarda bu çıktı yinelenir.
export const VIDEO_PRESETS: Record<VideoPresetId, { aspectRatio: string; vertical: boolean; captions: boolean; short: boolean }> = {
  youtube: { aspectRatio: "16:9", vertical: false, captions: true, short: true },
  "youtube-shorts": { aspectRatio: "9:16", vertical: true, captions: true, short: false },
  "instagram-reels": { aspectRatio: "9:16", vertical: true, captions: true, short: false },
  tiktok: { aspectRatio: "9:16", vertical: true, captions: true, short: false },
} as const;

export const VideoWorkInput = z.object({
  episodeId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,120}$/),
  preset: VideoPresetIdSchema.optional(),
  characterIds: z.array(z.string().regex(/^[a-f0-9]{32}$/)).max(6).optional(),
  stylePack: z.string().min(1).optional(),
  lineStyle: z.enum(["outline", "flat", "sketch", "ink"]).optional(),
  projectCreatedForEpisode: z.boolean().optional(),
  migration: z.literal("phase7").optional(),
  providerId: z.string().optional(),
  agentModels: AgentModelOverrides.optional(),
});
export type VideoWorkInput = z.infer<typeof VideoWorkInput>;

export function videoPresetOf(value: unknown): VideoPresetId | undefined {
  const parsed = VideoPresetIdSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}
