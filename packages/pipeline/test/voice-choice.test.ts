import { describe, expect, it } from "vitest";
import { InMemoryLedger, MediaGateway, type ProviderAdapter } from "@ys/media-gateway";
import {
  keepsPlan,
  narrationKey,
  readVoiceChoice,
  sampleSentence,
  SAMPLE_CHARS,
  setVoice,
  voiceCopy,
  voiceFields,
  voiceImpact,
  voicePolicy,
  voiceQuote,
  voiceSample,
  voiceServices,
  resolveShotTimes,
  changeVoice,
  type EpisodeInput,
  type EpisodeState,
} from "../src/index.ts";
import { loadPronunciationBook } from "../src/pronunciation-settings.ts";
import { MemStore, SCRIPT, STYLE, makeState, voiceOf } from "./pipeline-harness.ts";

const shot = (startWord: number) => ({ startWord, kind: "still_motion", description: "d", imagePrompt: "ip", motionPrompt: "mp", camera: "static", ambience: "none" });
const plan = { scenes: SCRIPT.scenes.map((s) => ({ sceneId: s.id, shots: [shot(0), shot(2)] })) };
const DONE = { style: "x", story: "x", script: "x", cast: "x", concept: "x" };

/** Seslendirilmiş, çekim planı ve kareleri hazır, önizlemesi onaylı bölüm. */
function planned(input: Partial<EpisodeInput> = {}, extra: Partial<EpisodeState> = {}): EpisodeState {
  const voice = { s1: voiceOf("s1"), s2: voiceOf("s2") };
  return makeState({ voiceId: "eski", ...input }, {
    script: structuredClone(SCRIPT),
    style: STYLE,
    shotPlan: structuredClone(plan) as never,
    shots: resolveShotTimes(plan as never, ["s1", "s2"], voice),
    voice,
    voiceProviderId: "old:tts",
    voiceSalt: "s",
    keyframes: { "s1-sh1": { key: "k", mimeType: "image/png" } },
    timeline: {} as never,
    approvals: { script: "t", concept: "t", preview: "t" },
    acceptedWeak: ["s1", "s1-sh1"],
    done: { ...DONE, voice: "x", shots: "x", keyframes: "x", clips: "x", timeline: "x" },
    ...extra,
  });
}

const adapter = (id: string, over: Partial<ProviderAdapter> = {}): ProviderAdapter => ({
  id,
  local: false,
  capabilities: ["tts"],
  limits: {},
  qualityPrior: 0.5,
  price: { unit: "per_1k_chars", usd: 1 },
  generate: async () => ({ files: [{ bytes: new Uint8Array([1]), mimeType: "audio/mpeg" }] }),
  ...over,
});

describe("seçilen sesin isteğe yansıması", () => {
  it("seçim yoksa istek eskisi gibidir; varsa servis sabitlenir ve eski kimlik gitmez", () => {
    expect(voiceFields({ voiceId: "v" })).toEqual({ voiceId: "v" });
    expect(voicePolicy({}, { tier: "premium" })).toEqual({ tier: "premium" });
    const input = { voiceId: "v", voiceChoice: { providerId: "a:tts" } };
    expect(voiceFields(input)).toEqual({ providerId: "a:tts", voicePinned: true });
    expect(voiceFields({ voiceChoice: { providerId: "a:tts", voiceId: "nova" } })).toEqual({ providerId: "a:tts", voicePinned: true, voiceId: "nova" });
    expect(voicePolicy(input, { tier: "premium" })).toEqual({ tier: "premium", order: ["a:tts"], allow: ["a:tts"] });
  });

  it("gelen seçim denetlenir", () => {
    const providers = [adapter("a:tts"), adapter("need:tts", { limits: { requiresVoiceId: true } }), adapter("img:x", { capabilities: ["t2i"] })];
    expect(readVoiceChoice({}, providers)).toEqual({});
    expect(readVoiceChoice({ providerId: "", voiceId: " george " }, providers)).toEqual({ voiceId: "george" });
    expect(readVoiceChoice({ providerId: null, voiceId: null }, providers)).toEqual({});
    expect(readVoiceChoice({ providerId: "a:tts" }, providers)).toEqual({ providerId: "a:tts" });
    expect(readVoiceChoice({ providerId: "a:tts", voiceId: "nova" }, providers)).toEqual({ providerId: "a:tts", voiceId: "nova" });
    for (const bad of [{ voiceId: 5 }, { voiceId: "x".repeat(129) }, { voiceId: "a\nb" }, { providerId: {} }]) {
      expect(() => readVoiceChoice(bad, providers)).toThrow("Ses seçimi geçersiz");
    }
    for (const providerId of ["yok:tts", "img:x"]) expect(() => readVoiceChoice({ providerId }, providers)).toThrow("bağlı değil");
    expect(() => readVoiceChoice({ providerId: "need:tts" }, providers)).toThrow("ses kimliği gerekli");
  });
});

