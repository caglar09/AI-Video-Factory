import { maskHome, maskSecrets, redactFailureRaw } from "../src/redact.ts";

import {
  extractSafeErrorReason,
  LocalizedError,
  msg,
  redactMsg,
  redactSecrets,
  safeErrorText,
  sanitizeWorkText,
  setRedactedSecrets,
  stripUrlQuery,
  summarizeError,
} from "@ys/core";
import { describe, expect, it } from "vitest";

describe("secret redaction helpers", () => {
  it("redacts Bearer tokens, API keys, headers, JSON fields and query params", () => {
    const raw = [
      "Authorization: Bearer tok_secret_123",
      "x-api-key: key_abc",
      "sk-ant-api03-abcdef12345",
      '{"api_key":"secret-val","nested":{"password":"pw"}}',
      "https://api.example.com/v1/gen?key=AIzaSecret123&token=t99",
    ].join(" ");
    const clean = redactSecrets(raw);
    expect(clean).not.toContain("tok_secret_123");
    expect(clean).not.toContain("key_abc");
    expect(clean).not.toContain("abcdef12345");
    expect(clean).not.toContain("secret-val");
    expect(clean).not.toContain("pw");
    expect(clean).not.toContain("AIzaSecret123");
    expect(clean).not.toContain("t99");
    expect(clean).toContain("[gizli]");
    expect(stripUrlQuery("https://api.x/v1?key=123#frag")).toBe("https://api.x/v1#frag");
  });

  it("drops query strings and raw response bodies while keeping redacted safe error reasons", () => {
    expect(summarizeError("  Bearer abc123   ", 15)).toBe("Bearer [gizli]");
    const nested = msg("gw.failure", { provider: "fal:flux", error: msg("gw.text", { text: "sk-12345 failed" }) });
    const redacted = redactMsg(nested);
    expect(redacted).toEqual({
      key: "gw.failure",
      params: { provider: "fal:flux", error: { key: "gw.text", params: { text: "[gizli] failed" } } },
    });
    expect(redactMsg(msg("err.unknown"))).toEqual({ key: "err.unknown" });
    expect(redactMsg({ key: "gw.failure", params: { provider: "fal", count: 2, empty: "  " } })).toEqual({
      key: "gw.failure",
      params: { provider: "fal", count: 2, empty: "" },
    });

    // Ham HTTP yanıt gövdesi veya query string asla sızmaz.
    const rawBodyLoc = new LocalizedError(msg("gw.http", { status: 401, url: "https://x?key=secret99", body: "Bearer mytok prompt: hidden" }));
    expect(safeErrorText(rawBodyLoc)).toEqual({
      key: "gw.http",
      params: { status: 401, url: "https://x", body: { key: "gw.emptyHttp", params: { status: 401 } } },
    });

    // JSON içindeki güvenli alanlar çıkarılır, prompt/negativePrompt ve anahtarlar atılır.
    const safeJsonLoc = new LocalizedError(
      msg("gw.http", {
        status: 429,
        url: "https://api.fal.ai/v1?api_key=abc",
        body: JSON.stringify({
          error: { message: "Rate limit for Bearer tok_secret" },
          prompt: "SECRET PROMPT",
          negativePrompt: "SECRET NEGATIVE",
        }),
      }),
    );
    const serializedSafe = JSON.stringify(safeErrorText(safeJsonLoc));
    expect(serializedSafe).toContain("Rate limit for Bearer [gizli]");
    expect(serializedSafe).not.toContain("SECRET PROMPT");
    expect(serializedSafe).not.toContain("SECRET NEGATIVE");
    expect(serializedSafe).not.toContain("api_key");
    expect(serializedSafe).not.toContain("tok_secret");

    // Bilinen güvenli alanlar: detail string, detail[] array, message, reason, title; prompt yankısı içerenler elenir.
    expect(extractSafeErrorReason(JSON.stringify({ detail: [{ msg: "Invalid width" }] }))).toBe("Invalid width");
    expect(extractSafeErrorReason(JSON.stringify({ detail: [{ message: "Bad param" }] }))).toBe("Bad param");
    expect(extractSafeErrorReason(JSON.stringify({ error: { message: "prompt: echoed" }, prompt: "a" }))).toBeUndefined();
    expect(extractSafeErrorReason(JSON.stringify("plain json string"))).toBeUndefined();
    expect(extractSafeErrorReason("   ")).toBeUndefined();
    expect(extractSafeErrorReason(JSON.stringify({ error: "voice is required" }), 160, true)).toBe("voice is required");
    expect(extractSafeErrorReason("voice is required", 160, true)).toBe("voice is required");
    expect(extractSafeErrorReason("voice is required")).toBeUndefined();
    expect(extractSafeErrorReason(JSON.stringify({ error: "voice is required" }))).toBeUndefined();
    expect(extractSafeErrorReason("line one\nline two", 160, true)).toBeUndefined();
    expect(extractSafeErrorReason("{broken json", 160, true)).toBeUndefined();
    expect(extractSafeErrorReason("<html><body>Bad</body></html>", 160, true)).toBeUndefined();

    // Timeout URL query, agent API hatası ve düz string/HTML hata sanitizasyonu.
    expect(redactMsg(msg("gw.timeout.request", { ms: 5000, url: "https://api.x/run?token=s1" }))).toEqual({
      key: "gw.timeout.request",
      params: { ms: 5000, url: "https://api.x/run" },
    });
    expect(redactMsg(msg("agent.apiError", { agent: "writer", status: " 500", result: JSON.stringify({ message: "Overloaded", raw: "secret" }) }))).toEqual({
      key: "agent.apiError",
      params: { agent: "writer", status: " 500", result: { key: "gw.reason", params: { text: "Overloaded" } } },
    });
    expect(safeErrorText(new Error('HTTP 400 {"error":{"message":"Bad arg"},"prompt":"leaked"}'))).toBe("HTTP 400: Bad arg");
    expect(safeErrorText(new Error('HTTP 502 {"prompt":"leaked"}'))).toBe("HTTP 502");
    expect(safeErrorText(new Error("agy exited with code 1\nstderr: boom"))).toBe("agy exited with code 1");
    expect(safeErrorText(new Error("Codex ACP backend exited with code 1\nstderr: boom"))).toBe("Codex ACP backend exited with code 1");
    expect(safeErrorText(new Error("HTTP 429\nprovider response body"))).toBe("HTTP 429");
    expect(safeErrorText(new Error("provider failed\nprompt: echoed user prompt"))).toEqual({ key: "gw.unreadableResponse" });
    expect(safeErrorText('{"error":{"message":"Quota exceeded"}}')).toBe("Quota exceeded");
    expect(safeErrorText('{"prompt":"leaked"}')).toEqual({ key: "gw.unreadableResponse" });
    expect(safeErrorText(new Error("<html>bad gateway</html>"))).toEqual({ key: "gw.unreadableResponse" });
    expect(safeErrorText(new Error("HTTP 500\n<html>err</html>"))).toBe("HTTP 500");
    expect(safeErrorText("token=topsecret")).toBe("token=[gizli]");
    expect(sanitizeWorkText("prompt: secret stuff")).toEqual({ key: "gw.unreadableResponse" });
    expect(redactMsg(msg("gw.failure", { provider: "fal", error: "prompt: leaked" }))).toEqual({
      key: "gw.failure",
      params: { provider: "fal", error: { key: "gw.unreadableResponse" } },
    });
    expect(sanitizeWorkText(msg("err.unknown"))).toEqual({ key: "err.unknown" });
  });

  it("redacts registered exact secret values regardless of prefix and resets cleanly", () => {
    setRedactedSecrets(["  ab  ", "fal_key_custom_123456", "fal_key_custom_123456_longer"]);
    try {
      const text = "Failed with fal_key_custom_123456_longer and fal_key_custom_123456, keep ab intact";
      const out = redactSecrets(text);
      expect(out).toBe("Failed with [gizli] and [gizli], keep ab intact");
      expect(redactSecrets("no match here")).toBe("no match here");
    } finally {
      setRedactedSecrets([]);
    }
    expect(redactSecrets("fal_key_custom_123456")).toBe("fal_key_custom_123456");
  });

  it("keeps the reason of an ACP session/prompt failure and does not mistake the method name for a prompt echo", () => {
    expect(safeErrorText(new Error("ACP request session/prompt: Internal error: quota exhausted"))).toBe("ACP request session/prompt: Internal error: quota exhausted");
    expect(safeErrorText("prompt: echoed")).toEqual({ key: "gw.unreadableResponse" });
    expect(safeErrorText("x_prompt: echoed")).not.toEqual({ key: "gw.unreadableResponse" });
  });

  it("extracts agent API results: JSON after the status, known plain texts, hides the rest", () => {
    const first = (value: string) => redactMsg(msg("agent.apiError", { agent: "writer", status: "", result: value }));
    const result = (value: string) => (first(value).params as { result: unknown }).result;
    const reason = (text: string) => ({ key: "gw.reason", params: { text } });
    expect(result('API Error: 400 {"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 250000 tokens"}}')).toEqual(reason("API Error: 400: prompt is too long: 250000 tokens"));
    expect(result("Not logged in · Please run /login")).toEqual(reason("Not logged in · Please run /login"));
    expect(JSON.stringify(result("Claude usage limit reached. Your limit resets at 5pm"))).toContain("usage limit reached");
    expect(result("Prompt is too long\nsecond line")).toEqual(reason("Prompt is too long"));
    expect(result("some unknown model output with the user's secret story")).toEqual({ key: "gw.rawOutput" });
    expect(result("usage limit <html>x</html>")).toEqual({ key: "gw.rawOutput" });
    // CLI'nın kendi "API Error:" satırı nedeni söyler: gizli değerleri maskelenerek görünür.
    expect(result("API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)")).toEqual(reason("API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)"));
    expect(result("API Error: 401 Bearer abc.def rejected at https://u:p@gw.local/v1?key=1\nsecond")).toEqual(reason("API Error: 401 Bearer [gizli] rejected at https://gw.local/v1"));
    expect(result("API Error: 502 <html>bad gateway</html>")).toEqual({ key: "gw.rawOutput" });
    expect(result("API Error: 400 prompt: the secret story")).toEqual({ key: "gw.rawOutput" });
    expect(result('{"prompt":"leaked"}')).toEqual({ key: "gw.rawOutput" });
    expect(result("  ")).toBe("");
    // İkinci süzgeçte (günlük, hata ekranı) aynı neden görünür kalır.
    const once = first('API Error: 400 {"error":{"message":"Bad arg"}}');
    expect(redactMsg(once)).toEqual(once);
    expect(redactMsg(redactMsg(msg("agent.apiError", { agent: "w", status: "", result: "unknown stuff" })))).toEqual(redactMsg(msg("agent.apiError", { agent: "w", status: "", result: "unknown stuff" })));
  });

});

