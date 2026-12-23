import type { VideoWorkInput } from "@ys/core/video-presets";
import type { EpisodeInput } from "@ys/pipeline";
import { describe, expect, it } from "vitest";
import type { StudioCharacter } from "../../src/app/studio/types.ts";
import { aspectValues, castOf, characterOf, motionOf, seriesValues, videoBody, videoDefaults, videoValuesOf, videoValuesOfWork, withPicks } from "../../src/app/studio/video-values.ts";
import type { RefItem } from "../../src/ui/kit/reference-drop.tsx";

const drawn = (id: string, mascotOf: string[] = []) => ({ id, pack: "flat-explainer", lineStyle: "flat", image: `/${id}.svg`, mascotOf });
const person = (id: string, over: Partial<StudioCharacter> = {}): StudioCharacter => ({ id, name: id, state: "ready", usable: true, order: 0, ...over });
/** evliya: iki görünüş. mira, ali, can, naz: yalnız gerçekçi. kedi: yalnız çizgi çizimi. */
const people = [person("evliya", { drawn: drawn("d1") }), person("mira"), person("ali"), person("can"), person("naz"), person("kedi", { usable: false, state: "failed", drawn: drawn("d2", ["Bilim Kısa"]) })];
const R1 = "00000001-0000-4000-8000-000000000000", R2 = "00000002-0000-4000-8000-000000000000";
const picture = (id: string): RefItem => ({ id, image: `/api/assets/gallery/blobs/${"a".repeat(64)}.png` });
const refOf = (id: string) => (id === "silinmis" ? undefined : picture(id));
const defaults = videoDefaults(undefined, people);

/** Kayıtlı bölüm girdisinin panelin okuduğu alanları. */
const input = (over: object = {}) => ({ topic: "Galata", lang: "en", targetSec: 180, tier: "premium", width: 1920, height: 1080, motionMode: "mixed", aiClipRatio: 0.3, stylePack: "noir", ...over }) as unknown as EpisodeInput;
const read = (over: object, again = true, options: { style?: string; preset?: "tiktok" } = {}) => videoValuesOf(input(over), { again, characters: people, refOf, ...options });

