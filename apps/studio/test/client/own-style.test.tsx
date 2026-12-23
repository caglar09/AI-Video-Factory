// @vitest-environment happy-dom
// "Kendi stilin" görünümü (§6.10) ve kaydedilen stilin araç panellerine dönüşü.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CharacterPanel } from "../../src/app/studio/character-panel.tsx";
import { GameAssetPanel } from "../../src/app/studio/game-asset-panel.tsx";
import { PhotoPanel } from "../../src/app/studio/photo-panel.tsx";
import { OwnStyle } from "../../src/ui/kit/own-style.tsx";
import { json, renderIn, tr } from "./fixtures.tsx";
import { panel as videoPanel, videoApi } from "./video-fixtures.tsx";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); router.refresh.mockReset(); localStorage.clear(); });

const key = `library/style-references/${"a".repeat(64)}.jpg`;
const profile = (colors: string[]) => ({ version: 1, sha256: "a".repeat(64), width: 3, height: 1, sampledPixels: 3, palette: colors.map((color) => ({ color, share: 1 / colors.length })), tone: { p10: .2, median: .5, p90: .9, darkShare: .3, lightShare: .4 }, contrastSpan: .7, edgeDensity: .1 });
const colors = ["#ffffff", "#111111", "#ff0000"];
const image = (name = "a.png", type = "image/png", size = 3) => new File([new Uint8Array(size)], name, { type });
const input = () => document.querySelector<HTMLInputElement>("[data-part=kendi-stilin] input[type=file]")!;
const drop = () => input().closest("label")!;
const upload = (file: File) => fireEvent.change(input(), { target: { files: [file] } });
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const alert = async (text: string) => waitFor(() => expect(screen.getByRole("alert").textContent).toBe(text));

async function recipeOf() {
  const { paperPosterRecipe } = await import("@ys/core");
  return { ...paperPosterRecipe(), name: "Model stili" };
}

