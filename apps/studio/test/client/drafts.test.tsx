// @vitest-environment happy-dom
// Araç panelinin taslağı (plan §7.8): biçim, 30 gün, bozuk kayıt, sürüm farkı, iki sekme ve dönüşte gelen karakter.
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DRAFT_MAX_AGE_MS, draftKey, draftStorage, pruneDrafts, readDraft, recognized, removeDraft, useDraft, withPickedCharacter, writeDraft,
} from "../../src/lib/drafts.ts";

const NOW = Date.parse("2026-12-22T12:00:00.000Z");
const defaults = { prompt: "", count: 1, improve: false, characterIds: [] as string[], style: null as string | null, look: { kind: "a" } };

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("taslak anahtarı ve biçimi", () => {
  it("araç ve proje başına bir anahtar; proje yoksa none, geçersiz proje none", () => {
    expect(draftKey("photo", "ornek-evliya")).toBe("ys.draft.photo.ornek-evliya");
    expect(draftKey("video")).toBe("ys.draft.video.none");
    expect(draftKey("video", "../x")).toBe("ys.draft.video.none");
    expect(() => draftKey("a.b")).toThrow("draft tool");
  });

  it("yazılan kayıt {v:1, at, values, refs}; okununca aynı değerler gelir", () => {
    const key = draftKey("photo", "p1");
    writeDraft(localStorage, key, { ...defaults, prompt: "Galata", count: 3 }, ["11111111-1111-4111-8111-111111111111"], NOW);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ v: 1, at: "2026-12-22T12:00:00.000Z", values: { ...defaults, prompt: "Galata", count: 3 }, refs: ["11111111-1111-4111-8111-111111111111"] });
    expect(readDraft(localStorage, key, defaults, NOW)).toEqual({ values: { ...defaults, prompt: "Galata", count: 3 }, saved: { ...defaults, prompt: "Galata", count: 3 }, refs: ["11111111-1111-4111-8111-111111111111"], at: "2026-12-22T12:00:00.000Z" });
  });

  it("kayıt yoksa varsayılanlar; 30 günden eskisi ve bozuğu silinir, boş taslak gelir", () => {
    const key = draftKey("photo");
    expect(readDraft(localStorage, key, defaults, NOW)).toEqual({ values: defaults, saved: {}, refs: [] });
    writeDraft(localStorage, key, { prompt: "eski" }, [], NOW - DRAFT_MAX_AGE_MS - 1);
    expect(readDraft(localStorage, key, defaults, NOW).values.prompt).toBe("");
    expect(localStorage.getItem(key)).toBeNull();
    // Saati ileri makinede yazılmış kayıt hiç eskimezdi: bir günden ileri tarihli kayıt bozuktur, bir saat ileri olan kalır.
    writeDraft(localStorage, key, { prompt: "gelecek" }, [], NOW + 2 * 24 * 60 * 60 * 1000);
    expect(readDraft(localStorage, key, defaults, NOW).values.prompt).toBe("");
    writeDraft(localStorage, key, { prompt: "bir saat ileri" }, [], NOW + 60 * 60 * 1000);
    expect(readDraft(localStorage, key, defaults, NOW).values.prompt).toBe("bir saat ileri");
    for (const broken of ["{", "null", "[]", JSON.stringify({ v: 1, values: {} }), JSON.stringify({ v: "1", at: "2026-12-22T00:00:00.000Z" }), JSON.stringify({ v: 1, at: "dün" })]) {
      localStorage.setItem(key, broken);
      expect(readDraft(localStorage, key, defaults, NOW)).toEqual({ values: defaults, saved: {}, refs: [] });
      expect(localStorage.getItem(key)).toBeNull();
    }
  });

  it("sürüm farkında taslak atılmaz: tanınan ve türü uyan alanlar alınır, refs'teki yazı olmayanlar düşer", () => {
    const key = draftKey("photo");
    localStorage.setItem(key, JSON.stringify({ v: 2, at: "2026-12-22T11:00:00.000Z", values: { prompt: "kalır", count: "3", improve: true, characterIds: ["mira"], style: "noir", look: [], extra: 1, fn: undefined }, refs: ["a", 3, null] }));
    expect(readDraft(localStorage, key, defaults, NOW)).toEqual({
      values: { ...defaults, prompt: "kalır", improve: true, characterIds: ["mira"], style: "noir" }, saved: { prompt: "kalır", improve: true, characterIds: ["mira"], style: "noir" }, refs: ["a"], at: "2026-12-22T11:00:00.000Z",
    });
    localStorage.setItem(key, JSON.stringify({ v: 1, at: "2026-12-22T11:00:00.000Z" }));
    expect(readDraft(localStorage, key, defaults, NOW)).toMatchObject({ values: defaults, refs: [] });
    localStorage.setItem(key, JSON.stringify({ v: 1, at: "2026-12-22T11:00:00.000Z", values: "metin" }));
    expect(readDraft(localStorage, key, defaults, NOW)).toMatchObject({ values: defaults, saved: {} });
    expect(recognized(defaults, "metin")).toEqual(defaults);
    expect(recognized({ a: 1 }, { a: () => 1 })).toEqual({ a: 1 });
  });

  it("depo yoksa ya da hata verirse panel çalışmaya devam eder", () => {
    const broken = { getItem: () => { throw new Error("kapalı"); }, setItem: () => { throw new Error("dolu"); }, removeItem: () => { throw new Error("kapalı"); }, key: () => { throw new Error("x"); }, length: 1 } as unknown as Storage;
    expect(readDraft(broken, "k", defaults, NOW)).toEqual({ values: defaults, saved: {}, refs: [] });
    expect(writeDraft(broken, "k", {}, [], NOW)).toBeUndefined();
    expect(writeDraft(undefined, "k", {}, [], NOW)).toBeUndefined();
    expect(() => removeDraft(broken, "k")).not.toThrow();
    expect(() => pruneDrafts(broken, NOW)).not.toThrow();
    expect(() => pruneDrafts(undefined, NOW)).not.toThrow();
    expect(readDraft(undefined, "k", defaults, NOW)).toEqual({ values: defaults, saved: {}, refs: [] });
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new Error("gizli kip"); });
    expect(draftStorage()).toBeUndefined();
  });

  it("temizlik yalnız eski ve bozuk taslakları siler", () => {
    writeDraft(localStorage, draftKey("photo"), {}, [], NOW);
    writeDraft(localStorage, draftKey("video"), {}, [], NOW - DRAFT_MAX_AGE_MS - 5);
    localStorage.setItem(draftKey("model3d"), "bozuk");
    localStorage.setItem("ys.locale", "tr");
    pruneDrafts(localStorage, NOW);
    expect(Object.keys(localStorage).sort()).toEqual(["ys.draft.photo.none", "ys.locale"]);
  });
});

