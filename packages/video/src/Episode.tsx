import { MATH_BOARD, VERTICAL_SAFE, fontFamily, renderTypography, typographyPair, type Typography, type Timeline } from "@ys/core";
import { TypographyFonts } from "./TypographyFonts.tsx";
import { useMemo, type ReactNode } from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { Ambience } from "./Ambience.tsx";
import { captionPages, cutLook, cutsOf, dominantVisual, type Cut } from "./cut.ts";
import { captionBand } from "./dialogue-regions.ts";
import { stageFit, VectorScene } from "./Vector.tsx";
import { Overlays } from "./Overlays.tsx";
import { ScreenElements } from "./ScreenElements.tsx";
import { FilmScene } from "./motion-film/Film.tsx";

export type EpisodeProps = { timeline: Timeline };

type Visual = Timeline["visuals"][number];

/** http(s) ise olduğu gibi, değilse render klasörünün public/ dizininden. */
const src = (url: string) => (/^https?:\/\//.test(url) ? url : staticFile(url));

function StillMotion({ visual }: { visual: Visual }) {
  const frame = useCurrentFrame();
  const { durationInFrames } = visual;
  const progress = interpolate(frame, [0, durationInFrames], [0, 1], {
    extrapolateRight: "clamp",
    easing: Easing.inOut(Easing.cubic),
  });
  const motion = visual.motion ?? { type: "ken_burns" as const, zoomFrom: 1, zoomTo: 1.12, panX: 0 };
  // zoomFrom > zoomTo ise geri çekilme. Kaydırma, büyütmenin açtığı payı aşmasın diye ölçekle sınırlı.
  const scale = motion.type === "none" ? 1 : motion.zoomFrom + (motion.zoomTo - motion.zoomFrom) * progress;
  const panX = (motion.panX * (progress - 0.5) * (scale - 1) * 100) / scale;

  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      <Img
        src={src(visual.assetUrl)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: visual.fit ?? "cover",
          transform: `scale(${scale}) translateX(${panX}%)`,
        }}
      />
      <Ambience kind={visual.ambience} seed={visual.shotId} />
    </AbsoluteFill>
  );
}

function Clip({ visual }: { visual: Visual }) {
  return (
    <AbsoluteFill>
      <OffthreadVideo
        src={src(visual.assetUrl)}
        muted
        playbackRate={visual.playbackRate}
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
    </AbsoluteFill>
  );
}

/**
 * Manim tahtası: koyu yarı saydam panelde saydam klip (formül/grafik). Ekrana sabittir (kamera hareketi uygulanmaz),
 * yatayda ortada, bilgi kartının altında ve altyazı bandının üstünde; dikey videoda sahneyle birlikte ölçeklenir.
 */
