import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import {
  assertSafeOpenAiUrl,
  BUILTIN_ALLOWED_REMOTE_HOSTS,
  cancelBodyQuietly,
  cleanOpenAiProviders,
  cleanOpenAiProvidersWithWarnings,
  DEFAULT_OPENAI_QUALITY_PRIOR,
  formatText,
  isLocalizedError,
  isLoopbackHost,
  isOpenAiSecretKey,
  isPrivateOrReservedIp,
  MAX_OPENAI_PROVIDERS,
  normalizeOpenAiProvider,
  openaiNeedsPrice,
  openaiUsable,
  openaiInstanceIdFromSecretKey,
  openaiSecretKey,
  askedLabel,
  markUnpriced,
  parseAllowedRemoteHosts,
  readCappedResponse,
  readOpenAiProvidersFromEnv,
  readOpenAiProvidersFromEnvWithWarnings,
  resolveAndCheckOpenAiUrl,
  safeUrlHost,
  type Msg,
  validateOpenAiBaseUrl,
  validateOpenAiProviders,
} from "../src/index.ts";
import {
  assertSafeOpenAiUrlWithDns,
  createSafeLookup,
  nodeResolveHost,
  resolveOpenAiUrlWithDns,
  safeOpenAiNodeFetch,
} from "../src/openai-network.ts";

const errObj = (fn: () => unknown) => {
  try {
    fn();
    throw new Error("expected LocalizedError");
  } catch (e) {
    expect(isLocalizedError(e)).toBe(true);
    return e as { text: Msg };
  }
};

const errKey = (fn: () => unknown): string => errObj(fn).text.key;

const errObjAsync = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    throw new Error("expected LocalizedError");
  } catch (e) {
    expect(isLocalizedError(e)).toBe(true);
    return e as { text: Msg };
  }
};

const errKeyAsync = async (fn: () => Promise<unknown>): Promise<string> => (await errObjAsync(fn)).text.key;

