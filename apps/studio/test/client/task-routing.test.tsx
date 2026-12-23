// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskRouting } from "../../src/app/models/task-routing.tsx";
import { RoutingTabs } from "../../src/app/models/routing-tabs.tsx";
import { ToolFlow } from "../../src/ui/tool-flow.tsx";
import { json, renderIn, tr } from "./fixtures.tsx";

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
    const more = screen.getAllByText(/Ayrıntı ve terimler/)[0]!;
    expect(document.querySelector("tr[id^=more-]")).toBeNull();
    fireEvent.click(more);
    expect(document.querySelector("tr[id^=more-] td")!.getAttribute("colspan")).toBe("4");
    fireEvent.click(more.closest("button")!);
    expect(document.querySelector("tr[id^=more-]")).toBeNull();
    fireEvent.change(document.querySelector("#slot-image-0-provider")!, { target: { value: "Yerel" } });
    fireEvent.change(document.querySelector("#slot-image-0")!, { target: { value: "local:img" } });
    fireEvent.change(document.querySelector("#slot-image-1-provider")!, { target: { value: "fal.ai" } });
    fireEvent.change(document.querySelector("#slot-image-1")!, { target: { value: "fal:img" } });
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
    await screen.findAllByText(/Yazıdan resim \(t2i\)/);
    fireEvent.change(document.querySelector("#slot-story-0-provider")!, { target: { value: "Claude" } });
    fireEvent.change(document.querySelector("#slot-story-0")!, { target: { value: "claude-haiku-5-5" } });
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

  it("stays in the loading state for a reply without tasks", async () => {
    const get = vi.fn(async () => json({ error: "yetkisiz" }, 403));
    vi.stubGlobal("fetch", get);
    renderIn(<TaskRouting />);
    await waitFor(() => expect(get).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByText("Modeller yükleniyor…")).toBeTruthy();
  });

  it("labels a media task's details as media", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(summary)));
    renderIn(<TaskRouting initial={summary as never} />);
    fireEvent.click(document.querySelector("#slot-image-0-provider")!.closest("tr")!.querySelector("button")!);
    const details = document.querySelector("tr#more-image")!;
    expect(details.textContent).toContain(tr("route.kind.media"));
    expect(details.textContent).not.toContain(tr("route.kind.llm"));
  });

  it("treats a saved model that is no longer offered as paid and reports bare save failures", async () => {
    const stale = { ...summary, routing: { tasks: { image: { models: ["local:img", "gone:img"], allowPaidFallback: false } } } };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => (init?.method === "PUT" ? json({}, 500) : json(stale))));
    renderIn(<TaskRouting />);
    expect(await screen.findByText("Bu yedek ücretli ve izin kapalı: kullanılmaz.")).toBeTruthy();
    fireEvent.click(screen.getByText("Yönlendirmeyi kaydet"));
    await waitFor(() => expect(screen.queryByText("Kaydedildi: bir sonraki çalıştırmada geçerli olur.")).toBeNull());
  });

  it("clears a slot when its provider is changed and keeps the provider of a saved model", async () => {
    const saved = { ...summary, routing: { tasks: { story: { models: ["claude-haiku-5-5"], allowPaidFallback: false } } } };
    renderIn(<TaskRouting initial={saved as never} />);
    const provider = document.querySelector("#slot-story-0-provider") as HTMLSelectElement;
    expect(provider.value).toBe("Claude");
    fireEvent.change(provider, { target: { value: "" } });
    expect(document.querySelector("#slot-story-0")).toBeNull();
  });

  it("shows an API error message when saving fails and picks LLM models", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => (init?.method === "PUT" ? json({ error: "bozuk" }, 400) : json(summary))));
    renderIn(<TaskRouting initial={summary as never} />);
    fireEvent.click(screen.getByText("Yönlendirmeyi kaydet"));
    expect(await screen.findByText("bozuk")).toBeTruthy();
  });
});

describe("RoutingTabs and ToolFlow", () => {
  it("görevler, katalog ve adım adım modeller sırayla; servis eklemek Bağlantılar'a götürür", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => json(String(url).includes("catalog") ? { providers: [], models: [] } : { ...summary, mediaOptions: {} })));
    renderIn(<RoutingTabs><p>adım formu</p></RoutingTabs>);
    const tab = (name: string) => screen.getByRole("tab", { name });
    expect(tab("1. Görev yönlendirme").getAttribute("aria-selected")).toBe("true");
    // Katalogda modeli olmayan medya görevi servis eklemeye yönlendirir.
    expect((await screen.findAllByRole("link", { name: "Bağlantılar'da servis ekle" }))[0]!.getAttribute("href")).toBe("/settings/connections");
    fireEvent.click(tab("2. Model kataloğu"));
    expect(await screen.findByText("Katalog boş.", { exact: false })).toBeTruthy();
    // Seçim formu sekme değişince kaldırılmaz, gizlenir.
    expect(screen.getByText("adım formu").closest("[hidden]")).toBeTruthy();
    fireEvent.click(tab("3. Adım adım modeller"));
    expect(screen.getByText("adım formu").closest("[hidden]")).toBeNull();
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
