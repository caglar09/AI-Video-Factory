import { describe, expect, it } from "vitest";
import { AgentError, footageEditor, motionDirector, storyArchitect, type AgentDeps, type QueryFn } from "../src/index.ts";

const FONTS = [{ id: "inter", family: "Inter", category: "sans-serif" }];
const brief = { topic: "Posta", lang: "tr", targetSec: 60 };

async function capture(run: (deps: AgentDeps) => Promise<unknown>): Promise<string> {
  let seen = "";
  const queryFn = ((params: { options: { systemPrompt: unknown; outputFormat: unknown } }) => {
    // Yalnız istem ve şema: seçeneklerin tamamı ortam değişkenlerini de taşır, hata çıktısına dökülmesin.
    seen = JSON.stringify([params.options.systemPrompt, params.options.outputFormat]);
    return (async function* () {
      yield { type: "result", subtype: "error_max_turns", duration_ms: 1, total_cost_usd: 0 };
    })();
  }) as unknown as QueryFn;
  await expect(run({ queryFn })).rejects.toThrow(AgentError);
  return seen;
}

describe("planlayıcıya yazı tipi listesi", () => {
  const agents = {
    storyArchitect: (d: AgentDeps, fonts: typeof FONTS) => storyArchitect(brief, d, fonts),
    footageEditor: (d: AgentDeps, fonts: typeof FONTS) => footageEditor({ brief: "Posta", lang: "tr", targetSec: 30, narration: false, texts: [], sources: [] }, d, fonts),
    motionDirector: (d: AgentDeps, fonts: typeof FONTS) => motionDirector({ brief: "Posta", lang: "tr", targetSec: 30, tall: false, narration: false, colors: [], images: [] }, d, fonts),
  };
  it.each(Object.entries(agents))("%s listeyi yalnız verilince ister", async (_name, call) => {
    const withFonts = await capture((d) => call(d, FONTS));
    expect(withFonts).toContain("- inter: Inter (sans-serif)");
    expect(withFonts).toContain("Never return a URL");
    expect(withFonts).toContain('"fonts"');
    const without = await capture((d) => call(d, []));
    expect(without).not.toContain("inter: Inter");
    expect(without).not.toContain('"fonts"');
  });
});
