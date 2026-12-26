import { describe, expect, it, vi } from "vitest";
import { LocalizedError, msg } from "@ys/core";

const mocks = vi.hoisted(() => ({ assist: vi.fn(), store: {}, ledger: {} }));
vi.mock("../../src/lib/server.ts", () => ({ store: () => mocks.store, ledger: () => mocks.ledger }));
vi.mock("@ys/pipeline/service", () => ({ assistDialogue: mocks.assist }));
const { POST } = await import("../../src/app/api/dialogue/assist/route.ts");
const request = (body: string) => new Request("http://localhost/api/dialogue/assist", { method: "POST", body, headers: { "content-type": "application/json", "accept-language": "en" } });

describe("diyalog yardımcısı ucu", () => {
  it("isteği servise verir ve önbelleksiz öneri döndürür", async () => {
    mocks.assist.mockResolvedValueOnce({ mode: "compose", dialogue: { lines: [] }, seconds: 5 });
    const response = await POST(request('{"mode":"compose"}'));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ mode: "compose", seconds: 5 });
    expect(mocks.assist).toHaveBeenCalledWith({ mode: "compose" }, { store: mocks.store, ledger: mocks.ledger });
  });
  it("bozuk JSON ve servis hatalarını yanıtlar", async () => {
    expect((await POST(request("{"))).status).toBe(400);
    mocks.assist.mockRejectedValueOnce(new LocalizedError(msg("err.dialogue.invalid", { what: "assist" })));
    expect((await POST(request("{}"))).status).toBe(400);
    mocks.assist.mockRejectedValueOnce(new Error("failure"));
    expect((await POST(request("{}"))).status).toBe(500);
  });
});