describe("OpenAI-compatible provider schemas and secret keys", () => {
  it("maps instance ids to dynamic secret keys reversibly", () => {
    expect(openaiSecretKey("my-openrouter")).toBe("OPENAI_COMPAT_KEY__MY_OPENROUTER");
    expect(openaiInstanceIdFromSecretKey("OPENAI_COMPAT_KEY__MY_OPENROUTER")).toBe("my-openrouter");
    expect(isOpenAiSecretKey("OPENAI_COMPAT_KEY__OLLAMA_1")).toBe(true);
    expect(isOpenAiSecretKey("FAL_KEY")).toBe(false);
    expect(openaiInstanceIdFromSecretKey("FAL_KEY")).toBeUndefined();
    expect(errKey(() => openaiSecretKey("Bad_Id"))).toBe("api.config.openaiInvalidId");
    expect(errKey(() => openaiSecretKey("   "))).toBe("api.config.openaiInvalidId");
  });

  it("normalizes blank fields, canonicalizes baseUrl, and validates capability models/prices", () => {
    const clean = normalizeOpenAiProvider({
      id: " local-ollama ",
      label: " Local Ollama ",
      baseUrl: "http://LOCALHOST:11434/v1/",
      capabilities: { chat: true, t2i: false },
      models: {
        chat: [" llama3.3 ", " ", "llama3.3", "qwen2.5:7b"],
        t2i: "   ",
        tts: "",
        ttsVoice: " ",
      },
      billing: { kind: "paid", chatInputPer1M: 1500, chatOutputPer1M: 3000, t2iPerImage: "", ttsPer1kChars: null },
    });

    expect(clean).toEqual({
      id: "local-ollama",
      label: "Local Ollama",
      baseUrl: "http://localhost:11434/v1",
      enabled: true,
      capabilities: { chat: true, t2i: false, tts: false, video: false },
      models: { chat: ["llama3.3", "qwen2.5:7b"] },
      billing: { kind: "paid", chatInputPer1M: 1500, chatOutputPer1M: 3000 },
      qualityPrior: DEFAULT_OPENAI_QUALITY_PRIOR,
    });

    const canonicalRemote = normalizeOpenAiProvider({
      id: "all-paid",
      label: "All Paid",
      baseUrl: "HTTPS://API.OPENAI.COM:443/v1/",
      enabled: false,
      capabilities: { chat: true, t2i: true, tts: true },
      models: { chat: ["gpt-4o"], t2i: "dall-e-3", tts: "tts-1", ttsVoice: "alloy" },
      billing: { kind: "paid", chatInputPer1M: 100, chatOutputPer1M: 200, t2iPerImage: 40000, ttsPer1kChars: 15000 },
      qualityPrior: 0.95,
    });
    const more = normalizeOpenAiProvider({
      id: "multi", label: "Multi", baseUrl: "http://localhost:20128", capabilities: { t2i: true, tts: true, video: true },
      models: { t2i: "a", t2iMore: ["b", "a", " ", "b"], tts: "t", ttsMore: ["t2"], ttsVoice: "alloy", video: "v", videoMore: ["v2"] },
      billing: { kind: "free" },
    });
    expect(more.models).toEqual({ t2i: "a", t2iMore: ["b"], tts: "t", ttsMore: ["t2"], ttsVoice: "alloy", video: "v", videoMore: ["v2"] });
    expect(() => normalizeOpenAiProvider({
      id: "bad", label: "Bad", baseUrl: "http://localhost:20128", capabilities: { t2i: true }, models: { t2i: "a", t2iMore: ["b c!"] }, billing: { kind: "free" },
    })).toThrow();
    expect(canonicalRemote.baseUrl).toBe("https://api.openai.com/v1");
    expect(canonicalRemote.models).toEqual({ chat: ["gpt-4o"], t2i: "dall-e-3", tts: "tts-1", ttsVoice: "alloy" });
    expect(canonicalRemote.enabled).toBe(false);
    expect(canonicalRemote.qualityPrior).toBe(0.95);
    expect(canonicalRemote.billing).toEqual({
      kind: "paid",
      chatInputPer1M: 100,
      chatOutputPer1M: 200,
      t2iPerImage: 40000,
      ttsPer1kChars: 15000,
    });

    // "Fiyat bildirmiyor" ayrı bir ücret türüdür: ücretsiz sayılmaz.
    expect(normalizeOpenAiProvider({ id: "omni", label: "Omni", baseUrl: "http://localhost:20128", capabilities: { t2i: true }, models: { t2i: "a" }, billing: { kind: "unknown" } }).billing).toEqual({ kind: "unknown" });

    const disabledFree = normalizeOpenAiProvider({
      id: "idle-free",
      label: "Idle",
      baseUrl: "http://localhost:1234/",
      models: { chat: ["  "] },
      billing: { kind: "free" },
    });
    expect(disabledFree.models).toEqual({});
  });

  it("enforces models, TTS voice, and paid integer prices for every enabled capability", () => {
    const base = { id: "local", label: "Local", baseUrl: "http://localhost:11434" };
    expect(errKey(() => normalizeOpenAiProvider({ ...base, capabilities: { chat: true } }))).toBe(
      "api.config.openaiMissingChatModels",
    );
    expect(errKey(() => normalizeOpenAiProvider({ ...base, capabilities: { chat: true }, models: { chat: ["  "] } }))).toBe(
      "api.config.openaiMissingChatModels",
    );
    expect(errKey(() => normalizeOpenAiProvider({ ...base, capabilities: { t2i: true } }))).toBe(
      "api.config.openaiMissingT2iModel",
    );
    expect(errKey(() => normalizeOpenAiProvider({ ...base, capabilities: { tts: true } }))).toBe(
      "api.config.openaiMissingTtsModel",
    );
    expect(normalizeOpenAiProvider({ ...base, capabilities: { tts: true }, models: { tts: "tts-1" } }).models.ttsVoice).toBeUndefined();
    expect(errKey(() => normalizeOpenAiProvider({ ...base, capabilities: { video: true } }))).toBe(
      "api.config.openaiMissingVideoModel",
    );
    expect(
      errKey(() =>
        normalizeOpenAiProvider({ ...base, capabilities: { video: true }, models: { video: "runway/gen-3" }, billing: { kind: "paid" } }),
      ),
    ).toBe("api.config.openaiMissingPaidPrice");
    const vid = normalizeOpenAiProvider({
      ...base,
      capabilities: { video: true },
      models: { video: "runway/gen-3" },
      billing: { kind: "paid", videoPerSec: 50_000 },
    });
    expect(vid.models.video).toBe("runway/gen-3");
    expect(vid.billing).toEqual({ kind: "paid", videoPerSec: 50_000 });

    expect(
      errKey(() =>
        normalizeOpenAiProvider({
          ...base,
          capabilities: { chat: true },
          models: { chat: ["m1"] },
          billing: { kind: "paid", chatInputPer1M: 100 },
        }),
      ),
    ).toBe("api.config.openaiMissingPaidPrice");
    expect(
      errKey(() =>
        normalizeOpenAiProvider({
          ...base,
          capabilities: { t2i: true },
          models: { t2i: "img-1" },
          billing: { kind: "paid" },
        }),
      ),
    ).toBe("api.config.openaiMissingPaidPrice");
    expect(
      errKey(() =>
        normalizeOpenAiProvider({
          ...base,
          capabilities: { tts: true },
          models: { tts: "tts-1", ttsVoice: "alloy" },
          billing: { kind: "paid" },
        }),
      ),
    ).toBe("api.config.openaiMissingPaidPrice");
  });

  it("rejects malformed, duplicate, or out-of-bounds providers strictly without leaking raw URLs", () => {
    expect(errKey(() => validateOpenAiProviders("not-array"))).toBe("api.badJson");
    expect(errKey(() => normalizeOpenAiProvider(null))).toBe("api.config.openaiInvalidId");
    expect(errKey(() => normalizeOpenAiProvider({ id: 123 }))).toBe("api.config.openaiInvalidId");
    expect(errKey(() => normalizeOpenAiProvider({ id: "" }))).toBe("api.config.openaiInvalidId");
    expect(errKey(() => normalizeOpenAiProvider({ id: "", label: "A", baseUrl: "http://localhost:11434" }))).toBe("api.config.openaiInvalidId");
    expect(errKey(() => normalizeOpenAiProvider({ id: "Bad", label: "A", baseUrl: "http://localhost:11434" }))).toBe("api.config.openaiInvalidId");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "   ", baseUrl: "http://localhost:11434" }))).toBe("api.config.openaiInvalidLabel");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "not-a-url" }))).toBe("api.config.openaiInvalidUrl");

    const leakCheck = errObj(() =>
      normalizeOpenAiProvider({
        id: "ok",
        label: "A",
        baseUrl: "https://user:super-secret@evil.example.com?token=leak123",
      }),
    );
    expect(leakCheck.text.key).toBe("api.config.openaiInvalidUrl");
    const rendered = formatText("en", leakCheck.text);
    expect(rendered).not.toContain("super-secret");
    expect(rendered).not.toContain("leak123");
    expect(rendered).toContain("evil.example.com");

    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "https://evil.example.com" }))).toBe(
      "api.config.openaiRemoteHostNotAllowed",
    );
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "https://api.openai.com:8443" }))).toBe(
      "api.config.openaiRemotePortNotAllowed",
    );
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "http://localhost:11434", qualityPrior: 1.5 }))).toBe("api.config.openaiInvalidQuality");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "http://localhost:11434", qualityPrior: -0.1 }))).toBe("api.config.openaiInvalidQuality");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "http://localhost:11434", billing: "free" }))).toBe("api.config.openaiInvalidBilling");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "http://localhost:11434", billing: { kind: "other" } }))).toBe("api.config.openaiInvalidBilling");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "http://localhost:11434", billing: { kind: "paid", t2iPerImage: -1 } }))).toBe("api.config.openaiInvalidBilling");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "http://localhost:11434", billing: { kind: "paid", t2iPerImage: 1.5 } }))).toBe("api.config.openaiInvalidBilling");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "http://localhost:11434", models: { chat: ["bad model!"] } }))).toBe("api.config.openaiInvalidModel");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "http://localhost:11434", models: { tts: "bad model!" } }))).toBe("api.config.openaiInvalidModel");

    const one = { id: "a", label: "A", baseUrl: "http://localhost:11434" };
    expect(errKey(() => validateOpenAiProviders([one, one]))).toBe("api.config.openaiDuplicateId");
    expect(
      errKey(() =>
        validateOpenAiProviders(Array.from({ length: MAX_OPENAI_PROVIDERS + 1 }, (_, i) => ({ ...one, id: `p${i}` }))),
      ),
    ).toBe("api.config.openaiTooMany");
  });

  it("cleans malformed lists with warnings and parses env JSON safely", () => {
    const valid = { id: "a", label: "A", baseUrl: "http://localhost:11434" };
    expect(cleanOpenAiProviders(undefined)).toEqual([]);
    expect(cleanOpenAiProvidersWithWarnings(null).warnings[0]?.reason.key).toBe("api.badJson");

    const withWarnings = cleanOpenAiProvidersWithWarnings([
      valid,
      { ...valid, label: "dup" },
      { id: "bad-remote", label: "Bad", baseUrl: "https://evil.example.com" },
      { id: "   ", label: "Empty", baseUrl: "http://localhost:11434" },
      "invalid-entry",
    ]);
    expect(withWarnings.providers).toHaveLength(1);
    expect(withWarnings.warnings.map((w) => [w.id, w.reason.key])).toEqual([
      ["a", "api.config.openaiDuplicateId"],
      ["bad-remote", "api.config.openaiRemoteHostNotAllowed"],
      [undefined, "api.config.openaiInvalidId"],
      [undefined, "api.config.openaiInvalidId"],
    ]);

    const tooMany = Array.from({ length: MAX_OPENAI_PROVIDERS + 1 }, (_, i) => ({ ...valid, id: `p${i}` }));
    const capped = cleanOpenAiProvidersWithWarnings(tooMany);
    expect(capped.providers).toHaveLength(MAX_OPENAI_PROVIDERS);
    expect(capped.warnings[0]?.reason.key).toBe("api.config.openaiTooMany");

    expect(readOpenAiProvidersFromEnv({})).toEqual([]);
    expect(readOpenAiProvidersFromEnvWithWarnings({ YS_OPENAI_PROVIDERS: "{bad" }).warnings[0]?.reason.key).toBe("api.badJson");
    expect(readOpenAiProvidersFromEnv({ YS_OPENAI_PROVIDERS: JSON.stringify([valid]) })).toHaveLength(1);
  });
});

