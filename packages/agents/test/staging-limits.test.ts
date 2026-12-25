import { ARM_GESTURES, VectorAnimType, VectorExpression } from "@ys/core";
import { describe, expect, it } from "vitest";
import { screenwriter, scriptDoctor } from "../src/agents.ts";
import type { AgentDeps, QueryFn } from "../src/runner.ts";
import { PERSON_ACTIONS, STAGING_LIMITS, STAND_INS } from "../src/staging-limits.ts";
import { vectorDirector } from "../src/vector.ts";

/** Ajanın talimatını yakalar; çağrı hemen hata sonucuyla biter. */
async function system(run: (deps: AgentDeps) => Promise<unknown>): Promise<string> {
  let prompt = "";
  const queryFn = ((p: { options: { systemPrompt: string } }) => {
    prompt = p.options.systemPrompt;
    return (async function* () {
      yield { type: "result", subtype: "error_max_turns", duration_ms: 1, total_cost_usd: 0 };
    })();
  }) as unknown as QueryFn;
  await expect(run({ queryFn })).rejects.toThrow();
  return prompt;
}

describe("motorun canlandırabildikleri (ortak metin)", () => {
  it("her animasyon türü listede: kişi eylemi ya da açıkça değil (liste kayamaz)", () => {
    expect(Object.keys(PERSON_ACTIONS).sort()).toEqual([...VectorAnimType.options].sort());
  });

  it("kolu kullanan her jest, yürüme, oturma ve baş hareketleri anlatılmış ve metinde geçiyor", () => {
    for (const type of [...ARM_GESTURES, "walk", "sit", "nod", "shake_head", "talk"] as const) {
      expect(PERSON_ACTIONS[type]).toBeTruthy();
      expect(STAGING_LIMITS).toContain(PERSON_ACTIONS[type]!);
    }
    expect(PERSON_ACTIONS.fade_in).toBeNull();
    expect(PERSON_ACTIONS.kinetic).toBeNull();
  });

  it("yüz ifadeleri şema listesinden gelir", () => {
    expect(STAGING_LIMITS).toContain(VectorExpression.options.join(", "));
  });

  it("karşılığı olmayan anların her biri yalnız gerçek eylemlerle anlatılır", () => {
    for (const s of STAND_INS) {
      for (const type of s.uses) expect(PERSON_ACTIONS[type]).toBeTruthy();
      expect(STAGING_LIMITS).toContain(`- ${s.moment}: ${s.instead}`);
    }
    // Faz 1'in bulduğu anlar: uyuklama, eğilme, binme, yürürken yazma, yere serili nesne.
    const moments = STAND_INS.map((s) => s.moment).join(" | ");
    for (const word of ["sleeping", "bowing", "riding", "while walking", "lying flat"]) expect(moments).toContain(word);
  });

  it("çizim videosunda senarist, senaryo doktoru ve yönetmen aynı metni okur; öteki türlerde yazara verilmez", async () => {
    const brief = { topic: "Evliya", lang: "tr", targetSec: 40 };
    const story = { title: "t", logline: "l", beats: [] } as never;
    const script = { title: "t", scenes: [] } as never;
    for (const run of [
      (d: AgentDeps) => screenwriter({ ...brief, stagingLimits: true }, story, d),
      (d: AgentDeps) => scriptDoctor({ ...brief, stagingLimits: true }, story, script, d),
    ]) {
      const text = await system(run);
      expect(text).toContain(STAGING_LIMITS);
      expect(text).toContain("visualIntent asks only for what the picture can stage");
    }
    for (const run of [(d: AgentDeps) => screenwriter(brief, story, d), (d: AgentDeps) => scriptDoctor(brief, story, script, d)]) {
      expect(await system(run)).not.toContain(STAGING_LIMITS);
    }
    const style = { artStyle: "a", promptPrefix: "p", negativeRules: [], palette: ["#111111"] } as never;
    const director = await system((d) =>
      vectorDirector({ scene: { id: "s1", narration: "Bir iki.", visualIntent: "v" } as never, durationSec: 3, cast: { characters: [], locations: [] } as never, props: {}, lang: "tr" }, style, d),
    );
    expect(director).toContain(STAGING_LIMITS);
    // Yönetmenin ayrıntılı animasyon listesi ortak listeden geri kalmasın.
    for (const [type, text] of Object.entries(PERSON_ACTIONS)) if (text && type !== "sit") expect(director).toContain(type);
  });
});
