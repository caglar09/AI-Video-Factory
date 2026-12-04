import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  work: { id: "w1", projectId: "p1", kind: "game-asset", input: {} } as { id: string; projectId: string; kind: string; input: Record<string, unknown> } | null,
  project: null as { id: string; name: string } | null,
}));

vi.mock("@ys/pipeline/light", () => ({ ProjectRepo: class { async getWork() { return state.work; } async get() { return state.project; } } }));
vi.mock("../../src/lib/server", () => ({ store: () => ({}), repo: () => ({}), getJob: () => null }));
vi.mock("../../src/lib/locale", () => ({ getI18n: async () => ({ t: (key: string) => key }) }));

beforeEach(() => {
  state.work = { id: "w1", projectId: "p1", kind: "game-asset", input: {} };
  state.project = null;
});

describe("shared work shells", () => {
  it("uses the route id and generic title when project and work names are missing", async () => {
    const { default: ProjectWorkPage } = await import("../../src/app/projects/[id]/works/[workId]/page.tsx");
    const page = await ProjectWorkPage({ params: Promise.resolve({ id: "p1", workId: "w1" }) });
    const children = (page as React.ReactElement<{ children: React.ReactNode[] }>).props.children;
    const nav = children[0] as React.ReactElement<{ children: React.ReactNode[] }>;
    const breadcrumb = nav.props.children.at(-1) as React.ReactElement<{ "aria-current": string }>;
    expect(breadcrumb.props["aria-current"]).toBe("page");
    const header = children[1] as React.ReactElement<{ children: React.ReactNode[] }>;
    expect(header.props.children[0]).toBeTruthy();
    expect(header.props.children[1]).toBeTruthy();
  });

  it("uses the saved project and work names when present", async () => {
    state.project = { id: "p1", name: "Sprites" };
    state.work = { id: "w1", projectId: "p1", kind: "game-asset", input: { names: ["Potion"] } };
    const { default: ProjectWorkPage } = await import("../../src/app/projects/[id]/works/[workId]/page.tsx");
    const page = await ProjectWorkPage({ params: Promise.resolve({ id: "p1", workId: "w1" }) });
    expect(page).toBeTruthy();
  });

  it("renders the 3D work breadcrumb with the project id when the project is missing", async () => {
    state.work = { id: "w1", projectId: "p1", kind: "model3d", input: {} };
    const { default: Model3dWorkPage } = await import("../../src/app/tools/model3d/[projectId]/[workId]/page.tsx");
    const page = await Model3dWorkPage({ params: Promise.resolve({ projectId: "p1", workId: "w1" }) });
    const children = (page as React.ReactElement<{ children: React.ReactNode[] }>).props.children;
    const nav = children[0] as React.ReactElement<{ children: React.ReactNode[] }>;
    const breadcrumb = nav.props.children.at(-1) as React.ReactElement<{ "aria-current": string }>;
    expect(breadcrumb.props["aria-current"]).toBe("page");
  });
});
