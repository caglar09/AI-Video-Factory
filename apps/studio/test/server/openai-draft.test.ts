// OpenAI uyumlu servis formunun saf yarısı (F26): kayıt ↔ taslak, fiyat kuralı, hazır türler, eski OmniRoute ayarının taşınması.
import { describe, expect, it } from "vitest";
import {
  buildProviderPayload, draftFromTemplate, draftNeedsPrice, editDraft, legacyOmniRouteCovered, omnirouteMigration, openaiKeyName, OPENAI_TEMPLATES, savedPayloads,
  toDraft, uniqueId, type OpenAiDraft,
} from "../../src/lib/openai-draft.ts";
import { openAi, withOpenAi } from "../connection-fixtures.ts";

const draft = (over: Partial<OpenAiDraft> = {}): OpenAiDraft => ({ ...draftFromTemplate(OPENAI_TEMPLATES[0]!, []), id: "o", label: "O", baseUrl: "http://x:1", chat: false, ...over });

describe("buildProviderPayload", () => {
  it("ücretli serviste resim kapalıysa yazılı resim fiyatı gönderilmez", () => {
    const sent = buildProviderPayload(draft({ billingKind: "paid", chat: true, t2i: false, chatModelsText: "a", chatInputUsd: "1", chatOutputUsd: "2", t2iUsd: "0.04" }), "kötü");
    expect(sent.billing).toMatchObject({ kind: "paid", chatInputPer1M: 1_000_000 });
    expect(sent.billing).not.toHaveProperty("t2iPerImage", 40_000);
  });

  it("fiyatlar mikrodolara çevrilir; ses adı ve ek modeller taşınır", () => {
    const sent = buildProviderPayload(draft({
      billingKind: "paid", chat: true, t2i: true, tts: true, video: true, chatModelsText: "a, b", t2iModel: "s1, s2", ttsModel: "k1, k2", ttsVoice: " alloy ", videoModel: "v1, v2",
      chatInputUsd: "1.5", chatOutputUsd: "2.5", t2iUsd: "0.04", ttsUsd: "0.015", videoUsd: "0.1", qualityPrior: "0.85",
    }), "kötü");
    expect(sent.billing).toEqual({ kind: "paid", chatInputPer1M: 1_500_000, chatOutputPer1M: 2_500_000, t2iPerImage: 40_000, ttsPer1kChars: 15_000, videoPerSec: 100_000 });
    expect(sent.models).toEqual({ chat: ["a", "b"], t2i: "s1", t2iMore: ["s2"], tts: "k1", ttsMore: ["k2"], ttsVoice: "alloy", video: "v1", videoMore: ["v2"] });
    expect(sent.qualityPrior).toBe(0.85);
  });

  it("ücretli serviste eksik ya da bozuk fiyat kaydı durdurur; kapalı servis fiyatsız kalabilir", () => {
    const paid = draft({ billingKind: "paid", t2i: true, t2iModel: "m" });
    expect(draftNeedsPrice(paid)).toBe(true);
    expect(() => buildProviderPayload(paid, "kötü")).toThrow("kötü");
    expect(() => buildProviderPayload({ ...paid, t2iUsd: "-1" }, "kötü")).toThrow("kötü");
    expect(() => buildProviderPayload({ ...paid, t2iUsd: "abc" }, "kötü")).toThrow("kötü");
    expect(buildProviderPayload({ ...paid, enabled: false }, "kötü").billing).toEqual({ kind: "paid" });
    expect(draftNeedsPrice(draft({ t2i: true }))).toBe(false);
    expect(draftNeedsPrice(draft({ billingKind: "paid", tts: true }))).toBe(true);
    expect(draftNeedsPrice(draft({ billingKind: "paid", video: true }))).toBe(true);
  });

  it("fiyat bildirmeyen servis ücretsiz sayılmaz; kalite boşsa 0.8", () => {
    const sent = buildProviderPayload(draft({ billingKind: "unknown", qualityPrior: "" }), "");
    expect([sent.billing, sent.qualityPrior]).toEqual([{ kind: "unknown" }, 0.8]);
    expect(buildProviderPayload(draft(), "").billing).toEqual({ kind: "free" });
  });

  it("örnek resim yalnız resim açıkken, sınır yalnız 1 ile 10 arası tam sayıyken yazılır", () => {
    const i2i = draft({ t2i: true, i2i: true, t2iModel: "m" });
    expect(buildProviderPayload(i2i, "").capabilities.i2i).toBe(true);
    expect(buildProviderPayload({ ...i2i, t2i: false }, "").capabilities.i2i).toBeUndefined();
    expect(buildProviderPayload({ ...i2i, i2iMaxRefs: "1" }, "").capabilities.i2iMaxRefs).toBe(1);
    for (const bad of ["", "0", "11", "2.5", "x"]) expect(buildProviderPayload({ ...i2i, i2iMaxRefs: bad }, "").capabilities.i2iMaxRefs).toBeUndefined();
  });
});