describe("OwnStyle", () => {
  it("rejects unusable images and reports measuring failures", async () => {
    const api = vi.fn<() => Promise<Response>>(async () => json({ error: "bozuk" }, 500));
    vi.stubGlobal("fetch", api);
    const back = vi.fn();
    renderIn(<OwnStyle onSaved={vi.fn()} onBack={back} />);
    for (const file of [image("a.gif", "image/gif"), image("a.png", "image/png", 0), image("a.png", "image/png", 5 * 1024 * 1024)]) {
      upload(file);
      expect(screen.getByRole("alert")).toBeTruthy();
    }
    fireEvent.change(input(), { target: { files: [] } });
    fireEvent.dragOver(drop());
    expect(api).not.toHaveBeenCalled();
    fireEvent.drop(drop(), { dataTransfer: { files: [image()] } });
    await alert("bozuk");
    api.mockImplementation(async () => json({}, 500));
    upload(image());
    await alert(tr("custom.failed"));
    api.mockImplementation(async () => { throw "x"; });
    upload(image());
    await alert(tr("custom.failed"));
    vi.stubGlobal("FileReader", class { onerror?: () => void; readAsDataURL() { this.onerror!(); } });
    upload(image());
    await alert(tr("custom.failed"));
    fireEvent.click(button(/←/));
    expect(back).toHaveBeenCalled();
  });

  it("describes the look, lets every field be edited and saves", async () => {
    const recipe = await recipeOf();
    let analysis: () => Response = () => json({ recipe, referenceKey: key, costUsd: 0.02 });
    let save: () => Response = () => json({ error: "disk" }, 500);
    const posted: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (url === "/api/styles/measure") return json({ referenceKey: key, profile: profile(["#000000", "#ffffff"]) });
      if (url === "/api/styles/analyze") return analysis();
      posted.push(JSON.parse(String(init.body)));
      return save();
    }));
    const saved = vi.fn();
    renderIn(<OwnStyle onSaved={saved} onBack={vi.fn()} />);
    upload(image());
    await waitFor(() => expect(button("Tarzını yaz").disabled).toBe(false));
    fireEvent.click(button("Tarzını yaz"));
    await waitFor(() => expect(screen.getAllByRole("status").some((node) => /0[.,]02/.test(node.textContent!))).toBe(true));
    expect((screen.getByLabelText("Stil adı") as HTMLInputElement).value).toBe("Model stili");
    analysis = () => json({ recipe: { ...recipe, name: "Başka" }, referenceKey: key, cached: true });
    fireEvent.click(button("Tarzını yaz"));
    await waitFor(() => expect(screen.getAllByRole("status").some((node) => /(?<![.,\d])\$?0([.,]00)?(?![.,\d])/.test(node.textContent!))).toBe(true));

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "ink" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Elle düzelt"));
    const areas = document.querySelectorAll("textarea");
    fireEvent.change(areas[0]!, { target: { value: "Elle yazılan sanat tarifi" } });
    const palette = document.querySelector("details input")!;
    fireEvent.change(palette, { target: { value: "yok" } });
    fireEvent.click(button("Kaydet ve kullan"));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(posted).toHaveLength(0);
    fireEvent.change(palette, { target: { value: "#000000, #ffffff, #ff0000" } });
    fireEvent.click(button("Kaydet ve kullan"));
    await alert("disk");
    save = () => json({}, 500);
    fireEvent.click(button("Kaydet ve kullan"));
    await alert(tr("custom.failed"));
    save = () => { throw "x"; };
    fireEvent.click(button("Kaydet ve kullan"));
    await alert(tr("custom.failed"));
    save = () => json({ id: "b".repeat(32), createdAt: "2026-12-23", recipe });
    fireEvent.click(button("Kaydet ve kullan"));
    await waitFor(() => expect(saved).toHaveBeenCalledWith(expect.objectContaining({ id: "b".repeat(32) })));
    expect(posted.at(-1)).toMatchObject({ referenceKey: key, recipe: { lineStyle: "ink", realistic: true, artStyle: "Elle yazılan sanat tarifi" } });
  });

  it("saves this image's colours and keeps the user's choices when describing", async () => {
    const recipe = await recipeOf();
    let measured = colors;
    const posted: { recipe: { palette: string[]; lineStyle: string; realistic?: boolean } }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (url === "/api/styles/measure") return json({ referenceKey: key, profile: profile(measured) });
      if (url === "/api/styles/analyze") return json({ recipe: { ...recipe, lineStyle: "outline" }, referenceKey: key, profile: profile(measured), costUsd: 0.02 });
      posted.push(JSON.parse(String(init.body)));
      return json({}, 500);
    }));
    renderIn(<OwnStyle onSaved={vi.fn()} onBack={vi.fn()} />);
    upload(image("1.png"));
    await screen.findByTitle("#ff0000");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "sketch" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(button("Tarzını yaz"));
    await waitFor(() => expect((screen.getByLabelText("Stil adı") as HTMLInputElement).value).toBe("Model stili"));
    fireEvent.click(button("Kaydet ve kullan"));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.recipe).toMatchObject({ palette: colors, lineStyle: "sketch", realistic: true });
    // İki renkli ikinci resim: önceki resmin renkleri kalmaz, kayıt elle tamamlanmadan yapılmaz.
    measured = ["#000000", "#ffffff"];
    upload(image("2.png"));
    await waitFor(() => expect(screen.getByText(tr("custom.fewColors"))).toBeTruthy());
    expect(screen.queryByTitle("#ff0000")).toBeNull();
    fireEvent.click(button("Kaydet ve kullan"));
    await alert(tr("custom.invalid"));
    expect(posted).toHaveLength(1);
  });

  it("changes nothing when the window closes while saving", async () => {
    let answer: (response: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn((url: string) => url === "/api/styles/measure" ? Promise.resolve(json({ referenceKey: key, profile: profile(colors) })) : new Promise<Response>((resolve) => { answer = resolve; })));
    const saved = vi.fn();
    const view = renderIn(<OwnStyle onSaved={saved} onBack={vi.fn()} />);
    upload(image());
    await screen.findByTitle("#ff0000");
    fireEvent.change(screen.getByLabelText("Stil adı"), { target: { value: "Geç" } });
    fireEvent.click(button("Kaydet ve kullan"));
    view.unmount();
    const recipe = await recipeOf();
    await act(async () => answer(json({ id: "b".repeat(32), createdAt: "2026-12-23", recipe })));
    expect(saved).not.toHaveBeenCalled();
  });

  it("keeps only the newest image's answer", async () => {
    const answers: ((response: Response) => void)[] = [];
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => answers.push(resolve))));
    renderIn(<OwnStyle onSaved={vi.fn()} onBack={vi.fn()} />);
    upload(image("1.png"));
    await waitFor(() => expect(answers).toHaveLength(1));
    fireEvent.drop(drop(), { dataTransfer: { files: [image("2.png")] } });
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => answers[0]!(json({ referenceKey: key, profile: profile(colors) })));
    expect(screen.queryByTitle("#ff0000")).toBeNull();
    fireEvent.drop(drop(), { dataTransfer: { files: [image("3.png")] } });
    await waitFor(() => expect(answers).toHaveLength(3));
    await act(async () => answers[1]!(json({ error: "eski" }, 500)));
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => answers[2]!(json({ referenceKey: key, profile: profile(colors) })));
    expect(await screen.findByTitle("#ff0000")).toBeTruthy();
  });
});

