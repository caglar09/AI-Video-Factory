import { fontFamily, typographyPair, type Timeline, type TimelineElement, type Typography } from "@ys/core";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { ELEMENT, elementArea, elementBox, elementColors, elementPad, elementScale, elementSize, type ElementColors } from "./element-layout.ts";
import type { DialogueBox } from "./dialogue-regions.ts";

const FALLBACK_FONT = "Inter, 'Noto Sans', 'Segoe UI', sans-serif";

/** 0→1, sonda yumuşar; kare sayısından hesaplanır (sekmeler aynı sonucu verir). */
const ease = (frame: number, from: number, frames: number) => {
  const k = interpolate(frame, [from, from + Math.max(1, frames)], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return 1 - (1 - k) ** 3;
};

/** Çizgi stilinin kutudaki karşılığı. */
function edge(lineStyle: Timeline["lineStyle"], ink: string, k: number) {
  if (lineStyle === "flat") return { boxShadow: `0 ${10 * k}px ${34 * k}px rgba(0,0,0,0.3)` };
  const width = (lineStyle === "ink" ? 8 : lineStyle === "sketch" ? 4 : 5) * k;
  return { border: `${width}px solid ${ink}`, boxShadow: `${8 * k}px ${8 * k}px 0 rgba(0,0,0,0.22)`, ...(lineStyle === "sketch" ? { rotate: "-0.5deg" } : {}) };
}

function Element({ element, box, size, colors, lineStyle, typography, frame, end, fps, k }: {
  element: TimelineElement;
  box: DialogueBox;
  size: number;
  colors: ElementColors;
  lineStyle: Timeline["lineStyle"];
  typography?: Typography;
  frame: number;
  /** Videonun kare sayısı. */
  end: number;
  fps: number;
  k: number;
}) {
  const local = frame - element.fromFrame;
  const enter = ease(local, 0, ELEMENT.enterSec * fps);
  // Videonun sonunda kalan öğe sönmez: son kare yarı saydam bir kart olurdu.
  const exit = element.fromFrame + element.durationInFrames >= end ? 1 : 1 - ease(local, element.durationInFrames - ELEMENT.exitSec * fps, ELEMENT.exitSec * fps);
  const faces = typography ? typographyPair(typography) : undefined;
  const heading = faces ? fontFamily(faces.heading) : FALLBACK_FONT;
  const body = faces ? fontFamily(faces.body) : FALLBACK_FONT;
  const strong = Math.max(faces?.heading.weight ?? 800, 600);
  const { kind, items, owner } = element;
  const filled = kind === "strip" ? { background: colors.accent, color: colors.onAccent } : kind === "label" ? { background: colors.ink, color: colors.paper } : { background: colors.paper, color: colors.ink };
  const pad = elementPad(box, k);
  const step = Math.min(ELEMENT.itemSec, ELEMENT.itemsSec / Math.max(1, items?.length ?? 1));
  return (
    <div
      data-element={element.id}
      data-kind={kind}
      style={{
        position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h,
        display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center",
        opacity: Math.min(enter, exit), transform: `translateY(${(1 - enter) * 48 * k}px) scale(${0.96 + 0.04 * enter})`,
      }}
    >
      <div
        style={{
          ...filled, ...edge(lineStyle, colors.ink, k), boxSizing: "border-box",
          width: kind === "label" ? "auto" : "100%", maxWidth: "100%",
          padding: kind === "label" ? `${pad * 0.5}px ${pad * 1.2}px` : pad,
          borderRadius: (kind === "label" ? 999 : kind === "strip" ? 12 : 28) * k,
          display: "flex", flexDirection: "column", alignItems: kind === "list" ? "stretch" : "center",
          textAlign: kind === "list" ? "left" : "center", gap: size * 0.2,
          fontSize: size, lineHeight: ELEMENT.lineHeight, overflowWrap: "anywhere",
        }}
      >
        {owner ? (
          <div data-owner style={{ alignSelf: kind === "list" ? "flex-start" : "center", background: kind === "strip" ? colors.ink : colors.accent, color: kind === "strip" ? colors.paper : colors.onAccent, borderRadius: 999, padding: `0 ${size * 0.4}px`, fontFamily: body, fontWeight: 700, fontSize: size * ELEMENT.owner, lineHeight: 1.5 }}>
            {owner}
          </div>
        ) : null}
        <div style={{ fontFamily: heading, fontWeight: strong, textWrap: "balance", whiteSpace: "pre-wrap", ...(items ? { borderBottom: `${5 * k}px solid ${colors.accent}`, paddingBottom: size * 0.2 } : {}) }}>{element.text}</div>
        {items?.map((item, i) => (
          <div key={i} data-item style={{ display: "flex", gap: size * 0.35, fontFamily: body, fontWeight: 600, textAlign: "left", opacity: ease(local, (ELEMENT.enterSec * 0.5 + i * step) * fps, ELEMENT.enterSec * fps) }}>
            <span style={{ flex: "none", width: size * 0.3, height: size * 0.3, marginTop: size * 0.46, borderRadius: 999, background: colors.accent }} />
            <span style={{ whiteSpace: "pre-wrap" }}>{item}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Diyaloğun ekran öğeleri, çekimlerin üstünde: kesmede yeniden açılmaz, o anki yerleşimin boş alanında durur. */
export function ScreenElements({ elements, visuals, assets, palette, lineStyle, typography }: {
  elements: TimelineElement[];
  visuals: Timeline["visuals"];
  assets: Timeline["vectorAssets"];
  palette: string[];
  lineStyle: Timeline["lineStyle"];
  typography?: Typography;
}) {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames: end } = useVideoConfig();
  const shown = elements.filter((e) => frame >= e.fromFrame && frame < e.fromFrame + e.durationInFrames);
  if (!shown.length) return null;
  const visual = visuals.find((v) => frame >= v.fromFrame && frame < v.fromFrame + v.durationInFrames);
  const area = elementArea(visual, assets, width, height);
  const colors = elementColors(palette);
  const k = elementScale(width, height);
  return (
    <>
      {shown.map((element) => {
        const box = elementBox(area, element.lane, element.lanes, k);
        const size = elementSize(element, box, width, height, typography, visual?.vector?.dialogueLayout === "full_element");
        return <Element key={element.id} element={element} box={box} size={size} colors={colors} lineStyle={lineStyle} typography={typography} frame={frame} end={end} fps={fps} k={k} />;
      })}
    </>
  );
}
