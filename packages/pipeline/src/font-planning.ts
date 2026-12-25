import { FontChoice, TURKISH_FONT_SAMPLE, type ResolvedFont, type ResolvedTypography } from "@ys/core/typography";
import { LocalizedError, msg } from "@ys/core/messages";
import { missingWoffGlyphs, woffMetrics } from "@ys/core/woff-glyphs";
import type { StylePickOut } from "@ys/agents";
import type { AssetStore } from "@ys/storage";
import { FONT_CATALOGUE, resolveFont, type CatalogueFont } from "./font-resolver.ts";

export { FONT_CATALOGUE, resolveFont };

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

/** Rolün ve altyazı görünümünün isteyeceği ağırlık; kalın altyazıya uygun yüz yoksa undefined. */
export function fontWeightFor(font: CatalogueFont, role: "heading" | "body", look: "plain" | "bold"): number | undefined {
  const desired = role === "heading" || look === "bold" ? 700 : 600;
  const weights = role === "body" && look === "bold" ? font.weights.filter((w) => w >= 700) : font.weights;
  return [...weights].sort((a, b) => Math.abs(a - desired) - Math.abs(b - desired) || b - a)[0];
}

/**
 * İstekten (Stüdyo, CLI, MCP) gelen yazı tipi seçimi. Yalnız katalog adları geçer; ad ya da kimlik verilebilir, kimlik
 * saklanır. Boş seçim "otomatik" demektir (undefined).
 */
export function readFontChoice(raw: unknown): FontChoice | undefined {
  if (raw === undefined || raw === null) return undefined;
  const parsed = FontChoice.safeParse(raw);
  if (!parsed.success) throw new LocalizedError(msg("api.fonts.choice"));
  const out: FontChoice = {};
  for (const role of ["heading", "body"] as const) {
    const name = parsed.data[role]?.toLowerCase();
    if (name === undefined) continue;
    const font = FONT_CATALOGUE.find((f) => f.id === name || f.family.toLowerCase() === name);
    if (!font) throw new LocalizedError(msg("api.fonts.unknown", { font: parsed.data[role]! }));
    out[role] = font.id;
  }
  if (parsed.data.captionLook) out.captionLook = parsed.data.captionLook;
  return Object.keys(out).length ? out : undefined;
}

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

/**
 * Önizleme ve Bitti'deki değişiklik: seçim yazıldığı gibi uygulanır (boş rol stilin varsayılanına döner). Aynı kalan yüz
 * gerekçesiyle durur; inmeyen yüz hiçbir şeyi değiştirmez. Dönüş undefined ise değişecek bir şey yoktur.
 */
export async function changeFonts(store: AssetStore, lang: string, choice: FontChoice | undefined, current: ResolvedTypography | undefined, fetcher?: typeof fetch): Promise<ResolvedTypography | undefined> {
  const sample = fontLanguageSample(lang);
  const tr = /^tr(?:-|$)/i.test(lang);
  const fallback = tr ? "Stilin varsayılan yazı tipi kullanılıyor." : "The style's default font is used.";
  const manual = tr ? "Yazı tipini siz seçtiniz." : "You chose this font.";
  const captionLook = choice?.captionLook ?? current?.captionLook ?? "plain";
  async function role(name: "heading" | "body"): Promise<{ face?: ResolvedFont; reason: string }> {
    const id = choice?.[name];
    const held = current?.[name];
    if (!id) return { reason: current && !held ? current.reason[name] : fallback };
    const font = FONT_CATALOGUE.find((f) => f.id === id);
    const weight = font && sample ? fontWeightFor(font, name, captionLook) : undefined;
    if (held && held.id === id && (weight === undefined ? name === "heading" || captionLook === "plain" : weight === held.weight)) return { face: held, reason: current!.reason[name] };
    const face = weight ? await resolveFont(store, [id], weight, lang, sample, fetcher) : undefined;
    if (!face) throw new LocalizedError(msg("api.fonts.unavailable"));
    return { face, reason: held?.id === id ? current!.reason[name] : manual };
  }
  const [heading, body] = await Promise.all([role("heading"), role("body")]);
  const unchanged = captionLook === (current?.captionLook ?? "plain")
    && (["heading", "body"] as const).every((name) => (name === "heading" ? heading : body).face === current?.[name]);
  if (unchanged) return undefined;
  return { ...(heading.face ? { heading: heading.face } : {}), ...(body.face ? { body: body.face } : {}), reason: { heading: heading.reason, body: body.reason }, captionLook };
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
      const weight = fontWeightFor(font, name, captionLook);
      if (!weight) continue;
      const face = await resolveFont(store, [font.id], weight, lang, sample, fetcher);
      if (face) return { face, reason: userPick ? manual : inherited ? inherited.reason[name] : proposal!.reason.slice(0, 500) };
    }
    return { reason: fallback };
  }
  const [heading, body] = await Promise.all([role("heading"), role("body")]);
  return { ...(heading.face ? { heading: heading.face } : {}), ...(body.face ? { body: body.face } : {}), reason: { heading: heading.reason, body: body.reason }, captionLook };
}
