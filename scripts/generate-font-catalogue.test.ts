import { describe, expect, it, vi } from "vitest";
import { generateCatalogue } from "./generate-font-catalogue.ts";

const face = { id: "test-font", family: "Test Font", category: "serif", license: "OFL-1.1", type: "google", subsets: ["latin", "latin-ext"], styles: ["normal"], weights: [700, 400] };

describe("font catalogue generation", () => {
  it("filters licences and coverage, retries, and pins available weights", async () => {
    let attempts = 0;
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("/fonts")) return Response.json([face, { ...face, id: "no-license", license: "MIT" }, { ...face, id: "no-ext", subsets: ["latin"] }]);
      if (++attempts === 1) return new Response(null, { status: 503 });
      return Response.json({ ...face, npmVersion: "5.3.1", variants: { 400: { normal: { latin: {}, "latin-ext": {} } }, 700: { normal: { latin: {} } } } });
    });
    const delay = vi.fn(async () => {});
    expect(await generateCatalogue(fetcher as typeof fetch, delay)).toEqual([{ id: "test-font", family: "Test Font", category: "serif", license: "OFL-1.1", version: "5.3.1", weights: [400], subsets: ["latin", "latin-ext"] }]);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(delay).toHaveBeenCalledTimes(4);
  });

  it("fails instead of saving a partial catalogue when requests fail", async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 503 }));
    await expect(generateCatalogue(fetcher as typeof fetch, async () => {})).rejects.toThrow("HTTP 503");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
