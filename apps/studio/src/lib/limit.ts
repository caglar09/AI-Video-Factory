import type { Translate } from "./i18n.ts";

/** "Harcama sınırı" alanının değeri: boş ya da geçersizse sınır yoktur ve istekte hiç gönderilmez. */
export function limitOf(value: unknown): number | undefined {
  const usd = Number(value);
  return Number.isFinite(usd) && usd > 0 ? usd : undefined;
}

/**
 * Harcanan tutarın yazısı: fiyatı bilinmeyen harcama varsa "$0" yazılmaz; bilinen tutar ayrı, yanında
 * "fiyat bildirmiyor" durur (plan §7.10).
 */
export function spentText(t: Translate, usd: (amount: number) => string, amount: number, unpriced: number | undefined): string {
  if (!unpriced) return usd(amount);
  return amount > 0 ? t("cost.knownPlusUnpriced", { usd: usd(amount) }) : t("limit.unpriced");
}

export const unpricedOf = (groups: readonly { unpriced?: number }[]): number => groups.reduce((n, g) => n + (g.unpriced ?? 0), 0);

/** Tahmin satırlarında fiyatı bilinmeyen servis sayısı. Servisi olmayan (`reason`) satır sayılmaz. */
export const unpricedRows = (rows: readonly { priceKnown?: boolean; reason?: unknown }[]): number =>
  rows.filter((r) => r.priceKnown === false && !r.reason).length;
