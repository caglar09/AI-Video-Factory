import { describe, expect, it } from "vitest";
import { editNarration } from "../src/actions.ts";
import { briefedScene, briefedScript, isSmallEdit } from "../src/narration-intent.ts";
import { makeState, SCRIPT } from "./pipeline-harness.ts";

const LONG = "Evliya Çelebi bir gece rüyasında Ahi Çelebi Camii'ni gördü ve orada büyük bir kalabalık topladı.";

describe("küçük anlatım düzeltmesi", () => {
  it.each([
    ["noktalama ve büyük harf", "İstanbul uyuyor.", "istanbul uyuyor!"],
    ["kelime içi tek harflik yazım hatası", "Yıl bin altı yüz otuz, Istanbul uykuda.", "Yıl bin altı yüz otuz, İstanbul uykuda."],
    ["iki harfin yer değiştirmesi", "Sultan seyahta etti.", "Sultan seyahat etti."],
    ["eksik bir harf", "Kalabalık camide toplandı.", "Kalabalık camide topland."],
    ["uzun metinde bir-iki kelime", LONG, LONG.replace("büyük bir kalabalık", "kocaman bir kalabalık")],
  ])("küçük sayar: %s", (_name, before, after) => {
    expect(isSmallEdit(before, after, "tr")).toBe(true);
  });

  it.each([
    ["kısa cümlede bir kelime", "At koşar, adam yürür.", "At koşar, adam oturur."],
    ["sayı değişimi", LONG + " Yıl 1630.", LONG + " Yıl 1640."],
    ["uzun metnin büyük bölümü", LONG, "Uyandığında ilk iş olarak yola çıkmaya karar verdi ve Bursa'ya doğru yürüdü."],
    ["kısa kelimede tek harf", "Bu at güzel.", "Bu ot güzel."],
  ])("küçük saymaz: %s", (_name, before, after) => {
    expect(isSmallEdit(before, after, "tr")).toBe(false);
  });

  it("boş metinlerde de tanımlıdır", () => {
    expect(isSmallEdit("", "", "tr")).toBe(true);
    expect(isSmallEdit("", "Yeni.", "en")).toBe(false);
  });
});

describe("yönetmene giden sahne tarifi", () => {
  const state = () => makeState({ lang: "tr" }, { script: structuredClone(SCRIPT) });
  const first = (s: ReturnType<typeof state>) => s.script!.scenes[0]!;

  it("küçük düzeltmeden sonra eski görsel tarif kalır", () => {
    const s = state(), intent = first(s).visualIntent;
    editNarration(s, "s1", first(s).narration.toLocaleUpperCase("tr") + "!");
    expect(briefedScene(s, first(s)).visualIntent).toBe(intent);
  });

  it("anlatılan değişince eski tarif gitmez, sahnenin kendisi değişmez", () => {
    const s = state(), intent = first(s).visualIntent;
    editNarration(s, "s1", "Bambaşka bir olay anlatılıyor artık.");
    expect(briefedScene(s, first(s)).visualIntent).toBe("");
    expect(briefedScript(s).scenes[0]!.visualIntent).toBe("");
    expect(briefedScript(s).scenes[1]!.visualIntent).toBe(s.script!.scenes[1]!.visualIntent);
    expect(first(s).visualIntent).toBe(intent);
  });

  it("art arda küçük düzeltmeler ilk yazımla karşılaştırılır", () => {
    const s = state();
    first(s).narration = "Bir iki üç dört beş altı yedi sekiz dokuz on onbir onikinci onüçüncü.";
    editNarration(s, "s1", first(s).narration.replace("dört", "kırk"));
    editNarration(s, "s1", first(s).narration.replace("beş", "elli"));
    editNarration(s, "s1", first(s).narration.replace("altı", "yüz"));
    expect(briefedScene(s, first(s)).visualIntent).toBe("");
  });

  it("ilk yazıma dönülünce tarif geri gelir", () => {
    const s = state(), { narration, visualIntent } = first(s);
    editNarration(s, "s1", "Bambaşka bir olay anlatılıyor artık.");
    editNarration(s, "s1", narration);
    expect(briefedScene(s, first(s)).visualIntent).toBe(visualIntent);
  });

  it("senaryo yeniden yazılıp tarif değişince eski kayıt geçersizdir", () => {
    const s = state();
    editNarration(s, "s1", "Bambaşka bir olay anlatılıyor artık.");
    first(s).visualIntent = "yepyeni tarif";
    expect(briefedScene(s, first(s)).visualIntent).toBe("yepyeni tarif");
    editNarration(s, "s1", "Üçüncü, yine bambaşka bir metin yazıldı.");
    expect(briefedScene(s, first(s)).visualIntent).toBe("");
  });
});
