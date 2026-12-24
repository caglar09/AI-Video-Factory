import type { AssetStore } from "@ys/storage";
import sharp from "sharp";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/**
 * 3D modelin kart resmi: GLB sunucuda WebGL'siz, küçük bir yazılım çizicisiyle (dik izdüşüm, derinlik tamponu, düz
 * gölgeleme) PNG'ye çizilir. Modeller yalnız düz renkli ilkellerden oluşur, doku yoktur. Resim bir kez üretilir ve
 * depoda saklanır; eski modeller de ilk istekte aynı yoldan resim alır.
 */

export const MODEL3D_THUMB = { width: 640, height: 480, scale: 2, margin: 0.08 } as const;

// Göstericinin açılış açısı ve ışıklarıyla aynı yönler (`model3d-viewer.tsx`).
const VIEW = new THREE.Vector3(0.7, 0.5, 0.85).normalize();
const KEY = new THREE.Vector3(3, 5, 4).normalize();
const FILL = new THREE.Vector3(-3, 2, -3).normalize();

/** Depodaki GLB anahtarının içerik özeti; başka bir anahtar 3D model dosyası sayılmaz. */
const BLOB = /^gallery\/blobs\/([a-f0-9]{64})\.glb$/;

/** Çizim değişirse sürüm artırılır: eski resimler yeniden üretilir. */
export const model3dThumbKey = (hash: string) => `gallery/thumbs/${hash}.v1.png`;

interface Triangle { points: THREE.Vector3[]; color: [number, number, number] }

async function trianglesOf(glb: Uint8Array): Promise<Triangle[]> {
  const gltf = await new GLTFLoader().parseAsync(new Uint8Array(glb).buffer, "");
  gltf.scene.updateMatrixWorld(true);
  const right = new THREE.Vector3(0, 1, 0).cross(VIEW).normalize();
  const up = VIEW.clone().cross(right);
  const triangles: Triangle[] = [];
  gltf.scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const position = object.geometry.getAttribute("position");
    const index = object.geometry.getIndex();
    const base = (object.material as THREE.MeshStandardMaterial).color;
    const count = index ? index.count : position.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const world = [0, 1, 2].map((corner) => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i + corner) : i + corner).applyMatrix4(object.matrixWorld));
      const normal = world[1]!.clone().sub(world[0]!).cross(world[2]!.clone().sub(world[0]!)).normalize();
      // Arkadan görünen yüz de bize bakıyormuş gibi aydınlatılır (ters ölçek sargıyı çevirir).
      if (normal.dot(VIEW) < 0) normal.negate();
      const light = 0.4 + 0.55 * Math.max(0, normal.dot(KEY)) + 0.2 * Math.max(0, normal.dot(FILL));
      const { r, g, b } = new THREE.Color().copy(base).multiplyScalar(light).convertLinearToSRGB();
      triangles.push({
        points: world.map((point) => new THREE.Vector3(point.dot(right), -point.dot(up), point.dot(VIEW))),
        color: [r, g, b].map((value) => Math.round(Math.min(1, value) * 255)) as [number, number, number],
      });
    }
  });
  return triangles;
}

const edge = (a: THREE.Vector3, b: THREE.Vector3, x: number, y: number) => (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);

/** GLB baytlarını saydam zeminli PNG'ye çizer; model kadraja ortalanır. */
export async function renderModel3dThumbnail(glb: Uint8Array): Promise<Uint8Array> {
  const triangles = await trianglesOf(glb);
  const width = MODEL3D_THUMB.width * MODEL3D_THUMB.scale;
  const height = MODEL3D_THUMB.height * MODEL3D_THUMB.scale;
  const pixels = Buffer.alloc(width * height * 4);
  const depth = new Float32Array(width * height).fill(-Infinity);
  const box = new THREE.Box3();
  for (const triangle of triangles) for (const point of triangle.points) box.expandByPoint(point);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const room = 1 - MODEL3D_THUMB.margin * 2;
  const zoom = Math.min((width * room) / size.x, (height * room) / size.y);

  for (const { points, color } of triangles) {
    const [a, b, c] = points.map((point) => new THREE.Vector3((point.x - center.x) * zoom + width / 2, (point.y - center.y) * zoom + height / 2, point.z)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const area = edge(a, b, c.x, c.y);
    if (!area) continue;
    for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))); y <= Math.min(height - 1, Math.ceil(Math.max(a.y, b.y, c.y))); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))); x <= Math.min(width - 1, Math.ceil(Math.max(a.x, b.x, c.x))); x++) {
        const u = edge(b, c, x + 0.5, y + 0.5) / area;
        const v = edge(c, a, x + 0.5, y + 0.5) / area;
        const w = 1 - u - v;
        if (u < 0 || v < 0 || w < 0) continue;
        const z = u * a.z + v * b.z + w * c.z;
        const at = y * width + x;
        if (z <= depth[at]!) continue;
        depth[at] = z;
        pixels.set([...color, 255], at * 4);
      }
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 4 } }).resize(MODEL3D_THUMB.width, MODEL3D_THUMB.height).png().toBuffer();
}

/** Aynı resim aynı anda iki kez çizilmesin. */
const drawing = new Map<string, Promise<Uint8Array>>();

/** Galerideki GLB anahtarının resmi: depoda varsa okunur, yoksa bir kez çizilip saklanır. Model yoksa `undefined`. */
export async function model3dThumbnail(store: AssetStore, key: string): Promise<Uint8Array | undefined> {
  const hash = BLOB.exec(key)?.[1];
  if (!hash) return undefined;
  const target = model3dThumbKey(hash);
  const saved = await store.get(target);
  if (saved) return saved;
  const glb = await store.get(key);
  if (!glb) return undefined;
  let pending = drawing.get(target);
  if (!pending) {
    pending = renderModel3dThumbnail(glb)
      .then(async (png) => {
        await store.put(target, png, "image/png");
        return png;
      })
      .finally(() => drawing.delete(target));
    drawing.set(target, pending);
  }
  return pending;
}
