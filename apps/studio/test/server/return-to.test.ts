import { describe, expect, it } from "vitest";
import { parseReturn, readReturn, returnHref, returnValue, withReturn } from "../../src/lib/return-to";

// Git, tamamla, dön (plan §7.8): yalnız izinli hedefler, adres kurma ve çözme; dış adres reddi (açık yönlendirme yok).
describe("dönüş hedefi", () => {
  it("araç kimliği, project-<id> ve cast-<videoId> kabul edilir; yazılışı geri aynı", () => {
    expect(parseReturn("photo")).toEqual({ kind: "tool", tool: "photo" });
    expect(parseReturn("game-asset")).toEqual({ kind: "tool", tool: "game-asset" });
    expect(parseReturn("project-ornek-evliya")).toEqual({ kind: "project", id: "ornek-evliya" });
    expect(parseReturn("cast-2026-12-22-evliya-abc")).toEqual({ kind: "cast", videoId: "2026-12-22-evliya-abc" });
    for (const value of ["photo", "project-ornek-evliya", "cast-v1"]) expect(returnValue(parseReturn(value)!)).toBe(value);
  });

  it.each([
    "https://evil.example", "http://evil.example/x", "//evil.example", "///evil.example", "/\\evil.example", "%2F%2Fevil.example", "/%2Fevil.example",
    "javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,x", "/projects/x", "../photo", "photo/../x", "Photo", "photo ", "project-", "project-../x",
    "project-Evil", "cast-", "cast-a/b", "cast-a?b", "project-a#b", "constructor", "toString", "", undefined, null,
  ])("izinsiz değer yok sayılır: %s", (value) => {
    expect(parseReturn(value as string | undefined)).toBeUndefined();
    expect(readReturn(new URLSearchParams(value ? { return: value } : {}))).toBeUndefined();
  });

  it("adresten okunur; proje ve karakter yalnız kimlik biçimindeyse alınır", () => {
    expect(readReturn(new URLSearchParams("return=video&project=ornek-evliya&pick=ornek-karakter-evliya"))).toEqual({ target: { kind: "tool", tool: "video" }, project: "ornek-evliya", pick: "ornek-karakter-evliya" });
    expect(readReturn({ return: ["photo", "video"], project: "//evil", pick: "<x>" })).toEqual({ target: { kind: "tool", tool: "photo" } });
    expect(readReturn({ return: "cast-v1", project: undefined })).toEqual({ target: { kind: "cast", videoId: "v1" } });
  });

  it("gidilecek iç adrese dönüş sorgusu eklenir; var olan sorgu ve karma korunur, dış adrese dokunulmaz", () => {
    const request = { target: { kind: "tool" as const, tool: "video" as const }, project: "ornek-evliya", pick: "evliya" };
    expect(withReturn("/characters/evliya/build", request)).toBe("/characters/evliya/build?return=video&project=ornek-evliya&pick=evliya");
    expect(withReturn("/characters/new?from=item&return=eski#gorunumler", { target: { kind: "project", id: "p1" }, project: "Kötü" })).toBe("/characters/new?from=item&return=project-p1#gorunumler");
    expect(withReturn("https://evil.example", request)).toBe("https://evil.example");
    expect(withReturn("//evil.example", request)).toBe("//evil.example");
    expect(withReturn("/\\evil.example", request)).toBe("/\\evil.example");
  });

  it("dönüş adresi: araç Stüdyo'ya, proje sayfasına ve Kadro durağına; karakter characterId ile gelir", () => {
    const tool = { target: { kind: "tool" as const, tool: "video" as const }, project: "ornek-evliya", pick: "evliya" };
    expect(returnHref(tool)).toBe("/?tool=video&project=ornek-evliya&characterId=evliya");
    // Dönüşte proje değişmiş: adresteki proje geçerlidir. Projesiz panelde proje yok.
    expect(returnHref({ ...tool, project: "ornek-gokyuzu" })).toBe("/?tool=video&project=ornek-gokyuzu&characterId=evliya");
    expect(returnHref({ target: tool.target })).toBe("/?tool=video");
    // Kurulan karakterin kimliği sonradan belli olursa (Yeni karakter) ikinci değişkenle verilir.
    expect(returnHref({ target: tool.target }, "yeni-karakter")).toBe("/?tool=video&characterId=yeni-karakter");
    expect(returnHref({ target: tool.target }, "Kötü Ad")).toBe("/?tool=video");
    expect(returnHref({ target: { kind: "project", id: "ornek-evliya" }, pick: "mira" })).toBe("/projects/ornek-evliya?characterId=mira");
    expect(returnHref({ target: { kind: "project", id: "ornek-evliya" } })).toBe("/projects/ornek-evliya");
    // Kadro durağından gidildi: dönüşte Kadro açılır, karakter seçili gelir.
    expect(returnHref({ target: { kind: "cast", videoId: "ornek-evliyanin-ruyasi" }, pick: "evliya" })).toBe("/videos/ornek-evliyanin-ruyasi/cast?characterId=evliya");
  });
});
