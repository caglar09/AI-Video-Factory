import { isDrawnCharacter, type SharedCharacter } from "@ys/core";
import { STYLE_AUTO, STYLE_CUSTOM } from "@ys/core/styles";
import type { CharacterValues, GameAssetValues, Model3dValues, PhotoValues } from "./types";

/** Kendi stiliyle yapılmış iş aynı stille dolar; yoksa panel projenin ya da uygulamanın stilini alıp başka görünüm üretirdi. */
const ownStyleOf = (input: { customStyleId?: unknown }) => (typeof input.customStyleId === "string" && input.customStyleId ? { style: STYLE_CUSTOM, customStyleId: input.customStyleId } : undefined);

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
    ...(ownStyleOf(input) ?? (typeof input.stylePackId === "string" ? { style: input.stylePackId } : {})),
    styleLock: input.styleLock === true,
    // Önceki iş aynen yinelenir: seçili karakterin stili onun üstüne yazmaz.
    styleChosen: true,
    lockChosen: true,
    improve: input.improvePrompt === true,
    count: input.mode === "variations" && typeof input.count === "number" ? input.count : 1,
    limit: typeof input.budgetUsd === "number" ? String(input.budgetUsd) : "",
    model: typeof input.providerId === "string" ? input.providerId : "",
    backups: strings(input.fallbackProviderIds),
    improveModel: typeof improveModel === "string" ? improveModel : "",
  };
}

const textOf = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined);
const numberOf = (value: unknown): string | undefined => (typeof value === "number" && Number.isFinite(value) ? String(value) : undefined);

/** Önceki oyun varlığı işinin girdisi panelin alanlarına ("Buna benzer üret"). */
export function gameAssetValuesOf(input: Record<string, unknown>): Partial<GameAssetValues> {
  const names = strings(input.names);
  const assetType = input.assetType === "icon" || input.assetType === "item" || input.assetType === "tile" || input.assetType === "ui" ? input.assetType : undefined;
  const count = typeof input.count === "number" ? input.count : names.length;
  const size = numberOf(input.size), padding = numberOf(input.padding), extrude = numberOf(input.extrude), sheet = numberOf(input.atlasSize);
  return {
    names,
    styleChosen: true,
    ...(assetType ? { assetType } : {}),
    ...(ownStyleOf(input) ? { ...ownStyleOf(input), styleText: "" } : textOf(input.styleLockId) ? { style: textOf(input.styleLockId)!, styleText: "" } : textOf(input.styleDescription) ? { styleText: textOf(input.styleDescription)! } : {}),
    perItem: String(Math.max(1, Math.floor(count / Math.max(1, names.length)))),
    characterIds: [...new Set([...(typeof input.characterId === "string" ? [input.characterId] : []), ...strings(input.characterIds)])],
    ...(textOf(input.backgroundColor) ? { background: textOf(input.backgroundColor)! } : {}),
    description: textOf(input.description) ?? "",
    ...(size ? { size } : {}),
    ...(padding ? { padding } : {}),
    ...(extrude ? { extrude } : {}),
    ...(sheet ? { sheetSize: sheet } : {}),
    limit: typeof input.maxCostMicroUsd === "number" ? String(input.maxCostMicroUsd / 1_000_000) : "",
    model: textOf(input.providerId) ?? "",
    backups: strings(input.fallbackProviderIds),
  };
}

/** Önceki 3D işinin girdisi panelin alanlarına. */
export function model3dValuesOf(input: Record<string, unknown>, refOf: (id: string) => PhotoValues["refs"][number] | undefined): Partial<Model3dValues> {
  const designModel = (input.agentModels as Record<string, unknown> | undefined)?.["model3d-designer"];
  const reference = textOf(input.referenceItemId);
  return {
    ...(textOf(input.prompt) ? { prompt: textOf(input.prompt)! } : {}),
    refs: reference ? [refOf(reference)].flatMap((item) => item ?? []) : [],
    ...(ownStyleOf(input) ?? (textOf(input.stylePackId) ? { style: textOf(input.stylePackId)! } : {})),
    characterId: textOf(input.characterId) ?? "",
    designModel: textOf(designModel) ?? "",
  };
}

/** Önceki karakter işi ve kaydı panelin alanlarına ("Başka modelle dene"). */
export function characterValuesOf(input: Record<string, unknown>, record: { name: string; description: string; distinctive?: string[]; referenceItemIds?: string[]; stylePack?: string; customStyleId?: string; source?: SharedCharacter["source"] }, refOf: (id: string) => PhotoValues["refs"][number] | undefined): Partial<CharacterValues> {
  const slots = strings(input.slots);
  const models = (input.agentModels ?? {}) as Record<string, unknown>;
  return {
    name: record.name,
    description: record.description,
    distinctive: (record.distinctive ?? []).join(", "),
    refs: (record.referenceItemIds ?? []).flatMap((id) => refOf(id) ?? []),
    ...(ownStyleOf(input) ?? (textOf(input.stylePackId) ? { style: textOf(input.stylePackId)! } : ownStyleOf(record) ?? { style: textOf(record.stylePack) ?? STYLE_AUTO })),
    ...(Array.isArray(input.slots) ? { set: "custom" as const, slots } : { set: "full" as const }),
    // Çizim karakteri çizim olarak açılır: fotoğraf görünümü yalnız kendi onay adımından istenir.
    ...(record.source && isDrawnCharacter({ source: record.source }) ? { photo: false, drawn: true } : { photo: true, drawn: false }),
    limit: numberOf(input.budgetUsd) ?? "",
    model: textOf(input.providerId) ?? "",
    backups: strings(input.fallbackProviderIds),
    gateModel: textOf(models["asset-gate"]) ?? "",
    guessModel: textOf(models["asset-guess"]) ?? "",
  };
}

/** 01'deki örnekler (`example=1`): oyun varlığı üç öğe ve piksel stil, 3D tek tarif. */
export const gameExample = (items: string): Partial<GameAssetValues> => ({ names: items.split(", "), style: "pixel", styleText: "" });
export const modelExample = (prompt: string): Partial<Model3dValues> => ({ prompt });
