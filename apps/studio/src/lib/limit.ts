/** "Harcama sınırı" alanının değeri: boş ya da geçersizse sınır yoktur ve istekte hiç gönderilmez. */
export function limitOf(value: unknown): number | undefined {
  const usd = Number(value);
  return Number.isFinite(usd) && usd > 0 ? usd : undefined;
}
