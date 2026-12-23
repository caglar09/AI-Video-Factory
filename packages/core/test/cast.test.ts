import { describe, expect, it } from "vitest";
import { isCastProp, nameInText, scenesNaming } from "../src/cast.ts";

describe("kadro kuralları", () => {
  it("ad metinde Türkçe ekle ya da uzun bir sözcüğüyle bulunur; boş ad hiç bulunmaz", () => {
    expect(nameInText("Nadia'ya seslendi.", "Nadia")).toBe(true);
    expect(nameInText("Kahveci geldi.", "Yaşlı Kahveci")).toBe(true);
    expect(nameInText("Kervan yola çıktı.", "  ")).toBe(false);
    expect(nameInText("Kervan yola çıktı.", "Ali Veli")).toBe(false);
    expect(scenesNaming([{ id: "s1", narration: "Kervan." }, { id: "s2", narration: "x", visualIntent: "Nadia" }], "Nadia")).toEqual(["s2"]);
  });

  it("kadro eşyası yalnız casting'in ya da yapımcının eklediği nesnedir", () => {
    const state = { vectorProps: { c1: {}, c2: { kind: "background" }, u1: {}, x1: {}, c3: { set: "l1" }, c4: { map: {} }, c5: { flag: {} } }, added: [{ id: "u1" }] };
    expect(["c1", "c2", "u1", "x1", "c3", "c4", "c5", "yok"].filter((id) => isCastProp(state, id))).toEqual(["c1", "u1"]);
    expect(isCastProp({ vectorProps: { u1: {} } }, "u1")).toBe(false);
  });
});
