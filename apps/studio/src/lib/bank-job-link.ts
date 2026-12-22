import type { BankJobForm } from "@ys/pipeline/light";

/**
 * Hata veren karakter çizimi için bağlantı: çizim bir karakterin sayfasından başladıysa o karakterin sayfası,
 * değilse çizgi görünümü formu başarısız denemenin alanlarıyla dolu açılır.
 */
export function bankJobHref(form?: BankJobForm): string {
  if (form?.characterId) return `/characters/${encodeURIComponent(form.characterId)}`;
  const query = new URLSearchParams({ new: "1", kind: "video" });
  for (const key of ["name", "description", "role", "pack", "lineStyle", "reference"] as const) {
    const value = form?.[key];
    if (value) query.set(key, value);
  }
  return `/characters?${query}`;
}
