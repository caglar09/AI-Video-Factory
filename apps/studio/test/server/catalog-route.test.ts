import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FsAssetStore } from "@ys/storage";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ store: undefined as FsAssetStore | undefined, fail: false }));
vi.mock("../../src/lib/server", () => ({
  catalog: () => {
    if (state.fail) throw new Error("catalog failed");
    return {
      providers: [
        { id: "fal:img", local: false, capabilities: ["t2i"], price: { unit: "free" } },
        { id: "comfy:local", local: true, capabilities: ["t2i"], price: { unit: "free" } },
        { id: "local:say", local: true, billing: "free", capabilities: ["tts"], price: { unit: "free" } },
      ],
      skipped: [],
    };
  },
  store: () => state.store!,
}));

import { GET } from "../../src/app/api/settings/catalog/route";

const dirs: string[] = [];
afterEach(() => {
  state.store = undefined;
  state.fail = false;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("GET /api/settings/catalog", () => {
  it("groups media providers and Claude models into one catalog", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ys-catalog-"));
    dirs.push(dir);
    state.store = new FsAssetStore(dir);
    const body = await (await GET(new Request("http://localhost/api/settings/catalog"))).json();
    expect(body.providers.map((p: { id: string }) => p.id)).toEqual(expect.arrayContaining(["claude", "fal", "local"]));
    expect(body.providers.find((p: { id: string }) => p.id === "fal").billing).toBe("paid");
    // Ücretlendirmesini bildirmeyen yerel sağlayıcı ücretsiz sayılır.
    expect(body.models.find((m: { id: string }) => m.id === "comfy:local")).toMatchObject({ billing: "free" });
    expect(body.models.find((m: { id: string }) => m.id === "local:say")).toMatchObject({ providerLabel: "Yerel (macOS say)", billing: "free" });
  });

  it("reports failures as an error response", async () => {
    state.fail = true;
    state.store = new FsAssetStore(mkdtempSync(join(tmpdir(), "ys-catalog-")));
    dirs.push((state.store as unknown as { root: string }).root ?? "");
    const res = await GET(new Request("http://localhost/api/settings/catalog"));
    expect(res.ok).toBe(false);
  });
});
