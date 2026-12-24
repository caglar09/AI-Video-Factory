import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { CodexSession } from "../src/codex-server.ts";
import type { AcpChild, AcpSpawn } from "../src/acp.ts";

function fakeCodex(opts: { missingConfig?: boolean; failed?: boolean; tool?: boolean } = {}) {
  const received: { method?: string; params?: Record<string, unknown> }[] = [];
  const spawn: AcpSpawn = () => {
    const child = new EventEmitter() as EventEmitter & AcpChild;
    const stdout = new EventEmitter();
    const stderr = new EventEmitter();
    const send = (value: object) => stdout.emit("data", `${JSON.stringify(value)}\n`);
    Object.assign(child, { stdout, stderr, kill: () => undefined, stdin: { write: (line: string) => {
      const m = JSON.parse(line) as { id?: number; method?: string; params?: Record<string, unknown> };
      received.push(m);
      if (!m.id) return;
      setImmediate(() => {
        const result = m.method === "config/read" ? (opts.missingConfig ? { config: {} } : { config: { mcp_servers: { example: {} } } })
          : m.method === "thread/start" ? { thread: { id: "thread" } }
          : m.method === "turn/start" ? { turn: { id: "turn" } } : {};
        send({ id: m.id, result });
        if (m.method === "turn/start") {
          if (opts.tool) send({ method: "item/started", params: { item: { type: "commandExecution" } } });
          else if (opts.failed) send({ method: "turn/completed", params: { turn: { status: "failed", error: { message: "model_not_found token=secret" } } } });
          else {
            send({ method: "item/completed", params: { item: { type: "agentMessage", text: '{"ok":true}' } } });
            send({ method: "turn/completed", params: { turn: { status: "completed" } } });
          }
        }
      });
    } } });
    return child;
  };
  return { spawn, received };
}

describe("Codex uygulama sunucusu", () => {
  it("MCP listesi okunamazsa kapalı kalır", async () => {
    await expect(CodexSession.open("gpt-6.1-terra", "low", fakeCodex({ missingConfig: true }).spawn)).rejects.toThrow("configuration unavailable");
  });
  it("araç çağrısını reddeder ve model hatasının güvenli kodunu korur", async () => {
    const tool = await CodexSession.open("gpt-6.1-terra", "low", fakeCodex({ tool: true }).spawn);
    await expect(tool.prompt([{ type: "text", text: "soru" }])).rejects.toThrow("agent tried to use a tool");
    await tool.close();
    const fail = await CodexSession.open("gpt-6.1-terra", "low", fakeCodex({ failed: true }).spawn);
    await expect(fail.prompt([{ type: "text", text: "soru" }])).rejects.toThrow("model_not_found");
    await fail.close();
  });

  it("araçları ve sunucuları kapalı, geçici oturumda metin ve görsel gönderir", async () => {
    const fake = fakeCodex();
    const session = await CodexSession.open("gpt-6.1-terra", "medium", fake.spawn);
    const result = await session.prompt([{ type: "text", text: "soru" }, { type: "image", mimeType: "image/png", data: "eA==" }]);
    expect(result).toEqual({ text: '{"ok":true}', stopReason: "end_turn" });
    const start = fake.received.find((m) => m.method === "thread/start")!.params!;
    expect(start).toMatchObject({ model: "gpt-6.1-terra", ephemeral: true, environments: [], dynamicTools: [], approvalPolicy: "never", config: { "features.shell_tool": false, mcp_servers: { example: { enabled: false } } } });
    const turn = fake.received.find((m) => m.method === "turn/start")!.params!;
    expect(turn).toMatchObject({ effort: "medium", input: [{ type: "text", text: "soru" }, { type: "image", url: "data:image/png;base64,eA==" }] });
    await session.close();
  });
});

it("kayıtlı Codex ACP seçimini aynı modelle uygulama sunucusuna yönlendirir", async () => {
  const { runStructured } = await import("../src/runner.ts");
  const { CODEX_BACKEND } = await import("@ys/core");
  const { z } = await import("zod");
  const fake = fakeCodex();
  const result = await runStructured({ name: "asset-planner:character", model: "acp:codex:gpt-6.1-terra", system: "sistem", prompt: "soru", schema: z.object({ ok: z.boolean() }) }, {
    acp: [{ ...CODEX_BACKEND, models: [{ id: "gpt-6.1-terra", name: "Terra" }] }],
    acpSpawn: fake.spawn,
    codexSpawn: fake.spawn,
  });
  expect(result.data).toEqual({ ok: true });
  expect(fake.received.some((m) => m.method === "thread/start")).toBe(true);
});
