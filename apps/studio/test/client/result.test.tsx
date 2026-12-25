// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResultData } from "../../src/app/library/[itemId]/result-types.ts";
import { en, renderIn, tr } from "./fixtures.tsx";

/** Sonuç ekranı (03, F11): dört tür, soru, tarif, benzer üret ve her düğmenin bir işi olması. */
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const viewer = vi.hoisted(() => ({ shot: undefined as string | undefined }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../../src/app/library/[itemId]/model3d-preview", () => ({
  LibraryModel3dPreview: ({ title, grab }: { title: string; grab?: { current: (() => string) | undefined } }) => {
    if (grab) grab.current = viewer.shot === undefined ? undefined : () => viewer.shot!;
    return <div data-testid="viewer">{title}</div>;
  },
}));
vi.mock("../../src/app/library/[itemId]/usage-panel", () => ({ UsagePanel: ({ itemId }: { itemId: string }) => <div data-testid="usage">{itemId}</div> }));

const { ResultView, fileName, fileType } = await import("../../src/app/library/[itemId]/result-view.tsx");

const KEY = `gallery/blobs/${"a".repeat(64)}.png`;
const NOW = Date.parse("2026-12-23T12:00:00.000Z");
const base = (over: Partial<ResultData> = {}): ResultData => ({
  id: "item-1", kind: "photo", media: "image", key: KEY, mimeType: "image/png", width: 1024, height: 1536, title: "Avluda Evliya", createdAt: "2026-12-23T09:01:00.000Z",
  sourceKind: "photo", upload: false, home: "evliya", projects: [{ id: "evliya", name: "Evliya Çelebi" }, { id: "genel", name: "Genel" }],
  style: "ottoman-miniature", styleName: { tr: "Osmanlı minyatürü", en: "Ottoman miniature" }, model: { label: "seedream-5.5", id: "omniroute:seedream-5.5" },
  cost: { kind: "unknown", service: "OmniRoute" }, characters: [{ id: "evliya-c", name: "Evliya Çelebi" }],
  thumbs: [{ id: "item-1", key: KEY, title: "Avluda Evliya", media: "image" }, { id: "item-2", key: KEY, title: "Portre", media: "image" }],
  recent: false, position: { n: 1, total: 2 }, work: { projectId: "evliya", id: "work-1" }, prompt: { text: "Avluda Evliya", improved: "Avluda Evliya, akşam ışığı" },
  ...over,
});
const show = (over: Partial<ResultData> = {}, locale: "tr" | "en" = "tr", ask = false) => renderIn(<ResultView data={base(over)} now={NOW} ask={ask} />, locale);
const link = (name: string | RegExp) => screen.getByRole("link", { name }).getAttribute("href");