it("keeps only HTML titles, masks credential addresses and removes known prompt echoes before truncation", () => {
  const prompt = "draw the private customer scene";
  expect(redactFailureRaw(`<html><title>Gateway error</title><body>${prompt} private-body</body></html>`, [prompt])).toBe("Gateway error");
  expect(redactFailureRaw("<html><body>private-body</body></html>")).toBe("");
  expect(redactFailureRaw(`Bearer plain-bearer sk-fake https://user:pass@localhost/v1?key=query-key rejected ${prompt}`, [prompt]))
    .toBe("Bearer [gizli] [gizli] https://localhost/v1 rejected [gizli]");
  expect(redactFailureRaw('config {"prompt":"private-echo","reason":"bad"}')).toBe('config {');
  expect(Buffer.byteLength(redactFailureRaw("ç".repeat(3000)))).toBe(4096);
});

it("names only network codes as a connection failure and keeps the status when the text is not safe", () => {
  expect(safeErrorText(Object.assign(new Error("getaddrinfo"), { code: "EAI_AGAIN" }))).toEqual({ key: "gw.connectionCode", params: { code: "EAI_AGAIN" } });
  expect(safeErrorText(Object.assign(new Error("spawn ffmpeg ENOENT"), { code: "ENOENT" }))).toBe("spawn ffmpeg ENOENT");
  expect(safeErrorText(Object.assign(new Error("prompt: private"), { status: 502 }))).toEqual({ key: "gw.emptyHttp", params: { status: 502 } });
  expect(redactMsg(msg("gw.comfy.error", { detail: "prompt: private" }))).toEqual({ key: "gw.comfy.error", params: { detail: { key: "gw.unreadableResponse" } } });
});

