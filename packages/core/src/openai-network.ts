import { lookup } from "node:dns/promises";
import {
  assertSafeOpenAiUrl,
  resolveAndCheckOpenAiUrl,
  safeOpenAiFetch,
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

/** Sunucu tarafı URL/DNS doğrulaması; başarısızsa yerelleştirilmiş `LocalizedError` fırlatır. */
export function assertSafeOpenAiUrlWithDns(raw: string, options: OpenAiUrlCheckOptions = {}): Promise<string> {
  return assertSafeOpenAiUrl(raw, {
    ...options,
    resolveHost: options.resolveHost ?? nodeResolveHost,
  });
}

/** Node ortamında DNS/IP/HTTPS/redirect korumalı `fetch` sarmalayıcısı. */
export function safeOpenAiNodeFetch(
  url: string,
  init?: RequestInit,
  options: OpenAiSafeFetchOptions = {},
): Promise<Response> {
  return safeOpenAiFetch(url, init, {
    ...options,
    resolveHost: options.resolveHost ?? nodeResolveHost,
  });
}
