import type { BankJobForm } from "@ys/pipeline/light";
import { characterHref, newCharacterHref, type NewCharacterQuery } from "./routes";

/**
 * Hata veren karakter çizimi için bağlantı: çizim bir karakterin sayfasından başladıysa o karakterin sayfası,
 * değilse çizgi görünümü formu başarısız denemenin alanlarıyla dolu açılır.
 */
export function bankJobHref(form?: BankJobForm): string {
  if (form?.characterId) return characterHref(form.characterId);
  const query: NewCharacterQuery = { kind: "video" };
  for (const key of ["name", "description", "role", "pack", "lineStyle", "reference"] as const) {
    const value = form?.[key];
    if (value) query[key] = value;
  }
  return newCharacterHref(query);
}
