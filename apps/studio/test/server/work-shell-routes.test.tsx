import type React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  work: { id: "w1", projectId: "p1", kind: "game-asset", input: {} } as { id: string; projectId: string; kind: string; input: Record<string, unknown>; lastError?: { message: string; at: string } } | null,
  project: null as { id: string; name: string } | null,
  loadError: false,
  projectReadError: false,
  episodeClips: {} as Record<string, { providerId?: string }>,
  outputs: [] as { id: string; key: string; media: string; mimeType: string; providerId?: string }[],
  lockReject: false,
  job: null as { status: "running" | "done" | "error" } | null,
  episode: {} as { activity?: Array<{ at: string; stage: string; level: "info" | "warn" | "error" | "stage"; msg: string }>; clips?: Record<string, { providerId?: string }> },
}));

vi.mock("@ys/pipeline/light", () => ({
  ACTIVITY_LIMIT: 400,
  ProjectRepo: class { async getWork() { return state.work; } async get() { if (state.projectReadError) throw new Error("project read failed"); return state.project; } async listWorks() { return []; } },
  isShownProject: () => true,
  listGallery: async () => state.outputs,
  workStatus: (work: { lastError?: { stage?: string } }, options?: { jobStatus?: string }) => options?.jobStatus === "running" ? { status: "running" } : work.lastError ? { status: "error", stage: work.lastError.stage } : { status: "draft" },
  liveLock: async () => { if (state.lockReject) throw new Error("ep lock fail"); return false; },
  liveLockForKey: async () => { if (state.lockReject) throw new Error("lock fail"); return false; },
  summarizeEpisode: (ep: { id?: string }) => ep,
}));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); }, useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("../../src/app/locale-provider", () => ({ useI18n: () => ({ t: (key: string) => key, locale: "tr" }) }));
vi.mock("../../src/ui/work-running-summary", () => ({ WorkRunningSummary: () => null }));
vi.mock("../../src/lib/server", () => ({ store: () => ({}), repo: () => ({ load: async () => { if (state.loadError) throw new Error("missing episode"); return { ...state.episode, clips: state.episodeClips }; } }), getJob: () => state.job }));
vi.mock("../../src/lib/locale", () => ({ getI18n: async () => ({ t: (key: string) => key, locale: "tr" }) }));
vi.mock("../../src/lib/api", () => ({ isMissingEpisode: () => true }));
vi.mock("../../src/app/projects/[id]/works/[workId]/model3d-work-view", () => ({ Model3dWorkView: ({ initialWork }: { initialWork: { lastError?: { message: string } } }) => <div data-model3d-work-view="">{initialWork.lastError?.message}</div> }));
vi.mock("../../src/app/projects/[id]/works/[workId]/game-asset-work-view", () => ({ GameAssetWorkView: ({ initialWork }: { initialWork?: { lastError?: { message: string } } }) => <div data-game-asset-form="">{initialWork?.lastError?.message}</div> }));

beforeEach(() => {
  state.work = { id: "w1", projectId: "p1", kind: "game-asset", input: {} };
  state.project = null;
  state.loadError = false;
  state.projectReadError = false;
  state.outputs = [];
  state.episodeClips = {};
  state.lockReject = false;
  state.job = null;
  state.episode = {};
});

