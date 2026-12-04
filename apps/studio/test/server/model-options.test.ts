import { afterEach, describe, expect, it, vi } from "vitest";
import { msg } from "@ys/core";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ fail: false }));
vi.mock("../../src/lib/server", () => ({
  catalog: () => {
    if (state.fail) throw new Error("catalog failed");
    return {
      providers: [
        { id: "fal:test", local: false, billing: "paid", capabilities: ["t2i"], price: { unit: "per_output", usd: 0.02 }, verified: true, priceSource: { url: "https://example.test/price" } },
        { id: "legacy:test", local: false, capabilities: ["t2i"], price: { unit: "per_output", usd: 0.01 } },
        { id: "other:test", local: true, capabilities: ["i2v"], price: { unit: "free" } },
      ],
      skipped: [msg("gw.skip.noKey", { scope: "fal:*", key: "FAL_KEY" })],
    };
  },
}));

import { GET } from "../../src/app/api/model-options/route";

afterEach(() => { state.fail = false; });

describe("GET /api/model-options", () => {
  it("lists only registered providers for the requested capability with localized availability", async () => {
    const response = await GET(new Request("http://localhost/api/model-options?capability=t2i&locale=en"));
    const body = await response.json();
    expect(body.providers).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "fal:test", verified: true, priceSource: { url: "https://example.test/price" }, billing: "paid" }),
      expect.objectContaining({ id: "legacy:test", verified: false }),
    ]));
    expect(body.providers).toHaveLength(2);
    expect(body.unavailable[0]).toContain("FAL_KEY");
    const turkish = await GET(new Request("http://localhost/api/model-options?capability=t2i&locale=tr"));
    expect((await turkish.json()).unavailable[0]).toContain("FAL_KEY");
    const local = await GET(new Request("http://localhost/api/model-options?capability=i2v"));
    expect((await local.json()).providers).toMatchObject([{ id: "other:test", billing: "free", verified: false }]);
  });

  it("rejects an unknown capability and reports catalog failures", async () => {
    expect((await GET(new Request("http://localhost/api/model-options"))).status).toBe(400);
    expect((await GET(new Request("http://localhost/api/model-options?capability=custom"))).status).toBe(400);
    state.fail = true;
    expect((await GET(new Request("http://localhost/api/model-options?capability=t2i"))).status).toBe(400);
  });
});
