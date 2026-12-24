import { describe, expect, it } from "vitest";
import { trText } from "@ys/core";
import { InMemoryLedger, MediaGateway, SubmittedJobError, UnknownResultError, type ProviderAdapter } from "../src/index.ts";
import { MemStore } from "../../pipeline/test/pipeline-harness.ts";

const provider: ProviderAdapter = {
  id: "p:lost",
  local: false,
  capabilities: ["tts"],
  limits: {},
  qualityPrior: 0.8,
  price: { unit: "per_output", usd: 0.1 },
  async generate() {
    throw new SubmittedJobError("sonuç yok");
  },
};

describe("sonucu bilinmeyen istek kaydı", () => {
  it("aşama, öğe ve iş kimliği olmadan da tutulur", async () => {
    const store = new MemStore();
    const gateway = new MediaGateway({ providers: [provider], store, ledger: new InMemoryLedger() });
    const run = { policy: { tier: "standard" as const }, episodeId: "e1", budgetCapMicros: 1_000_000, holdUnknown: true };
    const error = await gateway.generate({ capability: "tts", quality: "standard", text: "selam" }, run).catch((e: unknown) => e as UnknownResultError);
    expect(error).toBeInstanceOf(UnknownResultError);
    expect(trText((error as UnknownResultError).text)).toContain("iş ?");
    expect(await store.list("unknown/e1/")).toEqual(["unknown/e1/~.json"]);
  });
});