beforeEach(() => { router.push.mockReset(); router.refresh.mockReset(); viewer.shot = undefined; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("dosya adı ve türü", () => {
  it("names the file type and a download name", () => {
    expect([fileType("image/png"), fileType("image/jpeg"), fileType("image/svg+xml"), fileType("model/gltf-binary"), fileType("audio/x-wav"), fileType("odd")]).toEqual(["PNG", "JPG", "SVG", "GLB", "WAV", "ODD"]);
    expect(fileName("Avluda Evliya Çelebi", KEY)).toBe("avluda-evliya-celebi.png");
    expect(fileName(undefined, "x.glb")).toBe("cikti.glb");
  });
});

describe("fotoğraf hâli", () => {
  it("shows the image, the same job's results and the info rows", () => {
    show();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Avluda Evliya");
    expect(screen.getByText(tr("studio.card.doneToday", { kind: tr("work.kind.photo.title"), time: new Date("2026-12-23T09:01:00.000Z").toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) }))).toBeTruthy();
    expect(screen.getByText("1 / 2")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Avluda Evliya" }).getAttribute("src")).toBe(`/api/assets/${KEY}`);
    const thumbs = within(screen.getByRole("navigation", { name: tr("result.thumbs") }));
    expect(thumbs.getByRole("link", { name: "Avluda Evliya" }).getAttribute("aria-current")).toBe("page");
    expect(thumbs.getByRole("link", { name: "Portre" }).getAttribute("href")).toBe("/library/item-2");
    expect(link(tr("result.back"))).toBe("/");
    expect(link("Evliya Çelebi")).toBe("/projects/evliya");
    expect(link("Genel")).toBe("/projects/genel");
    expect(screen.getByText("Osmanlı minyatürü")).toBeTruthy();
    expect(screen.getByText("seedream-5.5").getAttribute("title")).toBe("omniroute:seedream-5.5");
    expect(screen.getByText(tr("result.info.costUnknown", { service: "OmniRoute" }))).toBeTruthy();
    expect(screen.getByTestId("usage").textContent).toBe("item-1");
  });

  it("asks what the video should use: the person or the picture", () => {
    show();
    expect(screen.getByRole("heading", { name: tr("result.ask.video") })).toBeTruthy();
    expect(link(new RegExp(tr("result.ask.person")))).toBe("/?tool=video&project=evliya&characterId=evliya-c");
    expect(link(new RegExp(tr("result.ask.image")))).toBe("/?tool=video&project=evliya&ref=item-1");
    expect(link(new RegExp(tr("result.action.again")))).toBe("/?tool=photo&project=evliya&again=work-1");
    expect(link(new RegExp(tr("result.action.character")))).toBe("/?tool=character&photo=item-1");
    const download = screen.getByRole("link", { name: new RegExp(tr("result.action.download")) });
    expect(download.getAttribute("download")).toBe("avluda-evliya.png");
    expect(download.textContent).toContain("PNG, 1024 × 1536");
    expect(link(tr("result.log"))).toBe("/jobs?job=work-1");
  });

  it("sends a photo without a character to the character flow first, then back to video", () => {
    show({ characters: [], thumbs: [], position: undefined, width: undefined, height: undefined });
    expect(link(new RegExp(tr("result.ask.personFirst")))).toBe("/?tool=character&photo=item-1&return=video&project=evliya");
    expect(screen.queryByRole("navigation", { name: tr("result.thumbs") })).toBeNull();
    expect(screen.queryByText("1 / 2")).toBeNull();
    expect(screen.getByRole("link", { name: new RegExp(tr("result.action.download")) }).textContent).toContain(tr("result.action.downloadSub", { type: "PNG" }));
  });

  it("opens the description, copies it and closes it", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"));
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    show();
    const toggle = screen.getByRole("button", { name: tr("result.prompt.show") });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(screen.getByText("Avluda Evliya, akşam ışığı")).toBeTruthy();
    expect(screen.getByRole("heading", { name: tr("result.prompt.improved") })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("result.prompt.copy") }));
    expect(await screen.findByText(tr("result.prompt.copied"))).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith("Avluda Evliya\n\nAvluda Evliya, akşam ışığı");
    fireEvent.click(screen.getByRole("button", { name: tr("result.prompt.copy") }));
    expect(await screen.findByText(tr("result.prompt.copyFailed"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: tr("result.prompt.hide") }));
    expect(screen.queryByRole("heading", { name: tr("result.prompt.title") })).toBeNull();
  });

  it("offers the picture to other tools", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: tr("result.reuse") }));
    const menu = within(screen.getByRole("menu"));
    expect(menu.getByRole("menuitem", { name: tr("result.reuse.photo") }).getAttribute("href")).toBe("/?tool=photo&project=evliya&ref=item-1");
    expect(menu.getByRole("menuitem", { name: tr("result.reuse.model3d") }).getAttribute("href")).toBe("/?tool=model3d&project=evliya&ref=item-1");
    expect(menu.queryByRole("menuitem", { name: tr("result.reuse.game") })).toBeNull();
  });

  it("focuses the question when opened from Use in video", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    show({}, "tr", true);
    expect(document.activeElement?.getAttribute("data-part")).toBe("videoda-kullan");
    expect(scroll).toHaveBeenCalled();
  });

  it("writes known, local, subscription and zero costs, the source output and other days in English", () => {
    show({ cost: { kind: "known", micros: 40_000 }, createdAt: "2026-12-20T09:01:00.000Z", style: "kendi", styleName: undefined, parentId: "parent-1", recent: true, projects: [] }, "en");
    expect(screen.getByText("$0.04")).toBeTruthy();
    expect(screen.getByText("kendi")).toBeTruthy();
    expect(screen.getByText(en("result.info.projectless"))).toBeTruthy();
    expect(link(en("result.info.parentLink"))).toBe("/library/parent-1");
    expect(screen.getByRole("navigation", { name: en("result.recent") })).toBeTruthy();
    expect(screen.getByText(en("studio.card.doneOn", { kind: en("work.kind.photo.title"), date: new Date("2026-12-20T09:01:00.000Z").toLocaleDateString("en-US", { day: "numeric", month: "long" }) }))).toBeTruthy();
    cleanup();
    show({ cost: { kind: "known", micros: 0, paidBy: "local" }, style: undefined, model: undefined });
    expect(screen.getByText(tr("common.cost.local"))).toBeTruthy();
    expect(screen.queryByText(tr("result.info.style"))).toBeNull();
    cleanup();
    show({ cost: { kind: "known", micros: 0, paidBy: "subscription" } });
    expect(screen.getByText(tr("common.cost.subscription"))).toBeTruthy();
    cleanup();
    show({ cost: { kind: "known", micros: 0 } });
    expect(screen.getByText(tr("common.cost.none"))).toBeTruthy();
    cleanup();
    show({ cost: undefined, prompt: undefined });
    expect(screen.queryByText(tr("result.info.cost"))).toBeNull();
    expect(screen.queryByRole("button", { name: tr("result.prompt.show") })).toBeNull();
  });

  it("hides the log and Make one like this for uploads and outputs whose job is gone, and says why", () => {
    show({ upload: true, work: undefined, prompt: undefined, title: undefined });
    expect(screen.getByText(tr("result.noWork.upload"))).toBeTruthy();
    expect(screen.queryByRole("link", { name: tr("result.log") })).toBeNull();
    expect(screen.queryByRole("link", { name: new RegExp(tr("result.action.again")) })).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(tr("result.untitled"));
    expect(screen.getByRole("img", { name: tr("result.imageAlt") })).toBeTruthy();
    cleanup();
    show({ work: undefined });
    expect(screen.getByText(tr("result.noWork.gone"))).toBeTruthy();
  });

  it("links a frame grabbed from a video to it and drops the upload sentence", () => {
    show({ upload: true, work: undefined, prompt: undefined, video: { episodeId: "v1", atSec: 72.4 } });
    expect(screen.getByRole("link", { name: tr("done.source.at", { time: "1:12" }) }).getAttribute("href")).toBe("/videos/v1/done?at=72.4");
    expect(screen.queryByText(tr("result.noWork.upload"))).toBeNull();
  });

  it("Short karesini Short çıktısına ve saniyesine bağlar", () => {
    show({ upload: true, work: undefined, prompt: undefined, video: { episodeId: "v1", atSec: 12.5, output: "short" } });
    expect(screen.getByRole("link", { name: `${tr("done.short")} · ${tr("done.source.at", { time: "0:12" })}` }).getAttribute("href")).toBe("/videos/v1/done?at=12.5&output=short");
  });
});

