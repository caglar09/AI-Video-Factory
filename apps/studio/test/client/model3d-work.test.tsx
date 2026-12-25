// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkState } from "@ys/pipeline/light";
import { json, renderIn, tr } from "./fixtures.tsx";

const threeMock = vi.hoisted(() => {
  const state = {
    failRenderer: false,
    failParse: false,
    renderCalls: 0,
    disposed: [] as string[],
    observerCb: undefined as (() => void) | undefined,
    rafCb: undefined as (() => void) | undefined,
    loadedScene: undefined as unknown,
    controlsTargetCopy: vi.fn(),
    controlsUpdate: vi.fn(),
    setSize: vi.fn(),
  };

  class FakeVector3 {
    constructor(public x = 0, public y = 0, public z = 0) {}
    set(x: number, y: number, z: number) { this.x = x; this.y = y; this.z = z; return this; }
    copy(other: FakeVector3) { this.x = other.x; this.y = other.y; this.z = other.z; return this; }
    length() { return Math.hypot(this.x, this.y, this.z); }
  }
  class FakeMaterial {
    dispose() { state.disposed.push("material"); }
  }
  class FakeGeometry {
    dispose() { state.disposed.push("geometry"); }
  }
  class FakeObject3D {
    children: FakeObject3D[] = [];
    position = new FakeVector3();
    add(...items: FakeObject3D[]) { this.children.push(...items); }
    traverse(fn: (obj: FakeObject3D) => void) {
      fn(this);
      for (const child of this.children) child.traverse(fn);
    }
  }
  class FakeMesh extends FakeObject3D {
    constructor(public geometry = new FakeGeometry(), public material: FakeMaterial | FakeMaterial[] = new FakeMaterial()) {
      super();
    }
  }
  class FakeScene extends FakeObject3D {}
  class FakePerspectiveCamera extends FakeObject3D {
    aspect = 1;
    constructor(public fov: number, aspect: number) { super(); this.aspect = aspect; }
    updateProjectionMatrix() {}
  }
  class FakeLight extends FakeObject3D {}
  class FakeBox3 {
    setFromObject() { return this; }
    getCenter(v: FakeVector3) { return v.set(0, 0.3, 0); }
    getSize(v: FakeVector3) { return v.set(1, 0.6, 0.8); }
  }
  class FakeWebGLRenderer {
    domElement = document.createElement("canvas");
    constructor() {
      if (state.failRenderer) throw new Error("no webgl");
    }
    setPixelRatio() {}
    setSize(w: number, h: number) { state.setSize(w, h); }
    render() { state.renderCalls++; }
    dispose() { state.disposed.push("renderer"); }
  }
  class FakeOrbitControls {
    enableDamping = false;
    target = { copy: state.controlsTargetCopy };
    update = state.controlsUpdate;
    dispose() { state.disposed.push("controls"); }
  }
  class FakeGLTFLoader {
    async parseAsync() {
      if (state.failParse) throw new Error("bad glb");
      return { scene: state.loadedScene ?? new FakeMesh() };
    }
  }
  class FakeResizeObserver {
    constructor(cb: () => void) { state.observerCb = cb; }
    observe() {}
    disconnect() { state.disposed.push("observer"); }
  }

  return {
    state,
    FakeMesh,
    FakeMaterial,
    FakeGeometry,
    FakeScene,
    FakeVector3,
    FakePerspectiveCamera,
    FakeLight,
    FakeBox3,
    FakeWebGLRenderer,
    FakeOrbitControls,
    FakeGLTFLoader,
    FakeResizeObserver,
  };
});

vi.mock("three", () => ({
  Scene: threeMock.FakeScene,
  PerspectiveCamera: threeMock.FakePerspectiveCamera,
  AmbientLight: threeMock.FakeLight,
  DirectionalLight: threeMock.FakeLight,
  WebGLRenderer: threeMock.FakeWebGLRenderer,
  Box3: threeMock.FakeBox3,
  Vector3: threeMock.FakeVector3,
  Mesh: threeMock.FakeMesh,
}));
vi.mock("three/examples/jsm/controls/OrbitControls.js", () => ({ OrbitControls: threeMock.FakeOrbitControls }));
vi.mock("three/examples/jsm/loaders/GLTFLoader.js", () => ({ GLTFLoader: threeMock.FakeGLTFLoader }));

const dynamicCalls = vi.hoisted(() => [] as { module: Promise<{ default: unknown }>; options: unknown }[]);
vi.mock("next/dynamic", async () => {
  const { default: Viewer } = await import("../../src/app/projects/[id]/works/[workId]/model3d-viewer.tsx");
  return {
    default: (loader: () => Promise<{ default: unknown }>, options: unknown) => {
      dynamicCalls.push({ module: loader(), options });
      return Viewer;
    },
  };
});

