import { createHash } from "node:crypto";
import sharp from "sharp";
import { LocalizedError, msg, parseGameAssetProductionInput } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import { addGalleryItem, listGallery, type WorkState } from "./works.ts";

export interface GameAssetSpriteInput { name: string; width: number; height: number }
export interface GameAssetAtlasOptions { width: number; height: number; padding: number; extrude: number }
export interface PackedGameAssetSprite extends GameAssetSpriteInput {
  x: number;
  y: number;
  allocated: { x: number; y: number; width: number; height: number };
}
interface Rect { x: number; y: number; width: number; height: number }

const fits = (outer: Rect, inner: Rect) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
const intersects = (a: Rect, b: Rect) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

export function packGameAssetSprites(sprites: GameAssetSpriteInput[], options: GameAssetAtlasOptions): PackedGameAssetSprite[] {
  const { width, height, padding, extrude } = options;
  if (![width, height].every((value) => Number.isInteger(value) && value > 0) || ![padding, extrude].every((value) => Number.isInteger(value) && value >= 0)) {
    throw new LocalizedError(msg("err.gameAsset.atlasSettings"));
  }
  const ordered = sprites.map((sprite, index) => ({ ...sprite, index })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : a.index - b.index);
  let free: Rect[] = [{ x: 0, y: 0, width, height }];
  const packed: PackedGameAssetSprite[] = [];
  const margin = padding + extrude;
  for (const sprite of ordered) {
    if (!sprite.name || !Number.isInteger(sprite.width) || !Number.isInteger(sprite.height) || sprite.width < 1 || sprite.height < 1) {
      throw new LocalizedError(msg("err.gameAsset.atlasSettings"));
    }
    const rect = { x: 0, y: 0, width: sprite.width + margin * 2, height: sprite.height + margin * 2 };
    let best: { rect: Rect; short: number; long: number } | undefined;
    for (let index = 0; index < free.length; index++) {
      const space = free[index]!;
      if (rect.width > space.width || rect.height > space.height) continue;
      const dw = space.width - rect.width;
      const dh = space.height - rect.height;
      const candidate = { rect: { x: space.x, y: space.y, width: rect.width, height: rect.height }, short: Math.min(dw, dh), long: Math.max(dw, dh) };
      if (!best || candidate.short < best.short || (candidate.short === best.short && candidate.long < best.long)) best = candidate;
    }
    if (!best) throw new LocalizedError(msg("err.gameAsset.atlasOverflow", { name: sprite.name, width, height }));
    const placed = best.rect;
    packed.push({ name: sprite.name, width: sprite.width, height: sprite.height, x: placed.x + margin, y: placed.y + margin, allocated: placed });
    const next: Rect[] = [];
    for (const space of free) {
      if (!intersects(space, placed)) { next.push(space); continue; }
      if (placed.x > space.x) next.push({ x: space.x, y: space.y, width: placed.x - space.x, height: space.height });
      if (placed.x + placed.width < space.x + space.width) next.push({ x: placed.x + placed.width, y: space.y, width: space.x + space.width - placed.x - placed.width, height: space.height });
      if (placed.y > space.y) next.push({ x: space.x, y: space.y, width: space.width, height: placed.y - space.y });
      if (placed.y + placed.height < space.y + space.height) next.push({ x: space.x, y: placed.y + placed.height, width: space.width, height: space.y + space.height - placed.y - placed.height });
    }
    free = next.filter((rect, index) => !next.some((other, otherIndex) => otherIndex !== index && fits(other, rect)));
  }
  return packed;
}

interface SpriteSource { name: string; sourceGalleryId: string; pixels: Buffer; width: number; height: number }
const json = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

