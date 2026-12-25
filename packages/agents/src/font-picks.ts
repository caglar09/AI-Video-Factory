import { z } from "zod";

/** Planlayıcının yazı tipi önerisi. Yalnız katalog kimliği: kod adresi ve dosyayı kendisi seçer. */
const FontPick = z.object({ primary: z.string(), alternative: z.string(), reason: z.string() });
export const FontPicks = z.object({ heading: FontPick, body: FontPick });
export type FontPicks = z.infer<typeof FontPicks>;

export type FontOption = { id: string; family: string; category: string };

/** Yazı tipi listesi verildiğinde sistem istemine eklenen paragraf; liste boşsa istem değişmez. */
export const fontRule = (fonts: readonly FontOption[], lang: string): string =>
  fonts.length
    ? `\nAlso choose the fonts of the video (field "fonts"): a heading font and a caption/body font from this list only. For each, return primary and alternative ids and one short reason in ${lang}. Never return a URL.\nFonts:\n${fonts.map((f) => `- ${f.id}: ${f.family} (${f.category})`).join("\n")}`
    : "";
