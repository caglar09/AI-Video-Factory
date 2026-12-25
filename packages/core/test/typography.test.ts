import { describe, expect, it } from "vitest";
import { FontChoice, fontAlias, fontFamily, renderTypography, resolvedFontFiles, ResolvedTypography, Timeline, TYPOGRAPHY_PAIRS, typographyForStyle, typographyPair } from "../src/index.ts";

describe("episode typography", () => {
  it.each([["flat-explainer", "clear"], ["warm-documentary", "editorial"], ["paper-cutout", "warm"], ["paper-poster", "poster"], ["office-comedy", "poster"], ["blueprint", "technical"]])("selects %s deterministically", (pack, pair) => {
    expect(typographyForStyle({ pack }, "tr")).toEqual({ pair });
    expect(typographyForStyle({ pack }, "en-US")).toEqual({ pair });
  });
  it("uses a custom style's explicit craft identity and preserves unsupported scripts", () => {
    expect(typographyForStyle(undefined, "tr")).toEqual({ pair: "clear" });
    expect(typographyForStyle({ pack: "custom", craftPreset: "paper-poster" }, "tr")).toEqual({ pair: "poster" });
    expect(typographyForStyle({ pack: "blueprint" }, "ja")).toBeUndefined();
  });
  it("retains absent typography on old timelines and rejects unsupported pairs", () => {
    const old = { episodeId: "old", lang: "tr", durationInFrames: 90, visuals: [], audio: [] };
    expect(Timeline.parse(old).typography).toBeUndefined();
    expect(Timeline.parse(old).fonts).toBeUndefined();
    expect(() => Timeline.parse({ ...old, typography: { pair: "external-font" } })).toThrow();
  });
  it("retains a pinned selection and rejects invalid font paths and caption looks", () => {
    const face = { id: "abeezee", family: "ABeeZee", version: "5.3.1", weight: 400, generic: "sans-serif", em: 0.5, files: { latin: "library/fonts/abeezee/5.3.1/400/latin.woff", "latin-ext": "library/fonts/abeezee/5.3.1/400/latin-ext.woff" } };
    const fonts = { heading: face, body: face, reason: { heading: "Belirgin.", body: "Okunaklı." }, captionLook: "bold" };
    expect(ResolvedTypography.parse(fonts)).toEqual(fonts);
    expect(FontChoice.parse({ heading: "abeezee", captionLook: "plain" })).toEqual({ heading: "abeezee", captionLook: "plain" });
    expect(() => FontChoice.parse({ captionLook: "other" })).toThrow();
    expect(() => ResolvedTypography.parse({ ...fonts, body: { ...face, files: { ...face.files, latin: "../secret" } } })).toThrow();
    const parsed = ResolvedTypography.parse(fonts);
    expect(resolvedFontFiles(parsed)).toEqual([face.files.latin, face.files["latin-ext"]]);
    expect(resolvedFontFiles(undefined)).toEqual([]);
    expect(typographyPair(renderTypography(undefined, parsed)!).heading).toEqual(parsed.heading);
    expect(typographyPair(renderTypography({ pair: "warm" }, { reason: fonts.reason, captionLook: "bold" })!).body.weight).toBe(700);
    expect(renderTypography(undefined, undefined)).toBeUndefined();
    // Hiçbir yüz inmediyse eski görünüm (sistem yazı tipi) korunur; kalın istek yine uygulanır.
    expect(renderTypography(undefined, { reason: fonts.reason, captionLook: "plain" })).toBeUndefined();
    expect(renderTypography(undefined, { reason: fonts.reason, captionLook: "bold" })?.pair).toBe("clear");
    expect(renderTypography(undefined, { heading: parsed.heading, reason: fonts.reason, captionLook: "plain" })?.pair).toBe("clear");
    expect(renderTypography(undefined, { body: parsed.body, reason: fonts.reason, captionLook: "plain" })?.pair).toBe("clear");
  });
  it("uses a matching, local extended-Latin and Latin fallback for each role", () => {
    const face = TYPOGRAPHY_PAIRS.editorial.heading;
    expect(fontFamily(face)).toContain(fontAlias(face, "latin-ext"));
    expect(fontFamily(face)).toContain(fontAlias(face, "latin"));
    expect(fontFamily(face)).not.toContain("Segoe");
  });
});