const { default: Model3dViewer } = await import("../../src/app/projects/[id]/works/[workId]/model3d-viewer.tsx");
const { Model3dWorkView } = await import("../../src/app/projects/[id]/works/[workId]/model3d-work-view.tsx");

const RECIPE = {
  title: "Oak Chest",
  summary: "Sturdy chest",
  parts: [
    { name: "body", kind: "box" as const, group: "base", position: { x: 0, y: 0.25, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 0.8, y: 0.5, z: 0.6 }, color: "#8b5a2b", roughness: 0.7, metalness: 0.1 },
    { name: "ring", kind: "torus" as const, position: { x: 0, y: 0.25, z: 0.3 }, rotation: { x: 0, y: 0, z: 0 }, scale: { x: 0.1, y: 0.1, z: 0.1 }, color: "#c9a227", roughness: 0.3, metalness: 0.8 },
  ],
};
const OUTPUT = { fileKey: "gallery/blobs/abc.glb", mimeType: "model/gltf-binary" as const, bytes: 2048, partsCount: 2, groups: ["base"], galleryItemId: "g1" };

const makeWork = (over: Partial<WorkState> = {}): WorkState => ({
  id: "w1",
  projectId: "p1",
  kind: "model3d",
  createdAt: "2026-12-03T00:00:00.000Z",
  input: { prompt: "Oak chest", model3dRecipe: RECIPE, model3dOutput: OUTPUT },
  done: { plan: "t", build: "t" },
  approved: {},
  waitingFor: "preview",
  stats: {},
  ...over,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  threeMock.state.failRenderer = false;
  threeMock.state.failParse = false;
  threeMock.state.renderCalls = 0;
  threeMock.state.disposed.length = 0;
  threeMock.state.observerCb = undefined;
  threeMock.state.rafCb = undefined;
  threeMock.state.loadedScene = undefined;
  threeMock.state.controlsTargetCopy.mockClear();
  threeMock.state.controlsUpdate.mockClear();
  threeMock.state.setSize.mockClear();
});

