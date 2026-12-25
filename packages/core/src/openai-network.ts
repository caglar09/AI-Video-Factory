import { safeFailureRaw } from "./failure-context.ts";
import { lookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import type { LookupFunction } from "node:net";
import { Agent, type Dispatcher } from "undici";
import { LocalizedError, msg } from "./messages/index.ts";
import { extractSafeErrorReason } from "./redact.ts";
import { readRuntimeEnv } from "./runtime-env.ts";
import {
  assertSafeOpenAiUrl,
  cancelBodyQuietly,
  DEFAULT_OPENAI_MAX_RESPONSE_BYTES,
  DEFAULT_OPENAI_REQUEST_TIMEOUT_MS,
  isIpLiteral,
  isLoopbackHost,
  isPrivateOrReservedIp,
  normalizeHostname,
  openaiSecretKey,
  parseAllowedRemoteHosts,
  readCappedResponse,
  resolveAndCheckOpenAiUrl,
  safeUrlHost,
  validateOpenAiBaseUrl,
  type OpenAiSafeFetchOptions,
  type OpenAiUrlCheckOptions,
  type OpenAiUrlErrorReason,
} from "./openai-providers.ts";

/** Node.js DNS çözümleyicisi ile bir alan adının tüm A/AAAA kayıtlarını döndürür. */
export async function nodeResolveHost(hostname: string): Promise<string[]> {
  const entries = await lookup(hostname, { all: true });
  return entries.map((entry) => entry.address);
}

/** Sunucu tarafı DNS + özel IP + HTTPS + allowlist doğrulaması (Node DNS varsayılanıyla). */
export function resolveOpenAiUrlWithDns(
  raw: string,
  options: OpenAiUrlCheckOptions = {},
): Promise<{ ok: true; value: string; isLoopback: boolean } | { ok: false; reason: OpenAiUrlErrorReason }> {
  return resolveAndCheckOpenAiUrl(raw, {
    ...options,
    resolveHost: options.resolveHost ?? nodeResolveHost,
  });
}

/** Sunucu tarafı URL/DNS doğrulaması; başarısızsa yalnızca alan adını içeren `LocalizedError` fırlatır. */
export function assertSafeOpenAiUrlWithDns(raw: string, options: OpenAiUrlCheckOptions = {}): Promise<string> {
  return assertSafeOpenAiUrl(raw, {
    ...options,
    resolveHost: options.resolveHost ?? nodeResolveHost,
  });
}

export interface SafeLookupOptions extends OpenAiUrlCheckOptions {
  /** Undici ağ hatasını sarmalasa bile asıl `LocalizedError` nedenini yakalamak için geri çağırım. */
  onError?: (error: LocalizedError) => void;
}

/**
 * TCP bağlantısı kurulurken (`connect.lookup`) DNS çözümlemesini bir kez çalıştıran ve dönen
 * tüm IP adreslerini SSRF/özel-ağ engelleme listesine göre doğrulayan `LookupFunction` üretir.
 */
export function createSafeLookup(options: SafeLookupOptions = {}): LookupFunction {
  const resolveHost = options.resolveHost ?? nodeResolveHost;
  const fail = (reason: OpenAiUrlErrorReason, host: string, cb: Parameters<LookupFunction>[2]) => {
    const err = new LocalizedError(msg(`api.config.${reason}`, { host }));
    options.onError?.(err);
    cb(err as unknown as NodeJS.ErrnoException, []);
  };

  return (hostname, lookupOptions, callback) => {
    const host = normalizeHostname(hostname);
    const wantAll = Boolean(lookupOptions.all);
    const respond = (ips: string[]) => {
      const records: LookupAddress[] = ips.map((address) => ({
        address,
        family: address.includes(":") ? 6 : 4,
      }));
      if (wantAll) {
        callback(null, records);
      } else {
        callback(null, records[0]!.address, records[0]!.family);
      }
    };

    const run = async () => {
      if (!isLoopbackHost(hostname) && !options.allowRemoteUrls && isIpLiteral(host)) {
        if (isPrivateOrReservedIp(host)) {
          fail("openaiBlockedIp", host, callback);
          return;
        }
        respond([host]);
        return;
      }

      let ips: string[];
      try {
        ips = await resolveHost(host);
      } catch {
        fail("openaiDnsFailed", host, callback);
        return;
      }
      if (ips.length === 0) {
        fail("openaiDnsFailed", host, callback);
        return;
      }
      if (!isLoopbackHost(hostname) && !options.allowRemoteUrls && ips.some((ip) => isPrivateOrReservedIp(ip))) {
        fail("openaiBlockedIp", host, callback);
        return;
      }
      respond(ips);
    };

    void run();
  };
}

type RequestInitWithDispatcher = RequestInit & { dispatcher?: Dispatcher };

/**
 * Node ortamında bağlantı zamanı DNS/IP korumalı (`undici.Agent` + `connect.lookup`),
 * istek zaman aşımlı, yanıt boyutu sınırlı ve HTTP yönlendirme engelli `fetch` sarmalayıcısı.
 */
export async function safeOpenAiNodeFetch(
  url: string,
  init?: RequestInit,
  options: OpenAiSafeFetchOptions = {},
): Promise<Response> {
  const staticCheck = validateOpenAiBaseUrl(url, options);
  if (!staticCheck.ok) {
    throw new LocalizedError(msg(`api.config.${staticCheck.reason}`, { host: safeUrlHost(url) }));
  }

  const safeUrl = staticCheck.value;
  const host = safeUrlHost(safeUrl);
  const timeoutMs = options.timeoutMs ?? DEFAULT_OPENAI_REQUEST_TIMEOUT_MS;
  const maxResponseBytes = options.maxResponseBytes ?? DEFAULT_OPENAI_MAX_RESPONSE_BYTES;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const callerSignal = init?.signal ?? undefined;
  const signal = callerSignal ? AbortSignal.any([callerSignal, timeoutSignal]) : timeoutSignal;

  let lookupFailure: LocalizedError | undefined;
  const agent = new Agent({
    connect: {
      lookup: createSafeLookup({
        ...options,
        onError: (err) => {
          lookupFailure = err;
        },
      }),
    },
  });

  let completed = false;
  try {
    const requestInit: RequestInitWithDispatcher = {
      ...init,
      redirect: "manual",
      signal,
      dispatcher: agent,
    };
    let res: Response;
    if (options.fetchFn) {
      if (!staticCheck.isLoopback && !options.allowRemoteUrls) {
        await assertSafeOpenAiUrl(safeUrl, {
          ...options,
          resolveHost: options.resolveHost ?? nodeResolveHost,
        });
      }
      res = await options.fetchFn(safeUrl, requestInit);
    } else {
      res = await fetch(safeUrl, requestInit);
    }

    if (res.status >= 300 && res.status < 400) {
      await cancelBodyQuietly(res.body);
      throw new LocalizedError(msg("api.config.openaiRedirectBlocked"));
    }
    const capped = await readCappedResponse(res, host, maxResponseBytes);
    completed = true;
    return capped;
  } catch (error) {
    if (lookupFailure) throw lookupFailure;
    if (timeoutSignal.aborted && !callerSignal?.aborted) {
      throw new LocalizedError(msg("api.config.openaiRequestTimeout", { host, ms: timeoutMs }));
    }
    throw error;
  } finally {
    // Gövde tamamen okunduktan sonra nazikçe kapat; hata/iptal yollarında soketi hemen yok et (asılı kalmasın).
    await (completed ? agent.close() : agent.destroy());
  }
}

export interface OpenAiCompatOptions extends OpenAiSafeFetchOptions {
  /** Çağrı anında API anahtarı çözümlemesini özelleştirmek için (varsayılan: `readRuntimeEnv`). */
  getApiKey?: (instanceId: string) => string | undefined;
}

/** `/v1` ekini ve sondaki eğik çizgileri atar; temel adres her iki biçimde de verilebilir. */
export function openAiBaseRoot(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
}

/** Sağlayıcı örneğinin API anahtarını çağrı anında çözer (boş dizge ise `undefined`). */
export function resolveInstanceKey(instanceId: string, opts?: OpenAiCompatOptions): string | undefined {
  const raw = opts?.getApiKey ? opts.getApiKey(instanceId) : readRuntimeEnv(openaiSecretKey(instanceId));
  const trimmed = raw?.trim();
  return trimmed || undefined;
}

/** OpenAI uyumlu istekler için ortam/enjekte seçenekleri birleştirilmiş ağ seçeneklerini üretir. */
export function buildNetworkOptions(
  ctxFetch: typeof fetch | undefined,
  opts?: OpenAiCompatOptions,
  defaults?: Pick<OpenAiSafeFetchOptions, "timeoutMs" | "maxResponseBytes">,
): OpenAiSafeFetchOptions {
  const envAllowedHosts = parseAllowedRemoteHosts(readRuntimeEnv("YS_ALLOWED_REMOTE_HOSTS"));
  return {
    ...opts,
    timeoutMs: opts?.timeoutMs ?? defaults?.timeoutMs,
    maxResponseBytes: opts?.maxResponseBytes ?? defaults?.maxResponseBytes,
    allowRemoteUrls: opts?.allowRemoteUrls ?? readRuntimeEnv("YS_ALLOW_REMOTE_URLS") === "1",
    allowedRemoteHosts: opts?.allowedRemoteHosts ?? (envAllowedHosts.length > 0 ? envAllowedHosts : undefined),
    fetchFn: ctxFetch && ctxFetch !== globalThis.fetch ? ctxFetch : opts?.fetchFn,
  };
}

/** Yalnızca anahtar varsa `Authorization: Bearer ...` başlığını ekler. */
export function openAiAuthHeaders(apiKey: string | undefined, extra?: Record<string, string>): Record<string, string> {
  return {
    ...extra,
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };
}

/** İleti şablonu nedenin ardına nokta koyduğunda çift nokta oluşmasın. */
export function withoutFinalDot(reason: string): string {
  return reason.replace(/(?<!\.)\.\s*$/, "");
}

/** Ham hata gövdesini saklamadan HTTP durum kodu ve temizlenmiş kısa nedeni taşıyan hata. */
export class OpenAiHttpError extends LocalizedError {
  constructor(
    readonly status: number,
    readonly host: string,
    readonly reason: string | undefined,
    readonly raw?: string,
  ) {
    super(
      msg("gw.openai.httpError", {
        status,
        host,
        reason: reason ? withoutFinalDot(reason) : msg("gw.emptyHttp", { status: status }),
      }),
    );
  }
}

/** Bağlantı zamanı SSRF korumalı `safeOpenAiNodeFetch` üzerinden istek atar; !ok yanıtlarda güvenli hata fırlatır. */
export async function openAiRequest(
  url: string,
  init: RequestInit,
  networkOpts: OpenAiSafeFetchOptions,
): Promise<Response> {
  const res = await safeOpenAiNodeFetch(url, init, networkOpts);
  if (!res.ok) {
    // Sağlayıcı hata gövdesi prompt yankısı içerebileceğinden yalnızca status ve temizlenmiş kısa neden aktarılır.
    const rawBody = await res.text();
    const reason = extractSafeErrorReason(rawBody, 160, true);
    const raw = safeFailureRaw(rawBody);
    throw new OpenAiHttpError(res.status, safeUrlHost(url), reason && safeFailureRaw(reason), raw || undefined);
  }
  return res;
}

/** Bağlantı zamanı SSRF korumalı OpenAI JSON isteği; bozuk JSON durumunda yerelleştirilmiş hata fırlatır. */
export async function openAiRequestJson<T>(
  url: string,
  init: RequestInit,
  networkOpts: OpenAiSafeFetchOptions,
): Promise<T> {
  const res = await openAiRequest(url, init, networkOpts);
  try {
    return (await res.json()) as T;
  } catch {
    throw new LocalizedError(msg("gw.openai.badJson", { host: safeUrlHost(url) }));
  }
}