describe("URL, host allowlist, IPv4/IPv6 SSRF, connect-time Agent lookup, timeout and size cap", () => {
  it("parses allowed remote hosts, loopback hosts, and safeUrlHost", () => {
    expect(parseAllowedRemoteHosts()).toEqual([]);
    expect(parseAllowedRemoteHosts(" api.Example.COM., llm.internal ; llm.internal ")).toEqual([
      "api.example.com",
      "llm.internal",
    ]);
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("[::1]")).toBe(true);
    expect(isLoopbackHost("::1")).toBe(true);
    expect(isLoopbackHost("api.openai.com")).toBe(false);
    expect(safeUrlHost("https://user:pass@api.openai.com/v1?k=secret")).toBe("api.openai.com");
    expect(safeUrlHost("not-a-url")).toBe("(invalid)");
    expect(safeUrlHost("file:///etc/passwd")).toBe("(invalid)");
  });

  it("blocks private, loopback, link-local, metadata, NAT64, IPv4-compatible, Teredo, 6to4, SRv6, RFC 9637 and 192.88.99.0/24", () => {
    const blocked = [
      "0.0.0.0",
      "10.0.0.1",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "172.31.255.254",
      "192.0.0.1",
      "192.0.2.1",
      "192.88.99.0",
      "192.88.99.1",
      "192.88.99.255",
      "192.168.1.10",
      "198.18.0.1",
      "198.51.100.1",
      "203.0.113.1",
      "224.0.0.1",
      "240.0.0.1",
      "255.255.255.255",
      "::",
      "::1",
      // IPv4-compatible ::a.b.c.d
      "::7f00:1",
      "::127.0.0.1",
      "::a9fe:a9fe",
      // NAT64 64:ff9b::/96 ve local-use 64:ff9b:1::/48
      "64:ff9b::7f00:1",
      "64:ff9b::a9fe:a9fe",
      "64:ff9b::10.0.0.1",
      "64:ff9b:1::1",
      // Teredo 2001::/32
      "2001::1",
      "2001:0:4136:e378:8000:63bf:3fff:fdd2",
      // 6to4 2002::/16 (private & 192.88.99.x)
      "2002:0a00:0001::1",
      "2002:7f00:0001::1",
      "2002:a9fe:a9fe::1",
      "2002:c058:6301::1",
      // SRv6 5f00::/16 ve dokümantasyon 3fff::/20
      "5f00::1",
      "3fff::1",
      "3fff:0fff::1",
      // Diğer özel / ayrılmış IPv6
      "fe80::1",
      "fe80::1%eth0",
      "fec0::1",
      "fc00::1",
      "fd12:3456::1",
      "ff02::1",
      "100::1",
      "2001:db8::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
      "010.0.0.1",
      "not-an-ip",
      "1::2::3",
      "1:2:3",
      "1:2:3:4:5:6:7:8:9",
      "gggg::1",
      "::1.2.3.999",
      "1.2.3.4::1",
      "::ffff:192.168.1.1:5",
      "1::zzzz",
      "1:2:3:4::5:6:7:8",
    ];
    for (const ip of blocked) {
      expect(isPrivateOrReservedIp(ip), ip).toBe(true);
    }

    const allowed = [
      "1.1.1.1",
      "8.8.8.8",
      "100.128.0.1",
      "172.32.0.1",
      "192.169.1.1",
      "::8.8.8.8",
      "64:ff9b::0808:0808",
      "64:ff9b:0:1::1",
      "::ffff:8.8.8.8",
      "2002:0808:0808::1",
      "3fff:1000::1",
      "2606:4700:4700::1111",
      "2001:4860:4860:0:0:0:0:8888",
    ];
    for (const ip of allowed) {
      expect(isPrivateOrReservedIp(ip), ip).toBe(false);
    }
  });

  it("enforces HTTPS, port 443, allowlist, loopback http, and YS_ALLOW_REMOTE_URLS=1", () => {
    expect(validateOpenAiBaseUrl("not-url")).toEqual({ ok: false, reason: "openaiInvalidUrl" });
    expect(validateOpenAiBaseUrl("ftp://localhost:11434")).toEqual({ ok: false, reason: "openaiInvalidUrl" });
    expect(validateOpenAiBaseUrl("https://u:p@api.openai.com")).toEqual({ ok: false, reason: "openaiInvalidUrl" });
    expect(validateOpenAiBaseUrl("https://api.openai.com?token=1")).toEqual({ ok: false, reason: "openaiInvalidUrl" });
    expect(validateOpenAiBaseUrl("https://api.openai.com#frag")).toEqual({ ok: false, reason: "openaiInvalidUrl" });

    expect(validateOpenAiBaseUrl("http://localhost:11434/")).toEqual({
      ok: true,
      value: "http://localhost:11434",
      isLoopback: true,
    });
    expect(validateOpenAiBaseUrl("http://127.0.0.1:1234/v1/")).toEqual({
      ok: true,
      value: "http://127.0.0.1:1234/v1",
      isLoopback: true,
    });
    expect(validateOpenAiBaseUrl("http://[::1]:20128")).toEqual({
      ok: true,
      value: "http://[::1]:20128",
      isLoopback: true,
    });

    for (const host of BUILTIN_ALLOWED_REMOTE_HOSTS) {
      expect(validateOpenAiBaseUrl(`https://${host}:443/v1/`)).toEqual({
        ok: true,
        value: `https://${host}/v1`,
        isLoopback: false,
      });
    }

    expect(validateOpenAiBaseUrl("http://api.openai.com")).toEqual({ ok: false, reason: "openaiRemoteHttpsRequired" });
    expect(validateOpenAiBaseUrl("https://api.openai.com:8443/v1")).toEqual({
      ok: false,
      reason: "openaiRemotePortNotAllowed",
    });
    expect(validateOpenAiBaseUrl("https://169.254.169.254")).toEqual({ ok: false, reason: "openaiBlockedIp" });
    expect(validateOpenAiBaseUrl("https://[fc00::1]")).toEqual({ ok: false, reason: "openaiBlockedIp" });
    expect(validateOpenAiBaseUrl("https://unknown.example.com")).toEqual({
      ok: false,
      reason: "openaiRemoteHostNotAllowed",
    });
    expect(
      validateOpenAiBaseUrl("https://custom.llm.internal/", { allowedRemoteHosts: ["", "custom.llm.internal"] }),
    ).toEqual({ ok: true, value: "https://custom.llm.internal", isLoopback: false });

    expect(validateOpenAiBaseUrl("http://192.168.1.50:11434/", { allowRemoteUrls: true })).toEqual({
      ok: true,
      value: "http://192.168.1.50:11434",
      isLoopback: false,
    });
  });

  it("enforces resolveAndCheckOpenAiUrl, assertSafeOpenAiUrl, readCappedResponse and cancelBodyQuietly", async () => {
    expect(await resolveAndCheckOpenAiUrl("http://localhost:11434")).toEqual({
      ok: true,
      value: "http://localhost:11434",
      isLoopback: true,
    });
    expect(await resolveAndCheckOpenAiUrl("https://evil.example.com")).toEqual({
      ok: false,
      reason: "openaiRemoteHostNotAllowed",
    });
    expect(await resolveAndCheckOpenAiUrl("https://8.8.8.8", { allowedRemoteHosts: ["8.8.8.8"] })).toEqual({
      ok: true,
      value: "https://8.8.8.8",
      isLoopback: false,
    });
    expect(
      await resolveAndCheckOpenAiUrl("https://api.openai.com", { resolveHost: async () => ["104.18.7.192"] }),
    ).toEqual({ ok: true, value: "https://api.openai.com", isLoopback: false });
    expect(
      await resolveAndCheckOpenAiUrl("https://api.openai.com", { resolveHost: async () => ["64:ff9b::7f00:1"] }),
    ).toEqual({ ok: false, reason: "openaiBlockedIp" });
    expect(
      await resolveAndCheckOpenAiUrl("https://api.openai.com", { resolveHost: async () => [] }),
    ).toEqual({ ok: false, reason: "openaiDnsFailed" });
    expect(
      await resolveAndCheckOpenAiUrl("https://api.openai.com", {
        resolveHost: async () => {
          throw new Error("ENOTFOUND");
        },
      }),
    ).toEqual({ ok: false, reason: "openaiDnsFailed" });
    expect(await resolveAndCheckOpenAiUrl("https://api.openai.com")).toEqual({
      ok: false,
      reason: "openaiDnsFailed",
    });

    expect(await errKeyAsync(() => assertSafeOpenAiUrl("not-a-url"))).toBe("api.config.openaiInvalidUrl");
    const blockedErr = await errObjAsync(() =>
      assertSafeOpenAiUrl("https://api.openai.com/v1", { resolveHost: async () => ["127.0.0.1"] }),
    );
    expect(blockedErr.text.key).toBe("api.config.openaiBlockedIp");
    expect(blockedErr.text.params).toEqual({ host: "api.openai.com" });

    // readCappedResponse & cancelBodyQuietly birim testleri
    await cancelBodyQuietly(null);
    await cancelBodyQuietly({
      cancel: async () => {
        throw new Error("already closed");
      },
    });

    const emptyRes = await readCappedResponse(new Response(null, { status: 204 }), "localhost", 10);
    expect(emptyRes.status).toBe(204);

    const smallRes = await readCappedResponse(
      new Response("12345", { status: 200, headers: { "content-length": "5" } }),
      "localhost",
      10,
    );
    expect(await smallRes.text()).toBe("12345");

    expect(
      await errKeyAsync(() =>
        readCappedResponse(
          new Response("x".repeat(20), { status: 200, headers: { "content-length": "20" } }),
          "localhost",
          10,
        ),
      ),
    ).toBe("api.config.openaiResponseTooLarge");

    expect(
      await errKeyAsync(() =>
        readCappedResponse(
          new Response(
            new ReadableStream({
              start(ctrl) {
                ctrl.enqueue(new TextEncoder().encode("123456"));
                ctrl.enqueue(new TextEncoder().encode("789012"));
                ctrl.close();
              },
            }),
            { status: 200 },
          ),
          "localhost",
          10,
        ),
      ),
    ).toBe("api.config.openaiResponseTooLarge");
  });

  it("reads >1MB responses cleanly and rejects oversized/redirect/slow bodies fast in safeOpenAiNodeFetch", async () => {
    const ips = await nodeResolveHost("localhost");
    expect(ips.length).toBeGreaterThan(0);

    expect(await resolveOpenAiUrlWithDns("http://localhost:11434")).toEqual({
      ok: true,
      value: "http://localhost:11434",
      isLoopback: true,
    });
    expect(await assertSafeOpenAiUrlWithDns("http://127.0.0.1:11434")).toBe("http://127.0.0.1:11434");

    // createSafeLookup birim testleri (all:true, all:false, IPv6, IP literal, DNS fail, private IP)
    const runLookup = (fn: ReturnType<typeof createSafeLookup>, host: string, all: boolean) =>
      new Promise<{ err?: unknown; res?: unknown }>((resolve) => {
        fn(host, { all } as never, (err, address, family) => {
          if (err) resolve({ err });
          else resolve({ res: all ? address : { address, family } });
        });
      });

    const pubLookup = createSafeLookup({ resolveHost: async () => ["104.18.7.192", "2606:4700:4700::1111"] });
    expect(await runLookup(pubLookup, "api.openai.com", true)).toEqual({
      res: [
        { address: "104.18.7.192", family: 4 },
        { address: "2606:4700:4700::1111", family: 6 },
      ],
    });
    expect(await runLookup(pubLookup, "api.openai.com", false)).toEqual({
      res: { address: "104.18.7.192", family: 4 },
    });
    expect(await runLookup(pubLookup, "8.8.8.8", true)).toEqual({
      res: [{ address: "8.8.8.8", family: 4 }],
    });

    const blockedIpLit = createSafeLookup();
    expect(((await runLookup(blockedIpLit, "169.254.169.254", true)).err as { text: { key: string } }).text.key).toBe(
      "api.config.openaiBlockedIp",
    );

    const dnsFail = createSafeLookup({
      resolveHost: async () => {
        throw new Error("ENOTFOUND");
      },
    });
    expect(((await runLookup(dnsFail, "api.openai.com", true)).err as { text: { key: string } }).text.key).toBe(
      "api.config.openaiDnsFailed",
    );

    const dnsEmpty = createSafeLookup({ resolveHost: async () => [] });
    expect(((await runLookup(dnsEmpty, "api.openai.com", true)).err as { text: { key: string } }).text.key).toBe(
      "api.config.openaiDnsFailed",
    );

    const dnsPrivate = createSafeLookup({ resolveHost: async () => ["127.0.0.1"] });
    expect(((await runLookup(dnsPrivate, "api.openai.com", true)).err as { text: { key: string } }).text.key).toBe(
      "api.config.openaiBlockedIp",
    );

    // Gerçek lokal HTTP sunucusuna (127.0.0.1) >1MB gövde, redirect, timeout ve stream size cap testleri
    const largePayload = "a".repeat(1536 * 1024); // 1.5 MiB
    const server = createServer((req, res) => {
      if (req.url === "/redirect") {
        res.writeHead(302, { location: "http://127.0.0.1" });
        res.end();
        return;
      }
      if (req.url === "/slow") {
        setTimeout(() => {
          res.end("late");
        }, 250);
        return;
      }
      if (req.url === "/slow-body") {
        res.writeHead(200, { "content-type": "text/plain" });
        res.write("head");
        setTimeout(() => {
          res.end("tail");
        }, 250);
        return;
      }
      if (req.url === "/big") {
        res.writeHead(200, { "content-type": "text/plain", "content-length": String(largePayload.length) });
        res.end(largePayload);
        return;
      }
      if (req.url === "/big-chunked") {
        res.writeHead(200, { "content-type": "text/plain" });
        for (let i = 0; i < 6; i++) {
          res.write("b".repeat(256 * 1024));
        }
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ok":true}');
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;
    try {
      const ok = await safeOpenAiNodeFetch(`${base}/v1/models`);
      expect(await ok.json()).toEqual({ ok: true });

      // 1 MB üzeri gövdeler: sınır altındaysa hızlıca başarılı, sınır üstündeyse zaman aşımından çok önce reddedilir.
      const tStartOk = Date.now();
      const largeOk = await safeOpenAiNodeFetch(`${base}/big`, undefined, {
        maxResponseBytes: 2 * 1024 * 1024,
        timeoutMs: 10_000,
      });
      expect((await largeOk.text()).length).toBe(largePayload.length);
      expect(Date.now() - tStartOk).toBeLessThan(2000);

      const tStartChunkedOk = Date.now();
      const chunkedOk = await safeOpenAiNodeFetch(`${base}/big-chunked`, undefined, {
        maxResponseBytes: 2 * 1024 * 1024,
        timeoutMs: 10_000,
      });
      expect((await chunkedOk.text()).length).toBe(6 * 256 * 1024);
      expect(Date.now() - tStartChunkedOk).toBeLessThan(2000);

      const tStartOver = Date.now();
      expect(
        await errKeyAsync(() =>
          safeOpenAiNodeFetch(`${base}/big-chunked`, undefined, {
            maxResponseBytes: 1024 * 1024,
            timeoutMs: 10_000,
          }),
        ),
      ).toBe("api.config.openaiResponseTooLarge");
      expect(Date.now() - tStartOver).toBeLessThan(2000);

      expect(await errKeyAsync(() => safeOpenAiNodeFetch(`${base}/redirect`))).toBe("api.config.openaiRedirectBlocked");
      expect(await errKeyAsync(() => safeOpenAiNodeFetch(`${base}/slow`, undefined, { timeoutMs: 25 }))).toBe(
        "api.config.openaiRequestTimeout",
      );
      expect(await errKeyAsync(() => safeOpenAiNodeFetch(`${base}/slow-body`, undefined, { timeoutMs: 25 }))).toBe(
        "api.config.openaiRequestTimeout",
      );

      // Connect-time DNS rebinding engeli: gerçek fetch + Agent içinde tek çözümlemede private IP reddedilir.
      let dnsCalls = 0;
      expect(
        await errKeyAsync(() =>
          safeOpenAiNodeFetch("https://api.openai.com/v1/models", undefined, {
            resolveHost: async () => {
              dnsCalls++;
              return ["127.0.0.1"];
            },
          }),
        ),
      ).toBe("api.config.openaiBlockedIp");
      expect(dnsCalls).toBe(1);

      // Statik hata ve enjekte edilmiş fetchFn + caller abort dalları
      expect(await errKeyAsync(() => safeOpenAiNodeFetch("https://evil.example.com/v1/models"))).toBe(
        "api.config.openaiRemoteHostNotAllowed",
      );
      const fakeRes = await safeOpenAiNodeFetch("https://api.openai.com/v1/models", undefined, {
        resolveHost: async () => ["104.18.7.192"],
        fetchFn: async (_url, init) => {
          expect((init as { dispatcher?: unknown }).dispatcher).toBeDefined();
          return new Response("{}", { status: 200 });
        },
      });
      expect(fakeRes.status).toBe(200);

      const loopbackFakeRes = await safeOpenAiNodeFetch("http://localhost:11434/v1/models", undefined, {
        fetchFn: async () => new Response("{}", { status: 200 }),
      });
      expect(loopbackFakeRes.status).toBe(200);

      const aborted = new AbortController();
      aborted.abort(new Error("user-stop"));
      await expect(safeOpenAiNodeFetch(`${base}/v1/models`, { signal: aborted.signal })).rejects.toThrow("user-stop");

      expect(
        await errKeyAsync(() =>
          safeOpenAiNodeFetch("https://nonexistent.invalid.test/v1", undefined, {
            allowedRemoteHosts: ["nonexistent.invalid.test"],
            fetchFn: async () => new Response("{}", { status: 200 }),
          }),
        ),
      ).toBe("api.config.openaiDnsFailed");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("i2i yeteneği", () => {
  it("t2i ile birlikte kabul edilir, t2i olmadan reddedilir", () => {
    const base = { id: "omniroute", label: "OmniRoute", baseUrl: "http://localhost:20128", models: { t2i: "m" }, billing: { kind: "free" } };
    expect(normalizeOpenAiProvider({ ...base, capabilities: { t2i: true, i2i: true } }).capabilities.i2i).toBe(true);
    expect(normalizeOpenAiProvider({ ...base, capabilities: { t2i: true } }).capabilities.i2i).toBeUndefined();
    expect(() => normalizeOpenAiProvider({ ...base, capabilities: { i2i: true } })).toThrow();
  });
  it("i2iMaxRefs yalnız i2i açıkken saklanır (1-10); dışı reddedilir", () => {
    const base = { id: "omniroute", label: "OmniRoute", baseUrl: "http://localhost:20128", models: { t2i: "m" }, billing: { kind: "free" } };
    expect(normalizeOpenAiProvider({ ...base, capabilities: { t2i: true, i2i: true, i2iMaxRefs: 1 } }).capabilities.i2iMaxRefs).toBe(1);
    expect(normalizeOpenAiProvider({ ...base, capabilities: { t2i: true, i2i: true } }).capabilities.i2iMaxRefs).toBeUndefined();
    expect(normalizeOpenAiProvider({ ...base, capabilities: { t2i: true, i2iMaxRefs: 2 } }).capabilities.i2iMaxRefs).toBeUndefined();
    expect(() => normalizeOpenAiProvider({ ...base, capabilities: { t2i: true, i2i: true, i2iMaxRefs: 11 } })).toThrow();
    expect(() => normalizeOpenAiProvider({ ...base, capabilities: { t2i: true, i2i: true, i2iMaxRefs: 0 } })).toThrow();
  });
});

describe("fiyatsız ücretli servis", () => {
  const raw = (capability: "t2i" | "tts" | "video") => ({
    id: "eski", label: "Eski", baseUrl: "http://localhost:20128", capabilities: { [capability]: true },
    models: { [capability]: "m", ...(capability === "tts" ? { ttsVoice: "v" } : {}) }, billing: { kind: "paid" },
  });

  it.each(["t2i", "tts", "video"] as const)("%s: kayıt fiyat ister; eskisi silinmeden kapalı kalır", (capability) => {
    expect(() => validateOpenAiProviders([raw(capability)])).toThrow();
    const { providers, warnings } = cleanOpenAiProvidersWithWarnings([raw(capability)]);
    expect(warnings).toMatchObject([{ id: "eski", reason: { key: "api.config.openaiNeedsPrice" } }]);
    expect(providers[0]!.billing).toEqual({ kind: "paid" });
    expect(openaiNeedsPrice(providers[0]!)).toBe(true);
    expect(openaiUsable(providers[0]!)).toBe(false);
  });

  it("kapalı kayıt fiyatsız saklanır; açık 'bildirmiyor' seçimi çağrılabilir", () => {
    const [off] = validateOpenAiProviders([{ ...raw("t2i"), enabled: false }]);
    expect(openaiNeedsPrice(off!)).toBe(true);
    expect(cleanOpenAiProvidersWithWarnings([off]).warnings).toEqual([]);
    const [unknown] = validateOpenAiProviders([{ ...raw("t2i"), billing: { kind: "unknown" } }]);
    expect(openaiUsable(unknown!)).toBe(true);
  });
});

describe("fiyatı yazılmamış bağlantı ve fiyatsız harcama sorusu", () => {
  const base = { id: "omni", label: "Omni", baseUrl: "http://localhost:20128", capabilities: { t2i: true }, models: { t2i: "m" } };

  it("fiyat bilgisi olmayan kayıt 'bilinmiyor' sayılır; açık 'free' ücretsiz kalır", () => {
    expect(normalizeOpenAiProvider(base).billing).toEqual({ kind: "unknown" });
    expect(normalizeOpenAiProvider({ ...base, billing: null }).billing).toEqual({ kind: "unknown" });
    expect(normalizeOpenAiProvider({ ...base, billing: { kind: "free" } }).billing).toEqual({ kind: "free" });
  });

  it("tamamı fiyatsız soruda $0 değil servis adı yazılır; bilinen tutar aynen kalır", () => {
    expect(askedLabel({ usd: 0, unknownProviders: ["a", "b"] })).toBe("a, b: fiyat bildirmiyor");
    expect(askedLabel({ usd: 0, unknownProviders: [] })).toBe("$0.0000");
    expect(askedLabel({ usd: 2, unknownProviders: ["a"] })).toBe("$2.00");
    expect(markUnpriced({ usd: 0, ceilingUsd: 0, unknownProviders: ["a"] }, "x")).toEqual({ usd: null, ceilingUsd: null, unknownProviders: ["a"], price: "x" });
    expect(markUnpriced({ usd: 0, ceilingUsd: 3, unknownProviders: ["a"] }, "x")).toMatchObject({ usd: null, ceilingUsd: 3 });
    expect(markUnpriced({ usd: 0, unknownProviders: [] })).toEqual({ usd: 0, unknownProviders: [] });
  });
});
