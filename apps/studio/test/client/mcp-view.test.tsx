// @vitest-environment happy-dom
import type { McpStatus, McpTest } from "@ys/pipeline/service";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { McpView } from "../../src/app/settings/mcp/mcp-view.tsx";
import { en, json, renderIn, tr } from "./fixtures.tsx";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const at = new Date().toISOString();
const status = (over: Partial<McpStatus> = {}): McpStatus => ({
  lastTest: null,
  clients: [{ id: "claude", state: "missing" }, { id: "codex", state: "unknown" }],
  http: { port: 8765, listening: false },
  lastUse: null,
  skills: { total: 9, installed: 0, stale: 0, agents: [] },
  install: { root: "/proje", windows: false },
  ...over,
});
const good: McpTest = { ok: true, tools: ["episode_list", "work_run", "yeni_arac"], ms: 900, at };
const part = (name: string) => document.querySelector(`[data-part="${name}"]`) as HTMLElement;
const commands = (name: string) => [...part(name).querySelectorAll("pre")].map((pre) => pre.textContent);
const testButton = () => screen.getByRole("button", { name: tr("mcp.test") });

describe("McpView", () => {
  it("hiç kurulum yokken ne yapılacağını söyler; Nasıl eklenir o programın komutuna götürür", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    renderIn(<McpView initial={status()} />);
    expect(part("eklenmemis").textContent).toBe(tr("mcp.none"));
    expect(part("durum").textContent).toContain(tr("mcp.server.never"));
    expect(part("durum").textContent).toContain(tr("mcp.lastUse.none"));
    expect(part("http-acik")).toBeNull();
    expect(commands("kurulum")[0]).toBe("claude mcp add --scope user ai-video-factory -- pnpm --silent --dir /proje mcp");
    fireEvent.click(screen.getByRole("button", { name: tr("mcp.howFor", { name: tr("mcp.client.codex") }) }));
    expect(commands("kurulum")[0]).toBe("codex mcp add ai_video_factory -- pnpm --silent --dir /proje mcp");
    expect(scroll).toHaveBeenCalled();
    expect(document.activeElement).toBe(part("kurulum"));
    expect(part("skiller").textContent).toContain(tr("mcp.skills.missing", { total: 9, installed: 0, stale: 0 }));
    expect(commands("skiller")).toEqual(["pnpm --dir /proje ys skills avf install --agent claude,codex"]);
    expect(part("araclar").textContent).toContain(tr("mcp.tools.empty"));
  });

  it("program seçimi ve izinler komutu değiştirir", () => {
    renderIn(<McpView initial={status()} />, "en");
    const setup = within(part("kurulum"));
    fireEvent.click(setup.getByRole("radio", { name: en("mcp.client.cursor") }));
    expect(part("kurulum").textContent).toContain(en("mcp.step.cursor"));
    expect(commands("kurulum")[0]).toContain('"mcpServers"');
    fireEvent.click(setup.getByRole("radio", { name: en("mcp.client.other") }));
    expect(part("kurulum").textContent).toContain(en("mcp.step.other"));
    fireEvent.click(setup.getByRole("radio", { name: en("mcp.client.claude") }));
    fireEvent.change(setup.getByLabelText(en("mcp.permissions.budget")), { target: { value: "3" } });
    fireEvent.change(setup.getByLabelText(en("mcp.permissions.dirs")), { target: { value: "/a\n/b" } });
    fireEvent.click(setup.getByRole("radio", { name: en("mcp.permissions.tr"), hidden: true }));
    expect(commands("kurulum")[0]).toBe("claude mcp add --scope user ai-video-factory -e YS_MCP_MAX_BUDGET_USD=3 -e YS_MCP_ALLOWED_DIRS=/a:/b -e YS_MCP_LOCALE=tr -- pnpm --silent --dir /proje mcp");
    expect(commands("adresle")[0]).toContain(`YS_MCP_HTTP_TOKEN="${en("mcp.byAddress.placeholder")}"`);
  });

  it("eklenmiş durum: varsayılan sekme eksik program, son kullanım, adresle bağlantı ve güncel skill", () => {
    renderIn(<McpView initial={status({
      clients: [{ id: "claude", state: "added" }, { id: "codex", state: "other-folder" }],
      lastUse: { client: "claude-code", tool: "episode_list", ok: true, at },
      http: { port: 9000, listening: true },
      skills: { total: 9, installed: 9, stale: 0, agents: ["claude"] },
      lastTest: good,
    })} />);
    expect(part("eklenmemis")).toBeNull();
    expect(commands("kurulum")[0]).toContain("codex mcp add");
    expect(part("son-kullanan").textContent).toContain("Claude Code, ");
    expect(part("son-kullanan").textContent).toContain(tr("mcp.tool.episode_list"));
    expect(part("son-kullanan").textContent).not.toContain(tr("mcp.lastUse.failed"));
    expect(part("http-acik").textContent).toBe(tr("mcp.http.on", { port: 9000 }));
    expect(part("skiller").querySelector("pre")).toBeNull();
    expect(part("durum").textContent).toContain(tr("mcp.server.ok", { n: 3 }));
    expect(screen.getByRole("button", { name: tr("mcp.tools", { n: 3 }) })).toBeTruthy();
    const row = (name: string) => document.querySelector(`[data-tool="${name}"]`)!.textContent;
    expect(row("work_run")).toContain(tr("mcp.tools.spends"));
    expect(row("episode_list")).not.toContain(tr("mcp.tools.spends"));
    expect(row("yeni_arac")).toContain("yeni_arac");
  });

  it("tanınmayan program, başarısız kullanım, eski ve eksik skill, başarısız deneme", () => {
    renderIn(<McpView initial={status({
      lastUse: { client: "baska-program", tool: "yeni_arac", ok: false, at },
      skills: { total: 9, installed: 9, stale: 1, agents: ["codex"] },
      lastTest: { ok: false, tools: [], ms: 1, at, error: "Cannot find module" },
    })} />);
    expect(part("son-kullanan").textContent).toContain("baska-program");
    expect(part("son-kullanan").textContent).toContain(tr("mcp.lastUse.failed"));
    expect(part("skiller").textContent).toContain(tr("mcp.skills.stale", { total: 9, installed: 9, stale: 1 }));
    expect(commands("skiller")[0]).toContain("--agent codex");
    expect(part("durum").textContent).toContain("Cannot find module");
    cleanup();
    renderIn(<McpView initial={status({
      lastUse: { client: "", tool: "work_run", ok: true, at },
      skills: { total: 9, installed: 2, stale: 0, agents: ["codex"] },
      lastTest: { ok: false, tools: [], ms: 1, at, timedOut: true },
    })} />);
    expect(part("son-kullanan").textContent).toContain(tr("mcp.lastUse.unknownName"));
    expect(part("skiller").textContent).toContain(tr("mcp.skills.some", { total: 9, installed: 2, stale: 0 }));
    expect(part("durum").textContent).toContain(tr("mcp.server.timeout"));
  });

  it("Dene: sürerken söyler, sonucu gösterir ve durumu yeniler", async () => {
    let release!: (res: Response) => void;
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn((url: string) => {
      calls.push(url);
      if (url === "/api/mcp/test") return new Promise<Response>((done) => { release = done; });
      return Promise.resolve(json(status({ lastTest: good, lastUse: { client: "codex-mcp-client", tool: "work_run", ok: true, at } })));
    }));
    renderIn(<McpView initial={status()} />);
    fireEvent.click(testButton());
    expect(part("durum").textContent).toContain(tr("mcp.testing"));
    release(json(good));
    await waitFor(() => expect(part("son-kullanan").textContent).toContain("Codex, "));
    expect(part("durum").textContent).toContain(tr("mcp.server.ok", { n: 3 }));
    expect(calls).toEqual(["/api/mcp/test", "/api/mcp"]);
  });

  it("Dene: yenileme başarısızsa sonuç kalır; hata cevabı ve ulaşılamayan Stüdyo yazılır", async () => {
    let answer: (url: string) => Promise<Response> = async (url) => (url === "/api/mcp" ? new Response("", { status: 500 }) : json(good));
    vi.stubGlobal("fetch", vi.fn((url: string) => answer(url)));
    renderIn(<McpView initial={status()} />);
    fireEvent.click(testButton());
    await waitFor(() => expect(part("durum").textContent).toContain(tr("mcp.server.ok", { n: 3 })));
    answer = async () => new Response(JSON.stringify({ error: "Bir deneme zaten sürüyor." }), { status: 409 });
    await waitFor(() => expect((testButton() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(testButton());
    await waitFor(() => expect(part("durum").textContent).toContain("Bir deneme zaten sürüyor."));
    answer = async () => { throw new Error("yok"); };
    await waitFor(() => expect((testButton() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(testButton());
    await waitFor(() => expect(part("durum").textContent).toContain(tr("mcp.offline")));
  });
});
