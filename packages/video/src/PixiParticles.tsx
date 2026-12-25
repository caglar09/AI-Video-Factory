import { Application, Graphics } from "pixi.js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { continueRender, delayRender, useCurrentFrame, useVideoConfig } from "remotion";
import { drawShapes, particleFrame, type EffectLayout, type ParticleKind, type Pen } from "./particles.ts";

/**
 * Parçacıklı atmosferi PixiJS (WebGL) ile çizer. Pixi'nin kendi saati kapalıdır: her Remotion karesinde sahne
 * `particleFrame`'den yeniden çizilir ve elle render edilir, kare yalnız zamana bağlıdır. Pixi hazırlanana kadar render
 * bekletilir; WebGL açılamazsa ya da bağlam kaybolursa katman boş ve saydam kalır (atmosfer yüzünden bölüm render'ı
 * düşmesin, sahne de örtülmesin).
 *
 * Her uygulama kendi tuvalini açar: Pixi'nin destroy() çağrısı tuvalin WebGL bağlamını düşürür (loseContext). Tuval ortak
 * olunca, efekt iki kez çalıştığında (geliştirme kipi) ilk uygulamanın yok edilmesi ikincinin bağlamını da düşürüyordu;
 * bağlamı kayıp tuval Stüdyo oynatıcısında arka planı örtüyordu.
 */
export function PixiParticles({ kind, seed, size, time, tint, layout }: { kind: ParticleKind; seed: string; size?: readonly [number, number]; time?: number; tint?: number; layout?: EffectLayout }) {
  const frame = useCurrentFrame();
  const config = useVideoConfig();
  const { fps } = config;
  // Vektör sahnede katman 1920×1080 sahne tuvalinin içindedir (dikey videoda da): parçacıklar o boyda hesaplanır.
  const [width, height] = size ?? [config.width, config.height];
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState<{ app: Application; pen: Graphics }>();
  const [handle] = useState(() => delayRender(`pixi ${kind}`));

  useEffect(() => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.style.cssText = "position: absolute; inset: 0; width: 100%; height: 100%";
    canvas.addEventListener("webglcontextlost", () => (canvas.style.visibility = "hidden"));
    canvas.addEventListener("webglcontextrestored", () => (canvas.style.visibility = ""));
    box.current!.append(canvas);
    const app = new Application();
    let live = true;
    let started = false;
    app
      .init({
        canvas,
        width,
        height,
        backgroundAlpha: 0,
        antialias: true,
        autoStart: false,
        sharedTicker: false,
        preference: "webgl",
        preserveDrawingBuffer: true,
        resolution: 1,
      })
      .then(
        () => {
          started = true;
          if (!live) {
            app.destroy();
            return;
          }
          const pen = new Graphics();
          app.stage.addChild(pen);
          setReady({ app, pen });
        },
        () => continueRender(handle),
      );
    return () => {
      live = false;
      canvas.remove();
      // Yok edilen uygulamaya yeniden çizilmesin (efekt yeniden çalışırken durum korunur).
      setReady(undefined);
      if (started) app.destroy();
    };
  }, [width, height, handle]);

  useLayoutEffect(() => {
    if (!ready) return;
    const f = particleFrame(kind, seed, time ?? frame / fps, width, height, tint, layout);
    ready.pen.blendMode = f.blend;
    drawShapes(ready.pen as unknown as Pen, f.shapes);
    ready.app.render();
    continueRender(handle);
  }, [ready, kind, seed, frame, fps, width, height, handle, time, tint, layout]);

  return <div ref={box} style={{ position: "absolute", inset: 0 }} />;
}
