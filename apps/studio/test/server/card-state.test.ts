import { expect, it } from "vitest";
import { cardState } from "../../src/lib/card-state.ts";
import { explainWorkFailure } from "../../src/lib/work-failure.ts";

it.each([
  ["running", "running"], ["waiting", "waiting"], ["draft", "stopped"],
  ["idle", "stopped"], ["stalled", "stopped"], ["error", "error"], ["done", "done"],
] as const)("maps %s to %s", (status, card) => {
  expect(cardState({}, status)).toBe(card);
});

it("gives a recorded stop priority over a stale error", () => {
  expect(cardState({ stoppedAt: "2026-12-22T12:00:00Z" }, "error")).toBe("stopped");
});

it.each([
  [{ code: "ECONNREFUSED" }, "Could not reach Demo", "retry"],
  [{ code: "ENOTFOUND", repeated: true }, "Could not reach Demo", "connections"],
  [{ code: "ETIMEDOUT" }, "Demo took too long", "retry"],
  [{ httpStatus: 401 }, "Demo rejected the key", "connections"],
  [{ httpStatus: 403 }, "Demo rejected the key", "connections"],
  [{ httpStatus: 404 }, "Demo does not know this model", "other-model"],
  [{ httpStatus: 413 }, "Demo takes fewer example pictures", "connections"],
  [{ httpStatus: 429, time: "15:00" }, "Demo is out of quota until 15:00", "other-model"],
  [{ httpStatus: 429 }, "Demo is out of quota", "other-model"],
  [{ httpStatus: 502 }, "Demo is down right now", "retry"],
  [{ code: "content_rejected" }, "Demo declined this description", "retry"],
  [{ code: "invalid_json" }, "Demo sent an incomplete answer", "retry"],
  [{ code: "quality_gate", reason: "blurred" }, "The result was not good enough: blurred", "retry"],
  [{ code: "budget", amount: "$1.20" }, "This step goes over your limit: $1.20", "approve-cost"],
  [{ code: "no_provider" }, "None of the services you picked is connected", "connections"],
  [{ code: "all_failed", reason: "timeout" }, "None of your services could do it: timeout", "other-model"],
  [{ code: "paid_fallback_off" }, "Free options ran out. Paid backup is off", "other-model"],
  [{ code: "ENOSPC" }, "Disk failed on this computer", "wait"],
  [{ reason: "ffmpeg missing" }, "FFmpeg failed on this computer", "wait"],
  [{}, "My step stopped halfway", "retry"],
] as const)("gives one localized sentence and action for %j", (failure, sentence, action) => {
  const input = { service: "Demo", stage: "My step", ...failure };
  expect(explainWorkFailure(input, "en")).toEqual({ sentence, action });
  expect(explainWorkFailure(input, "tr").sentence).not.toBe(sentence);
});

it("sanitizes variable text and uses natural fallbacks when a report has no reason or quote", () => {
  expect(explainWorkFailure({ code: "all_failed" }, "en").sentence).toBe("None of your services could do it");
  expect(explainWorkFailure({ code: "budget" }, "en").sentence).toBe("This step goes over your limit");
  expect(explainWorkFailure({ code: "quality_gate" }, "en").sentence).toBe("The result was not good enough");
  expect(explainWorkFailure({ httpStatus: 401, service: "Bearer my-fake-token" }, "en").sentence).not.toContain("my-fake-token");
  expect(explainWorkFailure({ code: "all_failed", reason: "bad response prompt: should disappear" }, "en").sentence).not.toContain("should disappear");
});