describe("Model3dViewer", () => {
  it("yalnız istemcide next/dynamic ssr:false ile yüklenir, GLB yükler, yeniden boyutlanır, kamerayı sıfırlar ve temizler", async () => {
    expect(dynamicCalls).toHaveLength(1);
    expect(dynamicCalls[0]!.options).toEqual({ ssr: false });
    expect((await dynamicCalls[0]!.module).default).toBe(Model3dViewer);

    vi.stubGlobal("ResizeObserver", threeMock.FakeResizeObserver);
    vi.stubGlobal("requestAnimationFrame", vi.fn((cb: () => void) => { threeMock.state.rafCb = cb; return 42; }));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new ArrayBuffer(16), { status: 200 })));

    const group = new threeMock.FakeScene();
    group.add(new threeMock.FakeMesh(new threeMock.FakeGeometry(), [new threeMock.FakeMaterial(), new threeMock.FakeMaterial()]));
    group.add(new threeMock.FakeMesh(new threeMock.FakeGeometry(), new threeMock.FakeMaterial()));
    threeMock.state.loadedScene = group;

    const view = renderIn(<Model3dViewer url="/api/assets/gallery/blobs/abc.glb" title="Oak Chest" />);
    expect(screen.getByText(tr("model3d.previewLoading"))).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(tr("model3d.previewLoading"))).toBeNull());
    expect(threeMock.state.controlsTargetCopy).toHaveBeenCalledTimes(1);

    threeMock.state.rafCb?.();
    expect(threeMock.state.renderCalls).toBe(1);
    threeMock.state.observerCb?.();
    const boxEl = document.querySelector("[aria-label='Oak Chest']")!;
    Object.defineProperty(boxEl, "clientWidth", { value: 800, configurable: true });
    Object.defineProperty(boxEl, "clientHeight", { value: 500, configurable: true });
    threeMock.state.observerCb?.();
    expect(threeMock.state.setSize).toHaveBeenCalledWith(800, 500);

    fireEvent.click(screen.getByRole("button", { name: tr("model3d.resetCamera") }));
    expect(threeMock.state.controlsTargetCopy).toHaveBeenCalledTimes(2);

    view.unmount();
    expect(threeMock.state.disposed).toEqual(expect.arrayContaining(["observer", "controls", "geometry", "material", "renderer"]));

    // Dolu boyutlarla yeniden açılıp parseAsync sırasında unmount edilince sahneye eklemez.
    let resolveParse!: () => void;
    const parseSpy = vi.spyOn(threeMock.FakeGLTFLoader.prototype, "parseAsync").mockImplementationOnce(() => new Promise((r) => {
      resolveParse = () => r({ scene: new threeMock.FakeMesh() });
    }));
    const vSized = renderIn(<Model3dViewer url="/api/assets/gallery/blobs/abc.glb" title="Sized" />);
    const sizedEl = document.querySelector("[aria-label='Sized']")!;
    Object.defineProperty(sizedEl, "clientWidth", { value: 700, configurable: true });
    Object.defineProperty(sizedEl, "clientHeight", { value: 420, configurable: true });
    await waitFor(() => expect(parseSpy).toHaveBeenCalled());
    vSized.unmount();
    await act(async () => { resolveParse(); });
    parseSpy.mockRestore();
  });

  it("verilen grab'a o anki açıyı yeniden çizip resme çeviren işlevi yazar, kalkınca siler (F11)", async () => {
    vi.stubGlobal("ResizeObserver", threeMock.FakeResizeObserver);
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 7));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new ArrayBuffer(16), { status: 200 })));
    threeMock.state.loadedScene = new threeMock.FakeScene();
    const grab: { current: (() => string) | undefined } = { current: undefined };
    const view = renderIn(<Model3dViewer url="/api/assets/gallery/blobs/abc.glb" title="Angle" grab={grab} />);
    await waitFor(() => expect(grab.current).toBeTypeOf("function"));
    const before = threeMock.state.renderCalls;
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AA==");
    expect(grab.current!()).toBe("data:image/png;base64,AA==");
    expect(threeMock.state.renderCalls).toBe(before + 1);
    view.unmount();
    expect(grab.current).toBeUndefined();
  });

  it("HTTP hatası, bozuk GLB, WebGL hatası ve erken unmount durumlarını yönetir", async () => {
    vi.stubGlobal("ResizeObserver", threeMock.FakeResizeObserver);
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());

    // HTTP 404 hatası.
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    const httpErr = renderIn(<Model3dViewer url="/api/assets/missing.glb" title="Missing" />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(tr("model3d.previewError")));
    httpErr.unmount();

    // Bozuk GLB parseAsync hatası.
    threeMock.state.failParse = true;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new ArrayBuffer(8), { status: 200 })));
    const parseErr = renderIn(<Model3dViewer url="/api/assets/bad.glb" title="Bad" />);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(tr("model3d.previewError")));
    parseErr.unmount();
    threeMock.state.failParse = false;

    // Fetch ve reject sırasında unmount edilince durumu değiştirmez.
    let resolveFetch!: (r: Response) => void;
    let rejectFetch!: (e: Error) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => { resolveFetch = r; })));
    const abortEarly = renderIn(<Model3dViewer url="/api/assets/slow.glb" title="Slow" />);
    abortEarly.unmount();
    await act(async () => { resolveFetch(new Response(new ArrayBuffer(4), { status: 200 })); });

    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((_r, rej) => { rejectFetch = rej; })));
    const abortReject = renderIn(<Model3dViewer url="/api/assets/slow2.glb" title="Slow2" />);
    abortReject.unmount();
    await act(async () => { rejectFetch(new Error("aborted")); });

    // WebGLRenderer kurulumu düşerse hata gösterir ve cleanup güvenlidir.
    threeMock.state.failRenderer = true;
    const glErr = renderIn(<Model3dViewer url="/api/assets/x.glb" title="GL" />);
    expect(screen.getByRole("alert").textContent).toBe(tr("model3d.previewError"));
    glErr.unmount();
  });
});