describe("a style created from a panel", () => {
  const projects = [{ id: "p1", name: "Evliya" }];
  const create = async () => {
    const recipe = await recipeOf();
    fireEvent.click(button(/Kendi stilin/));
    upload(image());
    await screen.findByTitle("#ff0000");
    fireEvent.change(screen.getByLabelText("Stil adı"), { target: { value: "Yeni stilim" } });
    await act(async () => { fireEvent.click(button("Kaydet ve kullan")); });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    return recipe;
  };
  const styleApi = (fallback: (url: string, init?: RequestInit) => Promise<Response>) => async (url: string, init?: RequestInit) => {
    if (url === "/api/styles/measure") return json({ referenceKey: key, profile: profile(colors) });
    if (url === "/api/styles/custom" && init?.method === "POST") return json({ id: "b".repeat(32), createdAt: "2026-12-23", recipe: { ...(await recipeOf()), name: "Yeni stilim" } });
    return fallback(url, init);
  };

  it.each([
    ["photo", <PhotoPanel key="p" project="p1" projects={projects} characters={[]} onStarted={vi.fn()} onClose={vi.fn()} />, "Değiştir"],
    ["character", <CharacterPanel key="c" project="p1" projects={projects} onStarted={vi.fn()} onClose={vi.fn()} />, "Değiştir"],
    ["game asset", <GameAssetPanel key="g" project="p1" projects={projects} characters={[]} onStarted={vi.fn()} onClose={vi.fn()} />, "^Hepsi$"],
  ])("is selected in the %s panel and refreshes the list", async (_name, element, open) => {
    vi.stubGlobal("fetch", vi.fn(styleApi(async () => json({ providers: [], agentOptions: [], items: [] }))));
    renderIn(element);
    fireEvent.click(button(new RegExp(open)));
    await create();
    expect(screen.getByText("Yeni stilim")).toBeTruthy();
  });

  it("is selected in the video panel too", async () => {
    const api = videoApi();
    vi.stubGlobal("fetch", vi.fn(styleApi(api.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>)));
    videoPanel();
    fireEvent.click(button("Değiştir"));
    await create();
    expect(screen.getByText("Yeni stilim")).toBeTruthy();
  });
});

describe("a project whose default is an own style", () => {
  const id = "c".repeat(32);
  const projects = [{ id: "p1", name: "Evliya", defaultCustomStyleId: id }];
  const customs = [{ id: "d".repeat(32), name: "Eski stil", palette: colors }];
  const quiet = () => vi.stubGlobal("fetch", vi.fn(async () => json({ providers: [], agentOptions: [], items: [] })));

  it("opens the photo and character panels with it", () => {
    quiet();
    renderIn(<PhotoPanel project="p1" projects={projects} characters={[]} onStarted={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText("Kendi stilin")).toBeTruthy();
    cleanup();
    renderIn(<CharacterPanel project="p1" projects={projects} prefill={{ values: { name: "Mira", description: "Kısa saç", drawn: true } }} onStarted={vi.fn()} onClose={vi.fn()} />);
    // Çizgi görünüm hazır bir stil ister; kendi stiliyle nedeni söylenir.
    expect(screen.getByText(tr("panels.character.customDrawn"))).toBeTruthy();
  });

  it("names it in the game asset panel and keeps the other saved styles in the window", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/styles/measure") return json({ referenceKey: key, profile: profile(colors) });
      if (url === "/api/styles/custom" && init?.method === "POST") return json({ id, createdAt: "2026-12-23", recipe: { ...(await recipeOf()), name: "Yeni stilim" } });
      return json({ providers: [], agentOptions: [], items: [] });
    }));
    renderIn(<GameAssetPanel project="p1" projects={projects} characters={[]} customs={customs} onStarted={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText("Kendi stilin")).toBeTruthy();
    fireEvent.click(button(/^Hepsi$/));
    fireEvent.click(button(/Kendi stilin/));
    fireEvent.click(button(/←/));
    fireEvent.click(button("Eski stil"));
    fireEvent.keyDown(button("Eski stil"), { key: "ArrowRight" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Eski" } });
    fireEvent.keyDown(button("Eski stil"), { key: "ArrowRight" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(button(/Kendi stilin/));
    upload(image());
    await screen.findByTitle("#ff0000");
    fireEvent.change(screen.getByLabelText("Stil adı"), { target: { value: "Yeni stilim" } });
    await act(async () => { fireEvent.click(button("Kaydet ve kullan")); });
    await waitFor(() => expect(screen.getByText("Yeni stilim")).toBeTruthy());
    fireEvent.click(button(/^Hepsi$/));
    expect(button("Eski stil")).toBeTruthy();
  });
});