describe("önceki videodan dolan alanlar", () => {
  const full = {
    voiceId: "ses", budgetUsd: 3, captions: false, music: false, sfx: false, motionBrief: "yavaş", cardCharacters: ["evliya", "yok"], sceneImages: [{ itemId: R1, note: "başta" }, { itemId: R2 }, { itemId: "silinmis" }],
    styleHint: "sıcak", short: false, qa: false, realism: false, series: "Kuleler", providerId: "fal:kling", fallbackProviderIds: ["fal:veo"], agentModels: { director: "claude-haiku-5-5" },
  };

  it("'Buna benzer üret' her alanı alır ve aynı istek gövdesini üretir", () => {
    const values = { ...defaults, ...read(full, true, { preset: "tiktok" }) };
    expect(values).toMatchObject({ source: "topic", topic: "Galata", minutes: "3", quality: "premium", look: "animation", motion: "mixed", motionBrief: "yavaş", ratio: 0.3, characterIds: ["evliya"], presenter: "", sceneRefs: [picture(R1), picture(R2)], sceneNotes: { [R1]: "başta" }, style: "noir", preset: "tiktok", planModel: "claude-haiku-5-5" });
    expect(videoBody(values, people, "p1")).toMatchObject({
      topic: "Galata", lang: "en", budgetUsd: 3, projectId: "p1", minutes: 3, tier: "premium", motionMode: "mixed", motionBrief: "yavaş", aiClipRatio: 0.3, cardCharacters: ["evliya"], captions: false, music: false, short: false,
      realism: false, qa: true, series: "Kuleler", providerId: "fal:kling", fallbackProviderIds: ["fal:veo"], styleHint: "sıcak", stylePack: "noir", videoPreset: "tiktok", sceneImages: [{ itemId: R1, note: "başta" }, { itemId: R2 }],
    });
  });

  it("'Aynı karakterle yeni video' konuyu, notu ve sahne resimlerini almaz", () => {
    const values = read(full, false);
    expect(values).not.toHaveProperty("topic");
    expect(values).toMatchObject({ motionBrief: "", sceneRefs: [], sceneNotes: {}, characterIds: ["evliya"], style: "noir", preset: "youtube" });
    expect(read({}, true)).toMatchObject({ motionBrief: "", sceneRefs: [], voiceId: "", limit: "", captions: true, music: true, sfx: true, series: "", model: "", backups: [], planModel: "", styleHint: "", lineStyle: "" });
  });

  it("Çizgi video: anlatan ve kadro karakterlere, anahtarlar alanlara döner; kendi stili kimliğiyle gelir", () => {
    const values = read({ motionMode: "vector", stylePack: "flat-explainer", presenter: "d2", bankCast: ["d1", "d9"], lineStyle: "ink", sideViews: true, reverseViews: false, setDressing: false, world: true, tier: "economy", width: 1080, height: 1920, agentModels: { "vector-director": "claude-haiku-5-5" } });
    expect(values).toMatchObject({ look: "drawing", motion: "", characterIds: ["kedi", "evliya"], presenter: "kedi", lineStyle: "ink", sideViews: true, reverseViews: false, setDressing: false, world: true, quality: "economy", aspect: "9:16", preset: "youtube-shorts", planModel: "claude-haiku-5-5" });
    expect(values).not.toHaveProperty("ratio");
    expect(read({ customStyleId: "c1", presenter: "d9", tier: "eski", width: 1080 })).toMatchObject({ style: "custom", customStyleId: "c1", presenter: "", characterIds: [], quality: "standard", aspect: "1:1" });
  });

  it("öteki kaynaklar: yüklenmiş dosyalar gelmez, ayarları gelir", () => {
    const youtube = { url: "https://youtu.be/x", count: 4, minSec: 20, maxSec: 50, transcribe: false, rights: true };
    expect(read({ youtube })).toMatchObject({ source: "youtube", topic: "", note: "Galata", url: youtube.url, count: "4", minSec: "20", maxSec: "50", transcribe: false });
    expect(read({ youtube }, false)).not.toHaveProperty("url");
    const footage = { uploads: [], sec: 45, texts: ["Bir", "İki"], narration: false, transcribe: false };
    expect(read({ footage, targetSec: 45 })).toMatchObject({ source: "footage", sec: "45", texts: "Bir\nİki", footageNarration: false, transcribe: false });
    expect(read({ footage: { uploads: [], sec: 45 } })).toMatchObject({ texts: "", footageNarration: true, transcribe: true });
    expect(read({ footage }, false)).toMatchObject({ texts: "" });
    expect(read({ motion: { colors: ["#112233", "#445566"], narration: true }, targetSec: 60 })).toMatchObject({ source: "motion", sec: "60", colors: "#112233, #445566", filmNarration: true, aspect: "16:9" });
    expect(read({ motion: {} })).toMatchObject({ colors: "", filmNarration: false });
  });

  it("videosu silinmiş işin kaydından kalan ayarlar", () => {
    expect(videoValuesOfWork({ episodeId: "v1", characterIds: ["d2", "d9"], stylePack: "flat-explainer", lineStyle: "ink", preset: "tiktok", providerId: "fal:kling", agentModels: { "vector-director": "claude-haiku-5-5" } } as unknown as VideoWorkInput, people))
      .toMatchObject({ look: "drawing", characterIds: ["kedi"], presenter: "kedi", style: "flat-explainer", lineStyle: "ink", preset: "tiktok", aspect: "9:16", model: "fal:kling", planModel: "claude-haiku-5-5" });
    const bare = videoValuesOfWork({ episodeId: "v1" } as VideoWorkInput, people);
    expect(bare).toMatchObject({ look: "animation", style: "auto", lineStyle: "", model: "", planModel: "" });
    for (const key of ["characterIds", "preset"]) expect(bare).not.toHaveProperty(key);
  });
});

