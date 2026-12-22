// @vitest-environment happy-dom
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StepsStrip } from "../../src/ui/steps-strip.tsx";
import { renderIn, tr } from "./fixtures.tsx";

afterEach(cleanup);

describe("StepsStrip", () => {
  it("adımları sırayla numaralar ve şu anki adımı işaretler", () => {
    renderIn(<StepsStrip steps={["steps.model3d.describe", "steps.model3d.inspect", "steps.model3d.approve", "steps.model3d.glb"]} current={1} />);
    const items = screen.getByRole("list", { name: tr("steps.title") }).querySelectorAll("li");
    expect([...items].map((li) => li.textContent)).toEqual(["1. Nesneyi tarif et", "2. Döndürerek incele", "3. Onay", "4. GLB"]);
    expect(items[1]!.getAttribute("aria-current")).toBe("step");
    expect(items[0]!.getAttribute("aria-current")).toBeNull();
  });

  it("varsayılan olarak ilk adım işaretlidir", () => {
    renderIn(<StepsStrip steps={["steps.photo.describe", "steps.photo.generate"]} />);
    expect(screen.getByTestId("steps-strip").querySelector("[aria-current]")!.textContent).toBe("1. Ne görünsün?");
  });
});
