import { safeFailureRaw } from "@ys/core/failure-context";
import { failureDiagnostic,
  isOpenAiModelAllowed,
  LocalizedError,
  msg,
  summarizeError,
  toDollars,
  type OpenAiProviderBilling,
} from "@ys/core";
import {
  buildNetworkOptions,
  openAiAuthHeaders,
  openAiBaseRoot,
  OpenAiHttpError,
  openAiRequestJson,
  resolveInstanceKey,
} from "@ys/core/openai-network";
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
} from "./structured.ts";

interface OpenAiChatResponse {
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

type OpenAiUserPart =
  | { type: "image_url"; image_url: { url: string } }
  | { type: "text"; text: string };

type OpenAiMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | OpenAiUserPart[] }
  | { role: "assistant"; content: string };

/** Süreç içinde `response_format: json_schema` reddeden `<instanceId>:<model>` çiftlerini hatırlar. */
const jsonSchemaUnsupported = new Set<string>();

/** Test temizliği için süreç içi `response_format` fallback önbelleğini sıfırlar. */
export function clearOpenAiJsonSchemaCache(): void {
  jsonSchemaUnsupported.clear();
}

const NETWORK_ERROR = /ECONNREFUSED|ECONNRESET|ETIMEDOUT|EPIPE|EAI_AGAIN|ENOTFOUND|socket hang up|connection (refused|reset|error)|timed out|network|fetch failed/i;

function isResponseFormatRejection(err: unknown): boolean {
  return (
    err instanceof OpenAiHttpError &&
    (err.status === 400 || err.status === 422) &&
    /response[_ ]?format|json[_ ]?schema|unsupported parameter|\bstrict\b.{0,32}(?:schema|structured)|(?:schema|structured).{0,32}\bstrict\b/i.test(
      err.reason ?? "",
    )
  );
}

function buildUserContent(text: string, images?: AgentImage[]): string | OpenAiUserPart[] {
  if (!images?.length) return text;
  return [
    ...images.map((img) => ({
      type: "image_url" as const,
      image_url: { url: `data:${img.mimeType};base64,${Buffer.from(img.data).toString("base64")}` },
    })),
    { type: "text" as const, text },
  ];
}

function sanitizeSchemaName(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64) || "output";
}

/**
 * Ücretli OpenAI uyumlu sağlayıcının sohbet token kullanımından USD maliyetini hesaplar (`chatInputPer1M` / `chatOutputPer1M`).
 * Ücretsiz sağlayıcıda ya da fiyat/kullanım bilgisi yoksa 0 döndürür.
 */
export function computeOpenAiChatCost(
  billing: OpenAiProviderBilling,
  usage?: { prompt_tokens?: number; completion_tokens?: number },
): number {
  if (billing.kind !== "paid" || !usage) return 0;
  const promptTokens = typeof usage.prompt_tokens === "number" && Number.isFinite(usage.prompt_tokens) && usage.prompt_tokens > 0
    ? usage.prompt_tokens
    : 0;
  const completionTokens = typeof usage.completion_tokens === "number" && Number.isFinite(usage.completion_tokens) && usage.completion_tokens > 0
    ? usage.completion_tokens
    : 0;
  const inputMicros = billing.chatInputPer1M ?? 0;
  const outputMicros = billing.chatOutputPer1M ?? 0;
  return (promptTokens * toDollars(inputMicros) + completionTokens * toDollars(outputMicros)) / 1_000_000;
}

/**
 * OpenAI uyumlu `/v1/chat/completions` arka ucuyla araçsız yapılandırılmış JSON ajan çağrısı:
 * - Önce `response_format: { type: "json_schema", strict: true }` dener; 400/422 ile reddedilirse şemayı isteme gömerek düşer.
 * - Görselleri `data:<mime>;base64,...` veri URL'leri olarak iletir; tüm istekler `safeOpenAiNodeFetch` üzerinden geçer.
 * - `extractJson` + Zod doğrulaması ve en fazla 2 düzeltme turu ortak döngüyle çalışır.
 */
