import { z } from "zod";

export const Typography = z.object({ pair: z.enum(["clear", "editorial", "warm", "poster", "technical"]) });
export type Typography = z.infer<typeof Typography> & { resolved?: ResolvedTypography };

export const FontChoice = z.object({
  heading: z.string().min(1).max(120).optional(),
  body: z.string().min(1).max(120).optional(),
  captionLook: z.enum(["plain", "bold"]).optional(),
});
export type FontChoice = z.infer<typeof FontChoice>;

const FontFile = z.string().regex(/^library\/fonts\/[a-z0-9-]+\/\d+\.\d+\.\d+\/[1-9]00\/latin(?:-ext)?\.woff$/);
export const ResolvedFont = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  family: z.string().min(1).max(120),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  weight: z.number().int().min(100).max(900).multipleOf(100),
  generic: z.enum(["serif", "sans-serif", "monospace"]),
  em: z.number().positive().max(4),
  files: z.object({ latin: FontFile, "latin-ext": FontFile }),
});
export type ResolvedFont = z.infer<typeof ResolvedFont>;
export const ResolvedTypography = z.object({
  heading: ResolvedFont.optional(),
  body: ResolvedFont.optional(),
  reason: z.object({ heading: z.string().max(500), body: z.string().max(500) }),
  captionLook: z.enum(["plain", "bold"]),
});
export type ResolvedTypography = z.infer<typeof ResolvedTypography>;
export interface Typeface { id: string; family: string; weight: number; generic: "sans-serif" | "serif" | "monospace"; version?: string; files?: ResolvedFont["files"]; em?: number }
export interface TypographyPair { heading: Typeface; body: Typeface }
const sans: Typeface = { id: "ibm-plex-sans", family: "IBM Plex Sans", weight: 600, generic: "sans-serif" };
export const TYPOGRAPHY_PAIRS: Readonly<Record<Typography["pair"], TypographyPair>> = {
  clear: { heading: { ...sans, weight: 700 }, body: sans },
  editorial: { heading: { id: "source-serif-4", family: "Source Serif 4", weight: 700, generic: "serif" }, body: sans },
  warm: { heading: { id: "bitter", family: "Bitter", weight: 700, generic: "serif" }, body: { id: "nunito-sans", family: "Nunito Sans", weight: 600, generic: "sans-serif" } },
  poster: { heading: { id: "oswald", family: "Oswald", weight: 700, generic: "sans-serif" }, body: sans },
  technical: { heading: { id: "ibm-plex-mono", family: "IBM Plex Mono", weight: 700, generic: "monospace" }, body: sans },
};

export const TURKISH_FONT_SAMPLE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ÇĞİÖŞÜçğıöşü";
export const fontAlias = (face: Typeface, subset: "latin" | "latin-ext") => `YS-${face.id}-${face.version ? `${face.version}-` : ""}${face.weight}-${subset}`;
export const fontAsset = (face: Typeface, subset: "latin" | "latin-ext") => face.files?.[subset] ?? `typography/${face.id}-${subset}-${face.weight}-normal.woff`;
export const fontFamily = (face: Typeface) => `'${fontAlias(face, "latin-ext")}', '${fontAlias(face, "latin")}', ${face.generic}`;
export const typographyPair = (selection: Typography): TypographyPair => ({
  heading: selection.resolved?.heading ?? TYPOGRAPHY_PAIRS[selection.pair].heading,
  body: selection.resolved?.body ?? (selection.resolved?.captionLook === "bold" ? { ...TYPOGRAPHY_PAIRS[selection.pair].body, weight: 700 } : TYPOGRAPHY_PAIRS[selection.pair].body),
});
export const renderTypography = (selection: Typography | undefined, fonts: ResolvedTypography | undefined): Typography | undefined =>
  // Hiçbir yüz inmediyse (ve kalın altyazı istenmediyse) sistem yazı tipli eski görünüm aynen kalır.
  fonts && (selection || fonts.heading || fonts.body || fonts.captionLook === "bold") ? { pair: selection?.pair ?? "clear", resolved: fonts } : selection;
export const resolvedFontFiles = (fonts: ResolvedTypography | undefined): string[] =>
  [...new Set([fonts?.heading, fonts?.body].flatMap((face) => face ? [face.files.latin, face.files["latin-ext"]] : []))];

/** Deterministic choices from the existing style identity; no model, network or random selection. */
export function typographyForStyle(style: { pack?: string; craftPreset?: string } | undefined, lang: string): Typography | undefined {
  if (!/^(?:tr|en)(?:-|$)/i.test(lang)) return undefined;
  const pack = style?.craftPreset ?? style?.pack ?? "";
  if (["isometric", "blueprint", "chalkboard", "ascii-crt", "pixel-art", "space-sci-fi", "synthwave"].includes(pack)) return { pair: "technical" };
  if (["paper-poster", "risograph", "comic-pop", "constructivist", "art-deco", "mid-century", "office-comedy"].includes(pack)) return { pair: "poster" };
  if (["paper-cutout", "storybook", "kids-cartoon", "watercolor", "claymation", "felt"].includes(pack)) return { pair: "warm" };
  if (["warm-documentary", "vintage-engraving", "ottoman-miniature", "manuscript", "sepia-archive", "nature-doc", "noir", "gothic", "ukiyo-e"].includes(pack)) return { pair: "editorial" };
  return { pair: "clear" };
}