describe("karakter resmi hâli", () => {
  it("asks to make a video with the character and opens the character", () => {
    show({ kind: "character", sourceKind: "character", characters: [{ id: "mira", name: "Mira" }, { id: "evliya-c", name: "Evliya" }] });
    expect(link(new RegExp(tr("result.ask.character")))).toBe("/?tool=video&project=evliya&characterId=mira");
    expect(screen.getByText(tr("result.ask.characterSub", { name: "Mira ve Evliya" }))).toBeTruthy();
    expect(link(new RegExp(tr("result.action.openCharacter")))).toBe("/characters/mira");
    expect(screen.queryByRole("link", { name: new RegExp(tr("result.action.again")) })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tr("result.reuse") }));
    expect(screen.getByRole("menuitem", { name: tr("result.reuse.game") }).getAttribute("href")).toBe("/?tool=game-asset&project=evliya&characterId=mira&characterId=evliya-c");
    cleanup();
    show({ kind: "character", sourceKind: "character", characters: [] });
    expect(screen.queryByRole("heading", { name: tr("result.ask.video") })).toBeNull();
    expect(screen.queryByRole("link", { name: new RegExp(tr("result.action.openCharacter")) })).toBeNull();
  });
});

describe("3D model hâli", () => {
  const model = (over: Partial<ResultData> = {}) => base({ kind: "model3d", sourceKind: "model3d", media: "model3d", mimeType: "model/gltf-binary", key: `gallery/blobs/${"b".repeat(64)}.glb`, title: "Tabure", thumbs: [], position: undefined, width: undefined, height: undefined, characters: [], model3d: { waiting: true, running: false }, ...over });

  it("asks for approval on the page and approves", async () => {
    const fetchMock = vi.fn(async () => Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    renderIn(<ResultView data={model()} now={NOW} ask={false} />);
    expect(screen.getByText(tr("result.model.ready"))).toBeTruthy();
    expect(screen.getByTestId("viewer").textContent).toBe("Tabure");
    const download = screen.getByRole("link", { name: new RegExp(tr("result.action.glb")) });
    expect(download.getAttribute("download")).toBe("tabure.glb");
    fireEvent.click(screen.getByRole("button", { name: tr("result.model.approve") }));
    expect(await screen.findByText(tr("result.model.approved"))).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/projects/evliya/works/work-1", expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "approve", fileKey: model().key }) }));
    expect(router.refresh).toHaveBeenCalled();
  });

  it("rebuilds, and says when an action fails", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json({}, { status: 409 })).mockRejectedValueOnce(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);
    renderIn(<ResultView data={model({ model3d: { waiting: false, running: false } })} now={NOW} ask={false} />);
    expect(screen.queryByText(tr("result.model.ready"))).toBeNull();
    const rebuild = screen.getByRole("button", { name: new RegExp(tr("result.action.rebuild")) });
    fireEvent.click(rebuild);
    expect(await screen.findByText(tr("result.action.rebuilding"))).toBeTruthy();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/projects/evliya/works/work-1", expect.objectContaining({ body: JSON.stringify({ action: "rebuild" }) }));
    fireEvent.click(rebuild);
    expect(await screen.findByText(tr("result.action.failed"))).toBeTruthy();
    await act(async () => { fireEvent.click(rebuild); });
    expect(screen.getByText(tr("result.action.failed"))).toBeTruthy();
  });

  it("says the action failed when the refusal has no readable body", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 502 })));
    renderIn(<ResultView data={model()} now={NOW} ask={false} />);
    fireEvent.click(screen.getByRole("button", { name: tr("result.model.approve") }));
    expect(await screen.findByText(tr("result.action.failed"))).toBeTruthy();
  });

  it("shows the server's sentence and refreshes when the model changed under the approval", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "3B model değişti" }, { status: 409 })));
    router.refresh.mockClear();
    renderIn(<ResultView data={model()} now={NOW} ask={false} />);
    fireEvent.click(screen.getByRole("button", { name: tr("result.model.approve") }));
    expect(await screen.findByText("3B model değişti")).toBeTruthy();
    expect(router.refresh).toHaveBeenCalled();
  });

  it("keeps the approve and rebuild buttons off while the model is still building", () => {
    renderIn(<ResultView data={model({ model3d: { waiting: true, running: true } })} now={NOW} ask={false} />);
    expect((screen.getByRole("button", { name: tr("result.model.approve") }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: new RegExp(tr("result.action.rebuild")) }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("turns the view into a picture and opens it as a video scene", async () => {
    viewer.shot = "data:image/png;base64,iVBORw0KGgo=";
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("data:")) return new Response(new Blob([new Uint8Array([137, 80])], { type: "image/png" }));
      expect(url).toBe("/api/gallery/upload?project=evliya&from=item-1");
      expect((init!.headers as Record<string, string>)["x-file-name"]).toBe(encodeURIComponent("tabure-aci.png"));
      return Response.json({ item: { id: "angle-1" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    renderIn(<ResultView data={model()} now={NOW} ask={false} />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("result.ask.angle")) }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/?tool=video&project=evliya&ref=angle-1"));
  });

  it("says when the angle cannot be taken or saved", async () => {
    renderIn(<ResultView data={model({ work: undefined, model3d: undefined })} now={NOW} ask={false} />);
    expect(screen.queryByRole("button", { name: new RegExp(tr("result.action.rebuild")) })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("result.ask.angle")) }));
    expect(await screen.findByText(tr("result.ask.angleFailed"))).toBeTruthy();
    cleanup();
    viewer.shot = "data:image/png;base64,iVBORw0KGgo=";
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.startsWith("data:") ? new Response(new Blob([new Uint8Array([1])])) : Response.json({}, { status: 500 }))));
    renderIn(<ResultView data={model()} now={NOW} ask={false} />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(tr("result.ask.angle")) }));
    expect(await screen.findByText(tr("result.ask.angleFailed"))).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("oyun varlığı hâli", () => {
  const game = (over: Partial<ResultData> = {}) => base({
    kind: "game-asset", sourceKind: "game-asset", thumbs: [], position: undefined, characters: [], title: "Altın",
    game: { sheet: true, preview: true, running: false, zip: ["item-1"], tiles: [{ id: "item-1", key: KEY, title: "Altın", media: "image", review: false }, { id: "t2", key: KEY, title: "İksir", media: "image", review: true }] }, ...over,
  });

  it("shows the item grid, a flag on items to check and the download menu", () => {
    renderIn(<ResultView data={game()} now={NOW} ask={false} />);
    expect(screen.getByRole("heading", { name: tr("result.game.items") })).toBeTruthy();
    expect(screen.getAllByText(tr("result.game.review"))).toHaveLength(1);
    expect(screen.getByRole("link", { name: tr("result.game.tile", { name: "İksir" }) }).getAttribute("download")).toBe("iksir.png");
    expect(screen.queryByRole("heading", { name: tr("result.ask.video") })).toBeNull();
    expect(link(new RegExp(tr("result.action.again")))).toBe("/?tool=game-asset&project=evliya&fromWork=work-1");
    fireEvent.click(screen.getByRole("button", { name: tr("result.game.download") }));
    const menu = within(screen.getByRole("menu"));
    expect(menu.getByRole("menuitem", { name: tr("result.game.sheet") }).getAttribute("href")).toBe("/api/projects/evliya/works/work-1/atlas/sheet");
    expect(menu.getByRole("menuitem", { name: tr("result.game.engine") }).getAttribute("download")).toBe("manifest.json");
    expect(menu.getByRole("menuitem", { name: tr("gameAsset.downloadPreview") }).getAttribute("href")).toBe("/api/projects/evliya/works/work-1/atlas/preview");
    expect(menu.getByRole("menuitem", { name: tr("result.game.zip") }).getAttribute("href")).toBe("/api/gallery/zip?ids=item-1");
    expect(menu.getByRole("menuitem", { name: tr("result.game.this") }).getAttribute("href")).toBe(`/api/assets/${KEY}`);
  });

  it("offers only this picture without a sheet or a job", () => {
    renderIn(<ResultView data={game({ work: undefined, game: { sheet: false, preview: true, zip: [], running: false, tiles: [{ id: "item-1", key: KEY, title: "Altın", media: "image", review: false }, { id: "t2", key: KEY, title: "İksir", media: "image", review: true }] } })} now={NOW} ask={false} />);
    fireEvent.click(screen.getByRole("button", { name: tr("result.game.download") }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([tr("result.game.this")]);
    expect(screen.queryByRole("link", { name: new RegExp(tr("result.action.again")) })).toBeNull();
  });

  it("shows the saved game asset failure on the result page", () => {
    renderIn(<ResultView data={game({ game: { sheet: false, running: false, failure: "Atlas kaydı bulunamadı", tiles: [] } })} now={NOW} ask={false} />);
    expect(screen.getByRole("alert").textContent).toBe("Olmadı: Atlas kaydı bulunamadı");
  });
});

describe("öteki çıktılar", () => {
  it("plays a video or audio output with no question", () => {
    const { container } = show({ kind: "other", media: "video", mimeType: "video/mp4", sourceKind: "video", title: undefined, thumbs: [], position: undefined });
    expect(container.querySelector("video")?.getAttribute("aria-label")).toBe(tr("result.videoAlt"));
    expect(screen.queryByRole("heading", { name: tr("result.ask.video") })).toBeNull();
    expect(screen.queryByRole("button", { name: tr("result.reuse") })).toBeNull();
    cleanup();
    const audio = show({ kind: "other", media: "audio", mimeType: "audio/wav", sourceKind: "video", title: "Ses", thumbs: [], position: undefined });
    expect(audio.container.querySelector("audio")?.getAttribute("aria-label")).toBe("Ses");
    cleanup();
    const titled = show({ kind: "other", media: "video", mimeType: "video/mp4", sourceKind: "video", title: "Film", thumbs: [], position: undefined });
    expect(titled.container.querySelector("video")?.getAttribute("aria-label")).toBe("Film");
    cleanup();
    const untitled = show({ kind: "other", media: "audio", mimeType: "audio/wav", sourceKind: "video", title: undefined, thumbs: [], position: undefined });
    expect(untitled.container.querySelector("audio")?.getAttribute("aria-label")).toBe(tr("result.audioAlt"));
  });
});