describe("Model3dWorkView", () => {
  it("keeps a live job visibly stalled and preserves a terminal server status", () => {
    renderIn(<Model3dWorkView initialWork={makeWork({ input: { prompt: "Chair" }, done: {} })} initialJob={{ status: "running" }} initialStatus={{ status: "stalled", stage: "build" }} />);
    expect(screen.getByText(tr("work.status.stalled"))).toBeTruthy();
    cleanup();
    renderIn(<Model3dWorkView initialWork={makeWork({ input: { prompt: "Chair" }, done: { plan: "t", build: "t", review: "t" } })} initialJob={{ status: "done" }} initialStatus={{ status: "done" }} />);
    expect(screen.getAllByText(tr("work.status.done")).length).toBeGreaterThan(0);
  });

  it("shows the shared draft status when a work has no gate or error", () => {
    renderIn(<Model3dWorkView initialWork={makeWork({ input: { prompt: "Chair" }, done: {}, waitingFor: undefined })} initialJob={null} />);
    expect(screen.getByText(tr("work.status.draft"))).toBeTruthy();
  });

  it("GLB önizlemesini, indirme bağlantısını, parça listesini ve onay akışını gösterir", async () => {
    vi.stubGlobal("ResizeObserver", threeMock.FakeResizeObserver);
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/assets/")) return new Response(new ArrayBuffer(8), { status: 200 });
      if (url === "/api/projects/p1/works/w1" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { action: string; fileKey?: string };
        // Onay ekrandaki GLB'yi adıyla söyler.
        if (body.action === "approve") expect(body.fileKey).toBe(OUTPUT.fileKey);
        if (body.action === "approve") return json({ work: makeWork({ done: { plan: "t", build: "t", review: "t" }, waitingFor: undefined }), job: null });
        return json({ work: makeWork({ input: { prompt: "Oak chest" }, done: {}, waitingFor: undefined }), job: { status: "running" } });
      }
      return json({});
    });
    vi.stubGlobal("fetch", api);

    renderIn(<Model3dWorkView initialWork={makeWork()} initialJob={null} />);
    expect(screen.getByText("Oak Chest")).toBeTruthy();
    expect(screen.getByText(tr("model3d.waitingNotice"))).toBeTruthy();
    expect(screen.getByRole("link", { name: tr("model3d.download") }).getAttribute("href")).toBe("/api/assets/gallery/blobs/abc.glb");
    expect(screen.getByRole("link", { name: tr("model3d.download") }).getAttribute("download")).toBe("oak-chest.glb");
    expect(screen.getByText(tr("model3d.groupsLabel", { groups: "base" }))).toBeTruthy();

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("model3d.approve") })); });
    expect(screen.getAllByText(tr("work.status.done")).length).toBeGreaterThan(0);

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("model3d.rebuild") })); });
    expect(screen.getByText(tr("model3d.working"))).toBeTruthy();
  });

  it("model değiştiği için reddedilen onayda güncel modeli gösterir; okunamazsa eldeki kalır", async () => {
    vi.stubGlobal("ResizeObserver", threeMock.FakeResizeObserver);
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const reads: Array<() => Response> = [
      () => { throw new Error("offline"); },
      () => json({ error: "yok" }, 404),
      () => json({ work: makeWork({ input: { prompt: "Oak chest", model3dRecipe: RECIPE, model3dOutput: { ...OUTPUT, fileKey: "gallery/blobs/new.glb" } } }) }),
    ];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/assets/")) return new Response(new ArrayBuffer(8), { status: 200 });
      return init?.method === "POST" ? json({ error: "3B model değişti" }, 409) : reads.shift()!();
    }));
    renderIn(<Model3dWorkView initialWork={makeWork()} initialJob={null} />);
    const href = () => screen.getByRole("link", { name: tr("model3d.download") }).getAttribute("href");
    for (const expected of ["abc", "abc", "new"]) {
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("model3d.approve") })); });
      expect(screen.getByRole("alert").textContent).toBe("3B model değişti");
      expect(href()).toBe(`/api/assets/gallery/blobs/${expected}.glb`);
    }
  });

  it("çalışan işi yoklar, hata/onay hatalarını gösterir ve çıktı yokken yeniden üret düğmesi sunar", async () => {
    vi.useFakeTimers();
    let poll = 0;
    const api = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ error: "Onay başarısız" }, 400);
      poll++;
      if (poll === 1) return json({ work: makeWork({ input: { prompt: "Chair" }, done: { plan: "t" } }), job: { status: "running" } });
      return json({ work: makeWork({ input: { prompt: "Chair" }, done: {}, lastError: { stage: "build", message: "GLB hatası", at: "now" } }), job: { status: "error" } });
    });
    vi.stubGlobal("fetch", api);

    const view = renderIn(<Model3dWorkView initialWork={makeWork({ input: { prompt: "!!!" }, done: {} })} initialJob={{ status: "running" }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByRole("alert").textContent).toBe("GLB hatası");

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("model3d.rebuild") })); });
    expect(screen.getByRole("alert").textContent).toBe("Onay başarısız");
    view.unmount();

    // Yoklama ağ hatası ve non-Error throw.
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw "network";
      throw new Error("offline");
    }));
    const v2 = renderIn(<Model3dWorkView initialWork={makeWork({ input: { prompt: "Chair" }, done: {} })} initialJob={{ status: "running" }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByRole("alert").textContent).toBe(tr("model3d.loadFailed"));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("model3d.rebuild") })); });
    expect(screen.getByRole("alert").textContent).toBe(tr("model3d.jobFailed"));
    v2.unmount();

    // Job hatası lastError olmadan gelirse yedek mesaj kullanılır; unmount yoklamayı iptal eder (hem resolve hem reject).
    let resolvePoll!: (r: Response) => void;
    let rejectPoll!: (e: Error) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => { resolvePoll = r; })));
    const v3 = renderIn(<Model3dWorkView initialWork={makeWork({ input: {}, done: {} })} initialJob={{ status: "running" }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    v3.unmount();
    await act(async () => { resolvePoll(json({ work: makeWork({ input: {}, done: {} }), job: { status: "error" } })); });

    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((_r, rej) => { rejectPoll = rej; })));
    const v3b = renderIn(<Model3dWorkView initialWork={makeWork({ input: {}, done: {} })} initialJob={{ status: "running" }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    v3b.unmount();
    await act(async () => { rejectPoll(new Error("aborted")); });

    vi.stubGlobal("fetch", vi.fn(async () => json({ work: makeWork({ input: {}, done: {} }), job: { status: "error" } })));
    const v4 = renderIn(<Model3dWorkView initialWork={makeWork({ input: {}, done: {} })} initialJob={{ status: "running" }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByRole("alert").textContent).toBe(tr("model3d.jobFailed"));
    v4.unmount();

    // Yoklama 500 ve job alanı eksik yanıt + postAction hatasız 400 ve job'sız 200 yanıtı.
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({}, 400);
      return json({}, 500);
    }));
    const v5 = renderIn(<Model3dWorkView initialWork={makeWork({ input: {}, done: {} })} initialJob={{ status: "running" }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    expect(screen.getByRole("alert").textContent).toBe(tr("model3d.loadFailed"));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("model3d.rebuild") })); });
    expect(screen.getByRole("alert").textContent).toBe(tr("model3d.jobFailed"));
    v5.unmount();

    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return json({ work: makeWork({ done: { plan: "t", build: "t", review: "t" }, waitingFor: undefined }) });
      return json({ work: makeWork({ done: { plan: "t", build: "t", review: "t" }, waitingFor: undefined }) });
    }));
    const v6 = renderIn(<Model3dWorkView initialWork={makeWork({ input: { prompt: "Chair" }, done: {} })} initialJob={{ status: "running" }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: tr("model3d.rebuild") })); });
    expect(screen.getAllByText(tr("work.status.done")).length).toBeGreaterThan(0);
    v6.unmount();
    cleanup();

    // Takılma tespiti (running+bayat heartbeat ve idle+createdAt fallback), 30 sn timeout ve WorkFailureSummary retry tıklaması.
    const staleRunning = makeWork({
      activeStage: "build",
      heartbeatAt: "2020-01-01T00:00:00.000Z",
      waitingFor: undefined,
      done: {},
    });
    vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((resolve) => {
      init?.signal?.addEventListener("abort", () => resolve(json({}, 408)), { once: true });
    })));
    const vStaleRun = renderIn(<Model3dWorkView initialWork={staleRunning} initialJob={{ status: "running" }} />);
    expect(screen.getAllByText(/takılmış olabilir/).length).toBeGreaterThan(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(screen.getByRole("alert").textContent).toBe(tr("model3d.loadFailed"));
    vStaleRun.unmount();
    cleanup();

    const rebuildFetch = vi.fn(async (_url?: string, _init?: RequestInit) => json({ work: makeWork({ done: { plan: "t", build: "t" } }), job: { status: "running" }, status: { status: "running", stage: "build" } }));
    vi.stubGlobal("fetch", rebuildFetch);
    const staleIdle = makeWork({
      createdAt: "2020-01-01T00:00:00.000Z",
      heartbeatAt: undefined,
      activeStage: "build",
      waitingFor: undefined,
      done: {},
    });
    renderIn(<Model3dWorkView initialWork={staleIdle} initialJob={null} />);
    expect(screen.getAllByText(/takılmış olabilir/).length).toBeGreaterThan(0);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: tr("work.fail.retry") }));
    });
    expect(rebuildFetch.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === "POST")).toBe(true);
    vStaleRun.unmount();
    cleanup();

    const freshIdle = makeWork({
      heartbeatAt: new Date().toISOString(),
      activeStage: "build",
      waitingFor: undefined,
      done: {},
    });
    renderIn(<Model3dWorkView initialWork={freshIdle} initialJob={null} />);
    expect(screen.getByText(tr("work.status.draft"))).toBeTruthy();
  });
});