function MathBoard({ url }: { url: string }) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const k = interpolate(frame, [0, 10], [0, 1], { extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  // Tahta sahne tuvalinde (1920×1080) tanımlı; sahne gibi ölçeklenip ortalanır (dikeyde sahneyle hizalı kalır).
  const fit = stageFit(width, height);
  const ox = (width - 1920 * fit) / 2;
  const oy = (height - 1080 * fit) / 2;
  return (
    <div
      data-board=""
      style={{
        position: "absolute",
        left: ox + MATH_BOARD.x * fit,
        top: oy + MATH_BOARD.y * fit,
        width: MATH_BOARD.width * fit,
        height: MATH_BOARD.height * fit,
        borderRadius: 18,
        background: "rgba(14,18,26,0.93)",
        border: "1px solid rgba(255,255,255,0.08)",
        boxShadow: "0 18px 50px rgba(0,0,0,0.35)",
        opacity: k,
        transform: `scale(${0.96 + 0.04 * k})`,
      }}
    >
      <OffthreadVideo src={src(url)} transparent muted style={{ width: "100%", height: "100%" }} />
    </div>
  );
}

/**
 * Çekim bir öncekinin üstüne geçişiyle biner (cut.ts cutsOf: sahne içinde çapraz geçiş, sahne değişince silinme, kayma,
 * daire ya da yakınlaşma). İlk çekimde geçiş yok: video siyahtan açılmasın, ilk kare dolu olsun (Shorts/Reels küçük resmi ve
 * otomatik oynatma ilk kareyi gösterir). Geçiş hızlıyken hareket bulanıklığı alır (cut.ts cutLook); yatay bulanıklığın SVG
 * filtresi çekime özel kimlikle yanına konur.
 */
export function CutIn({ children, cut, id = "cut" }: { children: ReactNode; cut?: Cut; id?: string }) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  if (!cut) return <AbsoluteFill>{children}</AbsoluteFill>;
  const at = (f: number) => interpolate(f, [0, cut.frames], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", ...(cut.kind === "dissolve" ? {} : { easing: Easing.inOut(Easing.cubic) }) });
  const q = at(frame);
  const { style, sigmaX } = cutLook(cut, q, q - at(frame - 1), width, height);
  const filter = `${id}-mb`;
  return (
    <>
      <AbsoluteFill style={sigmaX > 0 ? { ...style, filter: `url(#${filter})` } : style}>{children}</AbsoluteFill>
      {sigmaX > 0 && (
        <svg width={0} height={0} style={{ position: "absolute" }}>
          <filter id={filter} x="-10%" y="0%" width="120%" height="100%">
            <feGaussianBlur stdDeviation={`${sigmaX.toFixed(1)} 0`} />
          </filter>
        </svg>
      )}
    </>
  );
}

function Captions({ captions, typography, lang, visuals, cuts, assets }: { captions: Timeline["captions"]; typography?: Typography; lang: string; visuals: Visual[]; cuts: (Cut | undefined)[]; assets: Timeline["vectorAssets"] }) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const nowMs = (frame / fps) * 1000;

  const pages = useMemo(() => captionPages(captions), [captions]);

  const page = pages.find((p) => nowMs >= p.startMs && nowMs < p.startMs + p.durationMs);
  // Diyalogda bölünmüş ve öğeli karede altyazı ortadaki banda çıkar (dialogue-regions.ts).
  const shown = dominantVisual(visuals, cuts, frame);
  const band = captionBand(shown?.vector, assets, width, height);
  // Bölünmüş ekranda bant iki yarıyı ayırır: altyazı arasında da durur.
  const strip = band && shown!.vector!.dialogueLayout === "split";
  if (!page && !strip) return null;
  // Dikeyde altyazı platformun alt arayüzünün üstünde ve sağdaki düğmelerden uzakta (ortalı, iki yandan eşit pay).
  const tall = height > width;
  const bold = typography?.resolved?.captionLook === "bold";
  const face = typography ? typographyPair(typography).body : undefined;

  const line = "3px solid rgba(255,255,255,0.85)";
  const text = page && (
    <div
      style={{
        maxWidth: tall ? width - 2 * (VERTICAL_SAFE.right + 10) : "80%",
        textAlign: "center",
        fontFamily: face ? fontFamily(face) : "Inter, 'Noto Sans', 'Segoe UI', sans-serif",
        fontSize: 54,
        fontWeight: bold ? Math.max(face!.weight, 700) : face?.weight ?? 800,
        lineHeight: 1.25,
        color: "white",
        textShadow: "0 3px 12px rgba(0,0,0,0.85)",
        // Diyalogda altyazı ellerin ve giysinin üstüne de düşer: ince koyu kontur okunur tutar.
        ...(bold ? { WebkitTextStroke: "3px #111", paintOrder: "stroke fill" } : shown?.vector?.dialogueLayout ? { WebkitTextStroke: "7px rgba(17,17,17,0.85)", paintOrder: "stroke fill" } : {}),
        whiteSpace: "pre-wrap",
      }}
      >
      {page.tokens.map((t) => {
        const active = nowMs >= t.fromMs && nowMs < t.toMs;
        return (
          <span key={t.fromMs} style={{ color: active ? "#FFD84D" : "white" }}>
            {bold ? t.text.toLocaleUpperCase(lang) : t.text}
          </span>
        );
      })}
    </div>
  );
  if (band)
    return (
      <div
        data-caption-band
        style={{
          position: "absolute", left: band.x, top: band.y, width: band.w, height: band.h,
          display: "flex", justifyContent: "center", alignItems: "center",
          ...(strip ? { background: "#12141c", borderTop: line, borderBottom: line, boxSizing: "border-box" } : {}),
        }}
      >
        {text}
      </div>
    );
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: tall ? VERTICAL_SAFE.bottom + 20 : 90 }}>
      {text}
    </AbsoluteFill>
  );
}

