import { expect, it } from "vitest";
import sharp from "sharp";
import { processGameAssetImage } from "../src/game-asset-transparency.ts";

const keyed = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFElEQVQImWP4z/D/PwgzgAmG//8BZawK9qbrAFoAAAAASUVORK5CYII=", "base64");
const alpha = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAE0lEQVQImWP4z8DAAMIQguH/fwAo6QT8hsFn7wAAAABJRU5ErkJggg==", "base64");

it("preserves real alpha and keys the configured background when alpha is absent", async () => {
  const original = await processGameAssetImage(alpha, { size: 2, backgroundColor: "#ff00ff" });
  const opaque = await sharp(Buffer.from([255, 0, 255, 255, 24, 255, 30, 80, 140, 30, 80, 140]), { raw: { width: 2, height: 2, channels: 3 } }).png().toBuffer();
  const removed = await processGameAssetImage(opaque, { size: 2, backgroundColor: "#ff00ff" });
  const first = await sharp(original.png).raw().toBuffer();
  const second = await sharp(removed.png).raw().toBuffer();
  expect(original.usedChromaKey).toBe(false);
  expect(removed.usedChromaKey).toBe(true);
  expect(first[3]).toBe(0);
  expect(second[3]).toBe(0);
  expect(second[15]).toBe(255);
});

it("keys opaque RGBA images because their alpha channel contains no transparency", async () => {
  const pixels = Buffer.from([
    255, 0, 255, 255, 30, 80, 140, 255,
    30, 80, 140, 255, 30, 80, 140, 255,
  ]);
  const rgba = await sharp(pixels, { raw: { width: 2, height: 2, channels: 4 } }).png().toBuffer();
  const result = await processGameAssetImage(rgba, { size: 2, backgroundColor: "#ff00ff" });
  expect(result.usedChromaKey).toBe(true);
  expect((await sharp(result.png).ensureAlpha().raw().toBuffer())[3]).toBe(0);
});

it("uses chroma-key mode to override existing alpha while auto preserves it", async () => {
  const pixels = Buffer.from([
    255, 0, 255, 255, 40, 80, 120, 255,
    0, 0, 0, 0, 40, 80, 120, 255,
  ]);
  const rgba = await sharp(pixels, { raw: { width: 2, height: 2, channels: 4 } }).png().toBuffer();
  const auto = await processGameAssetImage(rgba, { size: 2, backgroundColor: "#ff00ff" });
  const forced = await processGameAssetImage(rgba, { size: 2, backgroundColor: "#ff00ff", backgroundMode: "chroma-key" });
  expect(auto.usedChromaKey).toBe(false);
  expect(forced.usedChromaKey).toBe(true);
  expect((await sharp(auto.png).ensureAlpha().raw().toBuffer())[3]).toBe(255);
  expect((await sharp(forced.png).ensureAlpha().raw().toBuffer())[3]).toBe(0);
});

it("keeps near-magenta pink-purple subjects outside the key range opaque", async () => {
  const rgb = await sharp(Buffer.from([255, 80, 220]), { raw: { width: 1, height: 1, channels: 3 } }).png().toBuffer();
  const result = await processGameAssetImage(rgb, { size: 1, backgroundColor: "#ff00ff" });
  expect((await sharp(result.png).ensureAlpha().raw().toBuffer())[3]).toBe(255);
});

it("reports transparent, haloed, and invalid inputs for human review", async () => {
  await expect(processGameAssetImage(keyed, { size: 0, backgroundColor: "#ff00ff" })).rejects.toThrow("Invalid image processing options");
  await expect(processGameAssetImage(keyed, { size: 2, backgroundColor: "#ff00ff", backgroundMode: "invalid" as never })).rejects.toThrow("Invalid image processing options");
  const empty = await sharp(Buffer.alloc(2 * 2 * 4), { raw: { width: 2, height: 2, channels: 4 } }).png().toBuffer();
  const halo = await sharp(Buffer.from([255, 0, 255, 255, 255, 0, 255, 128, 20, 50, 90, 255, 20, 50, 90, 255]), { raw: { width: 2, height: 2, channels: 4 } }).png().toBuffer();
  const low = await processGameAssetImage(empty, { size: 2, backgroundColor: "#ff00ff" });
  const edge = await processGameAssetImage(halo, { size: 2, backgroundColor: "#ff00ff" });
  expect(low.issues).toContain("low-alpha");
  expect(edge.usedChromaKey).toBe(false);
  expect(edge.issues).toContain("halo");
});
