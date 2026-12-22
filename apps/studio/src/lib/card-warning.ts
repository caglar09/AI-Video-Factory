import { isCardApproved, missingSlots, type CharacterIdentityCard } from "@ys/core";

/**
 * Yandan ve arkadan çekimlerin kayabileceği kart: onaysız ya da sağ/arka görünüşü yok.
 * Soldan görünüm sayılmaz: eski tam kartlarda yoktur.
 */
export const shakyCard = (card: CharacterIdentityCard): boolean =>
  !isCardApproved(card) || missingSlots(card, "angles").some((id) => id !== "left");
