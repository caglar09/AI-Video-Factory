import { agentAttemptObserver } from "./attempt-events.ts";
import { failurePrompts, safeFailureRaw } from "@ys/core/failure-context";
import { query, type Options, type SDKResultMessage, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { AGENT_ROLES, acpAllowed, acpCommandLine, CODEX_BACKEND, cleanModelSettings, failureDiagnostic, fallbackChain, safeErrorText, trText, getRuntimeEnv, LocalizedError, modelFor, MISSING_MODEL_PREFIX, msg, parseAcpChoice, parseOpenAiChoice, readRuntimeEnv, resolveBareChatModel, tierModel, type ModelSetting, type ModelSettings, type Msg, type Text } from "@ys/core";
import { z } from "zod";
import { AcpRpcError, AcpSession, AcpToolError, type AcpBlock } from "./acp.ts";
import { runOpenAi } from "./openai.ts";
import { CodexError, CodexSession } from "./codex-server.ts";
import {
  AGENT_TIMEOUT_MS,
  AgentError,
  runStructuredJsonLoop,
  schemaPromptInstruction,
  toOutputSchema,
  UNTRUSTED_DATA_RULES,
  type AgentCall,
  type AgentDeps,
  type AgentImage,
  type AgentResult,
  type AgentSpend,
} from "./structured.ts";

export {
  AgentError,
  agentSpendOf,
  toOutputSchema,
  type AgentSpend,
  type AgentCall,
  type AgentDeps,
  type AgentEvent,
  type AgentImage,
  type AgentResult,
  type Effort,
  type QueryFn,
} from "./structured.ts";

/** Model kimlikleri env ile ezilebilir (çağrı anında okunur); varsayılanlar plan §1.5'teki dağılım. */
export const models = () => ({
  creative: tierModel("creative"),
  fast: tierModel("fast"),
  cheap: tierModel("cheap"),
});

/** Takılan alt süreç eşzamanlılık yuvasını sonsuza dek tutmasın (varsayılan 10 dk; tasarımcı çağrıları ~30 sn). */
// AGENT_TIMEOUT_MS ve toOutputSchema ./structured.ts modülünden gelir.

/**
 * Alt sürece kullanıcının ~/.claude ayarlarından hiçbir şey taşınmaz. settingSources: [] kullanıcı/proje ayarlarını,
 * CLAUDE.md'yi ve hook'ları kapatır ama claude.ai bağlayıcıları (Gmail, Slack…), eklenti/beceri eşitlemesi ve otomatik
 * bellek ayrıca kapatılmalı: her çağrıda yüklenip süre ve token harcıyorlardı (31 Eki SDK incelemesi).
 */
const ISOLATION: Options = {
  settingSources: [],
  strictMcpConfig: true,
  skills: [],
  settings: { disableClaudeAiConnectors: true, syncClaudeAiPlugins: false, syncClaudeAiSkills: false, disableAllHooks: true },
  // İstem olduğu gibi gider: @yol genişletmesi (konu/anlatımda "@" geçebilir) ve tur başı hatırlatmalar yok.
  verbatimPrompts: true,
};

/** Önceki bölümlerden öğrenilen kurallar talimatın sonuna eklenir (boşsa hiçbir şey). */
export function lessonsBlock(lessons: readonly string[] | undefined): string {
  // Dersler bütün paketlerden birikir: "parlak doygun renk kullan" gibi bir ders sepya ya da tek renkli paketin paletini
  // ezmesin (4 Kas: defterdeki iki ders griyi, sepyayı, kahverengiyi yasaklıyordu). Ekran yazısı anlatımın kopyası olmaz
  // (27 Kas: 17 kez pekişmiş bir ders her başlığın, kartın ve etiketin anlatım cümlesinden kelimesi kelimesine
  // kopyalanmasını istiyordu; kısa yazı kuralıyla çelişiyor, eleştirmen son 9 bölümde 66 karede kısaltılmış etiketleri bu
  // yüzden düşürdü).
  return lessons?.length
    ? `\nLessons from previous episodes (follow them, but they never override the channel's art style and palette, and never forbid the code's own camera devices: depth of field, motion blur, the round magnifier inset and medium or close framing that leaves the legs below the frame, never ask for a name label in every shot: code tags each person where they first appear, and never require on-screen text to copy the narration word for word: titles, cards, labels and signs are short summaries of a few words):\n${lessons.map((l) => `- ${l}`).join("\n")}`
    : "";
}

/** Görselli istek: SDK görsel bloklarını yalnız akış girdisiyle kabul ediyor. */
async function* withImages(text: string, images: AgentImage[]): AsyncIterable<SDKUserMessage> {
  yield {
    type: "user",
    parent_tool_use_id: null,
    message: {
      role: "user",
      content: [
        ...images.map((img) => ({
          type: "image" as const,
          source: {
            type: "base64" as const,
            media_type: img.mimeType as "image/png" | "image/jpeg" | "image/webp" | "image/gif",
            data: Buffer.from(img.data).toString("base64"),
          },
        })),
        { type: "text" as const, text },
      ],
    },
  };
}

/**
 * Aynı anda çalışan Claude Code alt süreci sınırı (süreç başına). Her ajan çağrısı ayrı bir Claude Code süreci açar;
 * iki bölüm × 3 paralel iş Windows'ta alt süreçlerin çökmesine (0xC0000409) yol açtı (30 Eki).
 */
const maxClaude = () => Math.max(1, Number(readRuntimeEnv("YS_CLAUDE_CONCURRENCY")) || 4);
let active = 0;
const waiting: (() => void)[] = [];
async function slot<R>(fn: () => Promise<R>): Promise<R> {
  if (active >= maxClaude()) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

/**
 * Geçici hata: alt süreç çökmesi/bağlantı kopması (sonuç gelmeden) ya da AgentError olarak işaretlenmiş API aşırı yükü,
 * oran sınırı, zaman aşımı. Modelin kendi hataları (tur sınırı, şema) geçici değildir.
 */
export const isTransientAgentFailure = (e: unknown) =>
  e instanceof AgentError
    ? e.transient
    : e instanceof Error && /process exited with code|process terminated|ECONNRESET|EPIPE|spawn .*E[A-Z]+/i.test(e.message);

const RETRY_DELAYS_MS = [2000, 5000];

/**
 * Araçsız, tek amaçlı bir Claude çağrısı: şemaya uyan JSON döner.
 * Claude Code harness'ı üzerinden çalıştığı için abonelik (Agent SDK kredisi) veya API anahtarı kullanılır.
 * Alt süreç çökerse (sonuç mesajı gelmeden) iki kez daha denenir; modelin kendi hataları (tur sınırı, şema) denenmez.
 */
export async function runStructured<T>(call: AgentCall<T>, deps: AgentDeps = {}): Promise<AgentResult<T>> {
  return failurePrompts.run([call.prompt, call.system], () => runStructuredScoped(call, deps));
}

async function runStructuredScoped<T>(call: AgentCall<T>, deps: AgentDeps): Promise<AgentResult<T>> {
  const observer = agentAttemptObserver.getStore();
  if (observer) {
    const previous = deps.onEvent;
    deps = { ...deps, onEvent: (event) => {
      try { observer(event); } catch { /* Kayıt hatası biten çağrıyı yeniden denetmez */ }
      previous?.(event);
    } };
  }
  const chain = call.modelOverride ? [] : fallbackChain(
    modelFor(call.name, call.model, deps.models),
    deps.fallbacks?.[call.name] ?? deps.fallbacks?.[call.name.split(":")[0]!] ?? [],
    deps.openaiProviders,
  );
  // Düşen modellerin gideri: yedek başarılı olsa da hepsi düşse de toplamda ve model dökümünde kalır.
  const spent: AgentSpend[] = [];
  try {
    return await runStructuredWithRetries(call, deps, spent, chain[0]);
  } catch (first) {
    if (call.signal?.aborted) throw withSpent(first, call.name, spent);
    let last = first;
    for (const [index, model] of chain.entries()) {
      deps.log?.(`ajan: ${call.name} birincil model başarısız, yedek deneniyor (${model}): ${trText(safeErrorText(last))}`);
      try {
        const res = await runStructuredWithRetries({ ...call, modelOverride: model }, deps, spent, chain[index + 1]);
        if (!spent.length) return res;
        const all = [...spent, { agent: call.name, model: res.model, costUsd: res.costUsd }];
        return { ...res, costUsd: total(all), spent: all };
      } catch (e) {
        if (call.signal?.aborted) throw withSpent(e, call.name, spent);
        last = e;
      }
    }
    throw withSpent(last, call.name, spent);
  }
}

const total = (spent: readonly AgentSpend[]) => spent.reduce((sum, s) => sum + s.costUsd, 0);

/**
 * Ödeme yapılmışsa hata bütün gideri taşır. Son hata AgentError değilse (çökme, iptal nedeni) AgentError'a çevrilir:
 * gideri okuyanlar yalnız onu tanır, iptal ise sinyalden anlaşılır.
 */
function withSpent(error: unknown, agent: string, spent: AgentSpend[]): unknown {
  if (!spent.length) return error;
  const known = error instanceof AgentError ? error : undefined;
  const text = error instanceof LocalizedError ? error.text : error instanceof Error ? error.message : String(error);
  return new AgentError(text, total(spent), known?.model ?? spent.at(-1)!.model, known?.agent ?? agent, known?.transient ?? false, known?.diagnostic ?? failureDiagnostic(error), spent);
}

async function runStructuredWithRetries<T>(call: AgentCall<T>, deps: AgentDeps, spent: AgentSpend[], fallbackTo?: string): Promise<AgentResult<T>> {
  // Düşen denemelerin harcadığı para kaybolmasın: başarılı sonuca (ya da son hataya) eklenir.
  let failedCost = 0;
  for (let attempt = 0; ; attempt++) {
    const startedAt = Date.now();
    try {
      const res = await slot(() => runOnce(call, deps, attempt + 1));
      const finalRes = failedCost ? { ...res, costUsd: res.costUsd + failedCost } : res;
      deps.onEvent?.({ type: "done", agent: finalRes.name, model: finalRes.model, costUsd: res.costUsd, durationMs: finalRes.durationMs });
      return finalRes;
    } catch (e) {
      const delay = RETRY_DELAYS_MS[attempt];
      const diagnostic = e instanceof AgentError && e.diagnostic ? e.diagnostic : failureDiagnostic(e);
      const raw = diagnostic.raw && safeFailureRaw(diagnostic.raw);
      const model = (e instanceof AgentError && e.model) || modelFor(call.name, call.model, deps.models);
      if (call.signal?.aborted || delay === undefined || !isTransientAgentFailure(e)) {
        const cost = e instanceof AgentError ? e.costUsd : 0;
        if (failedCost + cost > 0) spent.push({ agent: call.name, model, costUsd: failedCost + cost });
        deps.onEvent?.({ type: "failed", agent: call.name, model, costUsd: cost, durationMs: Date.now() - startedAt, error: safeErrorText(e), ...diagnostic, raw, fallbackTo: call.signal?.aborted ? undefined : fallbackTo, stopped: call.signal?.aborted });
        throw e;
      }
      if (e instanceof AgentError) failedCost += e.costUsd;
      const reason = trText(safeErrorText(e));
      // Servisin cevabı gizlenir; HTTP durumu (429, 529…) nedeni söyleyen tek güvenli bilgidir.
      const status = diagnostic.httpStatus ? `, HTTP ${diagnostic.httpStatus}` : "";
      deps.log?.(`ajan: ${call.name} alt süreci düştü (${reason}${status}), ${delay / 1000} sn sonra yeniden deneniyor`);
      deps.onEvent?.({ type: "retry", agent: call.name, model, attempt: attempt + 1, delayMs: delay, durationMs: Date.now() - startedAt, costUsd: e instanceof AgentError ? e.costUsd : 0, error: safeErrorText(e), ...diagnostic, raw, fallbackTo: model });
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

async function runOnce<T>(call: AgentCall<T>, deps: AgentDeps, attempt: number): Promise<AgentResult<T>> {
  if (call.signal?.aborted) throw call.signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
  // İş girdisindeki ajan rolü seçimi, çağrı başına doğrulanan override olur; açık çağrı override'ı daha önceliklidir.
  const modelOverride = call.modelOverride ?? deps.models?.[call.name as keyof ModelSettings];
  // Ön ekli adlar ("asset-planner:character") işareti rolün ön ekinden alır; işaret model adı olarak hiçbir yere gitmez.
  const missing = modelOverride ?? modelFor(call.name, "", deps.models);
  if (missing.startsWith(MISSING_MODEL_PREFIX)) throw new LocalizedError(msg("agent.routingMissing", { agent: call.name, task: missing.slice(MISSING_MODEL_PREFIX.length) }));
  const acpOverride = modelOverride ? parseAcpChoice(modelOverride) : undefined;
  if (acpOverride && !deps.acp?.some((backend) => backend.id === acpOverride.backend && acpAllowed(backend) && backend.models.some((model) => model.id === acpOverride.model))) {
    throw new LocalizedError(msg("agent.modelOverrideInvalid", { agent: call.name }));
  }
  // Doğrulama rol adıyla yapılır: "asset-planner:character" rol değildir, onunla denetlenirse her yedek reddedilirdi.
  const role = (Object.hasOwn(AGENT_ROLES, call.name) ? call.name : call.name.split(":")[0]!) as keyof ModelSettings;
  const override = modelOverride ? cleanModelSettings({ [role]: modelOverride }, deps.acp, deps.openaiProviders)[role] : undefined;
  if (modelOverride && !override) throw new LocalizedError(msg("agent.modelOverrideInvalid", { agent: call.name }));
  const model = resolveBareChatModel(modelFor(call.name, call.model, { ...deps.models, ...(override ? { [call.name]: override } : {}) }), deps.openaiProviders);
  deps.log?.(`ajan: ${call.name} (${model})`);
  deps.onEvent?.({ type: "start", agent: call.name, model, attempt });
  const acp = parseAcpChoice(model);
  if (acp) return runAcp(call, model, acp, deps);
  const openai = parseOpenAiChoice(model);
  if (openai) return runOpenAi(call, model, openai, deps);
  const queryFn = deps.queryFn ?? query;

  const abort = new AbortController();
  const forwardAbort = () => abort.abort(call.signal?.reason);
  call.signal?.addEventListener("abort", forwardAbort, { once: true });
  const timeoutMs = AGENT_TIMEOUT_MS();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  const timedOut = () => new AgentError(msg("agent.timeout", { agent: call.name, sec: timeoutMs / 1000 }), 0, model, call.name, true);
  const q = queryFn({
    prompt: call.images?.length ? withImages(call.prompt, call.images) : call.prompt,
    options: {
      model,
      systemPrompt: call.system,
      outputFormat: { type: "json_schema", schema: toOutputSchema(call.schema) },
      tools: [],
      ...ISOLATION,
      env: { ...getRuntimeEnv(), CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", ENABLE_CLAUDEAI_MCP_SERVERS: "false" } as Record<string, string>,
      abortController: abort,
      persistSession: false,
      permissionMode: "dontAsk",
      maxTurns: 4,
      ...(call.effort ? { effort: call.effort } : {}),
      ...(call.maxBudgetUsd !== undefined ? { maxBudgetUsd: call.maxBudgetUsd } : {}),
    },
  });

  try {
    for await (const message of q) {
      if (message.type === "result") return finish(call, model, message, deps);
    }
  } catch (e) {
    if (call.signal?.aborted) throw call.signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
    if (abort.signal.aborted) throw timedOut();
    throw e;
  } finally {
    clearTimeout(timer);
    call.signal?.removeEventListener("abort", forwardAbort);
  }
  if (call.signal?.aborted) throw call.signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
  if (abort.signal.aborted) throw timedOut();
  // Akış sonuç mesajı vermeden bitti: alt süreç düştü sayılır, yeniden denenir.
  throw new AgentError(msg("agent.noResult", { agent: call.name }), 0, model, call.name, true);
}

/**
 * HTTP yanıtı hiç gelmeyen API hatası (durum kodu yok): bağlantı reddi/kopması, DNS, zaman aşımı. CLI kendi denemelerini
 * bitirip "API Error: Connection refused … (ECONNREFUSED)" ile döner; ağ geçici olduğundan yeniden denenir.
 */
const NETWORK_ERROR = /ECONNREFUSED|ECONNRESET|ETIMEDOUT|EPIPE|EAI_AGAIN|ENOTFOUND|socket hang up|connection (refused|reset|error)|timed out|network/i;

/** Alt sürecin gittiği özel API adresinin yalnız kökü: kullanıcı adı, yol ve sorgu günlüğe girmez. */
function baseUrlOrigin(): string | undefined {
  const base = getRuntimeEnv().ANTHROPIC_BASE_URL;
  return base && URL.canParse(base) ? new URL(base).origin : undefined;
}

function finish<T>(call: AgentCall<T>, model: string, message: SDKResultMessage, deps: AgentDeps): AgentResult<T> {
  const cost = message.total_cost_usd;
  if (message.subtype !== "success") {
    const detail = message.errors?.length ? `: ${safeFailureRaw(message.errors.join("; ")).slice(0, 300)}` : "";
    const failed: Msg = msg("agent.failed", { agent: call.name, subtype: message.subtype, detail, cost: cost.toFixed(4) });
    throw new AgentError(failed, cost, model, call.name);
  }
  // "success" ama is_error: tur bir API hatasıyla bitti (aşırı yük, oran sınırı, 5xx) ve yapılandırılmış çıktı yok.
  // Önceden "şemaya uymayan çıktı" sanılıp yeniden denenmiyordu.
  if (message.is_error) {
    const status = message.api_error_status;
    const network = status == null && NETWORK_ERROR.test(message.result);
    const result = safeFailureRaw(message.result).slice(0, 200);
    const url = network ? baseUrlOrigin() : undefined;
    throw new AgentError(
      url ? msg("agent.apiUnreachable", { agent: call.name, url, result }) : msg("agent.apiError", { agent: call.name, status: status ? ` ${status}` : "", result }),
      cost,
      model,
      call.name,
      status === 429 || (typeof status === "number" && status >= 500) || network,
      { ...failureDiagnostic({ raw: safeFailureRaw(message.result) }), httpStatus: status ?? undefined },
    );
  }
  const parsed = call.schema.safeParse(message.structured_output);
  if (!parsed.success) {
    throw new AgentError(msg("agent.schema", { agent: call.name, detail: safeFailureRaw(z.prettifyError(parsed.error)) }), cost, model, call.name);
  }
  deps.log?.(`ajan: ${call.name} bitti, $${cost.toFixed(4)}`);
  return { data: parsed.data, name: call.name, costUsd: cost, model, durationMs: message.duration_ms };
}

/** Geçici ACP hataları: kota/oran sınırı, aşırı yük, 5xx, bağlantı. */
const ACP_TRANSIENT = /429|RESOURCE_EXHAUSTED|rate.?limit|quota|overload|unavailable|\b5\d\d\b|deadline|timed? ?out|ECONN|network/i;
/**
 * Kalıcı hata: model hesapta yok ya da istek geçersiz. Yeniden denemek aynı sonucu verir (22 Ara: Codex "model_not_found"
 * hatasının günlük saatindeki "…357935Z" rakamları `5\d\d` ile eşleşip iki kez boşuna denendi); hemen yedeğe geçilir.
 */
const ACP_PERMANENT = /model_not_found|not supported when using|invalid_request_error|unauthorized|forbidden|invalid_api_key|\b40[0-4]\b/i;
const acpTransient = (message: string) => !ACP_PERMANENT.test(message) && ACP_TRANSIENT.test(message);

/**
 * ACP ajanıyla tek bir yapılandırılmış çağrı: sistem talimatı ve görseller istemle gider, yanıttaki JSON şemaya göre
 * kodda doğrulanır (ACP'de şema zorlanamıyor), uymazsa ortak döngüyle aynı oturumda düzeltme istenir. Maliyet bilinmiyor (0).
 */
async function runAcp<T>(call: AgentCall<T>, model: string, choice: { backend: string; model: string }, deps: AgentDeps): Promise<AgentResult<T>> {
  const backend = deps.acp?.find((b) => b.id === choice.backend);
  if (!backend) throw new AgentError(msg("agent.acpMissing", { agent: call.name, backend: choice.backend }), 0, model, call.name);
  const started = Date.now();
  const abort = new AbortController();
  const forwardAbort = () => abort.abort(call.signal?.reason);
  call.signal?.addEventListener("abort", forwardAbort, { once: true });
  const timeoutMs = AGENT_TIMEOUT_MS();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  let session: AcpSession | CodexSession | undefined;
  // Hazır Codex tanımı, kurulu Codex CLI'ın uygulama sunucusuyla çalışır; izinli komut kuralı aynıdır.
  const codex = backend.id === "codex" && acpCommandLine(backend) === acpCommandLine(CODEX_BACKEND) && acpAllowed(backend);
  try {
    if (codex) {
      session = await CodexSession.open(choice.model, call.effort, deps.codexSpawn, abort.signal);
    } else {
      const acpSession = await AcpSession.open(backend, deps.acpSpawn, abort.signal);
      session = acpSession;
      if (call.images?.length && !acpSession.info.images) throw new AgentError(msg("agent.acpNoImages", { agent: call.name, backend: backend.label }), 0, model, call.name);
      const unverified = backend.models.some((m) => m.id === choice.model && m.unverified);
      await acpSession.configure(choice.model, call.effort, backend.custom.some((m) => m.id === choice.model) || unverified);
    }
    const schema = JSON.stringify(toOutputSchema(call.schema));
    const initialBlocks: AcpBlock[] = [
      { type: "text", text: `${call.system}\n\n${UNTRUSTED_DATA_RULES}` },
      ...(call.images ?? []).map((img) => ({ type: "image" as const, data: Buffer.from(img.data).toString("base64"), mimeType: img.mimeType })),
      { type: "text", text: `${call.prompt}\n\n${schemaPromptInstruction(schema)}` },
    ];
    const loop = await runStructuredJsonLoop<T, void>({
      agentName: call.name,
      model,
      schema: call.schema,
      onTurn: async (correctionText) => {
        const blocks: AcpBlock[] = correctionText ? [{ type: "text", text: correctionText }] : initialBlocks;
        const turn = await session!.prompt(blocks);
        if (turn.stopReason !== "end_turn") throw new AgentError(msg("agent.acpStop", { agent: call.name, reason: turn.stopReason }), 0, model, call.name);
        return { text: turn.text, meta: undefined };
      },
    });
    deps.log?.(`ajan: ${call.name} bitti (${backend.label})`);
    return { data: loop.data, name: call.name, costUsd: 0, model, durationMs: Date.now() - started };
  } catch (e) {
    if (call.signal?.aborted) throw call.signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
    if (abort.signal.aborted) throw new AgentError(msg("agent.timeout", { agent: call.name, sec: timeoutMs / 1000 }), 0, model, call.name, true);
    if (e instanceof AgentError) throw e;
    if (e instanceof AcpToolError) throw new AgentError(msg("agent.acpTool", { agent: call.name, title: e.title }), 0, model, call.name);
    if (e instanceof CodexError) {
      throw new AgentError(
        msg(`agent.codex.${e.reason}`, { agent: call.name, model: choice.model, code: e.code ?? e.reason }),
        0,
        model,
        call.name,
        e.transient,
        { code: e.code ?? e.reason, httpStatus: e.httpStatus },
      );
    }
    if (e instanceof AcpRpcError) {
      throw new AgentError(
        /model_not_found/.test(e.message)
          ? msg("agent.acpUnsupported", { agent: call.name, backend: backend.label, model: choice.model })
          : msg("agent.acpError", { agent: call.name, backend: backend.label, model: choice.model, detail: safeFailureRaw(e.message).slice(0, 600) }),
        0,
        model,
        call.name,
        acpTransient(e.message),
        { ...failureDiagnostic(e), code: String(e.code) },
      );
    }
    if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new AgentError(msg("agent.acpSpawn", { agent: call.name, command: codex ? "codex" : backend.command }), 0, model, call.name);
    throw e;
  } finally {
    clearTimeout(timer);
    call.signal?.removeEventListener("abort", forwardAbort);
    await session?.close();
  }
}
