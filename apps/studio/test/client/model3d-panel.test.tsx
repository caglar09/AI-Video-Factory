// @vitest-environment happy-dom
// Stüdyo'nun 3D model paneli (F13): iş gövdesi eski formun alanlarıyla aynıdır.
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Model3dPanel, model3dInput, type Model3dPanelProps } from "../../src/app/studio/model3d-panel.tsx";
import type { Model3dValues } from "../../src/app/studio/types.ts";
import { json, renderIn } from "./fixtures.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const ID = "00000001-0000-4000-8000-000000000000";
const base: Model3dValues = { prompt: "", refs: [], style: "auto", characterId: "", designModel: "", customStyleId: "" };

let reply: () => Response | Promise<Response>;
let api: ReturnType<typeof vi.fn>;
const posts = () => api.mock.calls.filter(([url, init]) => String(url).endsWith("/works") && init?.method === "POST").map(([url, init]) => [url, JSON.parse(String(init.body))]);

beforeEach(() => {
  localStorage.clear();
  reply = () => json({ work: { id: "w1", projectId: "p1" } }, 201);
  api = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/model-options")) return json({ providers: [], agentOptions: [] });
    if (url.endsWith("/works") && init?.method === "POST") return reply();
    return json({ items: [] });
  });
  vi.stubGlobal("fetch", api);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const panel = (props: Partial<Model3dPanelProps> = {}) => renderIn(<Model3dPanel projects={[]} characters={[]} onStarted={vi.fn()} {...props} />);
const submit = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Modeli üret" })); });

describe("model3dInput", () => {
  it("yalnız seçilen alanlar gider", () => {
    expect(model3dInput({ ...base, prompt: " Tabure " })).toEqual({ prompt: "Tabure" });
    expect(model3dInput({ prompt: "Tabure", refs: [{ id: ID, image: `/api/assets/gallery/blobs/${"a".repeat(64)}.png` }], style: "pixel", customStyleId: "", characterId: "mira", designModel: "claude-haiku-5-5" })).toEqual({ prompt: "Tabure", stylePackId: "pixel", characterId: "mira", referenceItemId: ID, agentModels: { "model3d-designer": "claude-haiku-5-5" } });
  });
});

describe("3D model paneli", () => {
  const OWN = "a".repeat(32);
  const customs = [{ id: OWN, name: "Benim stilim", palette: ["#112233", "#445566", "#778899"] }];
  const own = { id: "p1", name: "P", defaultStylePackId: "custom", defaultCustomStyleId: OWN };
  const describeObject = () => fireEvent.change(screen.getByLabelText("Hangi nesne?"), { target: { value: "Tabure" } });

  it("stil penceresinden seçilen kendi stil işe gider", async () => {
    panel({ customs });
    describeObject();
    fireEvent.click(screen.getByText("Gelişmiş"));
    fireEvent.click(screen.getByRole("button", { name: "Değiştir" }));
    fireEvent.click(screen.getByRole("button", { name: /Benim stilim/ }));
    fireEvent.click(screen.getByRole("button", { name: "Bu stili kullan" }));
    await submit();
    expect(posts()[0]![1].input).toEqual({ prompt: "Tabure", customStyleId: OWN });
  });

  it("projenin kendi stili ön seçilir", async () => {
    panel({ project: "p1", projects: [own], customs });
    describeObject();
    fireEvent.click(screen.getByText("Gelişmiş"));
    expect(screen.getByText("Benim stilim")).toBeTruthy();
    expect(screen.getByText("Stil projeden geldi")).toBeTruthy();
    await submit();
    expect(posts()[0]![1].input).toEqual({ prompt: "Tabure", customStyleId: OWN });
  });

  it("tarifsiz gönderilmez; projesiz iş açılır", async () => {
    const onStarted = vi.fn();
    panel({ onStarted });
    expect(screen.getByText(/Önce/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Hangi nesne?"), { target: { value: "Tabure" } });
    await submit();
    expect(posts()).toEqual([["/api/projects/projesiz/works", { kind: "model3d", input: { prompt: "Tabure" }, request: expect.any(String) }]]);
    expect(onStarted).toHaveBeenCalledWith({ id: "w1", projectId: "p1" });
  });

  it("dolgu yazılır; ağ hatasında tekrar denenebilir", async () => {
    reply = () => Promise.reject(new Error("ağ"));
    panel({ prefill: { values: { prompt: "Sandık" } } });
    await waitFor(() => expect((screen.getByLabelText("Hangi nesne?") as HTMLTextAreaElement).value).toBe("Sandık"));
    await submit();
    expect(screen.getByText("Model başlatılamadı, tekrar dene.")).toBeTruthy();
    reply = () => json({ work: { id: "w2", projectId: "p1" } }, 201);
    await submit();
    expect(posts()).toHaveLength(2);
    const ids = api.mock.calls.filter(([url, init]) => String(url).endsWith("/works") && init?.method === "POST").map(([, init]) => JSON.parse(String(init.body)).request);
    expect(ids[0]).toEqual(expect.any(String));
    expect(ids[1]).toBe(ids[0]);
  });
});
