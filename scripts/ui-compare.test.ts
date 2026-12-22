import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { compareParts, describeResult, findChrome, parseArgs, pickScreens, type ScreenList } from "./ui-compare.mjs";

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe("compareParts", () => {
  const design = { baslik: box(0, 0, 100, 40), kart: box(10, 50, 200, 300) };
  it("pay içindeki kayma fark sayılmaz, dışındaki hangi yönde olduğunu söyler", () => {
    const [ok, moved] = compareParts([{ name: "baslik" }, { name: "kart" }], design, { baslik: box(4, 0, 96, 40), kart: box(10, 55, 200, 290) });
    expect(ok).toEqual({ name: "baslik", ok: true, delta: box(4, 0, -4, 0) });
    expect(moved).toMatchObject({ ok: false, reason: "moved", over: ["y", "height"] });
    expect(describeResult(moved!)).toMatch(/kart.*üst.*yükseklik/);
  });
  it("parçaya özel pay ve karşılaştırılmayan ölçü", () => {
    const app = { baslik: box(0, 0, 100, 48), kart: box(10, 50, 200, 900) };
    expect(compareParts([{ name: "baslik", tolerance: 8 }, { name: "kart", ignore: ["height"] }], design, app).every((r) => r.ok)).toBe(true);
    expect(compareParts([{ name: "baslik" }], design, app, 10)[0]!.ok).toBe(true);
  });
  it("eksik parçayı tarafıyla bildirir", () => {
    const results = compareParts([{ name: "baslik" }, { name: "yok" }], design, { baslik: null });
    expect(results.map((r) => r.reason)).toEqual(["missing-app", "missing-design"]);
    expect(describeResult(results[0]!)).toContain("uygulamada yok");
  });
  it("relativeTo ile yer, başka parçanın köşesinden ölçülür", () => {
    const parts = [{ name: "alan", relativeTo: "panel" }];
    expect(compareParts(parts, { panel: box(800, 0, 380, 900), alan: box(820, 60, 340, 50) }, { panel: box(92, 61, 380, 700), alan: box(112, 121, 340, 50) })[0]!.ok).toBe(true);
    expect(compareParts(parts, { panel: box(0, 0, 1, 1), alan: box(0, 0, 1, 1) }, { panel: null, alan: box(0, 0, 1, 1) })[0]!.reason).toBe("missing-app");
  });
});

describe("komut satırı", () => {
  it("ekran ya da görüntü ister, tanımadığı seçenekte durur", () => {
    expect(parseArgs(["01", "--self", "--width", "390"])).toMatchObject({ screen: "01", self: true, width: 390, lang: "tr", app: "http://127.0.0.1:3100" });
    expect(parseArgs(["--shot", "/jobs", "--lang", "en"])).toMatchObject({ shot: "/jobs", lang: "en" });
    for (const [argv, message] of [[[], "Kullanım"], [["01", "--shot", "/"], "Kullanım"], [["01", "02"], "Tek ekran"], [["01", "--genislik", "3"], "Bilinmeyen seçenek"], [["01", "--app"], "bir değer ister"], [["01", "--app", "--self"], "bir değer ister"], [["01", "--width", "x"], "sayı olmalı"], [["01", "--lang", "de"], "tr ya da en"]] as [string[], string][]) {
      expect(() => parseArgs(argv)).toThrow(message);
    }
  });
  it("04 bütün alt görünümlerini, hepsi listenin tamamını seçer", () => {
    const list = { screens: { "04-video": {}, "04-photo": {}, "01": {} } };
    expect(pickScreens(list, "04")).toEqual(["04-photo", "04-video"]);
    expect(pickScreens(list, "04-video")).toEqual(["04-video"]);
    expect(pickScreens(list, "hepsi")).toHaveLength(3);
    expect(() => pickScreens(list, "4")).toThrow("Ekran bulunamadı: 4");
  });
  it("Chrome'u YS_CHROME ya da bilinen yerlerde bulur, yoksa ne yapılacağını söyler", () => {
    expect(findChrome({ YS_CHROME: "/x/chrome" }, "darwin", () => true)).toBe("/x/chrome");
    expect(() => findChrome({ YS_CHROME: "/x/chrome" }, "darwin", () => false)).toThrow("YS_CHROME yolunda Chrome yok: /x/chrome");
    expect(findChrome({}, "linux", (path) => path.endsWith("chromium"))).toBe("/usr/bin/chromium");
    expect(findChrome({ PROGRAMFILES: "C:" }, "win32", () => true)).toContain("chrome.exe");
    expect(() => findChrome({}, "darwin", () => false)).toThrow(/Google Chrome'u kur.*YS_CHROME/);
  });
});

describe("parcalar.json", () => {
  const root = join(import.meta.dirname, "..", "docs", "yeni-arayuz");
  const list = JSON.parse(readFileSync(join(root, "parcalar.json"), "utf8")) as ScreenList;
  it("on sekiz tasarımın hepsini kapsar", () => {
    const pages = readdirSync(join(root, "html")).filter((file) => file.endsWith(".html"));
    expect(pages).toHaveLength(18);
    expect([...new Set(Object.values(list.screens).map((screen) => screen.html))].sort()).toEqual(pages.sort());
  });
  it.each(Object.entries(list.screens))("%s: adresi ve parçaları düzgün", (_id, screen) => {
    expect(screen.path).toMatch(/^\//);
    const names = screen.parts.map((part) => part.name);
    expect(new Set(names).size).toBe(names.length);
    for (const part of screen.parts) {
      expect(part.name).toMatch(/^[a-z-]+$/);
      expect(part.selector).toBeTruthy();
      if (part.relativeTo) expect(names).toContain(part.relativeTo);
    }
  });
});
