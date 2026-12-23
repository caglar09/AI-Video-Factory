import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { EpisodeRepo } from "@ys/pipeline/light";
import { FsAssetStore } from "@ys/storage";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/server.ts";

let rootDir: string;
beforeEach(() => { rootDir = mkdtempSync(join(tmpdir(), "ys-mcp-activity-")); });
afterEach(() => rmSync(rootDir, { recursive: true, force: true }));

function makeServer() {
  const store = new FsAssetStore(join(rootDir, ".data", "assets"));
  return createMcpServer({ rootDir, store, repo: new EpisodeRepo(store), ledgerSnapshot: async () => ({ entries: [] }) } as unknown as Parameters<typeof createMcpServer>[0]);
}
async function connect() {
  const server = makeServer();
  const client = new Client({ name: "claude-code", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(b), client.connect(a)]);
  return client;
}
const dir = () => join(rootDir, ".data", "mcp", "activity");
const records = () => readdirSync(dir()).map((name) => JSON.parse(readFileSync(join(dir(), name), "utf8")));

describe("MCP oturum kaydı", () => {
  it("program, araç, zaman ve sonuç yazılır; girdi ve cevap yazılmaz", async () => {
    const client = await connect();
    await client.callTool({ name: "episode_list", arguments: { q: "gizli-arama-metni" } });
    expect(records()).toEqual([{ client: "claude-code", tool: "episode_list", ok: true, at: expect.any(String) }]);
    const failed = await client.callTool({ name: "episode_show", arguments: { episodeId: "yok-boyle-bir-bolum" } });
    expect(failed.isError).toBe(true);
    expect(records()).toEqual([{ client: "claude-code", tool: "episode_show", ok: false, at: expect.any(String) }]);
    expect(readFileSync(join(dir(), readdirSync(dir())[0]!), "utf8")).not.toMatch(/yok-boyle|gizli-arama/);
    // İkinci oturum kendi dosyasına yazar.
    await (await connect()).callTool({ name: "bank_list", arguments: {} });
    expect(readdirSync(dir())).toHaveLength(2);
    await client.close();
  });

  it("adını bildirmeyen istemcinin çağrısı adsız yazılır", async () => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    await makeServer().connect(b);
    const answer = new Promise((done) => { a.onmessage = done; });
    await a.start();
    await a.send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "episode_list", arguments: {} } });
    await answer;
    expect(records()).toEqual([{ client: "", tool: "episode_list", ok: true, at: expect.any(String) }]);
  });

  it("kayıt yazılamazsa araç çağrısı etkilenmez", async () => {
    mkdirSync(join(rootDir, ".data"), { recursive: true });
    writeFileSync(join(rootDir, ".data", "mcp"), "klasör değil");
    const client = await connect();
    const result = await client.callTool({ name: "episode_list", arguments: {} });
    expect(result.isError).toBeFalsy();
    await client.close();
  });
});
