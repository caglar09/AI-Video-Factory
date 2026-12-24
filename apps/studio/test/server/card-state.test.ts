import { expect, it } from "vitest";
import { cardState } from "../../src/lib/card-state.ts";
import { msg } from "@ys/core";
import type { AttemptRecord } from "@ys/pipeline/light";
import { explainStoredFailure, explainWorkFailure } from "../../src/lib/work-failure.ts";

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
  [{ code: "ECONNREFUSED" }, "Could not reach Demo", "retry", "Try again"],
  [{ code: "ENOTFOUND", repeated: true }, "Could not reach Demo", "connections", "Fix in Connections"],
  [{ code: "ETIMEDOUT" }, "Demo took too long", "retry", "Try again"],
  [{ httpStatus: 401 }, "Demo rejected the key", "connections", "Fix in Connections"],
  [{ httpStatus: 403 }, "Demo rejected the key", "connections", "Fix in Connections"],
  [{ httpStatus: 404 }, "Demo does not know this model", "other-model", "Try another model"],
  [{ httpStatus: 404, code: "result_missing" }, "Demo sent an incomplete answer", "retry", "Try again"],
  [{ httpStatus: 413 }, "Demo takes fewer example pictures", "connections", "Fix the limit"],
  [{ httpStatus: 429, time: "15:00" }, "Demo is out of quota until 15:00", "other-model", "Try another model"],
  [{ httpStatus: 429 }, "Demo is out of quota", "other-model", "Try another model"],
  [{ httpStatus: 502 }, "Demo is down right now", "retry", "Try again"],
  [{ code: "content_rejected" }, "Demo declined this description", "other-model", "Change the description"],
  [{ code: "invalid_json" }, "Demo sent an incomplete answer", "retry", "Try again"],
  [{ code: "quality_gate", reason: "blurred" }, "The result was not good enough: blurred", "retry", "Draw again"],
  [{ code: "budget", amount: "$1.20" }, "This step goes over your limit: $1.20", "approve-cost", "Change the limit"],
  [{ code: "no_provider" }, "None of the services you picked is connected", "connections", "Fix in Connections"],
  [{ code: "all_failed", reason: "timeout" }, "None of your services could do it: timeout", "models", "Open task models"],
  [{ code: "paid_fallback_off" }, "Free options ran out. Paid backup is off", "models", "Open task models"],
  [{ code: "ENOSPC" }, "Disk failed on this computer", "wait", "See why"],
  [{ reason: "ffmpeg missing" }, "FFmpeg failed on this computer", "wait", "See why"],
  [{}, "My step stopped halfway", "retry", "Try again"],
] as const)("gives one localized sentence and action for %j", (failure, sentence, action, button) => {
  const input = { service: "Demo", stage: "My step", ...failure };
  expect(explainWorkFailure(input, "en")).toEqual({ sentence, action, button });
  const turkish = explainWorkFailure(input, "tr");
  expect(turkish.sentence).not.toBe(sentence);
  expect(turkish.button).not.toBe(button);
});

it("sanitizes variable text and uses natural fallbacks when a report has no reason or quote", () => {
  expect(explainWorkFailure({ code: "all_failed" }, "en").sentence).toBe("None of your services could do it");
  expect(explainWorkFailure({ code: "ECONNREFUSED" }, "tr")).toEqual({ sentence: "Servise bağlanılamadı", action: "retry", button: "Tekrar dene" });
  expect(explainWorkFailure({ code: "ENOTFOUND", repeated: true }, "en")).toEqual({ sentence: "Could not reach the service", action: "connections", button: "Fix in Connections" });
  expect(explainWorkFailure({ code: "budget" }, "en").sentence).toBe("This step goes over your limit");
  expect(explainWorkFailure({ code: "quality_gate" }, "en").sentence).toBe("The result was not good enough");
  expect(explainWorkFailure({ httpStatus: 401, service: "Bearer my-fake-token" }, "en").sentence).not.toContain("my-fake-token");
  expect(explainWorkFailure({ code: "all_failed", reason: "bad response prompt: should disappear" }, "en").sentence).not.toContain("should disappear");
});

const at = "2026-12-22T10:00:00.000Z";
const tried = (over: Partial<AttemptRecord>): AttemptRecord => ({ id: Math.random().toString(), at: "2026-12-22T09:59:00.000Z", stage: "generate", durationMs: 1, outcome: "failed", ...over });
const stored = (text: ReturnType<typeof msg> | undefined, message = "x") => ({ at, stage: "generate", message, text });

