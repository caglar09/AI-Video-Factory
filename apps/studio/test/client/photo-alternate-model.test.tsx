// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhotoAlternateModel } from "../../src/app/projects/[id]/works/[workId]/photo-alternate-model.tsx";
import { json, renderIn } from "./fixtures.tsx";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); router.push.mockReset(); });

describe("photo alternate model", () => {
  it("copies normalized input into a new work and navigates to it", async () => {
    const api = vi.fn(async (url: string, init?: RequestInit) => url.startsWith("/api/model-options")
      ? json({ providers: [{ id: "fal:test", local: false, billing: "paid", price: { unit: "per_output", usd: 0.02 }, verified: true }], unavailable: [] })
      : json({ work: { id: "new-work" } }, 201));
    vi.stubGlobal("fetch", api);
    renderIn(<PhotoAlternateModel projectId="p1" input={{ prompt: "A cat", characterIds: ["mira"], referenceItemIds: ["ref"], photoOutputs: [{ corrupt: true }] }} />);
    await waitFor(() => expect(screen.getByLabelText("Medya sağlayıcısı / modeli")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Medya sağlayıcısı / modeli"), { target: { value: "fal:test" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Başka modelle dene" })); });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/projects/p1/works/new-work"));
    const post = api.mock.calls.find(([url]) => url === "/api/projects/p1/works");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ input: expect.objectContaining({ prompt: "A cat", providerId: "fal:test" }) });
    expect(JSON.parse(String(post?.[1]?.body)).input).not.toHaveProperty("photoOutputs");
  });

  it("keeps an invalid legacy input out of the picker", () => {
    renderIn(<PhotoAlternateModel projectId="p1" input={{ prompt: "" }} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows a localized request error without leaving the original work", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    renderIn(<PhotoAlternateModel projectId="p1" input={{ prompt: "A cat" }} />);
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Başka modelle dene" })); });
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("shows a non-Error fetch failure safely", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject("offline")));
    renderIn(<PhotoAlternateModel projectId="p1" input={{ prompt: "A cat" }} />);
    await act(async () => { fireEvent.click(await screen.findByRole("button", { name: "Başka modelle dene" })); });
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