describe("dönüşte gelen karakter (§7.8 durum tablosu)", () => {
  it("üretim sürerken dönüş: karakter seçime eklenir (hazır olması beklenmez)", () => {
    expect(withPickedCharacter(["mira"], "evliya")).toEqual({ ids: ["mira", "evliya"], dropped: [] });
    expect(withPickedCharacter(["evliya"], "evliya")).toEqual({ ids: ["evliya"], dropped: [] });
    expect(withPickedCharacter(["a"], undefined)).toEqual({ ids: ["a"], dropped: [] });
  });

  it("sınır doluysa en eskisi düşer", () => {
    expect(withPickedCharacter(["a", "b", "c", "d"], "e", { max: 4 }).ids).toEqual(["b", "c", "d", "e"]);
  });

  it("karakter silindi: seçim düşer ve söylenir; silinmiş karakter dönüşte eklenmez", () => {
    expect(withPickedCharacter(["mira", "silinen"], "evliya", { known: new Set(["mira", "evliya"]) })).toEqual({ ids: ["mira", "evliya"], dropped: ["silinen"] });
    expect(withPickedCharacter(["mira"], "yok", { known: new Set(["mira"]) })).toEqual({ ids: ["mira"], dropped: ["yok"] });
  });
});

describe("useDraft", () => {
  it("panel kapandıktan sonraki yazım, resim adı vermiyorsa depodaki resimleri korur", () => {
    const hook = renderHook(() => useDraft("photo", "p1", defaults));
    const { set } = hook.result.current;
    act(() => set({ prompt: "ilk" }, ["11111111-1111-4111-8111-111111111111"]));
    hook.unmount();
    set({ count: 2 });
    expect(JSON.parse(localStorage.getItem("ys.draft.photo.p1")!)).toMatchObject({ values: { prompt: "ilk", count: 2 }, refs: ["11111111-1111-4111-8111-111111111111"] });
  });

  it("panele yaz, sayfayı kapat, aç: değerler duruyor", async () => {
    const first = renderHook(() => useDraft("photo", "p1", defaults));
    expect(first.result.current.ready).toBe(true);
    act(() => first.result.current.set({ prompt: "Galata Kulesi", count: 2 }, ["11111111-1111-4111-8111-111111111111"]));
    act(() => first.result.current.set({ improve: true }));
    first.unmount();
    const again = renderHook(() => useDraft("photo", "p1", defaults));
    expect(again.result.current.values).toMatchObject({ prompt: "Galata Kulesi", count: 2, improve: true });
    expect(again.result.current.refs).toEqual(["11111111-1111-4111-8111-111111111111"]);
  });

  it("karakter kurma yarıda bırakıldı: taslak durur; dönüşte proje değişmişse adresteki projenin taslağı okunur", () => {
    writeDraft(localStorage, draftKey("video", "p1"), { prompt: "p1 konusu" }, []);
    writeDraft(localStorage, draftKey("video", "p2"), { prompt: "p2 konusu" }, []);
    const hook = renderHook(({ project }) => useDraft("video", project, defaults), { initialProps: { project: "p1" } });
    expect(hook.result.current.values.prompt).toBe("p1 konusu");
    hook.rerender({ project: "p2" });
    expect(hook.result.current.values.prompt).toBe("p2 konusu");
    act(() => hook.result.current.set({ count: 5 }));
    expect(JSON.parse(localStorage.getItem("ys.draft.video.p2")!).values).toMatchObject({ prompt: "p2 konusu", count: 5 });
    expect(JSON.parse(localStorage.getItem("ys.draft.video.p1")!).values.count).toBeUndefined();
  });

  it("gönderimden sonra temizlenir", () => {
    const hook = renderHook(() => useDraft("photo", undefined, defaults));
    act(() => hook.result.current.set({ prompt: "x" }));
    act(() => hook.result.current.clear());
    expect(hook.result.current.values).toEqual(defaults);
    expect(localStorage.getItem("ys.draft.photo.none")).toBeNull();
  });

  it("öbür sekme yazınca uyarılır; 'Oradakini getir' onu okur; kendi yazdığı ve başka anahtar uyarmaz", () => {
    const hook = renderHook(() => useDraft("photo", undefined, defaults));
    act(() => hook.result.current.set({ prompt: "bu sekme" }));
    const own = localStorage.getItem("ys.draft.photo.none");
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "ys.draft.photo.none", newValue: own })); });
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "ys.draft.video.none", newValue: "x" })); });
    expect(hook.result.current.stale).toBe(false);
    writeDraft(localStorage, "ys.draft.photo.none", { prompt: "öbür sekme" }, []);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "ys.draft.photo.none", newValue: localStorage.getItem("ys.draft.photo.none") })); });
    expect(hook.result.current.stale).toBe(true);
    expect(hook.result.current.values.prompt).toBe("bu sekme");
    act(() => hook.result.current.reload());
    expect(hook.result.current).toMatchObject({ stale: false, values: { prompt: "öbür sekme" } });
    hook.unmount();
  });

  it("ilk çizimde (sunucu) varsayılanlar, depo yoksa da çalışır", () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => { throw new Error("gizli kip"); });
    const hook = renderHook(() => useDraft("photo", undefined, defaults));
    expect(hook.result.current.unsaved).toBe(false);
    act(() => hook.result.current.set({ prompt: "yazılmaz ama ekranda" }));
    expect(hook.result.current.values.prompt).toBe("yazılmaz ama ekranda");
    // Panel "Taslak bu tarayıcıda saklanamıyor" der.
    expect(hook.result.current.unsaved).toBe(true);
  });

  it("proje değişince taslağı olmayan proje kendi varsayılanını gösterir; taslağı olan taslağını", () => {
    writeDraft(localStorage, draftKey("photo", "p3"), { prompt: "p3 taslağı" }, []);
    const hook = renderHook(({ project, style }) => useDraft("photo", project, { ...defaults, style }), { initialProps: { project: "p1", style: "watercolor" as string | null } });
    expect(hook.result.current.values.style).toBe("watercolor");
    hook.rerender({ project: "p2", style: "noir" });
    expect(hook.result.current.values.style).toBe("noir");
    hook.rerender({ project: "p3", style: "clay" });
    expect(hook.result.current.values).toMatchObject({ prompt: "p3 taslağı", style: "clay" });
  });

  it("sonradan gelen varsayılan görünür; kullanıcının değiştirdiği alan değişmez", () => {
    const hook = renderHook(({ style, count }) => useDraft("photo", "p1", { ...defaults, style, count }), { initialProps: { style: null as string | null, count: 1 } });
    act(() => hook.result.current.set({ count: 4 }));
    hook.rerender({ style: "noir", count: 9 });
    expect(hook.result.current.values).toMatchObject({ style: "noir", count: 4 });
    // Taslakta yalnız değiştirilen alan durur.
    expect(JSON.parse(localStorage.getItem("ys.draft.photo.p1")!).values).toEqual({ count: 4 });
    // Değer değişmediyse aynı nesne döner (her çizimde yeni varsayılan nesnesi verilse de).
    const before = hook.result.current.values;
    hook.rerender({ style: "noir", count: 9 });
    expect(hook.result.current.values).toBe(before);
  });

  it("proje değişip okuma henüz yapılmadan yazılan değer yeni projenin taslağına gider", () => {
    writeDraft(localStorage, draftKey("photo", "p2"), { prompt: "p2 konusu" }, []);
    const hook = renderHook(({ project }) => useDraft("photo", project, defaults), { initialProps: { project: "p1" } });
    act(() => {
      hook.rerender({ project: "p2" });
      hook.result.current.set({ count: 7 });
    });
    expect(localStorage.getItem("ys.draft.photo.p1")).toBeNull();
    expect(JSON.parse(localStorage.getItem("ys.draft.photo.p2")!).values).toEqual({ prompt: "p2 konusu", count: 7 });
    expect(hook.result.current.values).toMatchObject({ prompt: "p2 konusu", count: 7 });
  });
});