it("explains a single failed service by its own cause and a finished chain by the last cause", () => {
  const down = tried({ providerId: "svc-a", httpStatus: 502, fallbackTo: "svc-b" });
  const quota = tried({ providerId: "svc-b", httpStatus: 429 });
  const one = msg("gw.failure", { provider: "svc-a", error: "HTTP 502" });
  expect(explainStoredFailure(stored(msg("gw.allFailed", { list: one })), [down], "en")).toEqual({ sentence: "svc-a is down right now", action: "retry", button: "Try again" });
  expect(explainStoredFailure(stored(msg("gw.allFailed", { list: msg("gw.join.pipe", { a: one, b: one }) })), [down, quota], "en"))
    .toEqual({ sentence: "None of your services could do it: svc-b is out of quota", action: "models", button: "Open task models" });
  expect(explainStoredFailure(stored(msg("gw.allFailed", { list: one })), null, "en").sentence).toBe("None of your services could do it");
});

it("sends a repeated connection failure to Connections and counts only the same service and code", () => {
  const refused = (providerId: string) => tried({ providerId, code: "ECONNREFUSED" });
  const explain = (attempts: AttemptRecord[]) => explainStoredFailure(stored(msg("gw.connectionCode", { code: "ECONNREFUSED" })), attempts, "tr");
  expect(explain([refused("svc-b"), refused("svc-a")])).toEqual({ sentence: "svc-a servisine bağlanılamadı", action: "retry", button: "Tekrar dene" });
  expect(explain([refused("svc-a"), refused("svc-a")]).action).toBe("connections");
  expect(explainStoredFailure({ ...stored(msg("gw.noFiles")), provider: "svc-p" }, [tried({ code: "empty_response" })], "en").sentence).toBe("svc-p sent an incomplete answer");
});

it("keeps job-wide outcomes above the last attempt and quotes the refused estimate", () => {
  const budget = stored(msg("gw.budget", { episode: "e" }));
  expect(explainStoredFailure(budget, [tried({ outcome: "budget", costMicros: 1_340_000 })], "tr")).toEqual({ sentence: "Bu adım sınırını aşıyor: $1,34", action: "approve-cost", button: "Sınırı değiştir" });
  expect(explainStoredFailure(budget, [], "tr").sentence).toBe("Bu adım sınırını aşıyor");
  expect(explainStoredFailure(stored(msg("err.photo.qualityGate", { index: 2 })), [tried({ outcome: "ok" })], "tr").sentence)
    .toBe("Sonuç yeterince iyi çıkmadı: Fotoğraf 2 gerçekçi görünüm kalite kapısını geçemedi");
  expect(explainStoredFailure(stored(msg("gw.noSelected")), null, "en").action).toBe("connections");
});

it("does not blame an earlier provider failure for a local problem, and names the step when the reason is unknown", () => {
  const attempts = [tried({ providerId: "svc-a", httpStatus: 502 }), tried({ outcome: "ok" })];
  expect(explainStoredFailure(stored(undefined, "ffmpeg exited with code 1"), attempts, "en")).toEqual({ sentence: "FFmpeg failed on this computer", action: "wait", button: "See why" });
  expect(explainStoredFailure(stored(undefined, "ENOSPC: no space left"), attempts, "en").sentence).toBe("Disk failed on this computer");
  expect(explainStoredFailure(stored(undefined, "boom"), attempts, "en")).toEqual({ sentence: "Generate stopped halfway", action: "retry", button: "Try again" });
  // Yazısız hatada son kayıt da başarısızsa neden odur; hatadan sonraki ve başka adımdaki denemeler sayılmaz.
  expect(explainStoredFailure(stored(undefined, "boom"), [tried({ httpStatus: 401, providerId: "svc-a" }), tried({ at: "2026-12-22T11:00:00.000Z", outcome: "ok" }), tried({ stage: "prompt", outcome: "ok" })], "en").sentence).toBe("svc-a rejected the key");
});

it("sonucu bilinmeyen ücretli çizimde hatanın kendi cümlesini ve yeniden dene eylemini verir", () => {
  const failure = stored(msg("err.character.drawUnknown", { slot: "right", job: "job-7" }));
  const explained = explainStoredFailure(failure, [tried({ providerId: "svc-a", code: "gw.submitted" })], "tr");
  expect(explained).toMatchObject({ action: "retry", button: "Tekrar dene" });
  expect(explained.sentence).toContain("job-7");
  expect(explained.sentence).toContain("tekrar gönderilmedi");
});