export async function runOpenAi<T>(
  call: AgentCall<T>,
  model: string,
  choice: { instanceId: string; model: string },
  deps: AgentDeps,
): Promise<AgentResult<T>> {
  const instance = deps.openaiProviders?.find((p) => isOpenAiModelAllowed(choice, [p]));
  if (!instance) {
    throw new AgentError(msg("agent.openaiMissing", { agent: call.name, instance: choice.instanceId, model: choice.model }), 0, model, call.name);
  }

  const started = Date.now();
  const abort = new AbortController();
  const forwardAbort = () => abort.abort(call.signal?.reason);
  call.signal?.addEventListener("abort", forwardAbort, { once: true });
  const timeoutMs = AGENT_TIMEOUT_MS();
  const timer = setTimeout(() => abort.abort(), timeoutMs);

  const networkOpts = buildNetworkOptions(undefined, deps.openAiOptions, { timeoutMs });
  const baseRoot = openAiBaseRoot(instance.baseUrl);
  const endpoint = `${baseRoot}/v1/chat/completions`;
  const outputSchema = toOutputSchema(call.schema);
  const schemaJson = JSON.stringify(outputSchema);
  const schemaName = sanitizeSchemaName(call.name);
  const cacheKey = `${instance.id}:${baseRoot}:${choice.model}`;

  let useJsonSchema = !jsonSchemaUnsupported.has(cacheKey);
  const promptWithSchema = `${call.prompt}\n\n${schemaPromptInstruction(schemaJson)}`;
  const messages: OpenAiMessage[] = [
    { role: "system", content: `${call.system}\n\n${UNTRUSTED_DATA_RULES}` },
    { role: "user", content: buildUserContent(useJsonSchema ? call.prompt : promptWithSchema, call.images) },
  ];

  let totalCost = 0;

  const sendCompletion = async (allowFallback: boolean): Promise<{ text: string; costUsd: number }> => {
    const apiKey = resolveInstanceKey(instance.id, deps.openAiOptions);
    const payload: Record<string, unknown> = {
      model: choice.model,
      messages,
      ...(useJsonSchema
        ? {
            response_format: {
              type: "json_schema",
              json_schema: {
                name: schemaName,
                // toOutputSchema (io:"input") varsayılanlı alanları required dışında bırakır; strict:false Zod uyumluluğunu korur.
                strict: false,
                schema: outputSchema,
              },
            },
          }
        : {}),
    };

    try {
      const res = await openAiRequestJson<OpenAiChatResponse>(
        endpoint,
        {
          method: "POST",
          headers: openAiAuthHeaders(apiKey, { "Content-Type": "application/json" }),
          body: JSON.stringify(payload),
          signal: abort.signal,
        },
        networkOpts,
      );
      const turnCost = computeOpenAiChatCost(instance.billing, res.usage);
      totalCost += turnCost;
      const rawContent = res.choices?.[0]?.message?.content;
      const text = typeof rawContent === "string" ? rawContent : "";
      messages.push({ role: "assistant", content: text });
      return { text, costUsd: turnCost };
    } catch (err) {
      if (allowFallback && useJsonSchema && isResponseFormatRejection(err)) {
        jsonSchemaUnsupported.add(cacheKey);
        useJsonSchema = false;
        // İlk kullanıcı istemine şemayı ekleyip response_format olmadan bir kez yeniden dene.
        messages[1] = { role: "user", content: buildUserContent(promptWithSchema, call.images) };
        return sendCompletion(false);
      }
      throw err;
    }
  };

  try {
    const loop = await runStructuredJsonLoop<T, number>({
      agentName: call.name,
      model,
      schema: call.schema,
      onExhaustedCost: () => totalCost,
      onTurn: async (correctionText) => {
        if (correctionText) {
          messages.push({ role: "user", content: correctionText });
        }
        const { text, costUsd } = await sendCompletion(messages.length === 2);
        return { text, meta: costUsd };
      },
    });

    deps.log?.(`ajan: ${call.name} bitti (${instance.label}, $${totalCost.toFixed(4)})`);
    return {
      data: loop.data,
      name: call.name,
      costUsd: totalCost,
      model,
      durationMs: Date.now() - started,
    };
  } catch (e) {
    if (call.signal?.aborted) throw call.signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
    if (abort.signal.aborted) {
      throw new AgentError(msg("agent.timeout", { agent: call.name, sec: timeoutMs / 1000 }), totalCost, model, call.name, true);
    }
    if (e instanceof AgentError) throw e;
    if (e instanceof OpenAiHttpError) {
      throw new AgentError(e.text, totalCost, model, call.name, e.status === 408 || e.status === 429 || e.status >= 500, failureDiagnostic(e));
    }
    if (e instanceof LocalizedError) {
      const transient = e.text.key === "api.config.openaiRequestTimeout";
      throw new AgentError(e.text, totalCost, model, call.name, transient);
    }
    const detail = e instanceof Error ? e.message : String(e);
    const transient = e instanceof TypeError || NETWORK_ERROR.test(detail);
    throw new AgentError(
      msg("agent.apiError", { agent: call.name, status: "", result: summarizeError(safeFailureRaw(detail)) }),
      totalCost,
      model,
      call.name,
      transient,
      failureDiagnostic(e),
    );
  } finally {
    clearTimeout(timer);
    call.signal?.removeEventListener("abort", forwardAbort);
  }
}
