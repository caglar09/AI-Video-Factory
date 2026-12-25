import { TURKISH_FONT_SAMPLE, type FontChoice, type ResolvedFont, type ResolvedTypography } from "@ys/core/typography";
import { missingWoffGlyphs, woffMetrics } from "@ys/core/woff-glyphs";
import type { StylePickOut } from "@ys/agents";
import type { AssetStore } from "@ys/storage";
import { FONT_CATALOGUE, resolveFont } from "./font-resolver.ts";

const SHORTLIST = ["ibm-plex-sans", "ibm-plex-mono", "source-serif-4", "nunito-sans", "bitter", "oswald", "inter", "roboto", "montserrat", "lato", "merriweather", "playfair-display", "pt-serif", "lora", "open-sans", "raleway", "poppins", "fira-sans", "source-sans-3", "work-sans", "outfit", "rubik", "dm-sans", "bebas-neue"];
export const PLANNER_FONTS = SHORTLIST.flatMap((id) => {
  const face = FONT_CATALOGUE.find((f) => f.id === id);
  return face ? [{ id: face.id, family: face.family, category: face.category }] : [];
});

const SAMPLES: Record<string, string> = {
  tr: TURKISH_FONT_SAMPLE, en: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789",
  es: "ABCDEFGHIJKLMNÑOPQRSTUVWXYZabcdefghijklmnñopqrstuvwxyzÁÉÍÓÚÜáéíóúü¿¡",
  pt: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzÁÂÃÀÇÉÊÍÓÔÕÚÜáâãàçéêíóôõúü",
  de: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzÄÖÜẞäöüß",
  fr: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzÀÂÆÇÉÈÊËÎÏÔŒÙÛÜŸàâæçéèêëîïôœùûüÿ",
  ar: "العربية", hi: "हिन्दी", ja: "日本語", id: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
};

/** Dilin örnek harfleri ağ isteğine değil, yalnız dosya denetimine girer. */
export const fontLanguageSample = (lang: string) => SAMPLES[lang.toLowerCase().split("-")[0]!] ?? "";

async function usableStored(store: AssetStore, face: ResolvedFont | undefined, sample: string): Promise<ResolvedFont | undefined> {
  if (!face || !sample) return undefined;
  try {
    const bytes = await Promise.all([store.get(face.files.latin), store.get(face.files["latin-ext"])]);
    if (bytes.some((b) => !b)) return undefined;
    const fonts = bytes as Uint8Array[];
    if (fonts.some((b) => woffMetrics(b).weight !== face.weight) || missingWoffGlyphs(fonts, sample).length) return undefined;
    return face;
  } catch { return undefined; }
}

/** Seçim önceliği: kullanıcı, seri, mevcut stil ajanı, eski stil çifti. */
export async function planFonts(store: AssetStore, lang: string, choice?: FontChoice, inherited?: ResolvedTypography, suggested?: StylePickOut["fonts"], fetcher?: typeof fetch): Promise<ResolvedTypography | undefined> {
  if (!choice && !inherited && !suggested) return undefined;
  const sample = fontLanguageSample(lang);
  const tr = /^tr(?:-|$)/i.test(lang);
  const fallback = tr ? "Stilin varsayılan yazı tipi kullanılıyor." : "The style's default font is used.";
  const manual = tr ? "Yazı tipini siz seçtiniz." : "You chose this font.";
  const captionLook = choice?.captionLook ?? inherited?.captionLook ?? "plain";
  async function role(name: "heading" | "body"): Promise<{ face?: ResolvedFont; reason: string }> {
    const userPick = choice?.[name];
    if (!userPick && inherited && !(name === "body" && captionLook === "bold" && inherited.body && inherited.body.weight < 700)) {
      const face = await usableStored(store, inherited[name], sample);
      return face ? { face, reason: inherited.reason[name] } : { reason: fallback };
    }
    const proposal = suggested?.[name];
    const candidates = userPick ? [userPick] : inherited?.[name] ? [inherited[name]!.id] : proposal ? [proposal.primary, proposal.alternative] : [];
    for (const candidate of candidates) {
      const font = FONT_CATALOGUE.find((f) => f.id === candidate || f.family.toLowerCase() === candidate.toLowerCase());
      if (!font || !sample) continue;
      const desired = name === "heading" || captionLook === "bold" ? 700 : 600;
      const weights = name === "body" && captionLook === "bold" ? font.weights.filter((w) => w >= 700) : font.weights;
      const weight = [...weights].sort((a, b) => Math.abs(a - desired) - Math.abs(b - desired) || b - a)[0];
      if (!weight) continue;
      const face = await resolveFont(store, [font.id], weight, lang, sample, fetcher);
      if (face) return { face, reason: userPick ? manual : inherited ? inherited.reason[name] : proposal!.reason.slice(0, 500) };
    }
    return { reason: fallback };
  }
  const [heading, body] = await Promise.all([role("heading"), role("body")]);
  return { ...(heading.face ? { heading: heading.face } : {}), ...(body.face ? { body: body.face } : {}), reason: { heading: heading.reason, body: body.reason }, captionLook };
}
