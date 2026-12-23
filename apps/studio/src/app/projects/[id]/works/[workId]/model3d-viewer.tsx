"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { useI18n } from "../../../../locale-provider";

function disposeScene(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const material of materials) material.dispose();
    }
  });
}

/** Gösterideki o anki görüntüyü PNG veri adresi olarak verir (sonuç ekranının "Bu açıyı videoda kullan"ı, F11). */
export type Model3dGrab = { current: (() => string) | undefined };

/**
 * İkili GLB dosyasını tarayıcıda GLTFLoader ve OrbitControls ile döndürülebilir sahne olarak çizer. `grab` verilirse
 * sahne kurulunca içine o anki açıyı resme çeviren işlev yazılır; sahne kalkınca silinir.
 */
export default function Model3dViewer({ url, title, grab }: { url: string; title: string; grab?: Model3dGrab }) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const resetRef = useRef<(() => void) | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const container = containerRef.current!;
    const controller = new AbortController();
    setLoading(true);
    setError("");

    let rafId = 0;
    let renderer: THREE.WebGLRenderer | undefined;
    let controls: OrbitControls | undefined;
    let observer: ResizeObserver | undefined;
    const scene = new THREE.Scene();

    try {
      const width = container.clientWidth || 640;
      const height = container.clientHeight || 384;
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height);
      container.replaceChildren(renderer.domElement);

      const camera = new THREE.PerspectiveCamera(45, width / height, 0.05, 100);
      camera.position.set(1.8, 1.4, 2.2);

      const ambient = new THREE.AmbientLight(0xffffff, 0.9);
      const key = new THREE.DirectionalLight(0xfff4e6, 1.4);
      key.position.set(3, 5, 4);
      const fill = new THREE.DirectionalLight(0xcce0ff, 0.6);
      fill.position.set(-3, 2, -3);
      scene.add(ambient, key, fill);

      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;

      const activeRenderer = renderer;
      const activeControls = controls;
      // Çizim tamponu her karede silinir: resim aynı adımda yeniden çizilip hemen okunur.
      if (grab) grab.current = () => { activeRenderer.render(scene, camera); return activeRenderer.domElement.toDataURL("image/png"); };

      const frameCamera = (targetObj: THREE.Object3D) => {
        const box = new THREE.Box3().setFromObject(targetObj);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const dist = Math.max(size.length(), 1) * 1.35;
        activeControls.target.copy(center);
        camera.position.set(center.x + dist * 0.7, center.y + dist * 0.5, center.z + dist * 0.85);
        activeControls.update();
      };

      const renderLoop = () => {
        activeControls.update();
        activeRenderer.render(scene, camera);
        rafId = window.requestAnimationFrame(renderLoop);
      };
      rafId = window.requestAnimationFrame(renderLoop);

      observer = new ResizeObserver(() => {
        const nextW = container.clientWidth || 640;
        const nextH = container.clientHeight || 384;
        camera.aspect = nextW / nextH;
        camera.updateProjectionMatrix();
        activeRenderer.setSize(nextW, nextH);
      });
      observer.observe(container);

      void (async () => {
        try {
          const response = await fetch(url, { signal: controller.signal });
          if (!response.ok) throw new Error(t("model3d.previewError"));
          const buffer = await response.arrayBuffer();
          if (controller.signal.aborted) return;
          const gltf = await new GLTFLoader().parseAsync(buffer, "");
          if (controller.signal.aborted) return;
          scene.add(gltf.scene);
          frameCamera(gltf.scene);
          resetRef.current = () => frameCamera(gltf.scene);
          setLoading(false);
        } catch {
          if (!controller.signal.aborted) {
            setError(t("model3d.previewError"));
            setLoading(false);
          }
        }
      })();
    } catch {
      setError(t("model3d.previewError"));
      setLoading(false);
    }

    return () => {
      controller.abort();
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      controls?.dispose();
      disposeScene(scene);
      renderer?.dispose();
      resetRef.current = undefined;
      if (grab) grab.current = undefined;
    };
  }, [url, t, grab]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{t("model3d.previewTitle")}</h2>
          <p className="text-xs text-muted">{t("model3d.previewHint")}</p>
        </div>
        <button type="button" className="btn-ghost px-3 py-1.5 text-xs" onClick={() => resetRef.current?.()}>
          {t("model3d.resetCamera")}
        </button>
      </div>
      <div ref={containerRef} role="img" aria-label={title} className="h-96 w-full overflow-hidden rounded-xl border border-line bg-black/25" />
      {loading && <p className="text-sm text-muted">{t("model3d.previewLoading")}</p>}
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</p>}
    </div>
  );
}
