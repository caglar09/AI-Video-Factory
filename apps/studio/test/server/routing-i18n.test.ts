import { describe, expect, it } from "vitest";
import { CAPABILITY_TERMS, MODEL_TASKS, TOOL_FLOWS } from "@ys/core/model-tasks";
import { DICTIONARIES } from "../../src/lib/i18n";

describe("routing dictionary", () => {
  const keys = (locale: "tr" | "en") => new Set(Object.keys(DICTIONARIES[locale]));
  for (const locale of ["tr", "en"] as const) {
    it(`${locale} explains every task, flow step and term in plain words`, () => {
      const have = keys(locale);
      const need = [
        ...MODEL_TASKS.flatMap((t) => [`task.${t.id}.name`, `task.${t.id}.what`]),
        ...Object.entries(TOOL_FLOWS).flatMap(([tool, steps]) => steps.flatMap((s) => [`flow.${tool}.${s.key}.name`, `flow.${tool}.${s.key}.what`])),
        ...CAPABILITY_TERMS.flatMap((c) => [`cap.${c}.name`, `cap.${c}.what`]),
      ];
      expect(need.filter((k) => !have.has(k))).toEqual([]);
      for (const k of need.filter((n) => n.endsWith(".what"))) expect((DICTIONARIES[locale] as Record<string, string>)[k]!.length).toBeGreaterThan(8);
    });
  }
});
