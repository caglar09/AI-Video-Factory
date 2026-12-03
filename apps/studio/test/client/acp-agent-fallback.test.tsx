// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { renderIn, tr } from "./fixtures.tsx";

describe("ACP preset fallback", () => {
  it("keeps a generic add label for an unrecognized future preset", async () => {
    vi.doMock("@ys/core/models", async (load) => {
      const original = await load<typeof import("@ys/core/models")>();
      return {
        ...original,
        ACP_PRESETS: [{ id: "future-agent", label: "Future", command: "future", args: [], models: [], custom: [], efforts: [], images: false }],
      };
    });
    const { AcpAgents } = await import("../../src/app/models/acp-agents.tsx");
    const view = renderIn(<AcpAgents backends={[]} onSaved={() => undefined} />);
    expect(view.getAllByRole("button", { name: tr("models.acp.add") })[0]).toBeTruthy();
  });
});
