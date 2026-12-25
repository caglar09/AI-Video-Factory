import { describe, expect, it } from "vitest";
import { z } from "zod";
import { runStructured, type QueryFn } from "../src/index.ts";

const Schema = z.object({ n: z.number() });
const call = { name: "screenwriter", model: "claude-opus-5-5", system: "s", prompt: "p", schema: Schema };

/** Verilen modellerden `bad` listesindekiler hata verir, diğerleri sonuç döner. */
const queryFor = (bad: string[], seen: string[]): QueryFn =>
  ((params: { options: { model: string } }) => {
    seen.push(params.options.model);
    return (async function* () {
      if (bad.includes(params.options.model)) throw new Error("boom");
      yield { type: "result", subtype: "success", duration_ms: 1, total_cost_usd: 0, structured_output: { n: 1 } };
    })();
  }) as unknown as QueryFn;

describe("yedek modeller", () => {
  it("birincil model başarısız olunca sıradaki yedeği dener", async () => {
    const seen: string[] = [];
    const logs: string[] = [];
    const res = await runStructured(call, {
      queryFn: queryFor(["claude-opus-5-5", "claude-sonnet-5-5"], seen),
      fallbacks: { screenwriter: ["claude-sonnet-5-5", "claude-haiku-5-5"] },
      log: (m) => logs.push(m),
    });
    expect(res.model).toBe("claude-haiku-5-5");
    expect(seen).toEqual(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
    expect(logs.some((l) => l.includes("yedek deneniyor"))).toBe(true);
  });

  it("rol öneki ile eşleşir ve tüm yedekler başarısızsa son hatayı fırlatır", async () => {
    const seen: string[] = [];
    await expect(
      runStructured({ ...call, name: "vector-designer:prop" }, {
        queryFn: queryFor(["claude-opus-5-5", "claude-haiku-5-5"], seen),
        fallbacks: { "vector-designer": ["claude-haiku-5-5"] },
      }),
    ).rejects.toThrow("boom");
    expect(seen).toEqual(["claude-opus-5-5", "claude-haiku-5-5"]);
  });

  it("tür ekli ajan adında (asset-planner:character) yedek model reddedilmez", async () => {
    const seen: string[] = [];
    const logs: string[] = [];
    const res = await runStructured({ ...call, name: "asset-planner:character" }, {
      queryFn: queryFor(["claude-opus-5-5"], seen),
      fallbacks: { "asset-planner": ["claude-sonnet-5-5"] },
      log: (m) => logs.push(m),
    });
    expect(res.model).toBe("claude-sonnet-5-5");
    expect(seen).toEqual(["claude-opus-5-5", "claude-sonnet-5-5"]);
    // Yedeğe geçiş satırı ilk modelin neden düştüğünü de yazar.
    expect(logs.find((l) => l.includes("yedek deneniyor"))).toContain("boom");
  });

  it("açık model seçimi ya da iptal varken yedeğe geçmez", async () => {
    const seen: string[] = [];
    await expect(
      runStructured({ ...call, modelOverride: "claude-opus-5-5" }, {
        queryFn: queryFor(["claude-opus-5-5"], seen),
        fallbacks: { screenwriter: ["claude-haiku-5-5"] },
      }),
    ).rejects.toThrow("boom");
    expect(seen).toEqual(["claude-opus-5-5"]);

    const abort = new AbortController();
    const seen2: string[] = [];
    const failing = ((params: { options: { model: string } }) => {
      seen2.push(params.options.model);
      abort.abort(new Error("iptal"));
      return (async function* () { throw new Error("boom"); })();
    }) as unknown as QueryFn;
    await expect(
      runStructured({ ...call, signal: abort.signal }, { queryFn: failing, fallbacks: { screenwriter: ["claude-haiku-5-5"] } }),
    ).rejects.toThrow();
    expect(seen2).toEqual(["claude-opus-5-5"]);
  });

  it("yedek başarısız olduktan sonra iptal edilirse iptali fırlatır", async () => {
    const abort = new AbortController();
    const failing = ((params: { options: { model: string } }) => (async function* () {
      if (params.options.model === "claude-haiku-5-5") abort.abort(new Error("iptal"));
      throw new Error("boom");
    })()) as unknown as QueryFn;
    await expect(
      runStructured({ ...call, signal: abort.signal }, { queryFn: failing, fallbacks: { screenwriter: ["claude-haiku-5-5", "claude-sonnet-5-5"] } }),
    ).rejects.toThrow();
  });

  it("etkin birincil model yedek zincirinde yeniden denenmez", async () => {
    // Görev sırası A, B, C; role ayrıca B seçilmiş: sıra B, C olmalı (B, B, C değil).
    const seen: string[] = [];
    await expect(
      runStructured(call, {
        queryFn: queryFor(["claude-sonnet-5-5", "claude-haiku-5-5"], seen),
        models: { screenwriter: "claude-sonnet-5-5" },
        fallbacks: { screenwriter: ["claude-sonnet-5-5", "claude-haiku-5-5"] },
      }),
    ).rejects.toThrow("boom");
    expect(seen).toEqual(["claude-sonnet-5-5", "claude-haiku-5-5"]);
  });

  it("çağrının varsayılan modeli ya da yinelenen yedek de tek kez denenir", async () => {
    const seen: string[] = [];
    await expect(
      runStructured(call, {
        queryFn: queryFor(["claude-opus-5-5", "claude-haiku-5-5"], seen),
        fallbacks: { screenwriter: ["claude-opus-5-5", "claude-haiku-5-5", "claude-haiku-5-5"] },
      }),
    ).rejects.toThrow("boom");
    expect(seen).toEqual(["claude-opus-5-5", "claude-haiku-5-5"]);
  });
});
