import { approvalCapUsd, approvalCeilingUsd, centsUp, LocalizedError, msg, usd, type CostApproval, type CostRequest } from "@ys/core";
import type { CostApprovalRequiredError, RunOptions } from "@ys/media-gateway";

/*
 * Harcama onayının üretim tarafı. Denetimin kendisi ağ geçidindedir (`MediaGateway.generate`); burada yalnız ona
 * verilecek sınır ve kullanıcıya sorulacak tutar hesaplanır.
 */

/**
 * Ağ geçidine verilecek sınır: kullanıcının yazdığı sınır onaydır; yoksa verilen onayın tavanı. İkisi de yoksa boş
 * döner ve ağ geçidi fiyatı bilinen ücretli hiçbir sağlayıcıyı çağırmaz.
 */
export function spendLimits(budgetUsd: number | undefined, approval: CostApproval | undefined): Pick<RunOptions, "budgetCapMicros" | "approvalCapMicros"> {
  if (budgetUsd !== undefined) return { budgetCapMicros: usd(budgetUsd) };
  return approval ? { approvalCapMicros: usd(approvalCapUsd(approval)) } : {};
}

/** Ağ geçidinin durdurduğu çağrıdan sorulacak soru; tutar en az o çağrınınki kadardır (onay sonrası yeniden takılmasın). */
export function costRequestOf(
  error: CostApprovalRequiredError,
  remaining: { usd: number; unknownProviders: readonly string[] },
  now = new Date(),
): CostRequest {
  const amount = centsUp(Math.max(remaining.usd, error.estimateMicros / 1_000_000));
  return {
    usd: amount,
    at: now.toISOString(),
    spentUsd: error.spentMicros / 1_000_000,
    providerId: error.providerId,
    ceilingUsd: approvalCeilingUsd(amount),
    unknownProviders: [...new Set([...remaining.unknownProviders, ...error.unknownProviders])],
  };
}

/**
 * Bekleyen soruyu onaya çevirir. `seenUsd` kullanıcının ekranda gördüğü tutardır: arada tutar değiştiyse onay
 * yazılmaz.
 */
export function approvalFor(waitingFor: string | undefined, request: CostRequest | undefined, seenUsd?: number, now = new Date()): CostApproval {
  if (waitingFor !== "cost" || !request) throw new LocalizedError(msg("err.cost.notWaiting"));
  if (seenUsd !== undefined && seenUsd !== request.usd) throw new LocalizedError(msg("err.cost.changed"));
  return { usd: request.usd, at: now.toISOString(), spentUsd: request.spentUsd };
}
