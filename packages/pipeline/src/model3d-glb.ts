import { LocalizedError, Model3dRecipe, msg, type Model3dPrimitiveKind } from "@ys/core";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

const GLB_MAGIC = 0x46546c67; // "glTF" (little-endian)
const GLB_VERSION = 2;

/** Her ilkel tür için birim boyutlu geometri kurucusu; ölçek doğrudan metre cinsinden boyut verir. */
const GEOMETRY_BUILDERS: Record<Model3dPrimitiveKind, () => THREE.BufferGeometry> = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
  sphere: () => new THREE.SphereGeometry(0.5, 24, 16),
  cone: () => new THREE.ConeGeometry(0.5, 1, 24),
  torus: () => new THREE.TorusGeometry(0.38, 0.12, 16, 32),
};

/** Doğrulanmış ilkel tarifinden Three.js sahne kökü kurar; model kodu hiç çalışmaz. */
export function buildModel3dScene(recipe: Model3dRecipe): THREE.Group {
  const valid = Model3dRecipe.parse(recipe);
  const root = new THREE.Group();
  root.name = "model3d";
  const groups = new Map<string, THREE.Group>();

  for (const part of valid.parts) {
    const geometry = GEOMETRY_BUILDERS[part.kind]();
    const material = new THREE.MeshStandardMaterial({
      color: part.color,
      roughness: part.roughness,
      metalness: part.metalness,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = part.name;
    mesh.position.set(part.position.x, part.position.y, part.position.z);
    mesh.rotation.set(part.rotation.x, part.rotation.y, part.rotation.z);
    mesh.scale.set(part.scale.x, part.scale.y, part.scale.z);

    if (part.group) {
      let group = groups.get(part.group);
      if (!group) {
        group = new THREE.Group();
        group.name = part.group;
        groups.set(part.group, group);
        root.add(group);
      }
      group.add(mesh);
    } else {
      root.add(mesh);
    }
  }

  return root;
}

/** Kurulan sahnedeki tüm geometri ve materyalleri serbest bırakır. */
export function disposeModel3dScene(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
}

/** İkili GLB başlığını (magic, sürüm 2 ve toplam uzunluk) doğrular. */
export function isValidGlb(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0, true) === GLB_MAGIC && view.getUint32(4, true) === GLB_VERSION && view.getUint32(8, true) === bytes.byteLength;
}

let fileReaderRefCount = 0;
let fileReaderInstalledByUs = false;

async function withNodeFileReader<T>(run: () => Promise<T>): Promise<T> {
  if (fileReaderRefCount === 0 && typeof globalThis.FileReader === "undefined") {
    // Node içinde GLTFExporter binary çıktı yazarken FileReader.readAsArrayBuffer bekler; eşzamanlı çağrılarda sayaçla korunur.
    fileReaderInstalledByUs = true;
    globalThis.FileReader = class {
      result: ArrayBuffer | null = null;
      onloadend: (() => void) | null = null;
      readAsArrayBuffer(blob: Blob): void {
        void blob.arrayBuffer().then((buffer) => {
          this.result = buffer;
          this.onloadend?.();
        });
      }
    } as unknown as typeof FileReader;
  }
  fileReaderRefCount++;
  try {
    return await run();
  } finally {
    fileReaderRefCount--;
    if (fileReaderRefCount === 0 && fileReaderInstalledByUs) {
      fileReaderInstalledByUs = false;
      delete (globalThis as { FileReader?: typeof FileReader }).FileReader;
    }
  }
}

/** Tarayıcı olmadan Node içinde tarifi ikili `.glb` baytlarına dışa aktarır. */
export async function exportModel3dGlb(recipe: Model3dRecipe): Promise<Uint8Array> {
  const root = buildModel3dScene(recipe);
  try {
    const raw = await withNodeFileReader(() => new GLTFExporter().parseAsync(root, { binary: true }));
    const bytes = raw instanceof ArrayBuffer ? new Uint8Array(raw) : new Uint8Array();
    if (!isValidGlb(bytes)) throw new LocalizedError(msg("err.model3d.outputInvalid"));
    return bytes;
  } finally {
    disposeModel3dScene(root);
  }
}
