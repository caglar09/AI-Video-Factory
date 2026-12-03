// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GameAssetForm } from "../../src/app/game-asset-form.tsx";
import { json, renderIn } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const baseWork = { id: "w1", projectId: "p1", done: {}, approved: {}, input: {}, items: [] };

describe("game asset form", () => {
  it("submits style-locked assets and asks for human approval after transparency review", async () => {
    const waiting = { ...baseWork, waitingFor: "review", items: [{ index: 0, status: "review", outputKey: "gallery/blobs/source.png", transparencyKey: "gallery/blobs/clean.png", transparencyIssues: ["halo"], paidImageCostMicroUsd: 2000 }] };
    const calls: [string, RequestInit?][] = [];
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Game" }] });
      if (url === "/api/characters/studio") return json({ characters: [{ id: "hero", name: "Hero", identityCard: { status: "ready" } }] });
      if (url === "/api/projects/p1/works" && init?.method !== "POST") return json({ work: waiting, job: { status: "done" } });
      if (url === "/api/projects/p1/works/w1" && init?.method === "POST") return json({ work: { ...waiting, waitingFor: undefined, approved: { review: "now" } } });
      if (url === "/api/projects/p1/works/w1") return json({ work: waiting, job: { status: "done" } });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work: waiting, job: { status: "running" } }, 201);
      return json({ error: "unexpected" }, 500);
    });
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Stil kaynağı"), { target: { value: "lock" } });
    fireEvent.change(screen.getByLabelText("Onaylı stil kilidi kimliği"), { target: { value: "flat-explainer" } });
    fireEvent.change(screen.getByLabelText("Varlık adları (satır başına bir tane)"), { target: { value: "Potion" } });
    (screen.getByLabelText("Ücretli görsel tavanı (USD)") as HTMLInputElement).value = "2";
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    await waitFor(() => expect(screen.getByRole("button", { name: "Önizlemeleri onayla" })).toBeTruthy());
    const create = calls.find(([url, init]) => url === "/api/projects/p1/works" && init?.method === "POST");
    expect(JSON.parse(String(create?.[1]?.body))).toMatchObject({ kind: "game-asset", input: { styleLockId: "flat-explainer", names: ["Potion"], maxCostMicroUsd: 2_000_000 } });
    expect(screen.getByAltText("Beyaz zemin")).toBeTruthy();
    expect(screen.getByAltText("Koyu zemin")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Önizlemeleri onayla" })));
    await waitFor(() => expect(calls.some(([url, init]) => url === "/api/projects/p1/works" && init?.method === "POST" && JSON.parse(String(init.body)).workId === "w1")).toBe(true));
  });

  it("requires explicit selection before retrying unknown items", async () => {
    const unknown = { ...baseWork, items: [{ index: 0, status: "unknown", paidImageCostMicroUsd: 0 }] };
    const calls: [string, RequestInit?][] = [];
    const api = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      if (url === "/api/projects") return json({ projects: [{ id: "p1", name: "Game" }] });
      if (url === "/api/characters/studio") return json({ characters: [] });
      if (url === "/api/projects/p1/works" && init?.method === "POST") return json({ work: unknown, job: { status: "running" } }, 201);
      if (url.endsWith("/w1")) return json({ work: unknown, job: { status: "error" } });
      return json({ work: unknown, job: { status: "running" } });
    });
    vi.stubGlobal("fetch", api);
    renderIn(<GameAssetForm />);
    await waitFor(() => expect(screen.getByLabelText("Proje")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Stil tarifi"), { target: { value: "pixel art" } });
    fireEvent.change(screen.getByLabelText("Varlık adları (satır başına bir tane)"), { target: { value: "Potion" } });
    (screen.getByLabelText("Ücretli görsel tavanı (USD)") as HTMLInputElement).value = "1";
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    await waitFor(() => expect(screen.getByRole("button", { name: "Seçilenleri açıkça yeniden dene" })).toBeTruthy());
    await waitFor(() => expect((screen.getByRole("button", { name: "Seçilenleri açıkça yeniden dene" }) as HTMLButtonElement).disabled).toBe(false));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Seçilenleri açıkça yeniden dene" })));
    await waitFor(() => expect(calls.filter(([url, init]) => url === "/api/projects/p1/works" && init?.method === "POST").map(([, init]) => JSON.parse(String(init?.body)).retryItems)).toEqual([undefined, [0]]));
  });
});
