import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  formatText,
  openaiSecretKey,
  parseOpenAiChoice,
  resetRuntimeEnv,
  setRuntimeEnv,
  type OpenAiProviderConfig,
} from "@ys/core";
import {
  AgentError,
  clearOpenAiJsonSchemaCache,
  computeOpenAiChatCost,
  runStructured,
} from "../src/index.ts";

const Schema = z.object({ title: z.string(), n: z.number().int() });

const ollama = (overrides: Partial<OpenAiProviderConfig> = {}): OpenAiProviderConfig => ({
  id: "ollama",
  label: "Ollama Local",
  baseUrl: "http://localhost:11434/v1",
  enabled: true,
  capabilities: { chat: true },
  models: { chat: ["qwen:7b", "llama3.1:8b"] },
  billing: { kind: "free" },
  qualityPrior: 0.8,
  ...overrides,
});

const remotePaid = (overrides: Partial<OpenAiProviderConfig> = {}): OpenAiProviderConfig => ({
  id: "openai-chat",
  label: "OpenAI Paid",
  baseUrl: "https://api.openai.com",
  enabled: true,
  capabilities: { chat: true },
  models: { chat: ["gpt-4o"] },
  billing: { kind: "paid", chatInputPer1M: 2_000_000, chatOutputPer1M: 8_000_000 },
  qualityPrior: 0.9,
  ...overrides,
});

const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

function fakeFetch(handler: (url: string, init: RequestInit, index: number) => Response | Promise<Response>) {
  const calls: { url: string; body: Record<string, unknown>; headers: Record<string, string> }[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const idx = calls.length;
    const rawHeaders = (init?.headers ?? {}) as Record<string, string>;
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ url: String(input), body, headers: rawHeaders });
    return handler(String(input), init ?? {}, idx);
  }) as typeof fetch;
  return { fetch: fn, calls };
}

afterEach(() => {
  clearOpenAiJsonSchemaCache();
  resetRuntimeEnv();
  vi.useRealTimers();
});

