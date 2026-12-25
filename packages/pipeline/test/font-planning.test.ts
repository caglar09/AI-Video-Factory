import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ResolvedFont, ResolvedTypography } from "@ys/core/typography";
import type { AssetStore } from "@ys/storage";

vi.mock("../src/font-resolver.ts", async (original) => {
  const actual = await original<typeof import("../src/font-resolver.ts")>();
  return { ...actual, resolveFont: vi.fn() };
});
vi.mock("@ys/core/woff-glyphs", () => ({ woffMetrics: vi.fn(() => ({ weight: 700, em: 0.5 })), missingWoffGlyphs: vi.fn(() => []) }));
import { changeFonts, planFonts, fontLanguageSample, PLANNER_FONTS, readFontChoice } from "../src/font-planning.ts";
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

describe("önizleme ve bitti'de yazı tipi değişikliği", () => {
  /** Düz altyazılı videonun gerçek hâli: altyazı yüzü 600 ağırlığındadır. */
  const small = { ...face, weight: 600 };
  const planned: ResolvedTypography = { ...inherited, body: small };
  it("aynı seçim değişiklik değildir", async () => {
    expect(await changeFonts(store, "tr", undefined, undefined)).toBeUndefined();
    expect(await changeFonts(store, "tr", { captionLook: "plain" }, undefined)).toBeUndefined();
    expect(await changeFonts(store, "tr", { heading: face.id, body: face.id, captionLook: "plain" }, planned)).toBeUndefined();
    // Kalın altyazıda başlık yüzünün kalın ağırlığı yoksa (katalogdan düşmüş yüz) eldeki başlık durur.
    const gone = { ...planned, heading: { ...face, id: "yok" }, body: undefined };
    expect(await changeFonts(store, "tr", { heading: "yok" }, gone)).toBeUndefined();
    // Katalogdan düşmüş altyazı yüzü düz görünümde durur; kalın ağırlığı sorulamadığı için kalına çevrilemez.
    const goneBody = { ...planned, heading: undefined, body: { ...small, id: "yok" } };
    expect(await changeFonts(store, "tr", { body: "yok" }, goneBody)).toBeUndefined();
    await expect(changeFonts(store, "tr", { body: "yok", captionLook: "bold" }, goneBody)).rejects.toThrow("kullanılamıyor");
    expect(resolveFont).not.toHaveBeenCalled();
  });

  it("yeni yüzü indirir, boş rolü stilin varsayılanına döndürür ve kalan gerekçeyi korur", async () => {
    const lora = { ...face, id: "lora", family: "Lora" };
    vi.mocked(resolveFont).mockResolvedValue(lora);
    expect(await changeFonts(store, "tr", { heading: "lora", body: face.id }, planned)).toEqual({ heading: lora, body: small, reason: { heading: "Yazı tipini siz seçtiniz.", body: "B" }, captionLook: "plain" });
    expect(await changeFonts(store, "en", { heading: face.id }, planned)).toEqual({ heading: face, reason: { heading: "H", body: "The style's default font is used." }, captionLook: "plain" });
    // Görünüm değişir, yüz yoktur: önceki "varsayılan" gerekçesi durur.
    expect(await changeFonts(store, "tr", { captionLook: "bold" }, { reason: { heading: "h0", body: "b0" }, captionLook: "plain" })).toEqual({ reason: { heading: "h0", body: "b0" }, captionLook: "bold" });
    expect((await changeFonts(store, "en", { body: "lora" }, undefined))?.reason).toEqual({ heading: "The style's default font is used.", body: "You chose this font." });
  });

  it("kalın altyazı aynı yüzün kalın ağırlığını indirir, gerekçe durur", async () => {
    const changed = await changeFonts(store, "tr", { heading: face.id, body: face.id, captionLook: "bold" }, planned);
    expect(changed).toEqual({ heading: face, body: face, reason: { heading: "H", body: "B" }, captionLook: "bold" });
    expect(vi.mocked(resolveFont).mock.calls[0]![2]).toBe(700);
  });

  it("inmeyen, kalın ağırlığı olmayan ya da bu dile uymayan yüz reddedilir", async () => {
    vi.mocked(resolveFont).mockResolvedValue(undefined);
    await expect(changeFonts(store, "tr", { heading: "lora" }, planned)).rejects.toThrow("Bu yazı tipi bu dil için kullanılamıyor");
    await expect(changeFonts(store, "tr", { body: "abeezee", captionLook: "bold" }, undefined)).rejects.toThrow("kullanılamıyor");
    await expect(changeFonts(store, "zz", { heading: "lora" }, undefined)).rejects.toThrow("kullanılamıyor");
    await expect(changeFonts(store, "tr", { heading: "yok" }, undefined)).rejects.toThrow("kullanılamıyor");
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
