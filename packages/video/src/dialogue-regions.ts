import { VERTICAL_SAFE, keepShotLayers, namesMatch, type DialogueLayout, type Timeline, type VectorShot } from "@ys/core";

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

/** Bölünmüş ekrandaki iki bağımsız sahne; kalan katmanların başvuruları yeniden eşlenir. */
export function splitPanelSpecs(spec: VectorShot, assets: Timeline["vectorAssets"]): { spec: VectorShot; indices: number[]; person: string }[] {
  const people = spec.layers.flatMap((layer, i) => assets[layer.asset]?.kind === "character" ? [i] : []);
  if (people.length !== 2) return [];
  return people.map((person) => {
    const keep = spec.layers.map((layer, i) => {
      if (assets[layer.asset]?.kind === "character") return i === person;
      return layer.heldBy === undefined || assets[spec.layers[layer.heldBy]?.asset ?? ""]?.kind !== "character" || layer.heldBy === person;
    });
    const indices = keep.flatMap((yes, i) => yes ? [i] : []);
    const texts = spec.texts.filter((text) => {
      if (text.style !== "label") return person === people[0];
      const named = people.find((i) => namesMatch(assets[spec.layers[i]!.asset]?.meta?.check?.name ?? "", text.text));
      const nearest = [...people].sort((a, b) => Math.abs(spec.layers[a]!.x - text.x) - Math.abs(spec.layers[b]!.x - text.x))[0];
      return (named ?? nearest) === person;
    });
    return { spec: { ...keepShotLayers(spec, keep), texts, dialogueLayout: "close" }, indices, person: spec.layers[person]!.asset };
  });
}

/** Dikey geniş çekimde oyuncular güvenli orta banda alınır; üçlüde ortadaki öndedir. */
export function portraitWide(spec: VectorShot, assets: Timeline["vectorAssets"]): VectorShot {
  const people = spec.layers.flatMap((layer, i) => assets[layer.asset]?.kind === "character" ? [i] : []);
  if (!people.length) return spec;
  const gap = people.length === 1 ? 0 : people.length === 2 ? 252 : 150;
  const annotated = spec.texts.length > 0 || spec.layers.some((layer) => Boolean(layer.say?.text.trim()));
  return { ...spec, layers: spec.layers.map((layer, i) => {
    const index = people.indexOf(i);
    if (index < 0) return layer;
    return { ...layer, x: 920 + (index - (people.length - 1) / 2) * gap, depth: people.length < 3 ? (annotated ? 0.4 : 0.2) : index === 1 ? 0.45 : 0.75 };
  }) };
}
