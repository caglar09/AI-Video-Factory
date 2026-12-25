import type { Timeline, TimelineElement, Typography } from "@ys/core";
import { typographyPair } from "@ys/core";
import { dialogueFrame, type DialogueBox } from "./dialogue-regions.ts";
import { emOf, rowsOf } from "./motion-film/context.ts";
import { contrast, luminance } from "./motion-film/timing.ts";

/**
 * Diyaloğun ekran öğelerinin yeri, yazı boyu ve renkleri (saf hesap; ScreenElements çizer, lint denetler). Metin
 * kelimesi kelimesine gösterilir: sığması için yalnız boyu küçülür.
 */
export const ELEMENT = {
  /** En büyük yazı boyu (1080 px dar kenara göre); yatayda `wide` ile çarpılır. */
  max: { card: 66, list: 52, strip: 60, label: 48 },
  wide: 0.85,
  /** Yalnız öğenin durduğu (tam öğe) karede yazı büyür. */
  alone: 1.35,
  /** Bundan küçük yazı telefonda okunmaz. */
  readable: 30,
  /** Boy hesabının tabanı. */
  min: 14,
  pad: 36,
  gap: 24,
  /** Konuşanın adı, yazıya oranla. */
  owner: 0.6,
  lineHeight: 1.22,
  enterSec: 0.35,
  exitSec: 0.25,
  /** Liste maddeleri sırayla belirir; hepsi en geç bu kadar sürede. */
  itemSec: 0.25,
  itemsSec: 1.2,
} as const;

type Visual = Timeline["visuals"][number];

/** Kare boyutunun tasarım ölçüsüne oranı. */
export const elementScale = (width: number, height: number): number => (height > width ? width / 1080 : width / 1920);

/** Bu çekimde öğelerin durduğu alan: yerleşimin boş alanı; yerleşimsiz karede güvenli alan. */
export function elementArea(visual: Visual | undefined, assets: Timeline["vectorAssets"], width: number, height: number): DialogueBox {
  const spec = visual?.vector;
  const people = spec?.layers.filter((l) => assets[l.asset]?.kind === "character").length ?? 0;
  const frame = dialogueFrame(spec?.dialogueLayout ?? "full_element", width, height, undefined, spec?.elementRoom ? people : undefined);
  return frame.free ?? frame.safe;
}

/** Aynı anda görünen öğeler alanı eşit sıralara böler. */
export function elementBox(area: DialogueBox, lane: number, lanes: number, scale: number): DialogueBox {
  const gap = ELEMENT.gap * scale;
  const h = (area.h - gap * (lanes - 1)) / lanes;
  return { x: area.x, y: area.y + lane * (h + gap), w: area.w, h };
}

/** Kutu dolgusu: alçak sırada daralır. */
export const elementPad = (box: DialogueBox, scale: number): number => Math.min(ELEMENT.pad * scale, box.h * 0.1);

/** Öğenin yazı boyu (px): sahibi, maddeleri ve dolgusuyla kutuya sığan en büyük boy; en uzun kelime de satıra sığar. */
export function elementSize(element: TimelineElement, box: DialogueBox, width: number, height: number, typography: Typography | undefined, alone: boolean): number {
  const k = elementScale(width, height);
  const face = typography ? typographyPair(typography).heading : undefined;
  const perChar = face ? emOf(face) : 0.58;
  const max = ELEMENT.max[element.kind] * k * (height > width ? 1 : ELEMENT.wide) * (alone ? ELEMENT.alone : 1);
  const pad = elementPad(box, k);
  const inner = box.w - 2 * pad * (element.kind === "label" ? 1.2 : 1);
  const items = element.items ?? [];
  let size = max;
  for (; size > ELEMENT.min * k; size *= 0.95) {
    const char = size * perChar;
    // Madde işaretinin girintisi kadar dar satır.
    const indent = size * 0.65;
    const rows = rowsOf(element.text, inner, char) + items.reduce((n, item) => n + rowsOf(item, inner - indent, char), 0);
    const extra = (element.owner ? size * (ELEMENT.owner * 1.5 + 0.2) : 0) + (element.items ? size * 0.2 * (items.length + 1) + 5 * k : 0);
    const whole = [element.text, ...items].every((line) => line.split(/\s+/).every((word) => word.length * char <= inner - indent));
    if (whole && rows * size * ELEMENT.lineHeight + extra + 2 * pad <= box.h) break;
  }
  return Math.round(size);
}

export interface ElementColors {
  paper: string;
  ink: string;
  accent: string;
  onAccent: string;
}

const saturation = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.max(r!, g!, b!) - Math.min(r!, g!, b!);
};

/** Stil paletinden kağıt, mürekkep ve vurgu; okunmayan çift siyah-beyaza döner. */
export function elementColors(palette: readonly string[]): ElementColors {
  const valid = palette.filter((c) => /^#[0-9a-f]{6}$/i.test(c));
  const byLight = [...valid].sort((a, b) => luminance(b) - luminance(a));
  let paper = byLight[0] ?? "#fbfaf6";
  let ink = byLight.at(-1) ?? "#15171c";
  if (contrast(paper, ink) < 7) [paper, ink] = ["#fbfaf6", "#15171c"];
  const accent = valid.filter((c) => c !== paper && c !== ink).sort((a, b) => saturation(b) - saturation(a))[0] ?? "#ffd84d";
  const onAccent = [ink, paper, "#000000", "#ffffff"].find((c) => contrast(c, accent) >= 4.5)!;
  return { paper, ink, accent, onAccent };
}

/** Bir öğe görüldüğü karelerin birinde okunamayacak kadar küçülüyorsa kimliği (metin yapımcınındır: kısaltılmaz). */
export function smallElements(timeline: Timeline): string[] {
  const { width, height } = timeline;
  const k = elementScale(width, height);
  return (timeline.elements ?? []).flatMap((element) => {
    const end = element.fromFrame + element.durationInFrames;
    const small = timeline.visuals.some((v) => {
      if (v.fromFrame >= end || v.fromFrame + v.durationInFrames <= element.fromFrame) return false;
      const box = elementBox(elementArea(v, timeline.vectorAssets, width, height), element.lane, element.lanes, k);
      return elementSize(element, box, width, height, timeline.typography, v.vector?.dialogueLayout === "full_element") < ELEMENT.readable * k;
    });
    return small ? [element.id] : [];
  });
}
