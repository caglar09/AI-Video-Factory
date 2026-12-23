import { isMsg, msg, type Msg } from "./messages/index.ts";

import { AsyncLocalStorage } from "node:async_hooks";
import { extractSafeErrorReason, redactFailureRaw, redactSecrets } from "./redact.ts";

export const failurePrompts = new AsyncLocalStorage<readonly (string | undefined)[]>();

export function safeFailureRaw(text: string): string {
  return redactFailureRaw(text, failurePrompts.getStore());
}

/** Çeviri biçimini korurken parametrelere istem veya kimlik bilgisi taşınmasını önler. */
export function safeFailureMessage(text: Msg): Msg {
  if (!text.params) return text;
  return { key: text.key, params: Object.fromEntries(Object.entries(text.params).map(([key, value]) => [
    key, typeof value === "string" ? messageParam(key, value) : isMsg(value) ? safeFailureMessage(value) : value,
  ])) };
}

function messageParam(key: string, value: string) {
  if (key === "status" || key === "agent") return redactSecrets(value);
  if (key === "body") {
    const reason = extractSafeErrorReason(value, 300, true);
    if (reason) return msg("gw.reason", { text: safeFailureRaw(reason) });
  }
  return safeFailureRaw(value);
}
