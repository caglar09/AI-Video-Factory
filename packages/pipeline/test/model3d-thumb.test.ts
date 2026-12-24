import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Model3dRecipe } from "@ys/core";
import { FsAssetStore } from "@ys/storage";
import sharp from "sharp";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { exportModel3dGlb } from "../src/model3d-glb.ts";
import { MODEL3D_THUMB, model3dThumbKey, model3dThumbnail, renderModel3dThumbnail } from "../src/model3d-thumb.ts";

const part = (name: string, kind: "box" | "sphere", color: string, x: number, scale = 1) => ({
  name, kind, color, roughness: 0.5, metalness: 0,
  position: { x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: scale, y: scale, z: scale },
});
const recipe = { title: "Tabure", summary: "Tabure", parts: [part("sol", "box", "#ff0000", -1), part("sag", "sphere", "#0000ff", 1)] } satisfies Model3dRecipe;

const pixels = async (png: Uint8Array) => sharp(png).raw().toBuffer({ resolveWithObject: true });
const at = (image: Awaited<ReturnType<typeof pixels>>, x: number, y: number) => [...image.data.subarray((y * image.info.width + x) * 4, (y * image.info.width + x) * 4 + 4)];

describe("3D model kart resmi", () => {
  it("parçaları renkleriyle, saydam zemine ve kadraja sığdırarak çizer", async () => {
    const image = await pixels(await renderModel3dThumbnail(await exportModel3dGlb(recipe)));
    expect(image.info).toMatchObject({ width: MODEL3D_THUMB.width, height: MODEL3D_THUMB.height, channels: 4 });
    expect(at(image, 0, 0)[3]).toBe(0);
    let red = 0, blue = 0;
    for (let i = 0; i < image.data.length; i += 4) {
      if (image.data[i + 3] !== 255) continue;
      if (image.data[i]! > 100 && image.data[i + 2]! < 40) red++;
      if (image.data[i + 2]! > 100 && image.data[i]! < 40) blue++;
    }
    expect(red).toBeGreaterThan(2000);
    expect(blue).toBeGreaterThan(2000);
  });

  it("indeksiz ağ, ters ölçek ve alanı sıfır üçgen de çizilir", async () => {
    const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: "#ffffff" }));
    mesh.scale.x = -1;
    const root = new THREE.Group().add(mesh);
    vi.stubGlobal("FileReader", class {
      result: ArrayBuffer | null = null;
      onloadend: (() => void) | null = null;
      readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then((buffer) => { this.result = buffer; this.onloadend?.(); }); }
    });
    const glb = await new GLTFExporter().parseAsync(root, { binary: true });
    vi.unstubAllGlobals();
    const image = await pixels(await renderModel3dThumbnail(new Uint8Array(glb as ArrayBuffer)));
    expect(image.data.some((value, i) => i % 4 === 3 && value === 255)).toBe(true);
  });

  it("resmi bir kez üretip depoya yazar; aynı anda gelen istekler tek çizim paylaşır", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-thumb-")));
    const hash = "a".repeat(64);
    const key = `gallery/blobs/${hash}.glb`;
    await store.put(key, await exportModel3dGlb(recipe));
    const put = vi.spyOn(store, "put");
    const [first, second] = await Promise.all([model3dThumbnail(store, key), model3dThumbnail(store, key)]);
    expect(first).toEqual(second);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]![0]).toBe(model3dThumbKey(hash));
    await store.delete(key);
    expect(Buffer.from((await model3dThumbnail(store, key))!)).toEqual(Buffer.from(first!));
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("3D model olmayan ya da bulunmayan anahtara resim vermez", async () => {
    const store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-thumb-")));
    expect(await model3dThumbnail(store, "gallery/blobs/x.png")).toBeUndefined();
    expect(await model3dThumbnail(store, `gallery/blobs/${"b".repeat(64)}.glb`)).toBeUndefined();
  });
});
