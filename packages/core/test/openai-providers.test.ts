import { describe, expect, it } from "vitest";
import {
  assertSafeOpenAiUrl,
  BUILTIN_ALLOWED_REMOTE_HOSTS,
  cleanOpenAiProviders,
  DEFAULT_OPENAI_QUALITY_PRIOR,
  isLocalizedError,
  isLoopbackHost,
  isOpenAiSecretKey,
  isPrivateOrReservedIp,
  MAX_OPENAI_PROVIDERS,
  normalizeOpenAiProvider,
  openaiInstanceIdFromSecretKey,
  openaiSecretKey,
  parseAllowedRemoteHosts,
  readOpenAiProvidersFromEnv,
  resolveAndCheckOpenAiUrl,
  safeOpenAiFetch,
  validateOpenAiBaseUrl,
  validateOpenAiProviders,
} from "../src/index.ts";
import {
  assertSafeOpenAiUrlWithDns,
  nodeResolveHost,
  resolveOpenAiUrlWithDns,
  safeOpenAiNodeFetch,
} from "../src/openai-network.ts";

const errKey = (fn: () => unknown): string => {
  try {
    fn();
    throw new Error("expected LocalizedError");
  } catch (e) {
    expect(isLocalizedError(e)).toBe(true);
    return (e as { text: { key: string } }).text.key;
  }
};

const errKeyAsync = async (fn: () => Promise<unknown>): Promise<string> => {
  try {
    await fn();
    throw new Error("expected LocalizedError");
  } catch (e) {
    expect(isLocalizedError(e)).toBe(true);
    return (e as { text: { key: string } }).text.key;
  }
};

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

  it("normalizes blank fields to unset, deduplicates chat models, and validates billing/quality", () => {
    const clean = normalizeOpenAiProvider({
      id: " local-ollama ",
      label: " Local Ollama ",
      baseUrl: "http://localhost:11434/",
      capabilities: { chat: true, t2i: false },
      models: {
        chat: [" llama3.3 ", " ", "llama3.3", "qwen2.5:7b"],
        t2i: "   ",
        tts: "",
        ttsVoice: " ",
      },
      billing: { kind: "paid", chatInputPer1M: 1500, chatOutputPer1M: null, t2iPerImage: "", ttsPer1kChars: 0 },
    });

    expect(clean).toEqual({
      id: "local-ollama",
      label: "Local Ollama",
      baseUrl: "http://localhost:11434",
      enabled: true,
      capabilities: { chat: true, t2i: false, tts: false },
      models: { chat: ["llama3.3", "qwen2.5:7b"] },
      billing: { kind: "paid", chatInputPer1M: 1500, ttsPer1kChars: 0 },
      qualityPrior: DEFAULT_OPENAI_QUALITY_PRIOR,
    });

    const emptyChat = normalizeOpenAiProvider({
      id: "tts-only",
      label: "TTS",
      baseUrl: "https://api.openai.com/v1/",
      enabled: false,
      capabilities: { tts: true },
      models: { chat: ["  "], tts: "tts-1", ttsVoice: "alloy", t2i: "dall-e-3" },
      billing: { kind: "free" },
      qualityPrior: 0.95,
    });
    expect(emptyChat.models).toEqual({ t2i: "dall-e-3", tts: "tts-1", ttsVoice: "alloy" });
    expect(emptyChat.enabled).toBe(false);
    expect(emptyChat.qualityPrior).toBe(0.95);

    const allPaid = normalizeOpenAiProvider({
      id: "all-paid",
      label: "All Paid",
      baseUrl: "https://api.openai.com",
      billing: { kind: "paid", chatInputPer1M: 100, chatOutputPer1M: 200, t2iPerImage: 40000, ttsPer1kChars: 15000 },
    });
    expect(allPaid.billing).toEqual({
      kind: "paid",
      chatInputPer1M: 100,
      chatOutputPer1M: 200,
      t2iPerImage: 40000,
      ttsPer1kChars: 15000,
    });
    const emptyPaid = normalizeOpenAiProvider({
      id: "empty-paid",
      label: "Empty Paid",
      baseUrl: "https://api.openai.com",
      billing: { kind: "paid" },
    });
    expect(emptyPaid.billing).toEqual({ kind: "paid" });
  });

  it("rejects malformed, duplicate, or out-of-bounds providers strictly", () => {
    expect(errKey(() => validateOpenAiProviders("not-array"))).toBe("api.badJson");
    expect(errKey(() => normalizeOpenAiProvider(null))).toBe("api.config.openaiInvalidId");
    expect(errKey(() => normalizeOpenAiProvider({ id: 123 }))).toBe("api.config.openaiInvalidId");
    expect(errKey(() => normalizeOpenAiProvider({ id: "" }))).toBe("api.config.openaiInvalidId");
    expect(errKey(() => normalizeOpenAiProvider({ id: "", label: "A", baseUrl: "http://localhost:11434" }))).toBe("api.config.openaiInvalidId");
    expect(errKey(() => normalizeOpenAiProvider({ id: "Bad", label: "A", baseUrl: "http://localhost:11434" }))).toBe("api.config.openaiInvalidId");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "   ", baseUrl: "http://localhost:11434" }))).toBe("api.config.openaiInvalidLabel");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "not-a-url" }))).toBe("api.config.openaiInvalidUrl");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "https://evil.example.com" }))).toBe("api.config.openaiRemoteHostNotAllowed");
    expect(errKey(() => normalizeOpenAiProvider({ id: "ok", label: "A", baseUrl: "file:///path" }))).toBe("api.config.openaiInvalidUrl");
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

  it("cleans malformed lists silently and parses env JSON safely", () => {
    const valid = { id: "a", label: "A", baseUrl: "http://localhost:11434" };
    expect(cleanOpenAiProviders(null)).toEqual([]);
    expect(cleanOpenAiProviders([valid, { ...valid, label: "dup" }, { id: "bad", label: "", baseUrl: "x" }])).toHaveLength(1);

    expect(readOpenAiProvidersFromEnv({})).toEqual([]);
    expect(readOpenAiProvidersFromEnv({ YS_OPENAI_PROVIDERS: "{bad" })).toEqual([]);
    expect(readOpenAiProvidersFromEnv({ YS_OPENAI_PROVIDERS: JSON.stringify([valid]) })).toHaveLength(1);
  });
});