describe("gelen karakterler", () => {
  const start = { ...defaults, characterIds: ["mira", "ali", "can", "naz"] };
  it("sınır doluysa en eski seçim düşer; zaten seçili olan yeniden eklenmez", () => {
    expect(withPicks(start, ["evliya"], people).patch.characterIds).toEqual(["ali", "can", "naz", "evliya"]);
    expect(withPicks(start, ["mira", "mira"], people).patch.characterIds).toEqual(["ali", "can", "naz", "mira"]);
  });

  it("görünüm karaktere uyar: çizgi kimliğiyle ya da yalnız çizgi çizimiyle gelen Çizgi'yi, çizimi olmayan Animasyon'u açar", () => {
    expect(withPicks(defaults, ["d1"], people).patch).toMatchObject({ look: "drawing", characterIds: ["evliya"], presenter: "evliya" });
    expect(withPicks(defaults, ["evliya"], people).patch).toEqual({ look: defaults.look, characterIds: ["evliya"], presenter: "" });
    expect(withPicks(start, ["kedi"], people).patch).toMatchObject({ look: "drawing", characterIds: ["mira", "ali", "can", "naz", "kedi"], presenter: "kedi" });
    expect(withPicks({ ...defaults, look: "drawing", characterIds: ["kedi"], presenter: "kedi" }, ["evliya"], people).patch).toMatchObject({ look: "drawing", characterIds: ["kedi", "evliya"], presenter: "kedi" });
    expect(withPicks({ ...defaults, look: "drawing" }, ["mira"], people).patch).toMatchObject({ look: "animation", characterIds: ["mira"] });
  });

  it("silinmiş karakter söylenir ve seçimden düşer", () => {
    expect(withPicks({ ...defaults, characterIds: ["yok", "mira"] }, [], people)).toEqual({ patch: { characterIds: ["mira"] }, missing: true });
    expect(withPicks(defaults, ["yok"], people)).toEqual({ patch: { characterIds: [] }, missing: true });
    expect(withPicks(defaults, [], people)).toEqual({ patch: {}, missing: false });
    expect(characterOf("d2", people)?.id).toBe("kedi");
  });

  it("Çizgi'de anlatanla birlikte en çok altı, öteki görünümlerde dört kişi", () => {
    const many = Array.from({ length: 8 }, (_, i) => person(`k${i}`, { drawn: drawn(`x${i}`) }));
    const characterIds = many.map(({ id }) => id);
    expect(castOf({ look: "drawing", characterIds, presenter: "k0" }, many).cast).toHaveLength(6);
    expect(castOf({ look: "drawing", characterIds, presenter: "" }, many).cast).toHaveLength(5);
    expect(castOf({ look: "realistic", characterIds, presenter: "k0" }, many)).toMatchObject({ max: 4, cast: [{ id: "k0" }, { id: "k1" }, { id: "k2" }, { id: "k3" }] });
  });
});

describe("varsayılanlar", () => {
  it("proje ve görünüm: hareket boşken görünüme göre gelir; biçim yayın yerini belirler", () => {
    expect(defaults).toMatchObject({ look: "animation", minutes: "1", lang: "tr", aspect: "16:9", preset: "youtube" });
    expect(motionOf(defaults)).toBe("mixed");
    expect(motionOf({ ...defaults, look: "realistic" })).toBe("animated");
    expect(motionOf({ ...defaults, look: "realistic", motion: "still" })).toBe("still");
    expect(aspectValues("9:16")).toEqual({ preset: "youtube-shorts", aspect: "9:16", short: false });
  });

  it("seri: son bölümün ayarları, çizgi serinin yüzü ve sınırı gelir; hareket notu gelmez", () => {
    const values = seriesValues({ name: "Bilim Kısa", defaults: { lang: "de", minutes: 2, tier: "economy", look: "drawing", aspect: "9:16", motionMode: "vector" } }, people);
    expect(values).toMatchObject({ series: "Bilim Kısa", minutes: "2", motion: "", characterIds: ["kedi"], limit: "", voiceId: "", lineStyle: "", style: "auto", aspect: "9:16" });
    expect(values).not.toHaveProperty("motionBrief");
    const still = seriesValues({ name: "Yeni", defaults: { lang: "tr", minutes: 1, tier: "standard", look: "animation", aspect: "16:9", motionMode: "still", budgetUsd: 2, lineStyle: "ink", voiceId: "s" } }, people);
    expect(still).toMatchObject({ motion: "still", limit: "2", lineStyle: "ink", voiceId: "s" });
    expect(still).not.toHaveProperty("characterIds");
  });
});

it("opens with the project's saved custom style", () => {
  expect(videoDefaults({ id: "p", name: "P", defaultCustomStyleId: "a".repeat(32) }, [])).toMatchObject({ style: "custom", customStyleId: "a".repeat(32) });
});