describe("kayıtlı servisler", () => {
  it("kayıt taslağa çevrilip geri yazılınca değişmez", () => {
    const item = openAi({
      capabilities: { chat: true, t2i: true, tts: true, video: true, i2i: true, i2iMaxRefs: 4 },
      models: { chat: ["a"], t2i: "s", t2iMore: ["s2"], tts: "k", ttsVoice: "alloy", video: "v" },
      billing: { kind: "paid", chatInputPer1M: 1, chatOutputPer1M: 2, t2iPerImage: 40_000, ttsPer1kChars: 15_000, videoPerSec: 100_000 },
    });
    const { secretConfigured: _c, secretSource: _s, ...saved } = item;
    expect(savedPayloads([item])).toEqual([saved]);
  });

  it("fiyatsız ücretli kayıt listede kapalı sayılır, pencerede kayıttaki hâliyle açılır", () => {
    const item = openAi({ billing: { kind: "paid" }, qualityPrior: undefined, models: {}, capabilities: { t2i: true } });
    expect(toDraft(item).enabled).toBe(false);
    expect(editDraft(item).enabled).toBe(true);
    expect(toDraft(item)).toMatchObject({ qualityPrior: "0.8", chatModelsText: "", t2iModel: "", t2iUsd: "" });
  });

  it("anahtar adı ve boş kimlik", () => {
    expect(openaiKeyName(" lm-studio-2 ")).toBe("OPENAI_COMPAT_KEY__LM_STUDIO_2");
    expect([uniqueId("a", []), uniqueId("a", ["a"]), uniqueId("a", ["a", "a-2"])]).toEqual(["a", "a-2", "a-3"]);
  });
});

describe("eski OmniRoute ayarı", () => {
  const values = { OMNIROUTE_URL: "http://localhost:20128", OMNIROUTE_IMAGE_MODEL: "ag/img", OMNIROUTE_I2I_ENABLED: "1" };
  const same = openAi({ id: "omniroute", baseUrl: "http://localhost:20128/v1" });

  it("yeni düzene tek servis olarak taşınır, fiyatı bilinmiyor kalır", () => {
    expect(omnirouteMigration(withOpenAi([]))).toBeNull();
    expect(omnirouteMigration(withOpenAi([], { effectiveValues: { OMNIROUTE_URL: values.OMNIROUTE_URL } }))).toBeNull();
    expect(omnirouteMigration(withOpenAi([], { effectiveValues: values }))).toMatchObject({ id: "omniroute", capabilities: { t2i: true, i2i: true }, models: { t2i: "ag/img" }, billing: { kind: "unknown" } });
    expect(omnirouteMigration(withOpenAi([], { effectiveValues: { ...values, OMNIROUTE_I2I_ENABLED: "0" } }))!.capabilities).toEqual({ t2i: true });
    expect(omnirouteMigration(withOpenAi([same], { effectiveValues: values }))).toBeNull();
    expect(omnirouteMigration(withOpenAi([{ ...same, baseUrl: "http://other:1" }], { effectiveValues: values }))!.id).toBe("omniroute-2");
  });

  it("aynı adresi karşılayan açık bir servis varsa eski satır gizlenir", () => {
    expect(legacyOmniRouteCovered(withOpenAi([same]))).toBe(false);
    expect(legacyOmniRouteCovered(withOpenAi([], { effectiveValues: values }))).toBe(false);
    expect(legacyOmniRouteCovered(withOpenAi([same], { effectiveValues: values }))).toBe(true);
    expect(legacyOmniRouteCovered(withOpenAi([{ ...same, enabled: false }], { effectiveValues: values }))).toBe(false);
  });
});
