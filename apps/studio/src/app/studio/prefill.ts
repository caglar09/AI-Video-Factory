import type { PhotoValues } from "./types";

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item)) : []);

/** Önceki fotoğraf işinin girdisi panelin alanlarına ("Buna benzer üret", eski `fromWork` bağlantısı). */
export function photoValuesOf(input: Record<string, unknown>, refOf: (id: string) => PhotoValues["refs"][number] | undefined): Partial<PhotoValues> {
  const prompts = input.mode === "batch" ? strings(input.batchPrompts) : typeof input.prompt === "string" && input.prompt ? [input.prompt] : [];
  const characterIds = [...new Set([...(typeof input.characterId === "string" ? [input.characterId] : []), ...strings(input.characterIds)])];
  const aspect = input.aspectRatio === "16:9" || input.aspectRatio === "9:16" || input.aspectRatio === "1:1" ? input.aspectRatio : undefined;
  const size = input.sizePreset === "small" || input.sizePreset === "medium" || input.sizePreset === "large" ? input.sizePreset : undefined;
  const improveModel = (input.agentModels as Record<string, unknown> | undefined)?.["art-director"];
  return {
    ...(prompts.length ? { prompts } : {}),
    characterIds,
    refs: strings(input.referenceItemIds).flatMap((id) => refOf(id) ?? []),
    ...(aspect ? { aspect } : {}),
    ...(size ? { size } : {}),
    ...(typeof input.stylePackId === "string" ? { style: input.stylePackId } : {}),
    styleLock: input.styleLock === true,
    improve: input.improvePrompt === true,
    count: input.mode === "variations" && typeof input.count === "number" ? input.count : 1,
    limit: typeof input.budgetUsd === "number" ? String(input.budgetUsd) : "",
    model: typeof input.providerId === "string" ? input.providerId : "",
    backups: strings(input.fallbackProviderIds),
    improveModel: typeof improveModel === "string" ? improveModel : "",
  };
}