describe("shared work shells", () => {
  it("uses the route id and generic title when project and work names are missing", async () => {
    const { default: ProjectWorkPage } = await import("../../src/app/projects/[id]/works/[workId]/page.tsx");
    const page = await ProjectWorkPage({ params: Promise.resolve({ id: "p1", workId: "w1" }) });
    const children = (page as React.ReactElement<{ children: React.ReactNode[] }>).props.children;
    const nav = children[0] as React.ReactElement<{ children: React.ReactNode[] }>;
    const breadcrumb = nav.props.children.at(-1) as React.ReactElement<{ "aria-current": string }>;
    expect(breadcrumb.props["aria-current"]).toBe("page");
    const form = children[3] as React.ReactElement<{ initialWork: { id: string } }>;
    expect(form.props.initialWork.id).toBe("w1");
    // Metin içindeki bağlantılar yalnız renkle ayrılmaz (axe link-in-text-block).
    expect(renderToStaticMarkup(page).match(/class="text-accent underline"/g)).toHaveLength(2);
    expect(renderToStaticMarkup(page)).toContain("/?tool=game-asset&amp;project=p1&amp;fromWork=w1");
  });

  it("keeps a readable work available if the project metadata cannot be read", async () => {
    state.projectReadError = true;
    const { default: ProjectWorkPage } = await import("../../src/app/projects/[id]/works/[workId]/page.tsx");
    const page = await ProjectWorkPage({ params: Promise.resolve({ id: "p1", workId: "w1" }) });
    expect(renderToStaticMarkup(page)).toContain("data-game-asset-form");
  });

  it("uses the saved project and work names when present", async () => {
    state.project = { id: "p1", name: "Sprites" };
    state.work = { id: "w1", projectId: "p1", kind: "game-asset", input: { names: ["Potion"] }, lastError: { message: "Bearer provider-secret", at: "2026-12-01" } };
    const { default: ProjectWorkPage } = await import("../../src/app/projects/[id]/works/[workId]/page.tsx");
    const page = await ProjectWorkPage({ params: Promise.resolve({ id: "p1", workId: "w1" }) });
    const form = (page as React.ReactElement<{ children: React.ReactNode[] }>).props.children[3] as React.ReactElement<{ initialWork: { lastError?: { message: string } } }>;
    expect(form.props.initialWork.lastError?.message).toBe("Bearer provider-secret");
  });

  it("shows error details on the video work page whether its episode is invalid, missing or present", async () => {
    const { default: ProjectWorkPage } = await import("../../src/app/projects/[id]/works/[workId]/page.tsx");
    state.work = { id: "w1", projectId: "p1", kind: "video", input: {}, lastError: { message: "invalid input failure", at: "2026-12-01" } };
    expect(renderToStaticMarkup(await ProjectWorkPage({ params: Promise.resolve({ id: "p1", workId: "w1" }) }))).toContain("invalid input failure");
    state.work.input = { episodeId: "ep-1" };
    state.loadError = true;
    expect(renderToStaticMarkup(await ProjectWorkPage({ params: Promise.resolve({ id: "p1", workId: "w1" }) }))).toContain("projects.work.details");
    state.loadError = false;
    state.lockReject = true;
    state.job = { status: "running" };
    state.episode = { activity: [{ at: "2026-12-01T10:00:00.000Z", stage: "brief", level: "info", msg: "Episode activity line" }] };
    const videoHtml = renderToStaticMarkup(await ProjectWorkPage({ params: Promise.resolve({ id: "p1", workId: "w1" }) }));
    expect(videoHtml).not.toContain("projects.work.details");
    expect(videoHtml).toContain("Episode activity line");
    expect(videoHtml).toContain("act.title");
    state.job = null;
    expect(renderToStaticMarkup(await ProjectWorkPage({ params: Promise.resolve({ id: "p1", workId: "w1" }) }))).toContain("projects.work.details");
  });

  it("shows the actual provider on a video work page after clips have run", async () => {
    state.work = { id: "w1", projectId: "p1", kind: "video", input: { episodeId: "ep-1" } };
    state.episodeClips = { shot: { providerId: "fal:kling-v3-pro" } };
    const { default: ProjectWorkPage } = await import("../../src/app/projects/[id]/works/[workId]/page.tsx");
    const html = renderToStaticMarkup(await ProjectWorkPage({ params: Promise.resolve({ id: "p1", workId: "w1" }) }));
    expect(html).toContain("modelPicker.used");
    expect(html).toContain("/?tool=video&amp;project=p1&amp;fromWork=w1");
  });

  it("shows error details on a 3D model work page", async () => {
    state.lockReject = true;
    state.work = { id: "w1", projectId: "p1", kind: "model3d", input: {}, lastError: { message: "model failure", at: "2026-12-01" } };
    const { default: ProjectWorkPage } = await import("../../src/app/projects/[id]/works/[workId]/page.tsx");
    const html = renderToStaticMarkup(await ProjectWorkPage({ params: Promise.resolve({ id: "p1", workId: "w1" }) }));
    expect(html).toContain("model failure");
    expect(html).toContain("/?tool=model3d&amp;project=p1&amp;fromWork=w1");
  });

  it("labels saved output cards with the provider that actually ran", async () => {
    state.work = { id: "w1", projectId: "p1", kind: "photo", input: { prompt: "A bicycle", budgetUsd: 1 } };
    state.outputs = [{ id: "o1", key: "assets/bike.png", media: "image", mimeType: "image/png", providerId: "fal:flux-dev", source: { kind: "photo", projectId: "p1", workId: "w1", stage: "generate" } } as never];
    const { default: ProjectWorkPage } = await import("../../src/app/projects/[id]/works/[workId]/page.tsx");
    const html = renderToStaticMarkup(await ProjectWorkPage({ params: Promise.resolve({ id: "p1", workId: "w1" }) }));
    expect(html).toContain("modelPicker.used");
    expect(html).toContain("/?tool=photo&amp;project=p1&amp;fromWork=w1");
  });
});
