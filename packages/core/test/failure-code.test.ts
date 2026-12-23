import { expect, it } from "vitest";
import { failureCode, failureDiagnostic, LocalizedError, msg } from "../src/index.ts";

it.each([
  [msg("gw.timeout.poll", { ms: 1 }), "ETIMEDOUT"],
  [msg("agent.schema", { agent: "a", detail: "x" }), "invalid_json"],
  [msg("gw.noFiles"), "empty_response"],
  [msg("gw.gemini.noImage", { reason: msg("gw.noReason") }), "empty_response"],
  [msg("gw.gemini.noImage", { reason: "IMAGE_SAFETY" }), "content_rejected"],
  [msg("gw.gemini.blocked", { reason: "OTHER" }), "content_rejected"],
  [msg("err.photo.maxRefs"), "reference_limit"],
  [msg("gw.noSelected"), "no_provider"],
  [msg("gw.paidFallbackOff"), "paid_fallback_off"],
  [msg("gw.allFailed", { list: "" }), "all_failed"],
  [msg("gw.budget", { episode: "e" }), "budget"],
  [msg("err.photo.qualityGate", { index: 1 }), "quality_gate"],
  [msg("gw.submitted", { job: "j", error: msg("gw.timeout.poll", { ms: 1 }) }), "ETIMEDOUT"],
  [msg("gw.submitted", { job: "j", error: "plain" }), undefined],
  [msg("agent.apiError", { agent: "a", status: "", result: msg("gw.reason", { text: "Claude usage limit reached" }) }), "quota"],
  [msg("agent.apiError", { agent: "a", status: "", result: msg("gw.rawOutput") }), undefined],
  [msg("agent.acpError", { agent: "a", backend: "b", model: "m", detail: "quota exhausted" }), "quota"],
  [msg("err.unknown"), undefined],
  ["plain text", undefined],
  [undefined, undefined],
] as const)("names the failure kind of %j", (text, code) => {
  expect(failureCode(text)).toBe(code);
});

it("reads the status and code of the wrapped error, and prefers the outer ones", () => {
  const wrapped = Object.assign(new LocalizedError(msg("gw.submitted", { job: "j", error: "HTTP 404" })), { cause: { status: 404, code: "ENOTFOUND" } });
  expect(failureDiagnostic(wrapped)).toMatchObject({ httpStatus: 404, code: "ENOTFOUND" });
  expect(failureDiagnostic(Object.assign(new Error("x"), { cause: { httpStatus: 503 } })).httpStatus).toBe(503);
  expect(failureDiagnostic(Object.assign(new Error("x"), { status: 401, cause: { status: 500 } })).httpStatus).toBe(401);
  expect(failureDiagnostic(new LocalizedError(msg("gw.noFiles")))).toMatchObject({ code: "empty_response" });
  expect(failureDiagnostic("x")).toEqual({ httpStatus: undefined, code: undefined, raw: "x" });
});
