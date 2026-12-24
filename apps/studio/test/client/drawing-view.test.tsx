// @vitest-environment happy-dom
// Reddedilen karakter çizimi sayfası: nedenler, "Yine de kullan", "Notla düzelt" ve eski kayıtlar.
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DrawingView } from "../../src/app/characters/drawing/[drawingId]/drawing-view.tsx";
import type { DrawingView as Drawing } from "../../src/lib/drawing-screen.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a> }));
const polls: { fn: () => Promise<void>; on: boolean }[] = [];
vi.mock("../../src/ui/use-work-poll", () => ({ useVisiblePoll: (fn: () => Promise<void>, on: boolean) => polls.push({ fn, on }) }));

const data: Drawing = {
  id: "a".repeat(32),
  name: "Evliya Çelebi",
  description: "Gezgin",
  picture: "/api/assets/x.svg?v=1",
  accepted: false,
  characterHref: "/characters/evliya",
  check: { kind: "character", name: "Evliya Çelebi", guess: "a man in a robe", recognizable: 8, limbs: 5, passed: false, defects: ["arms look broken"], attempts: 3, sources: [], refs: [] },
  notes: [],
  fixing: false,
  fixFailed: false,
};

let reply: () => Response;
let api: ReturnType<typeof vi.fn>;
const bodies = () => api.mock.calls.map(([url, init]) => [url, JSON.parse(String((init as RequestInit).body))]);
const view = (over: Partial<Drawing> = {}) => renderIn(<DrawingView data={{ ...data, ...over }} />);
const click = (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

beforeEach(() => {
  polls.length = 0;
  reply = () => json({ ok: true });
  api = vi.fn(async () => reply());
  vi.stubGlobal("fetch", api);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.refresh.mockReset();
});

describe("reddedilen çizim sayfası", () => {
  it("resmi, puanları, görülen şeyi ve kusurları gösterir", () => {
    view();
    expect(screen.getByRole("img", { name: tr("drawing.picture", { name: "Evliya Çelebi" }) }).getAttribute("src")).toBe(data.picture);
    expect(screen.getByText(tr("drawing.score.limbs"))).toBeTruthy();
    expect(screen.getByText(tr("drawing.score.value", { score: 5, min: 7 })).className).toContain("text-kit-red");
    expect(screen.getByText(tr("drawing.score.value", { score: 8, min: 7 })).className).toContain("text-kit-soft");
    expect(screen.getByText(tr("drawing.guess", { guess: "a man in a robe" }))).toBeTruthy();
    expect(screen.getByText("arms look broken")).toBeTruthy();
    expect(screen.getByText(tr("drawing.attempts", { n: 3 }))).toBeTruthy();
    expect(screen.queryByText(tr("drawing.notes"))).toBeNull();
    expect(polls.at(-1)!.on).toBe(false);
  });

  it("eski kayıtta neden olmadığını söyler; boş kusur ve tahmin yazılmaz; verilen notlar listelenir", () => {
    view({ check: null, notes: ["kolları düzelt"] });
    expect(screen.getByText(tr("drawing.legacy"))).toBeTruthy();
    expect(screen.getByText("kolları düzelt")).toBeTruthy();
    cleanup();
    view({ check: { ...data.check!, guess: "", defects: [] } });
    expect(screen.queryByText(tr("drawing.defects"))).toBeNull();
  });

  it("yine de kullan: kabul isteği gider ve sayfa yenilenir; hata cümlesi görünür", async () => {
    view();
    await click(tr("drawing.accept"));
    expect(bodies()).toEqual([[`/api/characters/drawings/${data.id}`, { action: "accept" }]]);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    reply = () => json({ error: "Önce çalışan iş bitmeli" }, 409);
    await click(tr("drawing.accept"));
    expect(screen.getByRole("alert").textContent).toBe("Önce çalışan iş bitmeli");
    reply = () => new Response("bozuk", { status: 500 });
    await click(tr("drawing.accept"));
    expect(screen.getByRole("alert").textContent).toBe(tr("common.actionFailed"));
  });

  it("notla düzelt: not boş da olabilir; hata olursa yazı durur", async () => {
    view();
    await click(tr("drawing.fix.submit"));
    fireEvent.change(screen.getByLabelText(tr("drawing.fix.label")), { target: { value: " kollar " } });
    await click(tr("drawing.fix.submit"));
    expect(bodies().map(([, body]) => body)).toEqual([{ action: "fix", note: "" }, { action: "fix", note: "kollar" }]);
    reply = () => json({ error: "Meşgul" }, 409);
    fireEvent.change(screen.getByLabelText(tr("drawing.fix.label")), { target: { value: "bacak" } });
    await click(tr("drawing.fix.submit"));
    expect(screen.getByRole("alert").textContent).toBe("Meşgul");
    expect((screen.getByLabelText(tr("drawing.fix.label")) as HTMLTextAreaElement).value).toBe("bacak");
  });

  it("düzeltme sürerken düğmeler kapalı ve sayfa yoklanır; biten hata söylenir", async () => {
    view({ fixing: true });
    expect(screen.getByRole("status").textContent).toBe(tr("drawing.fixing"));
    expect((screen.getByRole("button", { name: tr("drawing.accept") }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: tr("drawing.fix.submit") }) as HTMLButtonElement).disabled).toBe(true);
    expect(polls.at(-1)!.on).toBe(true);
    await act(() => polls.at(-1)!.fn());
    expect(router.refresh).toHaveBeenCalled();
    cleanup();
    view({ fixFailed: true });
    expect(screen.getByRole("alert").textContent).toBe(tr("drawing.fixFailed"));
  });

  it("bankaya giren çizim karaktere bağlanır, düğmeler kalkar", () => {
    view({ accepted: true });
    expect(screen.getByRole("status").textContent).toBe(tr("drawing.accepted"));
    expect(screen.getByRole("link", { name: tr("drawing.open") }).getAttribute("href")).toBe("/characters/evliya");
    expect(screen.queryByRole("button", { name: tr("drawing.accept") })).toBeNull();
  });

  it("not sınırı: sayaç görünür, aşan not gönderilmez ve kesilmez", async () => {
    view();
    const box = screen.getByRole("textbox");
    expect(screen.getByText(tr("common.noteCount", { n: 0, max: 2000 }))).toBeTruthy();
    fireEvent.change(box, { target: { value: "a".repeat(2003) } });
    expect(screen.getByRole("alert").textContent).toBe(tr("common.noteTooLong", { over: 3 }));
    expect((screen.getByRole("button", { name: tr("drawing.fix.submit") }) as HTMLButtonElement).disabled).toBe(true);
    expect((box as HTMLTextAreaElement).value).toHaveLength(2003);
    fireEvent.change(box, { target: { value: "a".repeat(2000) } });
    expect(screen.queryByRole("alert")).toBeNull();
    await click(tr("drawing.fix.submit"));
    expect((bodies()[0]![1] as { note: string }).note).toHaveLength(2000);
  });
});
