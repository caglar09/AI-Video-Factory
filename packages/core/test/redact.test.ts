import { LocalizedError, msg, redactMsg, redactSecrets, safeErrorText, summarizeError } from "@ys/core";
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
  });

  it("summarizes errors and redacts LocalizedError params recursively", () => {
    expect(summarizeError("  Bearer abc123   ", 15)).toBe("Bearer [gizli]");
    const nested = msg("gw.failure", { provider: "fal:flux", error: msg("gw.text", { text: "sk-12345 failed" }) });
    const redacted = redactMsg(nested);
    expect(redacted).toEqual({
      key: "gw.failure",
      params: { provider: "fal:flux", error: { key: "gw.text", params: { text: "[gizli] failed" } } },
    });
    expect(redactMsg(msg("err.unknown"))).toEqual({ key: "err.unknown" });
    expect(redactMsg({ key: "gw.failure", params: { provider: "fal", count: 2 } })).toEqual({
      key: "gw.failure",
      params: { provider: "fal", count: 2 },
    });

    const loc = new LocalizedError(msg("gw.http", { status: 401, url: "https://x?key=secret99", body: "Bearer mytok" }));
    expect(safeErrorText(loc)).toEqual({
      key: "gw.http",
      params: { status: 401, url: "https://x?key=[gizli]", body: "Bearer [gizli]" },
    });
    expect(safeErrorText(new Error("token=topsecret"))).toBe("token=[gizli]");
    expect(safeErrorText("sk_live_999")).toBe("[gizli]");
  });
});
