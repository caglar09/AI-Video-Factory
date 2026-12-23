// @vitest-environment happy-dom
import { act as reactAct, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { EpisodeState } from "@ys/pipeline/light";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResearchPanel } from "../../src/app/episodes/[id]/research-panel.tsx";
import { ScriptStop } from "../../src/app/videos/[id]/script-stop.tsx";
import { en, makeData, makeState, renderIn, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const view = () => ({ revision: 2, unresolved: 1, sources: [{ id: "source-1", title: "Lab note", url: "https://example.org/lab", excerpt: "48 test cycles.", publisher: "Lab", date: "", locator: "Section 2", origin: "editor", recordedAt: "at" }], claims: [{ id: "claim-1", sceneId: "s1", quote: "48 cycles", statement: "The rig completed 48 cycles", kind: "fact", status: "stale", anchorCurrent: false, dependentShots: ["s1-sh1"], links: [{ sourceId: "source-1", relation: "supports" }], fingerprint: "a".repeat(64) }] });
describe("research panel", () => {
  it("keeps the editing revision when a newer book is refreshed, rather than overwriting concurrent edits", async () => {
    let revision = 2;
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => Response.json(init?.method === "POST" ? { ok: true } : { ...view(), revision })); vi.stubGlobal("fetch", fetcher);
    renderIn(<ResearchPanel id="e" scenes={[{ id: "s1", narration: "48 cycles" }]} busy={false} />, "en");
    fireEvent.click(screen.getByRole("button", { name: en("research.title") })); await screen.findByText("The rig completed 48 cycles");
    const source = screen.getByText("Lab note", { selector: "a" }).closest("li")!;
    fireEvent.click(within(source).getByRole("button", { name: en("research.edit"), hidden: true }));
    fireEvent.change(screen.getByLabelText(en("research.sourceTitle")), { target: { value: "My pending edit" } });
    revision = 3; fireEvent.click(screen.getByRole("button", { name: en("research.refresh") }));
    await waitFor(() => expect(fetcher.mock.calls.filter(([, init]) => !init?.method)).toHaveLength(2));
    await waitFor(() => expect((screen.getByRole("button", { name: en("research.saveSource") }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.submit(screen.getByRole("button", { name: en("research.saveSource") }).closest("form")!);
    await waitFor(() => expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    expect(JSON.parse(fetcher.mock.calls.find(([, init]) => init?.method === "POST")![1]!.body as string).expectedRevision).toBe(2);
  });
  it("loads on demand, saves a source with a revision and keeps paid rewriting explicit", async () => {
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => Response.json(init?.method === "POST" ? { ok: true } : view())); vi.stubGlobal("fetch", fetcher);
    const rewrite = vi.fn(async () => true);
    renderIn(<ResearchPanel id="e" scenes={[{ id: "s1", narration: "The rig completed 48 cycles." }]} busy={false} onRewrite={rewrite} />, "en");
    expect(fetcher).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: en("research.title") })); await screen.findByText("The rig completed 48 cycles");
    expect(screen.getByText(en("research.hint"))).toBeTruthy(); expect(rewrite).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(en("research.sourceTitle")), { target: { value: "New source" } });
    fireEvent.change(screen.getByLabelText(en("research.url")), { target: { value: "https://example.org/new" } });
    fireEvent.change(screen.getByLabelText(en("research.excerpt")), { target: { value: "An editor supplied this passage." } });
    fireEvent.submit(screen.getByRole("button", { name: en("research.saveSource") }).closest("form")!);
    await waitFor(() => expect(fetcher.mock.calls.some(([, init]) => init?.method === "POST")).toBe(true));
    const body = JSON.parse(fetcher.mock.calls.find(([, init]) => init?.method === "POST")![1]!.body as string);
    expect(body.expectedRevision).toBe(2); expect(body.mutation).toMatchObject({ type: "put-source", source: { title: "New source", excerpt: "An editor supplied this passage." } });
    await waitFor(() => expect(fetcher.mock.calls.filter(([, init]) => !init?.method)).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: en("research.rewrite") })); expect(rewrite).toHaveBeenCalledTimes(1);
  });
  it("blocks stale approvals, allows rebinding and surfaces rejected saves", async () => {
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => init?.method === "POST" ? Response.json({ error: "Record changed" }, { status: 400 }) : Response.json(view())); vi.stubGlobal("fetch", fetcher);
    renderIn(<ResearchPanel id="e" scenes={[{ id: "s1", narration: "A different sentence." }]} busy={false} />, "en");
    fireEvent.click(screen.getByRole("button", { name: en("research.title") })); await screen.findByText("The rig completed 48 cycles");
    expect((screen.getByRole("button", { name: en("research.status.supported") }) as HTMLButtonElement).disabled).toBe(true);
    const item = screen.getByText("The rig completed 48 cycles").closest("li")!;
    fireEvent.click(within(item).getByRole("button", { name: en("research.edit") }));
    expect(screen.getByLabelText(en("research.quote"))).toHaveProperty("value", "48 cycles");
    fireEvent.submit(screen.getByRole("button", { name: en("research.saveClaim") }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Record changed");
  });
  it("edits metadata, links several sources, saves a new claim and reviews a current claim", async () => {
    const base = view(), data = { ...base, sources: [...base.sources, { ...base.sources[0]!, id: "source-2", title: "Second note" }], claims: [{ ...base.claims[0]!, anchorCurrent: true }, { ...base.claims[0]!, id: "claim-2", statement: "Reconstruction", kind: "reconstruction", anchorCurrent: true, dependentShots: [], links: [{ sourceId: "missing-source", relation: "context" }] }] };
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => Response.json(init?.method === "POST" ? { ok: true } : data)); vi.stubGlobal("fetch", fetcher);
    renderIn(<ResearchPanel id="e" scenes={[{ id: "s1", narration: "48 cycles" }]} busy={false} />, "en"); fireEvent.click(screen.getByRole("button", { name: en("research.title") })); await screen.findByText("The rig completed 48 cycles");
    const sourceForm = screen.getByRole("button", { name: en("research.saveSource") }).closest("form")!;
    for (const [field, value] of [["sourceTitle", "Edited source"], ["url", "https://example.org/edited"], ["locator", "Page 3"], ["publisher", "Press"], ["date", "2026"], ["excerpt", "48 cycles"]] as const) fireEvent.change(screen.getByLabelText(en(`research.${field}`)), { target: { value } });
    fireEvent.submit(sourceForm); await waitFor(() => expect(screen.getByLabelText(en("research.sourceTitle"))).toHaveProperty("value", ""));
    const sourceItem = screen.getByText("Lab note", { selector: "a" }).closest("li")!;
    fireEvent.click(within(sourceItem).getByRole("button", { name: en("research.edit"), hidden: true }));
    fireEvent.click(within(sourceForm).getByRole("button", { name: en("research.cancel") }));
    fireEvent.change(screen.getByLabelText(en("research.scene")), { target: { value: "s1" } });
    fireEvent.change(screen.getByLabelText(en("research.quote")), { target: { value: "48 cycles" } });
    fireEvent.change(screen.getByLabelText(en("research.statement")), { target: { value: "New claim" } });
    fireEvent.change(screen.getByLabelText(en("research.kind")), { target: { value: "estimate" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Lab note" })); fireEvent.click(screen.getByRole("checkbox", { name: "Second note" }));
    fireEvent.change(screen.getByLabelText(`${en("research.relation")} Lab note`), { target: { value: "contradicts" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Lab note" })); fireEvent.click(screen.getByRole("checkbox", { name: "Lab note" }));
    fireEvent.change(screen.getByLabelText(`${en("research.relation")} Lab note`), { target: { value: "context" } });
    const claimForm = screen.getByRole("button", { name: en("research.saveClaim") }).closest("form")!;
    fireEvent.submit(claimForm); await waitFor(() => expect(screen.getByLabelText(en("research.quote"))).toHaveProperty("value", ""));
    const post = fetcher.mock.calls.filter(([, opts]) => opts?.method === "POST").map(([, opts]) => JSON.parse(opts!.body as string));
    expect(post[0].mutation.source).toMatchObject({ locator: "Page 3", publisher: "Press", date: "2026" });
    expect(post[1].mutation.claim).toMatchObject({ kind: "estimate", links: [{ sourceId: "source-2", relation: "supports" }, { sourceId: "source-1", relation: "context" }] });
    const item = screen.getByText("The rig completed 48 cycles").closest("li")!;
    fireEvent.click(within(item).getByRole("button", { name: en("research.edit") })); fireEvent.click(within(claimForm).getByRole("button", { name: en("research.cancel") }));
    const disputed = () => within(screen.getByText("The rig completed 48 cycles").closest("li")!).getByRole("button", { name: en("research.status.disputed") });
    await waitFor(() => expect(disputed()).toHaveProperty("disabled", false));
    fireEvent.click(disputed());
    await waitFor(() => expect(fetcher.mock.calls.filter(([, opts]) => opts?.method === "POST")).toHaveLength(3));
    expect(screen.getByText(/missing-source/)).toBeTruthy();
  });
  it.each(["http", "network"])("keeps rejected source edits on %s failure", async (failure) => {
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => { if (init?.method !== "POST") return Response.json(view()); if (failure === "network") throw "offline"; return Response.json({}, { status: 400 }); }));
    renderIn(<ResearchPanel id="e" scenes={[{ id: "s1", narration: "48 cycles" }]} busy={false} />, "en"); fireEvent.click(screen.getByRole("button", { name: en("research.title") })); await screen.findByText("The rig completed 48 cycles");
    fireEvent.change(screen.getByLabelText(en("research.sourceTitle")), { target: { value: "Keep this draft" } }); fireEvent.change(screen.getByLabelText(en("research.url")), { target: { value: "https://example.org/new" } });
    fireEvent.submit(screen.getByRole("button", { name: en("research.saveSource") }).closest("form")!);
    expect((await screen.findByRole("alert")).textContent).toBe(en("research.error")); expect(screen.getByLabelText(en("research.sourceTitle"))).toHaveProperty("value", "Keep this draft");
  });
  it("loads an empty book without a script and prevents claims without scene anchors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ revision: 0, sources: [], claims: [], unresolved: 0 })));
    renderIn(<ResearchPanel id="e" busy={false} />, "en"); fireEvent.click(screen.getByRole("button", { name: en("research.title") }));
    expect(await screen.findByRole("button", { name: en("research.saveClaim") })).toHaveProperty("disabled", true);
  });
});

const SCENES = [{ id: "s1", narration: "Kahve yasaklandı. Halk içti.", beatId: "b1", visualIntent: "x", emotion: "calm", location: "l" }, { id: "s2", narration: "Sonra serbest oldu.", beatId: "b1", visualIntent: "x", emotion: "calm", location: "l" }];
const source = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Kaynak ${id}`, url: `https://www.${id}.example.org/a`, publisher: "", date: "", excerpt: "", locator: "", origin: "editor", recordedAt: "x", ...over });
const claim = (id: string, over: Record<string, unknown> = {}) => ({ id, sceneId: "s1", quote: "Kahve yasaklandı.", statement: "Kahve yasaklandı.", kind: "fact", status: "unreviewed", anchorCurrent: true, dependentShots: [] as string[], links: [{ sourceId: "k1", relation: "supports" }], fingerprint: "b".repeat(64), ...over });
const book = (over: Record<string, unknown> = {}) => ({ revision: 4, sources: [source("k1")], claims: [claim("c1")], ...over });

function stop(opts: { view?: unknown; write?: () => Response; busy?: boolean; approved?: boolean; result?: boolean } = {}) {
  const posts: { expectedRevision: number; mutation: Record<string, unknown> }[] = [];
  const urls: string[] = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    urls.push(url);
    if (!url.endsWith("/research")) return Response.json({ error: "yok" }, { status: 404 });
    if (!init?.method) return Response.json((typeof opts.view === "function" ? (opts.view as () => unknown)() : opts.view) ?? book());
    posts.push(JSON.parse(init.body as string) as (typeof posts)[number]);
    return opts.write?.() ?? Response.json({ ok: true });
  });
  vi.stubGlobal("fetch", fetcher);
  const state = makeState({ script: { scenes: SCENES }, story: { title: "t", logline: "l", premise: "p", hook: "h", beats: [] }, approvals: opts.approved ? { script: "x" } : undefined, done: { style: "x", story: "x", script: "x" } as EpisodeState["done"] });
  renderIn(<ScriptStop data={makeData(state)} busy={opts.busy ?? false} act={vi.fn(async () => opts.result ?? true)} />);
  return { posts, urls, fetcher };
}