/**
 * Bölümün ses izi (seslendirme, müzik, efekt). Render önbelleği sesi ayrıca bundan render eder ("EpisodeAudio"
 * kompozisyonu): görüntüsüz kare değerlendirmesi çok hafif, miks bölümünkiyle aynı.
 */
export function EpisodeAudio({ timeline }: EpisodeProps) {
  return (
    <>
      {timeline.audio.map((a, i) => (
        <Sequence key={`${a.role}-${i}`} from={a.fromFrame} durationInFrames={a.durationInFrames} name={a.role}>
          <Audio src={src(a.assetUrl)} volume={a.volume} />
        </Sequence>
      ))}
    </>
  );
}

export function Episode({ timeline }: EpisodeProps) {
  const cuts = useMemo(() => cutsOf(timeline.visuals, timeline.episodeId), [timeline.visuals, timeline.episodeId]);
  const typography = renderTypography(timeline.typography, timeline.fonts);
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      <TypographyFonts key={JSON.stringify(typography)} selection={typography} />
      {timeline.visuals.map((v, i) => {
        // Her çekim bir sonrakinin geçişi boyunca onun altında sürer (son çekim uzamaz).
        const duration = v.durationInFrames + (cuts[i + 1]?.frames ?? 0);
        return (
          <Sequence key={v.shotId} from={v.fromFrame} durationInFrames={duration} name={v.shotId}>
            <CutIn cut={cuts[i]} id={v.shotId}>
              {v.film && timeline.motion ? (
                <FilmScene scene={v.film} look={timeline.motion} frames={v.durationInFrames} lang={timeline.lang} captions={timeline.captions.length > 0} typography={typography} />
              ) : v.kind === "motion_graphic" && v.vector ? (
                <AbsoluteFill>
                  {/* Atmosfer sahnenin içinde çizilir: yazıların, balonun ve formül tahtasının altında kalır. */}
                  <VectorScene
                    visual={v}
                    assets={timeline.vectorAssets}
                    palette={timeline.palette}
                    lineStyle={timeline.lineStyle}
                    texture={timeline.texture}
                    typography={typography}
                    speech={timeline.speech}
                    ambience={v.ambience}
                    world={timeline.world === true}
                    vertical={timeline.vertical === true}
                  />
                  {v.overlay && <MathBoard url={v.overlay} />}
                </AbsoluteFill>
              ) : v.kind === "still_motion" ? (
                <StillMotion visual={v} />
              ) : (
                <Clip visual={v} />
              )}
            </CutIn>
          </Sequence>
        );
      })}

      <EpisodeAudio timeline={timeline} />

      {timeline.overlays?.length ? <Overlays overlays={timeline.overlays} typography={typography} /> : null}

      {timeline.elements?.length ? <ScreenElements elements={timeline.elements} visuals={timeline.visuals} assets={timeline.vectorAssets} palette={timeline.palette} lineStyle={timeline.lineStyle} typography={typography} /> : null}

      {timeline.captions.length > 0 && <Captions captions={timeline.captions} typography={typography} lang={timeline.lang} visuals={timeline.visuals} cuts={cuts} assets={timeline.vectorAssets} />}
    </AbsoluteFill>
  );
}
