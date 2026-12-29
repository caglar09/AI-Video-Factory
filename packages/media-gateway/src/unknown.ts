import { msg, type Text } from "@ys/core";
import { getJson, putJson, type AssetStore } from "@ys/storage";
import { SubmittedJobError } from "./types.ts";

/*
 * Sonucu bilinmeyen ücretli istekler: sağlayıcı işi kabul etti, sonuç gelmedi (ücret alınmış olabilir). Kayıt işin
 * (bölüm ya da fotoğraf işi) ve öğenin adıyla tutulur; durdukça o öğe için ücretli istek gönderilmez. Kaydı yalnız
 * kullanıcının açık isteği siler ("Devam et", o öğeyi yeniden çizmek, CLI --retry-unknown). Yanıt gövdesi yazılmaz.
 */
export interface UnknownRequest {
  stage: string;
  refId: string;
  jobId?: string;
  at: string;
  /** Yalnız işi sonradan sorulabilen servislerde (`ProviderAdapter.resume`): kimin işi ve hangi isteğin. */
  providerId?: string;
  requestHash?: string;
}

/** Sonucu bilinmeyen istek yüzünden duran çağrı; iş "atlandı" diye geçilmez. */
export class UnknownResultError extends SubmittedJobError {
  /** `reason` verilirse işin sonucu sonradan sorulabilir: ileti bunu ve nedeni söyler. */
  constructor(request: UnknownRequest, reason?: Text) {
    const params = { item: request.refId || request.stage || "?", job: request.jobId ?? "?", at: request.at };
    super(reason === undefined ? msg("gw.unknownResult", params) : msg("gw.jobPending", { ...params, reason }), request.jobId);
  }
}

export const unknownPrefix = (workId: string): string => `unknown/${workId}/`;
export const unknownKey = (workId: string, stage: string, refId: string): string =>
  `${unknownPrefix(workId)}${encodeURIComponent(stage)}~${encodeURIComponent(refId)}.json`;

export const readUnknown = (store: AssetStore, key: string) => getJson<UnknownRequest>(store, key);
export const writeUnknown = (store: AssetStore, key: string, request: UnknownRequest) => putJson(store, key, request);

export async function hasUnknown(store: AssetStore, workId: string): Promise<boolean> {
  return (await store.list(unknownPrefix(workId))).length > 0;
}

/** Kullanıcı yeniden istedi: işin (verilirse yalnız bu aşamanın ya da öğelerin) kayıtları silinir. */
export async function forgetUnknown(store: AssetStore, workId: string, only: { stage?: string; refIds?: readonly string[] } = {}): Promise<void> {
  const prefix = unknownPrefix(workId);
  for (const key of await store.list(prefix)) {
    const [stage, refId] = key.slice(prefix.length, -".json".length).split("~").map(decodeURIComponent) as [string, string];
    if ((only.stage === undefined || only.stage === stage) && (!only.refIds || only.refIds.includes(refId))) await store.delete(key);
  }
}