async function spriteSources(store: AssetStore, state: WorkState): Promise<SpriteSource[]> {
  const input = parseGameAssetProductionInput(state.input);
  if (!state.approved.review) throw new LocalizedError(msg("err.gameAsset.atlasApproval"));
  const all = state.items ?? [];
  const nameFor = (index: number) => input.names[((index % input.names.length) + input.names.length) % input.names.length] ?? `Öğe ${String(index)}`;
  // Öğe öğe onayda işaretlenmeyenler tek sayfaya girmez; kusurlu ya da eksik olmaları kalanları durdurmaz.
  const items = all.filter((item) => !item.excluded);
  const missing = Array.from({ length: input.count }, (_, index) => all.some((item) => item.index === index) ? undefined : nameFor(index)).filter((name): name is string => !!name);
  const invalid = items.filter((item) => !Number.isInteger(item.index) || item.index < 0 || item.index >= input.count || item.status !== "done" || !item.transparencyKey || (item.transparencyStatus === "review" && !item.userAccepted)).map((item) => nameFor(item.index));
  const duplicates = items.filter((item, index) => items.findIndex((other) => other.index === item.index) !== index).map((item) => nameFor(item.index));
  const invalidNames = [...new Set([...missing, ...invalid, ...duplicates])];
  if (invalidNames.length) throw new LocalizedError(msg("err.gameAsset.atlasItems", { names: invalidNames.join(", ") }));
  if (!items.length) throw new LocalizedError(msg("err.gameAsset.noneSelected"));
  const gallery = await listGallery(store, { kind: "game-asset", sourceProjectId: state.projectId, workId: state.id });
  const sources: SpriteSource[] = [];
  for (const item of items) {
    const preview = gallery.find((candidate) => candidate.key === item.transparencyKey && candidate.source.workId === state.id && candidate.source.stage === "transparency" && candidate.tags.includes(`index:${item.index}`));
    const bytes = preview && await store.get(preview.key);
    const name = nameFor(item.index);
    if (!preview || !bytes) throw new LocalizedError(msg("err.gameAsset.atlasItems", { names: name }));
    const decoded = await sharp(bytes, { limitInputPixels: 16_777_216 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (decoded.info.channels !== 4 || decoded.info.width > input.size || decoded.info.height > input.size) throw new LocalizedError(msg("err.gameAsset.atlasItems", { names: name }));
    sources.push({ name, sourceGalleryId: preview.id, pixels: decoded.data, width: decoded.info.width, height: decoded.info.height });
  }
  return sources;
}

async function composeSheet(sources: SpriteSource[], placements: PackedGameAssetSprite[], options: GameAssetAtlasOptions) {
  const pixels = Buffer.alloc(options.width * options.height * 4);
  for (let index = 0; index < sources.length; index++) {
    const source = sources[index]!;
    const { width, height } = source;
    const placed = placements[index]!;
    const x0 = placed.x - options.extrude;
    const y0 = placed.y - options.extrude;
    for (let y = 0; y < height + options.extrude * 2; y++) for (let x = 0; x < width + options.extrude * 2; x++) {
      const sx = Math.max(0, Math.min(width - 1, x - options.extrude));
      const sy = Math.max(0, Math.min(height - 1, y - options.extrude));
      const from = (sy * width + sx) * 4;
      const to = ((y0 + y) * options.width + x0 + x) * 4;
      source.pixels.copy(pixels, to, from, from + 4);
    }
  }
  const sheet = new Uint8Array(await sharp(pixels, { raw: { width: options.width, height: options.height, channels: 4 } }).png().toBuffer());
  const preview = new Uint8Array(await sharp(sheet).resize({ width: Math.min(512, options.width), height: Math.min(512, options.height), fit: "inside", withoutEnlargement: true }).png().toBuffer());
  return { sheet, preview };
}

export async function createGameAssetAtlas(store: AssetStore, state: WorkState): Promise<void> {
  const input = parseGameAssetProductionInput(state.input);
  const sources = (await spriteSources(store, state)).map((source, index) => ({ ...source, index }))
    .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : a.index - b.index);
  const placements = packGameAssetSprites(sources.map(({ name, width, height }) => ({ name, width, height })), {
    width: input.atlasSize, height: input.atlasSize, padding: input.padding, extrude: input.extrude,
  });
  const signature = hash(JSON.stringify({ workId: state.id, size: input.atlasSize, padding: input.padding, extrude: input.extrude, sprites: placements.map((sprite, index) => ({ ...sprite, sourceGalleryId: sources[index]!.sourceGalleryId })) }));
  const atlasId = signature.slice(0, 16);
  const frameNames = new Set<string>();
  const reservedNames = new Set(placements.map((sprite) => sprite.name));
  const frames = Object.fromEntries(placements.map((sprite, index) => {
    let frameName = sprite.name;
    let suffix = 2;
    while (frameNames.has(frameName) || (frameName !== sprite.name && reservedNames.has(frameName))) frameName = `${sprite.name}#${suffix++}`;
    frameNames.add(frameName);
    return [frameName, {
      frame: { x: sprite.x, y: sprite.y, w: sprite.width, h: sprite.height },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: sprite.width, h: sprite.height },
      sourceSize: { w: sprite.width, h: sprite.height },
      name: sprite.name,
      sourceGalleryId: sources[index]!.sourceGalleryId,
    }];
  }));
  const manifest = { frames, meta: { app: "AI Video Factory", version: "1.0", image: "sheet.png", format: "RGBA8888", size: { w: input.atlasSize, h: input.atlasSize }, scale: "1" } };
  const { sheet, preview } = await composeSheet(sources, placements, { width: input.atlasSize, height: input.atlasSize, padding: input.padding, extrude: input.extrude });
  const base = `projects/${state.projectId}/works/${state.id}/atlas/${atlasId}`;
  const manifestKey = `${base}/manifest.json`;
  const sheetKey = `${base}/sheet.png`;
  const previewKey = `${base}/preview.png`;
  await store.put(manifestKey, json(manifest), "application/json");
  await store.put(sheetKey, sheet, "image/png");
  await store.put(previewKey, preview, "image/png");
  state.input.atlasId = atlasId;
  state.input.atlasManifestKey = manifestKey;
  state.input.atlasSheetKey = sheetKey;
  state.input.atlasPreviewKey = previewKey;
  const gallery = await listGallery(store, { kind: "game-asset", sourceProjectId: state.projectId, workId: state.id });
  const tag = `atlas:${atlasId}`;
  if (!gallery.some((item) => item.source.workId === state.id && item.source.stage === "atlas" && item.tags.includes(tag) && item.tags.includes("atlas:sheet"))) {
    await addGalleryItem(store, sheet, { media: "atlas", mimeType: "image/png", source: { kind: "game-asset", projectId: state.projectId, workId: state.id, stage: "atlas" }, title: `${atlasId} atlas`, characterIds: [], tags: ["game-asset", tag, "atlas:sheet"] });
  }
  if (!gallery.some((item) => item.source.workId === state.id && item.source.stage === "atlas" && item.tags.includes(tag) && item.tags.includes("atlas:preview"))) {
    await addGalleryItem(store, preview, { media: "image", mimeType: "image/png", source: { kind: "game-asset", projectId: state.projectId, workId: state.id, stage: "atlas" }, title: `${atlasId} preview`, characterIds: [], tags: ["game-asset", tag, "atlas:preview"] });
  }
}
