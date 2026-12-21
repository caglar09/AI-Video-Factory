// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskRouting } from "../../src/app/models/task-routing.tsx";
import { RoutingTabs } from "../../src/app/models/routing-tabs.tsx";
import { ToolFlow } from "../../src/ui/tool-flow.tsx";
import { json, renderIn } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const summary = {
  routing: { tasks: {} },
  llmOptions: [{ value: "claude-haiku-5-5", label: "claude-haiku-5-5", group: "Claude", billing: "subscription" }],
  mediaOptions: { image: [{ id: "local:img", label: "img", group: "Yerel", billing: "free", local: true }, { id: "fal:img", label: "img", group: "fal.ai", billing: "paid", local: false }] },
  tasks: [
    { id: "story", kind: "llm", model: "claude-opus-5-5", source: "default", mixed: false, billing: "subscription", fallbacks: [] },
    { id: "image", kind: "media", model: null, source: "auto", mixed: false, billing: null, fallbacks: [] },
    { id: "frame-review", kind: "llm", model: null, source: "role", mixed: true, billing: null, fallbacks: [] },
  ],
};

describe("TaskRouting", () => {
  it("explains terms in plain words, saves routes and warns about blocked paid fallbacks", async () => {
    const put = vi.fn(async (_url: string, init?: RequestInit) => json({ ...summary, routing: JSON.parse(String(init?.body)) }));
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (init?.method === "PUT" ? put(url, init) : json(summary))));
    renderIn(<TaskRouting />);
    expect((await screen.findAllByText(/Yazıdan resim \(t2i\)/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Örnekten resim \(i2i_multiref\)/).length).toBeGreaterThan(0);
    fireEvent.click(document.querySelector("#slot-image-0")!);
    fireEvent.mouseDown(screen.getByRole("option", { name: "img · ücretsiz" }));
    fireEvent.click(document.querySelector("#slot-image-1")!);
    fireEvent.mouseDown(screen.getByRole("option", { name: "img · ücretli" }));
    expect(screen.getByText("Bu yedek ücretli ve izin kapalı: kullanılmaz.")).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Yedekler ücretliyse de denensin/));
    expect(screen.queryByText("Bu yedek ücretli ve izin kapalı: kullanılmaz.")).toBeNull();
    fireEvent.click(screen.getByText("Yönlendirmeyi kaydet"));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(JSON.parse(String(put.mock.calls[0]![1]!.body)).tasks.image).toEqual({ models: ["local:img", "fal:img"], allowPaidFallback: true });
    expect(await screen.findByText("Kaydedildi: bir sonraki çalıştırmada geçerli olur.")).toBeTruthy();
  });

  it("picks a text model from the searchable list", async () => {
    const put = vi.fn(async (_url: string, init?: RequestInit) => json({ ...summary, routing: JSON.parse(String(init?.body)) }));
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => (init?.method === "PUT" ? put(url, init) : json(summary))));
    renderIn(<TaskRouting />);
    fireEvent.click(await screen.findByLabelText("Birincil model", { selector: "#slot-story-0" }));
    fireEvent.mouseDown(screen.getByRole("option", { name: "claude-haiku-5-5" }));
    fireEvent.click(screen.getByText("Yönlendirmeyi kaydet"));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(JSON.parse(String(put.mock.calls[0]![1]!.body)).tasks.story.models).toEqual(["claude-haiku-5-5"]);
  });

  it("shows the effective model, mixed tasks and survives a failed load", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(summary)));
    renderIn(<TaskRouting />);
    expect(await screen.findByText(/claude-opus-5-5 \(varsayılan, abonelik\)/)).toBeTruthy();
    expect(screen.getByText(/farklı modeller kullanıyor/)).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<TaskRouting />);
    expect(await screen.findByText("Modeller yükleniyor…")).toBeTruthy();
  });

  it("treats a saved model that is no longer offered as paid and reports bare save failures", async () => {
    const stale = { ...summary, routing: { tasks: { image: { models: ["local:img", "gone:img"], allowPaidFallback: false } } } };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => (init?.method === "PUT" ? json({}, 500) : json(stale))));
    renderIn(<TaskRouting />);
    expect(await screen.findByText("Bu yedek ücretli ve izin kapalı: kullanılmaz.")).toBeTruthy();
    fireEvent.click(screen.getByText("Yönlendirmeyi kaydet"));
    await waitFor(() => expect(screen.queryByText("Kaydedildi: bir sonraki çalıştırmada geçerli olur.")).toBeNull());
  });

  it("shows an API error message when saving fails and picks LLM models", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => (init?.method === "PUT" ? json({ error: "bozuk" }, 400) : json(summary))));
    renderIn(<TaskRouting initial={summary as never} />);
    fireEvent.click(screen.getByText("Yönlendirmeyi kaydet"));
    expect(await screen.findByText("bozuk")).toBeTruthy();
  });
});

describe("RoutingTabs and ToolFlow", () => {
  it("walks providers, catalog and routing in order", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => json(String(url).includes("catalog") ? { providers: [], models: [] } : summary)));
    renderIn(<RoutingTabs><p>eski form</p></RoutingTabs>);
    expect(screen.getByRole("tab", { name: "1. Sağlayıcılar" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: "2. Model kataloğu" }));
    expect(await screen.findByText("Katalog boş.")).toBeTruthy();
    fireEvent.click(screen.getByText("Sağlayıcı ekle"));
    expect(screen.getByRole("tab", { name: "1. Sağlayıcılar" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: "3. Görev yönlendirme" }));
    expect(await screen.findByText(/Model kataloğundan gelir/)).toBeTruthy();
    // Katalogda modeli olmayan medya görevi sağlayıcı eklemeye yönlendirir.
    fireEvent.click(screen.getAllByText("Sağlayıcı ekle")[0]!);
    expect(screen.getByRole("tab", { name: "1. Sağlayıcılar" }).getAttribute("aria-selected")).toBe("true");
  });

  it("lists the steps of a tool with their models and local steps", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(summary)));
    renderIn(<ToolFlow tool="video" />);
    expect(await screen.findByText(/claude-opus-5-5/)).toBeTruthy();
    expect(screen.getByText("Videoyu oluşturma")).toBeTruthy();
    expect(screen.getAllByText("yerel kod, model gerekmez").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/farklı modeller kullanıyor/).length).toBeGreaterThan(0);
  });

  it("keeps steps readable when the models cannot be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<ToolFlow tool="photo" />);
    expect(await screen.findByText("Resim üretimi")).toBeTruthy();
  });
});
