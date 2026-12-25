import { LocalizedError, msg, usd } from "@ys/core";
import { applyRoute, billingOfAdapter, priceKnown, type CostLedger, type GenerationRequest, type MediaGateway, type RunOptions } from "@ys/media-gateway";
import type { EpisodeState } from "./state.ts";
import { voiceFields, voicePolicy } from "./voice-choice.ts";

/*
 * Okunuş penceresindeki "Dinle": tek kelimeyi bölümün sesiyle okur. Ses aşamasıyla aynı sağlayıcı seçilir; aynı kelime
 * ikinci kez dinlenince ağ geçidinin önbelleğinden gelir. Ücretli çağrı yalnız kullanıcının gördüğü tutarla yapılır.
 */

/** Ekranda düğmenin yanında yazan tutar; `chars` varsa ses kotalıdır ("kotandan 12 karakter"). */
export interface ListenCost {
  usd: number;
  priceKnown: boolean;
  unknownProviders: string[];
  chars?: number;
  paidBy?: "local" | "subscription";
}

async function planListen(state: EpisodeState, gateway: MediaGateway, text: string) {
  const policy = voicePolicy(state.input, { tier: state.input.tier, ...(state.voiceProviderId ? { allow: [state.voiceProviderId] } : {}) });
  for (const capability of ["tts_timestamps", "tts"] as const) {
    const req: GenerationRequest = { capability, quality: "standard", text, ...voiceFields(state.input), language: state.input.lang };
    const first = gateway.plan(req, applyRoute(req, policy, await gateway.routeOf(capability)))[0];
    if (first) return { req, ...first };
  }
  throw new LocalizedError(msg("err.voice.noProvider"));
}

export async function listenCost(state: EpisodeState, gateway: MediaGateway, text: string): Promise<ListenCost> {
  const { adapter, estimateMicros } = await planListen(state, gateway, text);
  const known = priceKnown(adapter.price), billing = billingOfAdapter(adapter);
  const paidBy = estimateMicros > 0 ? undefined : adapter.local ? "local" : billing === "subscription" ? "subscription" : undefined;
  return { usd: estimateMicros / 1_000_000, priceKnown: known, unknownProviders: known ? [] : [adapter.id], ...(adapter.quota ? { chars: text.length } : {}), ...(paidBy ? { paidBy } : {}) };
}

export async function listenWord(opts: { state: EpisodeState; gateway: MediaGateway; ledger: CostLedger; text: string; approvedUsd?: number; approvedUnpriced?: readonly string[]; refId?: string }): Promise<{ key: string }> {
  const { state, gateway } = opts;
  const { req, adapter, estimateMicros } = await planListen(state, gateway, opts.text);
  let caps: Pick<RunOptions, "budgetCapMicros" | "approvalCapMicros"> = {};
  // Onay yoksa sınır verilmez: ağ geçidi fiyatı bilinen ücretli sağlayıcıyı çağırmadan durdurur.
  if (estimateMicros > 0 && opts.approvedUsd !== undefined) {
    if (estimateMicros > usd(opts.approvedUsd)) throw new LocalizedError(msg("err.cost.changed"));
    const allowed = (await opts.ledger.spent(state.id)) + estimateMicros;
    caps = state.input.budgetUsd !== undefined ? { budgetCapMicros: Math.min(usd(state.input.budgetUsd), allowed) } : { approvalCapMicros: allowed };
  }
  // Fiyat bildirmeyen ses: düğmenin yanında adı yazan servis (ya da bölüm onayındaki) çağrılır.
  const unpriced = [...(state.costApproval?.unpriced ?? []), ...(opts.approvedUnpriced ?? [])];
  const result = await gateway.generate(req, { policy: voicePolicy(state.input, { tier: state.input.tier, allow: [adapter.id] }), episodeId: state.id, stage: "voice", refId: opts.refId ?? "listen", ...caps, approvedUnpriced: unpriced });
  return { key: result.files[0]!.key };
}
