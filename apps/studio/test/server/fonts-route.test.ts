import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemStore } from "../../../../packages/pipeline/test/pipeline-harness.ts";

const deps = vi.hoisted(() => ({ store: undefined as unknown, resolve: vi.fn() }));
vi.mock("../../src/lib/server.ts", () => ({ store: () => deps.store }));
vi.mock("../../../../packages/pipeline/src/font-resolver.ts", async (original) => ({ ...(await original<object>()), resolveFont: deps.resolve }));
const route = await import("../../src/app/api/fonts/route.ts");

const post = (body: unknown) => route.POST(new Request("http://localhost/", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "content-type": "application/json", "accept-language": "en" } }));
const files = { latin: "library/fonts/inter/1.0.0/700/latin.woff", "latin-ext": "library/fonts/inter/1.0.0/700/latin-ext.woff" };

beforeEach(() => {
  deps.store = new MemStore();
  deps.resolve.mockReset().mockImplementation(async (_store, _choices, weight) => ({ weight, files }));
});

describe("yazı tipi ucu", () => {
  it("katalogu ad, tür ve kalın bilgisiyle verir", async () => {
    const { fonts } = (await (await route.GET()).json()) as { fonts: { id: string; bold: boolean }[] };
    expect(fonts.length).toBeGreaterThan(500);
    expect(fonts.find((f) => f.id === "inter")).toEqual({ id: "inter", family: "Inter", category: "sans-serif", bold: true });
    expect(deps.resolve).not.toHaveBeenCalled();
  });

  it("önizlemeyi role ve görünüme göre ağırlıkla, üretimin indiricisinden verir", async () => {
    expect(await (await post({ id: "inter", role: "heading", look: "plain", lang: "tr" })).json()).toEqual({ weight: 700, files });
    expect(await (await post({ id: "inter", role: "body", look: "plain", lang: "tr" })).json()).toMatchObject({ weight: 600 });
    expect(await (await post({ id: "inter", role: "body", look: "bold", lang: "tr" })).json()).toMatchObject({ weight: 700 });
    expect(deps.resolve.mock.calls[0]!.slice(1, 4)).toEqual([["inter"], 700, "tr"]);
  });

  it("katalog dışı ad, bilinmeyen dil, inmeyen dosya ve bozuk gövde reddedilir", async () => {
    for (const body of [{ id: "https://evil.example/x.woff", lang: "tr" }, { id: "inter", lang: "zz" }, { id: "inter" }]) {
      expect((await post(body)).status).toBe(404);
    }
    expect(deps.resolve).not.toHaveBeenCalled();
    deps.resolve.mockResolvedValueOnce(undefined);
    expect((await post({ id: "inter", lang: "tr" })).status).toBe(404);
    expect((await post("{")).status).toBe(400);
  });
});