it("maskSecrets masks keys at any depth and leaves lines, numbers and other words as they are", () => {
  expect(maskSecrets("first\nprompt: a cat https://x/v1?key=fake token=fake2")).toBe("first\nprompt: a cat https://x/v1 token=[gizli]");
  expect(maskSecrets(msg("err.unknown"))).toEqual({ key: "err.unknown" });
  expect(maskSecrets(msg("gw.http", { status: 401, url: "https://x?key=fake", body: msg("gw.text", { text: "Bearer fake" }) })))
    .toEqual({ key: "gw.http", params: { status: 401, url: "https://x", body: { key: "gw.text", params: { text: "Bearer [gizli]" } } } });
});

it.each([
  ["Authorization: Basic dXNlcjpwYXNz rejected", "Authorization: [gizli] rejected"],
  ["Authorization: Bearer fake.token-1 rejected", "Authorization: [gizli] rejected"],
  ["Authorization: Key fake-id:fake-secret rejected", "Authorization: [gizli] rejected"],
  ["Authorization: Token fake-token-1, retry", "Authorization: [gizli], retry"],
  ["Authorization: ApiKey fake-1; next", "Authorization: [gizli]; next"],
  ["authorization:basic dXNlcjpwYXNz\nnext line", "authorization:[gizli]\nnext line"],
  ["PROXY-AUTHORIZATION: BASIC dXNlcjpwYXNz", "PROXY-AUTHORIZATION: [gizli]"],
  ["authorization=key fake-id:fake-secret end", "authorization=[gizli] end"],
  ["Authorization: fake-bare-value rejected", "Authorization: [gizli] rejected"],
  ['Authorization: Digest username="u", response="fake"\nnext line', "Authorization: [gizli]\nnext line"],
  ['{"Authorization":"Basic dXNlcjpwYXNz","status":401}', '{"Authorization":"[gizli]","status":401}'],
  ['{"authorization": "Key fake-id:fake-secret"}', '{"authorization": "[gizli]"}'],
  ['{"headers":{"authorization":["Token fake-token-1"]}}', '{"headers":{"authorization":["[gizli]"]}}'],
  ["{ authorization: 'Bearer fake-token-1' }", "{ authorization: '[gizli]' }"],
  ["{ 'x-api-key': 'fake-key-1' }", "{ 'x-api-key': '[gizli]' }"],
  [String.raw`{\"authorization\":\"Basic dXNlcjpwYXNz\",\"a\":1}`, String.raw`{\"authorization\":\"[gizli]\",\"a\":1}`],
  [String.raw`{"authorization":"Digest a=\"fake-1\", b=\"fake-2\"","a":1}`, '{"authorization":"[gizli]","a":1}'],
  ['{"authorization":"Basic dXNlcjpw', '{"authorization":"[gizli]"'],
])("masks the scheme and the value of the header in %j", (raw, clean) => {
  expect(redactSecrets(raw)).toBe(clean);
  // Kayıtlar okunurken yeniden süzülür: ikinci geçiş metni değiştirmez.
  expect(redactSecrets(clean)).toBe(clean);
});

