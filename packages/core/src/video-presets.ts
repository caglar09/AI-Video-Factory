export const VIDEO_PRESETS = {
  youtube: { aspectRatio: "16:9", vertical: false, captions: true, short: false },
  "youtube-shorts": { aspectRatio: "9:16", vertical: true, captions: true, short: false },
  "instagram-reels": { aspectRatio: "9:16", vertical: true, captions: true, short: false },
  tiktok: { aspectRatio: "9:16", vertical: true, captions: true, short: false },
} as const;

export type VideoPresetId = keyof typeof VIDEO_PRESETS;

export function videoPresetOf(value: unknown): VideoPresetId | undefined {
  return typeof value === "string" && Object.hasOwn(VIDEO_PRESETS, value) ? value as VideoPresetId : undefined;
}