describe("sesi değiştirmek", () => {
  it("planlanmış videoda plan ve kareler durur, önizleme onayı düşer", () => {
    const state = planned();
    expect(setVoice(state, { providerId: "a:tts", voiceId: "nova" })).toBe(true);
    expect(state.input.voiceChoice).toEqual({ providerId: "a:tts", voiceId: "nova" });
    expect(state.input.voiceId).toBeUndefined();
    expect([state.voice, state.voiceProviderId, state.voiceSalt, state.timeline]).toEqual([undefined, undefined, undefined, undefined]);
    expect(state.retime).toBe(narrationKey(state));
    expect(state.done).toEqual({ ...DONE, keyframes: "x", clips: "x" });
    expect(state.approvals).toEqual({ script: "t", concept: "t" });
    expect(state.acceptedWeak).toEqual(["s1-sh1"]);
    expect(state.keyframes).toHaveProperty("s1-sh1");
    // Yarıda kalmışken yeniden seçmek planı yine korur.
    state.voice = {};
    expect(setVoice(state, { providerId: "b:tts" })).toBe(true);
    expect(state.retime).toBe(narrationKey(state));
    expect(state.done.keyframes).toBe("x");
    // "Otomatik"e dönünce seçim silinir.
    state.voice = {};
    expect(setVoice(state, { voiceId: "george" })).toBe(true);
    expect([state.input.voiceChoice, state.input.voiceId]).toEqual([undefined, "george"]);
  });

  it("aynı seçim hiçbir şeyi değiştirmez", () => {
    const state = planned();
    expect(setVoice(state, { voiceId: "eski" })).toBe(false);
    expect(state.voice).toBeDefined();
    state.input.voiceChoice = { providerId: "a:tts" };
    expect(setVoice(state, { providerId: "a:tts" })).toBe(false);
  });

  it("ses aşaması başlamadıysa yalnız kaydeder", () => {
    const state = makeState({ voiceId: "eski" }, { script: SCRIPT, lastError: { stage: "cast", message: "x", at: "t" }, costRequest: {} as never, waitingFor: "cost" });
    expect(setVoice(state, { providerId: "a:tts" })).toBe(false);
    expect([state.lastError, state.costRequest, state.waitingFor, state.retime]).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("plan güncel değilse ya da yoksa ses ve sonrası yeniden üretilir", () => {
    const edited = planned({}, { done: { ...DONE } });
    expect(keepsPlan(edited)).toBe(false);
    expect(setVoice(edited, { providerId: "a:tts" })).toBe(true);
    expect([edited.retime, edited.done]).toEqual([undefined, DONE]);

    const footage = planned({ footage: { narration: true } as never });
    expect(setVoice(footage, { providerId: "a:tts" })).toBe(true);
    expect([footage.retime, footage.done]).toEqual([undefined, DONE]);
  });

  it("çıktısı hazır videoda da değişir (video yeniden alınır); anlatımsız videoda reddedilir", () => {
    const finished = planned({}, { done: { ...DONE, voice: "x", shots: "x", keyframes: "x", clips: "x", timeline: "x", render: "x" }, approvals: { preview: "t" }, render: { path: "v.mp4", at: "t" } });
    expect(setVoice(finished, { providerId: "a:tts" })).toBe(true);
    expect([finished.done.render, finished.done.keyframes, finished.approvals?.preview, finished.render?.path]).toEqual([undefined, "x", undefined, "v.mp4"]);
    for (const input of [{ footage: { narration: false } }, { motion: { narration: false } }, { youtube: {} }]) {
      expect(() => setVoice(planned(input as never), {})).toThrow("seslendirme yok");
    }
  });

  it("eski 'sesi değiştir' eylemi seçimi kaldırır", () => {
    const state = planned({ voiceChoice: { providerId: "a:tts" } });
    changeVoice(state, "");
    expect(state.input.voiceChoice).toBeUndefined();
  });
});

describe("yeni sesli kopya", () => {
  it("plan güncelse kareler ve çizimler kopyaya geçer, yalnız ses ve sonrası yenilenir", () => {
    const source = planned({}, { done: { ...DONE, voice: "x", shots: "x", keyframes: "x", clips: "x", timeline: "x", render: "x" }, vectorProps: { at: { description: "at" } }, review: {} as never });
    const copy = voiceCopy(source, { providerId: "a:tts", voiceId: "nova" });
    expect(copy.input.voiceChoice).toEqual({ providerId: "a:tts", voiceId: "nova" });
    expect(copy.done).toEqual({ ...DONE, keyframes: "x", clips: "x" });
    expect([copy.shots, copy.shotPlan, copy.keyframes, copy.vectorProps]).toEqual([source.shots, source.shotPlan, source.keyframes, source.vectorProps]);
    expect([copy.voice, copy.voiceProviderId, copy.timeline, copy.review, copy.acceptedWeak]).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(copy.retime).toBe(narrationKey(copy));
    expect(source.input.voiceChoice).toBeUndefined();
    // Klip aşaması bitmemiş kaynakta kopyada da bitmemiş kalır.
    expect(voiceCopy({ ...source, done: { ...DONE, shots: "x" } }, {}).done).toEqual(DONE);
  });
});

describe("uygulamadan önce ne olacağı", () => {
  const impact = async (state: EpisodeState) => voiceImpact(state, await loadPronunciationBook(new MemStore()));
  const rendered = { ...DONE, voice: "x", shots: "x", render: "x" };

  it("her durum için bir karşılık", async () => {
    expect(await impact(planned({ footage: { narration: false } as never }))).toBe("none");
    expect(await impact(makeState({}, { script: SCRIPT }))).toBe("save");
    expect(await impact(planned())).toBe("retime");
    expect(await impact(planned({}, { shots: undefined }))).toBe("voice");
    expect(await impact(planned({}, { done: DONE }))).toBe("rebuild");
    expect(await impact(planned({ footage: { narration: true } as never }))).toBe("local");
    // Videosu çıkmış bölümde de ses yerinde değişir.
    expect(await impact(planned({}, { done: rendered }))).toBe("retime");
    expect(await impact(planned({ motion: { narration: true } as never }, { done: rendered }))).toBe("local");
    // Plan yeni kelimelere yerleşmiyorsa (çekim listesi tutmuyor) çekimler yeniden planlanır.
    const broken = planned({}, { script: { ...SCRIPT, scenes: [...SCRIPT.scenes, { ...SCRIPT.scenes[0]!, id: "s3", narration: "  " }] } });
    broken.shots!.pop();
    expect(await impact(broken)).toBe("rebuild");
    expect(await impact({ ...broken, done: rendered })).toBe("rebuild");
  });
});

describe("örnek dinleme", () => {
  const sentence = (narration: string) => sampleSentence(makeState({}, { script: { ...SCRIPT, scenes: [{ ...SCRIPT.scenes[0]!, narration: "" }, { ...SCRIPT.scenes[1]!, narration }] } }));

  it("videonun ilk cümlesini kısaltarak alır", () => {
    expect(sentence("İlk cümle. İkinci cümle.")).toBe("İlk cümle.");
    expect(sentence(`${"kelime ".repeat(40)}son`).length).toBeLessThanOrEqual(SAMPLE_CHARS);
    expect(sentence("a".repeat(400))).toHaveLength(SAMPLE_CHARS);
    expect(() => sampleSentence(makeState())).toThrow("Önce senaryo");
  });

  it("servisleri adları ve ücret türüyle sayar; konuşmayanı atlar", () => {
    const openai = adapter("openai:omni:cingsd/s3-pro", { billing: "unknown", price: { unit: "unknown" }, ...({ model: "cingsd/s3-pro", instance: { label: "OmniRoute" } } as object) });
    expect(voiceServices([openai, adapter("local:say", { local: true, price: { unit: "free" }, limits: { requiresVoiceId: true } }), adapter("img:x", { capabilities: ["t2i"] })])).toEqual([
      { id: "openai:omni:cingsd/s3-pro", service: "openai:omni", name: "OmniRoute", model: "cingsd/s3-pro", billing: "unknown", needsVoiceId: false },
      { id: "local:say", service: "say", model: "say", billing: "free", needsVoiceId: true },
    ]);
  });

  it("tutarı söyler, onaysız ücretli çağrı yapmaz, aynı örnek ikinci kez ödenmez; bölüm değişmez", async () => {
    const store = new MemStore(), ledger = new InMemoryLedger();
    const seen: unknown[] = [];
    const paid = adapter("a:tts", { generate: async (req) => (seen.push(req), { files: [{ bytes: new Uint8Array([1]), mimeType: "audio/mpeg" }] }) });
    const gateway = new MediaGateway({ providers: [paid], store, ledger });
    const state = planned();
    const before = structuredClone(state);
    const quote = await voiceQuote(state, store, gateway, { providerId: "a:tts", voiceId: "nova" });
    expect(quote.sentence).toBe(sampleSentence(state));
    expect(quote.sample).toMatchObject({ priceKnown: true, unknownProviders: [] });
    expect(quote.all.usd).toBeGreaterThan(quote.sample.usd);
    const choice = { providerId: "a:tts", voiceId: "nova" };
    await expect(voiceSample({ state, store, gateway, ledger, choice })).rejects.toThrow();
    expect(seen).toHaveLength(0);
    const first = await voiceSample({ state, store, gateway, ledger, choice, approvedUsd: quote.sample.usd });
    const again = await voiceSample({ state, store, gateway, ledger, choice });
    expect(again.key).toBe(first.key);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ providerId: "a:tts", voiceId: "nova", voicePinned: true });
    expect(state).toEqual(before);
    expect(ledger.entries.every((e) => e.refId === "voice-sample")).toBe(true);
    // "Otomatik": Ayarlar'daki sıra; servis sabitlenmez.
    const auto = await voiceQuote(state, store, gateway, { voiceId: "george" });
    expect(auto.sample.priceKnown).toBe(true);
    expect((await voiceQuote(state, store, gateway, {})).all.priceKnown).toBe(true);
  });

  it("fiyatı bilinmeyen servis 0 sayılmaz ve adıyla onaylanmadan çağrılmaz", async () => {
    const store = new MemStore(), ledger = new InMemoryLedger();
    const gateway = new MediaGateway({ providers: [adapter("u:tts", { price: { unit: "unknown" } })], store, ledger });
    const state = planned();
    const quote = await voiceQuote(state, store, gateway, { providerId: "u:tts" });
    expect(quote.sample).toMatchObject({ priceKnown: false, unknownProviders: ["u:tts"] });
    await expect(voiceSample({ state, store, gateway, ledger, choice: { providerId: "u:tts" } })).rejects.toThrow();
    await expect(voiceSample({ state, store, gateway, ledger, choice: { providerId: "u:tts" }, approvedUnpriced: ["u:tts"] })).resolves.toHaveProperty("key");
  });
});