describe("OpenAI-compatible chat backend (runOpenAi)", () => {
  it("succeeds with json_schema, handles colons in model id, omits tools, and attaches auth only when keyed", async () => {
    expect(parseOpenAiChoice("openai:ollama:qwen:7b")).toEqual({ instanceId: "ollama", model: "qwen:7b" });
    const logs: string[] = [];

    // 1. Key yokken Authorization başlığı gönderilmez; model id ilk iki iki noktadan ayrılır.
    const f1 = fakeFetch(() => jsonRes({ choices: [{ message: { content: '{"title":"Ok","n":4}' } }] }));
    const r1 = await runStructured(
      {
        name: "vector-designer:character",
        model: "openai:ollama:qwen:7b",
        system: "SYS",
        prompt: "PROMPT",
        schema: Schema,
      },
      {
        openaiProviders: [ollama()],
        openAiOptions: { fetchFn: f1.fetch },
        log: (m) => logs.push(m),
      },
    );

    expect(r1).toMatchObject({
      data: { title: "Ok", n: 4 },
      name: "vector-designer:character",
      costUsd: 0,
      model: "openai:ollama:qwen:7b",
    });
    expect(logs.at(-1)).toContain("Ollama Local");
    expect(f1.calls[0]!.url).toBe("http://localhost:11434/v1/chat/completions");
    expect(f1.calls[0]!.headers.Authorization).toBeUndefined();
    expect(f1.calls[0]!.body.tools).toBeUndefined();
    expect(f1.calls[0]!.body.model).toBe("qwen:7b");
    expect(f1.calls[0]!.body.response_format).toEqual({
      type: "json_schema",
      json_schema: {
        name: "vector-designer_character",
        strict: false,
        schema: expect.objectContaining({ type: "object", required: ["title", "n"] }),
      },
    });

    // Yalın model adı (ör. YS_MODEL_FAST=cx/x) etkin tek OpenAI uyumlu örnekte varsa Claude'a değil oraya gider.
    const f0 = fakeFetch(() => jsonRes({ choices: [{ message: { content: '{"title":"Ok","n":1}' } }] }));
    const r0 = await runStructured(
      { name: "director", model: "qwen:7b", system: "S", prompt: "P", schema: Schema },
      { openaiProviders: [ollama()], openAiOptions: { fetchFn: f0.fetch } },
    );
    expect(r0.model).toBe("openai:ollama:qwen:7b");

    // Varsayılanlı alanlar strict:false ile JSON Schema required dışında kalır ve Zod tarafından doldurulur.
    const SchemaWithDefault = z.object({ title: z.string(), count: z.number().int().default(3) });
    const fDef = fakeFetch(() => jsonRes({ choices: [{ message: { content: '{"title":"Def"}' } }] }));
    const rDef = await runStructured(
      { name: "director", model: "openai:ollama:qwen:7b", system: "SYS", prompt: "P", schema: SchemaWithDefault },
      { openaiProviders: [ollama()], openAiOptions: { fetchFn: fDef.fetch } },
    );
    expect(rDef.data).toEqual({ title: "Def", count: 3 });
    expect(fDef.calls[0]!.body.response_format).toMatchObject({
      json_schema: { strict: false, schema: expect.objectContaining({ required: ["title"] }) },
    });
    const sentMsgs = f1.calls[0]!.body.messages as { role: string; content: string }[];
    expect(sentMsgs[0]!.role).toBe("system");
    expect(sentMsgs[0]!.content).toContain("SYS");
    expect(sentMsgs[0]!.content).toContain("Do not use any tools");
    expect(sentMsgs[1]).toEqual({ role: "user", content: "PROMPT" });

    // 2. Anahtar varken Authorization eklenir ve modelOverride ile seçilebilir.
    setRuntimeEnv({ [openaiSecretKey("openai-chat")]: "sk-chat-key" });
    const f2 = fakeFetch(() =>
      jsonRes({
        choices: [{ message: { content: '{"title":"Paid","n":2}' } }],
        usage: { prompt_tokens: 1500, completion_tokens: 500 },
      }),
    );
    const r2 = await runStructured(
      {
        name: "director",
        model: "claude-sonnet-5-5",
        modelOverride: "openai:openai-chat:gpt-4o",
        system: "SYS",
        prompt: "P",
        schema: Schema,
      },
      {
        openaiProviders: [remotePaid()],
        openAiOptions: {
          fetchFn: f2.fetch,
          resolveHost: async () => ["104.18.7.192"],
        },
      },
    );
    expect(f2.calls[0]!.headers.Authorization).toBe("Bearer sk-chat-key");
    expect(r2.costUsd).toBeCloseTo(0.007, 8);
    expect(r2.model).toBe("openai:openai-chat:gpt-4o");
  });

  it("falls back on 400/422 response_format errors, embeds schema in prompt, and caches per instance+model", async () => {
    const f1 = fakeFetch((_u, _i, idx) =>
      idx === 0
        ? jsonRes({ error: { message: "Unsupported parameter: 'response_format' json_schema" } }, 400)
        : jsonRes({ choices: [{ message: { content: '{"title":"Fallback","n":1}' } }] }),
    );
    const r1 = await runStructured(
      { name: "!!!", model: "openai:ollama:llama3.1:8b", system: "S", prompt: "P", schema: Schema },
      { openaiProviders: [ollama()], openAiOptions: { fetchFn: f1.fetch } },
    );
    expect(r1.data).toEqual({ title: "Fallback", n: 1 });
    expect(f1.calls).toHaveLength(2);
    expect(f1.calls[0]!.body.response_format).toBeDefined();
    expect(f1.calls[1]!.body.response_format).toBeUndefined();
    const fallbackMsgs = f1.calls[1]!.body.messages as { role: string; content: string }[];
    expect(fallbackMsgs[1]!.content).toContain("JSON Schema");

    // İkinci çağrı süreç önbelleğinden hatırlayıp baştan response_format olmadan gider.
    const f2 = fakeFetch(() => jsonRes({ choices: [{ message: { content: '{"title":"Cached","n":2}' } }] }));
    const r2 = await runStructured(
      { name: "director", model: "openai:ollama:llama3.1:8b", system: "S", prompt: "P", schema: Schema },
      { openaiProviders: [ollama()], openAiOptions: { fetchFn: f2.fetch } },
    );
    expect(r2.data).toEqual({ title: "Cached", n: 2 });
    expect(f2.calls).toHaveLength(1);
    expect(f2.calls[0]!.body.response_format).toBeUndefined();

    // 422 json_schema, 400 "Unsupported parameter" ve 400 "strict" hataları fallback tetikler; baseUrl değişince cache sıfırdan başlar.
    const f422 = fakeFetch((_u, _i, idx) =>
      idx === 0
        ? jsonRes({ detail: "json_schema unsupported" }, 422)
        : jsonRes({ choices: [{ message: { content: '{"title":"422ok","n":9}' } }] }),
    );
    const r422 = await runStructured(
      { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema },
      { openaiProviders: [ollama()], openAiOptions: { fetchFn: f422.fetch } },
    );
    expect(r422.data).toEqual({ title: "422ok", n: 9 });

    // Aynı instance+model için farklı baseUrl verildiğinde response_format yeniden denenir ve Unsupported parameter yakalanır.
    const fBase = fakeFetch((_u, _i, idx) =>
      idx === 0
        ? jsonRes({ error: { message: "Unsupported parameter" } }, 400)
        : jsonRes({ choices: [{ message: { content: '{"title":"NewBase","n":3}' } }] }),
    );
    const rBase = await runStructured(
      { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema },
      { openaiProviders: [ollama({ baseUrl: "http://127.0.0.1:11435" })], openAiOptions: { fetchFn: fBase.fetch } },
    );
    expect(rBase.data).toEqual({ title: "NewBase", n: 3 });
    expect(fBase.calls[0]!.body.response_format).toBeDefined();
    expect(fBase.calls[1]!.body.response_format).toBeUndefined();

    // 400 şema bağlamlı "strict" mesajı fallback tetikler; ilgisiz "strict" mesajı tetiklemez.
    const fStrict = fakeFetch((_u, _i, idx) =>
      idx === 0
        ? jsonRes({ error: { message: "Invalid schema strict option" } }, 400)
        : jsonRes({ choices: [{ message: { content: '{"title":"StrictOk","n":4}' } }] }),
    );
    const rStrict = await runStructured(
      { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema },
      { openaiProviders: [ollama({ baseUrl: "http://127.0.0.1:11436" })], openAiOptions: { fetchFn: fStrict.fetch } },
    );
    expect(rStrict.data).toEqual({ title: "StrictOk", n: 4 });

    const fStrictPolicy = fakeFetch(() => jsonRes({ error: { message: "strict content policy rejected" } }, 400));
    await expect(
      runStructured(
        { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema },
        { openaiProviders: [ollama({ baseUrl: "http://127.0.0.1:11437" })], openAiOptions: { fetchFn: fStrictPolicy.fetch } },
      ),
    ).rejects.toMatchObject({ transient: false });
    expect(fStrictPolicy.calls).toHaveLength(1);

    clearOpenAiJsonSchemaCache();
    const f400Other = fakeFetch(() => new Response("prompt: TOP_SECRET_PROMPT bad syntax", { status: 400 }));
    const err400 = await runStructured(
      { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema },
      { openaiProviders: [ollama()], openAiOptions: { fetchFn: f400Other.fetch } },
    ).catch((e) => e);
    expect(err400).toBeInstanceOf(AgentError);
    expect(err400.transient).toBe(false);
    expect(formatText("en", err400.text)).not.toContain("TOP_SECRET_PROMPT");

    const f400JsonOther = fakeFetch(() => jsonRes({ error: { message: "bad model param" } }, 400));
    await expect(
      runStructured(
        { name: "", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema },
        { openaiProviders: [ollama()], openAiOptions: { fetchFn: f400JsonOther.fetch } },
      ),
    ).rejects.toMatchObject({ transient: false });
    expect(f400JsonOther.calls[0]!.body.response_format).toMatchObject({
      json_schema: { name: "output" },
    });
  });

  it("runs up to 2 correction turns after invalid JSON or schema mismatch, preserves accumulated cost, and fails after exhaustion", async () => {
    const fOk = fakeFetch((_u, _i, idx) => {
      if (idx === 0) return jsonRes({ choices: [{ message: { content: "not valid json" } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } });
      if (idx === 1) return jsonRes({ choices: [{ message: { content: '{"title": 123}' } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } });
      return jsonRes({ choices: [{ message: { content: '```json\n{"title":"Fixed","n":5}\n```' } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } });
    });

    const fixed = await runStructured(
      { name: "director", model: "openai:openai-chat:gpt-4o", system: "S", prompt: "P", schema: Schema },
      {
        openaiProviders: [remotePaid()],
        openAiOptions: { fetchFn: fOk.fetch, resolveHost: async () => ["104.18.7.192"] },
      },
    );
    expect(fixed.data).toEqual({ title: "Fixed", n: 5 });
    expect(fOk.calls).toHaveLength(3);
    const thirdTurnMsgs = fOk.calls[2]!.body.messages as { role: string; content: string }[];
    expect(thirdTurnMsgs.map((m) => m.role)).toEqual(["system", "user", "assistant", "user", "assistant", "user"]);
    expect(thirdTurnMsgs[3]!.content).toContain("Your answer could not be used");
    // 3 tur * (1000 * $2 + 100 * $8) / 1M = 3 * 0.0028 = 0.0084
    expect(fixed.costUsd).toBeCloseTo(0.0084, 8);

    // 2 düzeltme turu sonrası hâlâ Zod/JSON hatasıysa AgentError(transient=false) döner ve harcanan maliyet korunur.
    const fExhaust = fakeFetch(() =>
      jsonRes({ choices: [{ message: { content: null } }], usage: { prompt_tokens: 500, completion_tokens: 50 } }),
    );
    const errExhaust = await runStructured(
      { name: "director", model: "openai:openai-chat:gpt-4o", system: "S", prompt: "P", schema: Schema },
      {
        openaiProviders: [remotePaid()],
        openAiOptions: { fetchFn: fExhaust.fetch, resolveHost: async () => ["104.18.7.192"] },
      },
    ).catch((e) => e);
    expect(fExhaust.calls).toHaveLength(3);
    expect(errExhaust).toBeInstanceOf(AgentError);
    expect(errExhaust.transient).toBe(false);
    expect(errExhaust.costUsd).toBeCloseTo(3 * ((500 * 2 + 50 * 8) / 1_000_000), 8);
  });

  it("retries 408, 429, 5xx, and network errors (2 retries), and maps images to data URLs", async () => {
    vi.useFakeTimers();
    const fRetry = fakeFetch((_u, _i, idx) => {
      if (idx === 0) return new Response("prompt: HIDE_ME rate limit", { status: 429 });
      if (idx === 1) return Promise.reject(new Error("ECONNRESET"));
      return jsonRes({ choices: [{ message: { content: '{"title":"AfterRetry","n":7}' } }] });
    });

    const events: string[] = [];
    const pending = runStructured(
      {
        name: "frame-inspector",
        model: "openai:ollama:qwen:7b",
        system: "S",
        prompt: "Inspect",
        images: [{ data: new Uint8Array([1, 2, 3]), mimeType: "image/png" }],
        schema: Schema,
      },
      {
        openaiProviders: [ollama()],
        openAiOptions: { fetchFn: fRetry.fetch },
        onEvent: (e) => events.push(e.type),
      },
    );
    await vi.advanceTimersByTimeAsync(2000);
    await vi.advanceTimersByTimeAsync(5000);
    const res = await pending;

    expect(res.data).toEqual({ title: "AfterRetry", n: 7 });
    expect(fRetry.calls).toHaveLength(3);
    expect(events).toEqual(["start", "retry", "start", "retry", "start", "done"]);
    const userMsg = (fRetry.calls[0]!.body.messages as { role: string; content: unknown[] }[])[1]!;
    expect(userMsg.content).toEqual([
      { type: "image_url", image_url: { url: "data:image/png;base64,AQID" } },
      { type: "text", text: "Inspect" },
    ]);

    // SSRF / izin verilmeyen uzak anahtar veya bozuk JSON geçici değildir (retry yapılmaz).
    const fNonTransient = fakeFetch(() => jsonRes({ not: "valid" }, 200));
    await expect(
      runStructured(
        {
          name: "director",
          model: "openai:remote-blocked:m1",
          system: "S",
          prompt: "P",
          schema: Schema,
        },
        {
          openaiProviders: [ollama({ id: "remote-blocked", baseUrl: "https://evil.example.com", models: { chat: ["m1"] } })],
          openAiOptions: { fetchFn: fNonTransient.fetch },
        },
      ),
    ).rejects.toMatchObject({ transient: false });

    const fBadJson = fakeFetch(() => new Response("{bad", { status: 200 }));
    await expect(
      runStructured(
        { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema },
        { openaiProviders: [ollama()], openAiOptions: { fetchFn: fBadJson.fetch } },
      ),
    ).rejects.toMatchObject({ transient: false, text: { key: "gw.openai.badJson" } });

    // TypeError (ağ hatası) geçicidir; string veya bilinmeyen Error geçici değildir.
    await expect(
      runStructured(
        { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema },
        { openaiProviders: [ollama()], openAiOptions: { fetchFn: fakeFetch(() => Promise.reject("boom")).fetch } },
      ),
    ).rejects.toMatchObject({ transient: false });

    vi.useFakeTimers();
    const fTypeErr = fakeFetch((_u, _i, idx) =>
      idx === 0
        ? Promise.reject(new TypeError("fetch failed"))
        : jsonRes({ choices: [{ message: { content: '{"title":"OkTypeErr","n":1}' } }] }),
    );
    const pTypeErr = runStructured(
      { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema },
      { openaiProviders: [ollama()], openAiOptions: { fetchFn: fTypeErr.fetch } },
    );
    await vi.advanceTimersByTimeAsync(2000);
    expect((await pTypeErr).data.n).toBe(1);
    vi.useRealTimers();

    // 408 Request Timeout geçicidir (retry yapılır).
    vi.useFakeTimers();
    const f408 = fakeFetch((_u, _i, idx) =>
      idx === 0
        ? new Response("request timeout", { status: 408 })
        : jsonRes({ choices: [{ message: { content: '{"title":"Ok408","n":8}' } }] }),
    );
    const p408 = runStructured(
      { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema },
      { openaiProviders: [ollama()], openAiOptions: { fetchFn: f408.fetch } },
    );
    await vi.advanceTimersByTimeAsync(2000);
    expect((await p408).data).toEqual({ title: "Ok408", n: 8 });
    vi.useRealTimers();
  });

  it("handles caller abort, timeout, missing instance/invalid override, and usage cost edge cases", async () => {
    // İptal ve timeout
    const controller = new AbortController();
    controller.abort(new Error("user cancelled"));
    await expect(
      runStructured(
        { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema, signal: controller.signal },
        { openaiProviders: [ollama()] },
      ),
    ).rejects.toThrow("user cancelled");

    const fHang = fakeFetch((_u, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    });
    vi.useFakeTimers();
    setRuntimeEnv({ YS_AGENT_TIMEOUT_MS: "10000" });
    const timed = runStructured(
      { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema },
      { openaiProviders: [ollama()], openAiOptions: { fetchFn: fHang.fetch } },
    );
    const timedAssert = expect(timed).rejects.toMatchObject({ transient: true, text: { key: "agent.timeout" } });
    for (const ms of [10_000, 2_000, 10_000, 5_000, 10_000]) {
      await vi.advanceTimersByTimeAsync(ms);
    }
    await timedAssert;
    vi.useRealTimers();

    // İptal sinyalinin çağrı ortasında tetiklenmesi ve geçersiz override/eksik örnek hataları
    const midAbort = new AbortController();
    const fMid = fakeFetch((_u, init) => {
      midAbort.abort();
      return Promise.reject(init.signal?.reason ?? new Error("mid"));
    });
    await expect(
      runStructured(
        { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema, signal: midAbort.signal },
        { openaiProviders: [ollama()], openAiOptions: { fetchFn: fMid.fetch } },
      ),
    ).rejects.toThrow();

    const syntheticSignal = {
      aborted: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as AbortSignal;
    const fMidNoReason = fakeFetch(() => {
      (syntheticSignal as { aborted: boolean }).aborted = true;
      return Promise.reject(new Error("aborted without reason"));
    });
    await expect(
      runStructured(
        { name: "director", model: "openai:ollama:qwen:7b", system: "S", prompt: "P", schema: Schema, signal: syntheticSignal },
        { openaiProviders: [ollama()], openAiOptions: { fetchFn: fMidNoReason.fetch } },
      ),
    ).rejects.toMatchObject({ text: { key: "err.work.cancelled" } });

    await expect(
      runStructured(
        { name: "director", model: "openai:missing:m1", system: "S", prompt: "P", schema: Schema },
        { openaiProviders: [ollama()] },
      ),
    ).rejects.toMatchObject({ text: { key: "agent.openaiMissing" } });

    await expect(
      runStructured(
        { name: "director", model: "claude-sonnet-5-5", modelOverride: "openai:ollama:not-listed", system: "S", prompt: "P", schema: Schema },
        { openaiProviders: [ollama()] },
      ),
    ).rejects.toMatchObject({ text: { key: "agent.modelOverrideInvalid" } });

    // Maliyet hesaplama sınır durumları
    expect(computeOpenAiChatCost({ kind: "free" }, { prompt_tokens: 100, completion_tokens: 50 })).toBe(0);
    expect(computeOpenAiChatCost({ kind: "paid" })).toBe(0);
    expect(computeOpenAiChatCost({ kind: "paid" }, { prompt_tokens: -5, completion_tokens: Number.NaN })).toBe(0);
    expect(
      computeOpenAiChatCost({ kind: "paid", chatInputPer1M: 1_000_000, chatOutputPer1M: 2_000_000 }, { prompt_tokens: 500_000, completion_tokens: 250_000 }),
    ).toBeCloseTo(1.0, 8);
  });
});