const settle = () => reactAct(async () => undefined);
const press = async (el: Element) => reactAct(async () => void fireEvent.click(el));
const box = (n: number) => screen.getByRole("textbox", { name: tr("video-stops.script.scene", { n }) }) as HTMLTextAreaElement;
const card = () => document.querySelector('[data-part="dayanak-karti"]') as HTMLElement;
const inCard = () => within(card());
const put = (label: string, value: string, scope: HTMLElement = card()) => fireEvent.change(within(scope).getAllByLabelText(label)[0]!, { target: { value } });
const rows = () => screen.getAllByRole("listitem");

describe("sources in the script", () => {
  it("counts each scene's sources and opens the card from the row", async () => {
    stop({ view: book({ sources: [source("k1"), source("k2")], claims: [claim("c1", { links: [{ sourceId: "k1", relation: "supports" }, { sourceId: "k2", relation: "contradicts" }] }), claim("c2", { sceneId: "s2", quote: "Sonra serbest oldu.", links: [{ sourceId: "k1", relation: "context" }] })] }) });
    await screen.findByRole("button", { name: tr("video-stops.sources.count", { n: 2 }) });
    expect(screen.getByRole("button", { name: tr("video-stops.sources.one") })).toBeTruthy();
    expect(card()).toBeNull();
    const scrolled = vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
    await press(screen.getByRole("button", { name: tr("video-stops.sources.count", { n: 2 }) }));
    expect(scrolled.mock.contexts.some((element) => (element as HTMLElement).contains(card()))).toBe(true);
    scrolled.mockRestore();
    expect(inCard().getByRole("heading", { name: tr("video-stops.sources.title", { n: 1 }) })).toBeTruthy();
    const links = inCard().getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual(["k1.example.org", "k2.example.org"]);
    expect(card().textContent).toContain("✓ k1.example.org");
    expect(card().textContent).toContain(`${tr("research.relation.contradicts")}: k2.example.org`);
    await press(inCard().getByRole("button", { name: tr("common.close") }));
    expect(card()).toBeNull();
    await reactAct(async () => box(2).focus());
    expect(inCard().getByRole("heading", { name: tr("video-stops.sources.title", { n: 2 }) })).toBeTruthy();
    expect(screen.queryByRole("button", { name: tr("video-stops.sources.rewrite") })).toBeNull();
  });

  it("adds a source from a pasted address alone, asking only the studio", async () => {
    const { posts, urls } = stop({ view: book({ sources: [], claims: [] }) });
    await settle();
    expect(screen.queryByRole("button", { name: tr("video-stops.sources.one") })).toBeNull();
    await press(rows()[1]!);
    expect(inCard().getByText(tr("video-stops.sources.none"))).toBeTruthy();
    const add = inCard().getByRole("button", { name: tr("video-stops.sources.submit") }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    put(tr("video-stops.sources.url"), " https://example.org/kahve ");
    await press(add);
    expect(posts).toEqual([{ expectedRevision: 4, mutation: { type: "add-link", sceneId: "s2", quote: "Sonra serbest oldu.", url: "https://example.org/kahve", excerpt: "", date: "", title: "", publisher: "", locator: "", kind: "fact", relation: "supports" } }]);
    await waitFor(() => expect((inCard().getByLabelText(tr("video-stops.sources.url")) as HTMLInputElement).value).toBe(""));
    expect(urls.every((url) => url.startsWith("/api/"))).toBe(true);
  });

  it("takes the selected sentence and the optional details", async () => {
    const { posts } = stop({ view: book({ sources: [], claims: [] }), approved: true });
    await settle();
    expect(box(1).readOnly).toBe(true);
    box(1).setSelectionRange(0, 17);
    await reactAct(async () => void fireEvent.select(box(1)));
    await press(screen.getByRole("button", { name: tr("video-stops.sources.add") }));
    const url = inCard().getByLabelText(tr("video-stops.sources.url"));
    expect(document.activeElement).toBe(url);
    // İstek tek seferlik: başka sahneye geçince odak metinde kalır.
    await reactAct(async () => box(2).focus());
    expect(document.activeElement).toBe(box(2));
    await reactAct(async () => box(1).focus());
    expect(document.activeElement).toBe(box(1));
    expect(card().textContent).toContain("“Kahve yasaklandı.”");
    put(tr("video-stops.sources.url"), "https://example.org/b");
    for (const [key, value] of [["excerpt", "Alıntı"], ["date", "1633"], ["sourceTitle", "Başlık"], ["publisher", "Kurum"], ["locator", "s. 3"], ["kind", "quotation"], ["relation", "context"]] as const) put(tr(`research.${key}`), value);
    await press(inCard().getByRole("button", { name: tr("video-stops.sources.submit") }));
    expect(posts[0]!.mutation).toEqual({ type: "add-link", sceneId: "s1", quote: "Kahve yasaklandı.", url: "https://example.org/b", excerpt: "Alıntı", date: "1633", title: "Başlık", publisher: "Kurum", locator: "s. 3", kind: "quotation", relation: "context" });
  });

  it("shows the server's refusal and keeps what was typed", async () => {
    for (const [write, message] of [[() => Response.json({ error: "Kayıt değişti" }, { status: 409 }), "Kayıt değişti"], [() => new Response("x", { status: 500 }), tr("video-stops.sources.failed")]] as const) {
      stop({ write });
      await press(await screen.findByRole("button", { name: tr("video-stops.sources.one") }));
      put(tr("video-stops.sources.url"), "https://example.org/c");
      await press(inCard().getByRole("button", { name: tr("video-stops.sources.submit") }));
      expect(inCard().getByRole("alert").textContent).toBe(message);
      expect((inCard().getByLabelText(tr("video-stops.sources.url")) as HTMLInputElement).value).toBe("https://example.org/c");
      cleanup();
    }
  });

  it("turns yellow when the sentence changed and links the new one", async () => {
    const stale = { status: "stale", anchorCurrent: false, quote: "Eski cümle." };
    const { posts } = stop({ view: book({ claims: [claim("c1", { ...stale, statement: "Eski cümle." }), claim("c2", { ...stale, statement: "Kendi ifadem." })] }) });
    await press(await screen.findByRole("button", { name: tr("video-stops.sources.check") }));
    expect(card().className).toContain("border-kit-accent");
    expect(inCard().getAllByText(tr("video-stops.sources.changed"))).toHaveLength(2);
    const binds = inCard().getAllByRole("button", { name: tr("video-stops.sources.bind") });
    await press(binds[0]!);
    await press(inCard().getAllByRole("button", { name: tr("video-stops.sources.bind") })[1]!);
    const whole = SCENES[0]!.narration;
    expect(posts.map((p) => (p.mutation.claim as Record<string, string>))).toMatchObject([{ id: "c1", quote: whole, statement: whole }, { id: "c2", quote: whole, statement: "Kendi ifadem." }]);
    cleanup();
    stop({ view: book({ claims: [claim("c1", { status: "stale" })] }) });
    await press(await screen.findByRole("button", { name: tr("video-stops.sources.check") }));
    expect(inCard().getByText(tr("video-stops.sources.reviewChanged"))).toBeTruthy();
    expect(inCard().queryByRole("button", { name: tr("video-stops.sources.bind") })).toBeNull();
  });

  it("drops an edit once the record changed elsewhere, so saving keeps the new link", async () => {
    let view = book({ claims: [claim("c1", { links: [{ sourceId: "k1", relation: "supports" }] })] });
    const next = book({ sources: [source("k1", { title: "Yeni başlık" }), source("k2")], claims: [claim("c1", { fingerprint: "c".repeat(64), links: [{ sourceId: "k1", relation: "supports" }, { sourceId: "k2", relation: "supports" }] })] });
    const { posts } = stop({ view: () => view, write: () => { view = next; return Response.json({ ok: true }); } });
    await press(await screen.findByRole("button", { name: tr("video-stops.sources.one") }));
    put(tr("research.statement"), "Yarım kalan ifade");
    put(tr("research.sourceTitle"), "Yarım kalan başlık", card().querySelectorAll("details details")[0] as HTMLElement);
    put(tr("video-stops.sources.url"), "https://k2.example.org/");
    await press(inCard().getByRole("button", { name: tr("video-stops.sources.submit") }));
    await screen.findByRole("button", { name: tr("video-stops.sources.count", { n: 2 }) });
    await press(inCard().getByRole("button", { name: tr("research.saveClaim") }));
    expect(posts.at(-1)!.mutation).toMatchObject({ claim: { statement: "Kahve yasaklandı.", links: [{ sourceId: "k1" }, { sourceId: "k2" }] } });
    await press(inCard().getAllByRole("button", { name: tr("research.saveSource") })[0]!);
    expect(posts.at(-1)!.mutation).toMatchObject({ source: { title: "Yeni başlık" } });
  });

  it("edits the statement, the relation, the review decision and the source under Details", async () => {
    const { posts } = stop({ view: book({ claims: [claim("c1", { dependentShots: ["s1-sh1"], links: [{ sourceId: "k1", relation: "supports" }, { sourceId: "yok", relation: "context" }] })] }) });
    await press(await screen.findByRole("button", { name: tr("video-stops.sources.count", { n: 2 }) }));
    expect(inCard().getAllByRole("link")).toHaveLength(1);
    expect(card().textContent).toContain(tr("research.dependents", { shots: "s1-sh1" }));
    expect((inCard().getByRole("button", { name: tr("research.status.excluded") }) as HTMLButtonElement).disabled).toBe(true);
    await press(inCard().getByRole("button", { name: tr("research.status.supported") }));
    expect(posts.at(-1)!.mutation).toEqual({ type: "review-claim", claimId: "c1", fingerprint: "b".repeat(64), status: "supported" });
    put(tr("research.statement"), "Daha açık ifade");
    put(tr("research.kind"), "estimate");
    put(`${tr("research.relation")}: Kaynak k1`, "context");
    expect(inCard().getByLabelText(`${tr("research.relation")}: yok`)).toBeTruthy();
    await press(inCard().getByRole("button", { name: tr("research.saveClaim") }));
    expect(posts.at(-1)!.mutation).toMatchObject({ type: "put-claim", claim: { id: "c1", statement: "Daha açık ifade", kind: "estimate", links: [{ sourceId: "k1", relation: "context" }, { sourceId: "yok", relation: "context" }] } });
    const form = inCard().getByRole("button", { name: tr("research.saveSource") }).closest("form")!;
    for (const [key, value] of [["sourceTitle", "Yeni"], ["url", "https://example.org/y"], ["excerpt", "a"], ["date", "b"], ["publisher", "c"], ["locator", "d"]] as const) put(tr(`research.${key}`), value, form);
    await reactAct(async () => void fireEvent.submit(form));
    expect(posts.at(-1)!.mutation).toMatchObject({ type: "put-source", source: { id: "k1", title: "Yeni", url: "https://example.org/y", excerpt: "a", date: "b", publisher: "c", locator: "d" } });
  });

  it("removes a link and records a sentence without an address", async () => {
    const { posts } = stop();
    await press(await screen.findByRole("button", { name: tr("video-stops.sources.one") }));
    await press(inCard().getByRole("button", { name: tr("video-stops.sources.unlink") }));
    expect(posts.at(-1)!.mutation).toMatchObject({ type: "put-claim", claim: { id: "c1", links: [] } });
    put(tr("research.kind"), "interpretation", inCard().getByRole("button", { name: tr("video-stops.sources.bare") }).closest("details")!);
    await press(inCard().getByRole("button", { name: tr("video-stops.sources.bare") }));
    expect(posts.at(-1)!.mutation).toEqual({ type: "put-claim", claim: { sceneId: "s1", quote: "Kahve yasaklandı. Halk içti.", statement: "Kahve yasaklandı. Halk içti.", kind: "interpretation", links: [] } });
  });

  it("keeps a rejected edit in the fields", async () => {
    stop({ write: () => Response.json({ error: "Olmaz" }, { status: 400 }) });
    await press(await screen.findByRole("button", { name: tr("video-stops.sources.one") }));
    put(tr("research.statement"), "Yazdığım");
    await press(inCard().getByRole("button", { name: tr("research.saveClaim") }));
    expect((inCard().getByLabelText(tr("research.statement")) as HTMLTextAreaElement).value).toBe("Yazdığım");
    const form = inCard().getByRole("button", { name: tr("research.saveSource") }).closest("form")!;
    put(tr("research.sourceTitle"), "Yazdığım başlık", form);
    await reactAct(async () => void fireEvent.submit(form));
    expect((within(form).getByLabelText(tr("research.sourceTitle")) as HTMLInputElement).value).toBe("Yazdığım başlık");
    await press(inCard().getByRole("button", { name: tr("video-stops.sources.unlink") }));
    expect((inCard().getByLabelText(tr("research.statement")) as HTMLTextAreaElement).value).toBe("Yazdığım");
  });

  it("keeps older records that belong to no scene and offers the rewrite only with an excerpt", async () => {
    stop({ view: book({ sources: [source("k1", { excerpt: "48 deneme." }), source("k9", { url: "bozuk adres" })], claims: [claim("c1", { sceneId: "eski", statement: "Silinen sahnenin iddiası" })] }) });
    expect(await screen.findByRole("button", { name: tr("video-stops.sources.rewrite") })).toBeTruthy();
    await press(rows()[0]!);
    const others = inCard().getByText(tr("video-stops.sources.others")).closest("details")!;
    expect(within(others).getByDisplayValue("Silinen sahnenin iddiası")).toBeTruthy();
    expect(within(others).getByRole("link", { name: "bozuk adres" })).toBeTruthy();
  });

  it("moves a removed scene's claim to the open sentence", async () => {
    const { posts } = stop({ view: book({ claims: [claim("c1", { sceneId: "eski", quote: "Eski cümle.", status: "stale", anchorCurrent: false })] }) });
    await settle();
    await press(rows()[1]!);
    await press(within(card()).getByRole("button", { name: tr("video-stops.sources.bind"), hidden: true }));
    expect(posts[0]!.mutation).toMatchObject({ claim: { id: "c1", sceneId: "s2", quote: "Sonra serbest oldu." } });
  });

  it("stays away when the records can't be read", async () => {
    for (const fetcher of [async () => Response.json({ error: "x" }, { status: 500 }), async () => Response.json({}), async () => { throw new Error("ağ"); }]) {
      vi.stubGlobal("fetch", vi.fn(fetcher));
      renderIn(<ScriptStop data={makeData(makeState({ script: { scenes: SCENES } }))} busy={false} act={vi.fn()} />);
      await settle();
      await press(rows()[0]!);
      expect(card()).toBeNull();
      cleanup();
    }
    const { fetcher } = stop({ busy: true });
    await settle();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
