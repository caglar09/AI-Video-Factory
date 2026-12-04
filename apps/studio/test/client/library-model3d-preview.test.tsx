// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const loaded = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock("next/dynamic", () => ({
  default: (loader: () => Promise<unknown>) => {
    loaded.push(loader());
    return ({ url, title }: { url: string; title: string }) => <div data-testid="glb-viewer">{title} {url}</div>;
  },
}));

import { LibraryModel3dPreview } from "../../src/app/library/[itemId]/model3d-preview.tsx";

afterEach(() => { cleanup(); loaded.length = 0; vi.unstubAllGlobals(); });

describe("library 3D preview", () => {
  it("loads the shared GLB viewer client-side", async () => {
    render(<LibraryModel3dPreview url="/api/assets/model.glb" title="Oak chest" />);
    expect(screen.getByTestId("glb-viewer").textContent).toBe("Oak chest /api/assets/model.glb");
    expect(await Promise.all(loaded)).toHaveLength(1);
  });
});
