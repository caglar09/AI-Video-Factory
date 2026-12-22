// @vitest-environment happy-dom
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StepsStrip } from "../../src/ui/steps-strip.tsx";
import { renderIn, tr } from "./fixtures.tsx";

afterEach(cleanup);

describe("StepsStrip", () => {
  it("adımları sırayla numaralar ve şu anki adımı işaretler", () => {
    renderIn(<StepsStrip steps={["steps.model3d.describe", "steps.model3d.generate", "steps.model3d.inspect", "steps.model3d.approve"]} current={1} />);
    const items = screen.getByRole("list", { name: tr("steps.title") }).querySelectorAll("li");
    expect([...items].map((li) => li.textContent)).toEqual(["1. Nesneyi tarif et→", "2. Üret→", "3. Döndürerek incele, 3D dosyayı (GLB) indir→", "4. Onayla"]);
    expect(items[1]!.getAttribute("aria-current")).toBe("step");
    // Düğme gibi görünmesin: kenarlık/hap yok, düz yazı ve ok.
    expect(items[0]!.className).not.toContain("border");
    expect(items[0]!.getAttribute("aria-current")).toBeNull();
  });

  it("varsayılan olarak ilk adım işaretlidir", () => {
    renderIn(<StepsStrip steps={["steps.photo.describe", "steps.photo.generate"]} />);
    expect(screen.getByTestId("steps-strip").querySelector("[aria-current]")!.textContent).toBe("1. Ne görünsün?→");
  });
});
