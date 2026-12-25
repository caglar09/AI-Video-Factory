import { VERTICAL_SAFE, type DialogueLayout } from "@ys/core";

export interface DialogueBox { x: number; y: number; w: number; h: number }
export interface DialogueRegions { safe: DialogueBox; panels: DialogueBox[]; free?: DialogueBox }

/** Yerleşimlerin ekran pikselindeki ortak alanları: kişi panelleri ve ilerideki öğenin boş alanı. */
export function dialogueRegions(layout: DialogueLayout, width: number, height: number): DialogueRegions {
  const vertical = height > width;
  const safe: DialogueBox = vertical
    ? { x: 30, y: VERTICAL_SAFE.top, w: width - VERTICAL_SAFE.right - 30, h: height - VERTICAL_SAFE.top - VERTICAL_SAFE.bottom }
    : { x: width * 0.05, y: height * 0.06, w: width * 0.9, h: height * 0.76 };
  if (layout === "full_element") return { safe, panels: [], free: safe };
  if (layout === "split") {
    if (vertical) {
      const h = safe.h / 2;
      return { safe, panels: [{ ...safe, h }, { ...safe, y: safe.y + h, h }] };
    }
    const w = safe.w / 2;
    return { safe, panels: [{ ...safe, w }, { ...safe, x: safe.x + w, w }] };
  }
  if (layout === "card_speaker") {
    if (vertical) {
      const h = safe.h * 0.43;
      return { safe, free: { ...safe, h }, panels: [{ ...safe, y: safe.y + h, h: safe.h - h }] };
    }
    const w = safe.w * 0.48;
    return { safe, free: { ...safe, w }, panels: [{ ...safe, x: safe.x + w, w: safe.w - w }] };
  }
  return { safe, panels: [safe] };
}
