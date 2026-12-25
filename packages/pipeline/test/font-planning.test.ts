import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ResolvedFont, ResolvedTypography } from "@ys/core/typography";
import type { AssetStore } from "@ys/storage";

vi.mock("../src/font-resolver.ts", async (original) => {
  const actual = await original<typeof import("../src/font-resolver.ts")>();
  return { ...actual, resolveFont: vi.fn() };
});
vi.mock("@ys/core/woff-glyphs", () => ({ woffMetrics: vi.fn(() => ({ weight: 700, em: 0.5 })), missingWoffGlyphs: vi.fn(() => []) }));
import { planFonts, fontLanguageSample, PLANNER_FONTS, readFontChoice } from "../src/font-planning.ts";
import { resolveFont } from "../src/font-resolver.ts";
import { missingWoffGlyphs, woffMetrics } from "@ys/core/woff-glyphs";

const face: ResolvedFont = { id: "ibm-plex-sans", family: "IBM Plex Sans", version: "5.3.1", weight: 700, generic: "sans-serif", em: 0.5, files: { latin: "library/fonts/ibm-plex-sans/5.3.1/700/latin.woff", "latin-ext": "library/fonts/ibm-plex-sans/5.3.1/700/latin-ext.woff" } };
const inherited: ResolvedTypography = { heading: face, body: face, reason: { heading: "H", body: "B" }, captionLook: "plain" };
const store = { get: vi.fn(async () => new Uint8Array([1])), put: vi.fn(), list: vi.fn(), delete: vi.fn() } as unknown as AssetStore;
const suggestion = { heading: { primary: "unknown", alternative: "ibm-plex-sans", reason: "Başlık." }, body: { primary: "ibm-plex-sans", alternative: "unknown", reason: "Gövde." } };

beforeEach(() => { vi.clearAllMocks(); vi.mocked(resolveFont).mockResolvedValue(face); vi.mocked(missingWoffGlyphs).mockReturnValue([]); vi.mocked(woffMetrics).mockReturnValue({ weight: 700, em: 0.5 }); });

describe("font planning", () => {
  it("offers a compact catalogue and only plans when a selection exists", async () => {
    expect(PLANNER_FONTS.length).toBeGreaterThan(10);
    expect(await planFonts(store, "tr")).toBeUndefined();
    expect(fontLanguageSample("pt-BR")).toContain("ã");
    expect(fontLanguageSample("zz")).toBe("");
  });

  it("validates suggestions and tries alternatives without another model call", async () => {
    const result = await planFonts(store, "tr", undefined, undefined, suggestion);
    expect(result).toMatchObject({ heading: face, body: face, reason: { heading: "Başlık.", body: "Gövde." }, captionLook: "plain" });
    expect(vi.mocked(resolveFont)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(resolveFont).mock.calls[0]![1]).toEqual(["ibm-plex-sans"]);
  });

  it("prioritizes user choices and inherits the other role and look", async () => {
    const result = await planFonts(store, "tr", { heading: "IBM Plex Sans", captionLook: "bold" }, inherited, suggestion);
    expect(result).toMatchObject({ heading: face, body: face, reason: { heading: "Yazı tipini siz seçtiniz.", body: "B" }, captionLook: "bold" });
    expect(vi.mocked(resolveFont)).toHaveBeenCalledTimes(1);
  });
  it("upgrades an inherited caption weight for bold and falls back when no heavy weight exists", async () => {
    const light = { ...inherited, body: { ...face, weight: 400 } };
    const upgraded = await planFonts(store, "en", { captionLook: "bold" }, light);
    expect(upgraded?.body).toEqual(face);
    expect(upgraded?.reason.body).toBe("B");
    const noHeavy = await planFonts(store, "en", { body: "abeezee", captionLook: "bold" });
    expect(noHeavy?.body).toBeUndefined();
  });

  it("falls back when downloads, stored fonts or language coverage fail", async () => {
    vi.mocked(resolveFont).mockResolvedValue(undefined);
    expect((await planFonts(store, "en", { heading: "ibm-plex-sans" }))?.reason.heading).toContain("default");
    vi.mocked(missingWoffGlyphs).mockReturnValue(["İ"]);
    expect((await planFonts(store, "tr", undefined, inherited))?.heading).toBeUndefined();
    vi.mocked(woffMetrics).mockReturnValue({ weight: 400, em: 0.5 });
    expect((await planFonts(store, "tr", undefined, inherited))?.body).toBeUndefined();
    expect((await planFonts(store, "zz", undefined, undefined, suggestion))?.heading).toBeUndefined();
    expect((await planFonts(store, "tr", undefined, { ...inherited, heading: undefined }))?.heading).toBeUndefined();
    vi.mocked(store.get).mockResolvedValueOnce(null);
    expect((await planFonts(store, "tr", undefined, inherited))?.heading).toBeUndefined();
    vi.mocked(store.get).mockRejectedValueOnce(new Error("read"));
    expect((await planFonts(store, "tr", undefined, inherited))?.heading).toBeUndefined();
  });
});

describe("istekten gelen yazı tipi seçimi", () => {
  it("yalnız katalog adlarını kabul eder ve kimlikle saklar", () => {
    expect(readFontChoice(undefined)).toBeUndefined();
    expect(readFontChoice(null)).toBeUndefined();
    expect(readFontChoice({})).toBeUndefined();
    expect(readFontChoice({ heading: "IBM Plex Sans", body: "ibm-plex-sans", captionLook: "bold" })).toEqual({ heading: "ibm-plex-sans", body: "ibm-plex-sans", captionLook: "bold" });
    expect(() => readFontChoice({ heading: "https://evil.example/a.woff" })).toThrow("Katalogda");
    expect(() => readFontChoice({ captionLook: "neon" })).toThrow("geçersiz");
    expect(() => readFontChoice("inter")).toThrow("geçersiz");
  });
});
