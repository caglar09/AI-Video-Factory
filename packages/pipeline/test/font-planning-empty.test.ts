import { expect, it, vi } from "vitest";
vi.mock("../src/font-resolver.ts", () => ({ FONT_CATALOGUE: [], resolveFont: vi.fn() }));
import { PLANNER_FONTS } from "../src/font-planning.ts";
it("omits shortlist entries that are no longer in the catalogue", () => {
  expect(PLANNER_FONTS).toEqual([]);
});
