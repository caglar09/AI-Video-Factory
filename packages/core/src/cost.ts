import { z } from "zod";
import { formatUsd, usd as usdToMicros, type Micros } from "./money.ts";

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
  /** Hareket notlu videoda hareketli çekim listesi de onaylandı (plan §7.18, K17). Yeni çekim planı bunu kaldırır. */
  clips: z.boolean().optional(),
  /** `clips` ile: onay anında hareketli olan çekimler. Fiyat bildirmeyen servis başka çekim için yeniden sorar. */
  clipShots: z.array(z.string()).optional(),
  /** `clips` ile: kartta adı yazan, fiyat bildirmeyen servisler. Listede olmayan böyle bir servis yeniden sorar. */
  clipUnpriced: z.array(z.string()).optional(),
  /** Onaylanan soruda adı yazan, fiyat bildirmeyen servisler: bu işte yeniden sorulmadan çağrılır (klipler hariç). */
  unpriced: z.array(z.string()).optional(),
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
  /** Hareket notlu video: sorulan, hareketli çekimlerin kesin tutarıdır. */
  clips: z.object({ shots: z.number().int().nonnegative(), moving: z.number().int().nonnegative() }).optional(),
  /** "Hareketi dene" klibi: onayı yalnız o denemeye geçer (`EpisodeState.trialApproval`). */
  trial: z.boolean().optional(),
  /** Hareket notlu video, çekimlerden önceki soru: hareketli çekimler bu tutarda yoktur, ayrıca sorulur; en çok bu kadar. */
  clipUpperUsd: z.number().nonnegative().optional(),
  /** Sorunun sorulduğu aşama (eski kayıtlarda yok). */
  stage: z.string().optional(),
  /** `clips` ile: sorulduğu anda hareketli olan çekimler (eski kayıtlarda yok). */
  shots: z.array(z.string()).optional(),
});
export type CostRequest = z.infer<typeof CostRequest>;

/**
 * Sorunun kimliği: kartta görülen ve onayın yetki verdiği her şey (tutarlar, kapsam, servisler). Onay bunu geri
 * gönderir; kayıttaki soru değiştiyse tutar aynı olsa da onay yazılmaz. Sorulduğu an (`at`) kimliğe girmez: aynı soru
 * yeniden sorulunca geçerli kalır.
 */
export function costQuestion(request: CostRequest): string {
  const { usd, spentUsd, clipUpperUsd, stage, providerId, unknownProviders, clips, shots, trial } = request;
  return JSON.stringify([
    usd, spentUsd, clipUpperUsd ?? null,
    stage ?? null, clips ? [clips.shots, clips.moving] : null, shots ?? null, trial ?? false,
    providerId, [...new Set(unknownProviders)].sort(),
  ]);
}

/** Sente yukarı yuvarlar; kayan nokta artığı bir sent eklemesin diye küçük pay düşülür. */
export const centsUp = (value: number): number => Math.ceil(value * 100 - 1e-6) / 100 || 0; // -0 yazılmasın

export const approvalCeilingUsd = (amount: number): number => centsUp(amount * APPROVAL_CEILING);

/** Onaylı bir işin toplam harcama tavanı. */
export const approvalCapUsd = (approval: CostApproval): number => (approval.spentUsd ?? 0) + approvalCeilingUsd(approval.usd);

export const UNPRICED_LABEL = { tr: "fiyat bildirmiyor", en: "price not reported" } as const;

/** Harcama yazısı: fiyatı bilinmeyen harcama varsa $0 yazılmaz, bilinen tutar ayrı durur (plan §7.10). */
export function spendLabel(micros: Micros, unpriced: number | boolean | undefined, label: string = UNPRICED_LABEL.tr): string {
  if (!unpriced) return formatUsd(micros);
  return micros > 0 ? `${formatUsd(micros)} + ${label}` : label;
}

/** Sorulan tutarın yazısı: tamamı fiyat bildirmeyen servisteyse "$0" değil, servis adı ve "fiyat bildirmiyor". */
export function askedLabel(request: Pick<CostRequest, "usd" | "unknownProviders">, label: string = UNPRICED_LABEL.tr): string {
  if (!request.usd && request.unknownProviders.length) return `${request.unknownProviders.join(", ")}: ${label}`;
  return formatUsd(usdToMicros(request.usd));
}

const AMOUNT_KEYS = ["costMicros", "paidImageCostMicroUsd", "micros", "estimateMicros"];

/**
 * CLI ve MCP'nin ham kayıt çıktıları için: `priceKnown: false` (ya da `unpriced` sayılı) kayıtta sıfır tutar `null` olur
 * ve yanına "fiyat bildirmiyor" yazılır.
 */
export function markUnpriced<T>(value: T, label: string = UNPRICED_LABEL.tr): T {
  if (Array.isArray(value)) return value.map((item) => markUnpriced(item, label)) as T;
  if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) out[key] = markUnpriced(item, label);
  // Tamamı fiyat bildirmeyen servisteki harcama sorusu: "0" yerine boş tutar.
  if (out.usd === 0 && Array.isArray(out.unknownProviders) && out.unknownProviders.length) {
    out.usd = null;
    if (out.ceilingUsd === 0) out.ceilingUsd = null;
    out.price = label;
  }
  if (out.priceKnown === false || (typeof out.unpriced === "number" && out.unpriced > 0)) {
    for (const key of AMOUNT_KEYS) if (out[key] === 0) out[key] = null;
    out.price = label;
  }
  return out as T;
}
