import { expect, it } from "vitest";
import sharp from "sharp";
import { processGameAssetImage } from "../src/game-asset-transparency.ts";

const keyed = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFElEQVQImWP4z/D/PwgzgAmG//8BZawK9qbrAFoAAAAASUVORK5CYII=", "base64");
const alpha = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAE0lEQVQImWP4z8DAAMIQguH/fwAo6QT8hsFn7wAAAABJRU5ErkJggg==", "base64");

it("preserves real alpha and keys the configured background when alpha is absent", async () => {
  const original = await processGameAssetImage(alpha, { size: 2, backgroundColor: "#ff00ff" });
  const opaque = await sharp(keyed).removeAlpha().png().toBuffer();
  const removed = await processGameAssetImage(opaque, { size: 2, backgroundColor: "#ff00ff" });
  const first = await sharp(original.png).raw().toBuffer();
  const second = await sharp(removed.png).raw().toBuffer();
  expect(original.usedChromaKey).toBe(false);
  expect(removed.usedChromaKey).toBe(true);
  expect(first[3]).toBe(0);
  expect(second[3]).toBe(0);
  expect(second[15]).toBe(255);
});