describe("URL, host allowlist, IP/DNS SSRF and redirect security", () => {
  it("parses allowed remote hosts and loopback hosts", () => {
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
  });

  it("blocks private, loopback, link-local, metadata, multicast and mapped IPv4/IPv6 addresses", () => {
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
      "192.168.1.10",
      "198.18.0.1",
      "198.51.100.1",
      "203.0.113.1",
      "224.0.0.1",
      "240.0.0.1",
      "255.255.255.255",
      "::",
      "::1",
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
      "2002:0a00:0001::1",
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
      "::ffff:8.8.8.8",
      "2002:0808:0808::1",
      "2606:4700:4700::1111",
      "2001:4860:4860:0:0:0:0:8888",
    ];
    for (const ip of allowed) {
      expect(isPrivateOrReservedIp(ip), ip).toBe(false);
    }
  });

  it("enforces HTTPS, allowlist, loopback http, and YS_ALLOW_REMOTE_URLS=1", () => {
    expect(validateOpenAiBaseUrl("not-url")).toEqual({ ok: false, reason: "openaiInvalidUrl" });
    expect(validateOpenAiBaseUrl("ftp://localhost:11434")).toEqual({ ok: false, reason: "openaiInvalidUrl" });
    expect(validateOpenAiBaseUrl("https://u:p@api.openai.com")).toEqual({ ok: false, reason: "openaiInvalidUrl" });
    expect(validateOpenAiBaseUrl("https://api.openai.com?token=1")).toEqual({ ok: false, reason: "openaiInvalidUrl" });
    expect(validateOpenAiBaseUrl("https://api.openai.com#frag")).toEqual({ ok: false, reason: "openaiInvalidUrl" });

    expect(validateOpenAiBaseUrl("http://localhost:11434/")).toEqual({ ok: true, value: "http://localhost:11434", isLoopback: true });
    expect(validateOpenAiBaseUrl("http://127.0.0.1:1234")).toEqual({ ok: true, value: "http://127.0.0.1:1234", isLoopback: true });
    expect(validateOpenAiBaseUrl("http://[::1]:20128")).toEqual({ ok: true, value: "http://[::1]:20128", isLoopback: true });

    for (const host of BUILTIN_ALLOWED_REMOTE_HOSTS) {
      expect(validateOpenAiBaseUrl(`https://${host}/v1`)).toEqual({
        ok: true,
        value: `https://${host}/v1`,
        isLoopback: false,
      });
    }

    expect(validateOpenAiBaseUrl("http://api.openai.com")).toEqual({ ok: false, reason: "openaiRemoteHttpsRequired" });
    expect(validateOpenAiBaseUrl("https://169.254.169.254")).toEqual({ ok: false, reason: "openaiBlockedIp" });
    expect(validateOpenAiBaseUrl("https://[fc00::1]")).toEqual({ ok: false, reason: "openaiBlockedIp" });
    expect(validateOpenAiBaseUrl("https://unknown.example.com")).toEqual({ ok: false, reason: "openaiRemoteHostNotAllowed" });
    expect(
      validateOpenAiBaseUrl("https://custom.llm.internal/", { allowedRemoteHosts: ["", "custom.llm.internal"] }),
    ).toEqual({ ok: true, value: "https://custom.llm.internal", isLoopback: false });

    expect(validateOpenAiBaseUrl("http://192.168.1.50:11434/", { allowRemoteUrls: true })).toEqual({
      ok: true,
      value: "http://192.168.1.50:11434",
      isLoopback: false,
    });
  });

  it("resolves DNS for remote URLs, blocks private DNS results and blocks redirects", async () => {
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
      await resolveAndCheckOpenAiUrl("https://api.openai.com", { resolveHost: async () => ["169.254.169.254"] }),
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
    expect(
      await errKeyAsync(() =>
        assertSafeOpenAiUrl("https://api.openai.com", { resolveHost: async () => ["127.0.0.1"] }),
      ),
    ).toBe("api.config.openaiBlockedIp");

    const okRes = await safeOpenAiFetch(
      "https://api.openai.com/v1/models",
      { method: "GET" },
      {
        resolveHost: async () => ["104.18.7.192"],
        fetchFn: async (_url, init) => {
          expect(init?.redirect).toBe("manual");
          return new Response("{}", { status: 200 });
        },
      },
    );
    expect(okRes.status).toBe(200);

    const errRes = await safeOpenAiFetch(
      "https://api.openai.com/v1/models",
      undefined,
      {
        resolveHost: async () => ["104.18.7.192"],
        fetchFn: async () => new Response("nope", { status: 404 }),
      },
    );
    expect(errRes.status).toBe(404);

    // Varsayılan global fetch dalı (sahte stub ile, ağa çıkmadan).
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response("ok", { status: 200 })) as typeof fetch;
    try {
      const defRes = await safeOpenAiFetch("http://localhost:11434/v1/models", undefined);
      expect(defRes.status).toBe(200);
    } finally {
      globalThis.fetch = origFetch;
    }

    expect(
      await errKeyAsync(() =>
        safeOpenAiFetch(
          "https://api.openai.com/v1/models",
          undefined,
          {
            resolveHost: async () => ["104.18.7.192"],
            fetchFn: async () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254" } }),
          },
        ),
      ),
    ).toBe("api.config.openaiRedirectBlocked");
  });

  it("uses Node DNS resolver in openai-network helpers", async () => {
    const ips = await nodeResolveHost("localhost");
    expect(ips.length).toBeGreaterThan(0);

    expect(await resolveOpenAiUrlWithDns("http://localhost:11434")).toEqual({
      ok: true,
      value: "http://localhost:11434",
      isLoopback: true,
    });
    expect(await assertSafeOpenAiUrlWithDns("http://127.0.0.1:11434")).toBe("http://127.0.0.1:11434");

    // Yerel DNS çözümlemesini kullanan default yol + fake fetch
    const res = await safeOpenAiNodeFetch(
      "https://localhost/v1/models",
      undefined,
      { fetchFn: async () => new Response("{}", { status: 200 }) },
    );
    expect(res.status).toBe(200);
    // Remote adres varsayılan DNS ile de resolve edilir (ağa çıkmadan loopback dışı ip gelmezse bile resolveOpenAiUrlWithDns çağrısı kapsanır;
    // enjekte edilmemiş localhost dışı testi deterministik kılmak için resolveHost ile de doğrulanır).
    expect(
      await resolveOpenAiUrlWithDns("https://api.openai.com", { resolveHost: async () => ["104.18.7.192"] }),
    ).toEqual({ ok: true, value: "https://api.openai.com", isLoopback: false });
  });
});