it("masks well-known key shapes that were never saved as a key, and leaves ordinary words", () => {
  const keys = [`ghp_${"a1".repeat(18)}`, `github_pat_${"b2".repeat(20)}`, `hf_${"c3".repeat(17)}`, `r8_${"d4".repeat(18)}`, `AKIA${"E5".repeat(8)}`, `AIza${"f6-".repeat(12)}`];
  expect(redactSecrets(`rejected ${keys.join(" ")} end`)).toBe(`rejected ${keys.map(() => "[gizli]").join(" ")} end`);
  expect(redactSecrets("hf_transfer_enabled r8_model AKIA ghp_short")).toBe("hf_transfer_enabled r8_model AKIA ghp_short");
});

it("hides the name in a home folder path in the technical log only", () => {
  const raw = String.raw`open /Users/fakeuser/app/a.png /home/fakeuser/b C:\Users\Fake User\c D:/Users/fakeuser/d https://x.test/Users/fakeuser/e`;
  expect(redactFailureRaw(raw)).toBe(String.raw`open ~/app/a.png ~/b ~\c ~/d https://x.test/Users/fakeuser/e`);
  expect(redactSecrets("/Users/fakeuser/a.png")).toBe("/Users/fakeuser/a.png");
  expect(maskHome(msg("gw.failure", { provider: "p", n: 2, error: msg("gw.text", { text: "/home/fakeuser/a" }) })))
    .toEqual({ key: "gw.failure", params: { provider: "p", n: 2, error: { key: "gw.text", params: { text: "~/a" } } } });
});
