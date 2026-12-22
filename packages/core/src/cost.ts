import { z } from "zod";

/*
 * Harcama onayı (plan §7.10, seçim C): sınır yazılmamışsa fiyatı bilinen ücretli çağrıdan önce tutar bir kez sorulur.
 * İstemci de tavanı gösterdiği için hesap burada, bağımlılıksız durur.
 */

/** K13: onaylanan tutarın tavanı tahminin 1,25 katıdır, sente yukarı yuvarlanır. */
export const APPROVAL_CEILING = 1.25;

export const CostApproval = z.object({
  /** Onaylanan tutar: sorulduğu anda kalan ücretli medyanın tahmini. */
  usd: z.number().nonnegative(),
  at: z.string(),
  /** Onay anında harcanmış olan; tavan bunun üstüne eklenir. */
  spentUsd: z.number().nonnegative().optional(),
});
export type CostApproval = z.infer<typeof CostApproval>;

/** Sorulan, henüz onaylanmamış tutar. */
export const CostRequest = z.object({
  usd: z.number().nonnegative(),
  at: z.string(),
  spentUsd: z.number().nonnegative(),
  providerId: z.string(),
  /** Onaylanırsa bundan sonra en çok harcanacak tutar. */
  ceilingUsd: z.number().nonnegative(),
  /** Fiyat bildirmeyen servisler: tavan onları durduramaz. */
  unknownProviders: z.array(z.string()),
  /** Onaydan sonra işi sürdürecek komut (bölümde yalnız tek aşama ya da deneme karesi çalıştırıldıysa farklıdır). */
  retry: z.array(z.string()).optional(),
});
export type CostRequest = z.infer<typeof CostRequest>;

/** Sente yukarı yuvarlar; kayan nokta artığı bir sent eklemesin diye küçük pay düşülür. */
export const centsUp = (value: number): number => Math.ceil(value * 100 - 1e-6) / 100;

export const approvalCeilingUsd = (amount: number): number => centsUp(amount * APPROVAL_CEILING);

/** Onaylı bir işin toplam harcama tavanı. */
export const approvalCapUsd = (approval: CostApproval): number => (approval.spentUsd ?? 0) + approvalCeilingUsd(approval.usd);
