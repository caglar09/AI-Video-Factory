/**
 * Karakter kimlik kartının tek okuyucusu ve yazıcısı. Kartın iki biçimi vardır: eski alanlar (`views`, `expressions`,
 * `poses`) ve `slots[]`. Yeni kart ikisini de yazar (eski kod eski alanları okur); `slots` varsa kaynak odur.
 */
import { CARD_DIRECTIONS, type CharacterCardSlot, type CharacterIdentityCard } from "./characters.ts";

export const CARD_EXPRESSIONS = ["happy", "sad", "angry", "surprised"] as const;
export const CARD_POSES = ["standing", "walking", "sitting", "gesturing"] as const;
const GROUPS = ["direction", "expression", "pose", "custom"] as const;

/** Eski kartın yuvaları: yan görünüş "side" etiketiyle Sağdan kutusunda durur, Soldan boş kalır. */
function legacySlots(card: CharacterIdentityCard): CharacterCardSlot[] {
  const views = ([["front", "front"], ["right", "side"], ["back", "back"]] as const).flatMap(([slotId, field]) => {
    const itemId = card.views[field];
    return itemId ? [{ slotId, group: "direction" as const, label: field, itemId }] : [];
  });
  return [
    ...views,
    ...card.expressions.map((x) => ({ slotId: x.id, group: "expression" as const, label: x.label, itemId: x.itemId })),
    ...card.poses.map((x) => ({ slotId: x.id, group: "pose" as const, label: x.label, itemId: x.itemId })),
  ];
}

const orderOf = (slot: CharacterCardSlot) =>
  GROUPS.indexOf(slot.group) * 10 + (slot.group === "direction" ? (CARD_DIRECTIONS as readonly string[]).indexOf(slot.slotId) : 0);

/** Kartın bütün görünümleri (kusurlular dahil) sabit sırayla: yönler (ön, sağ, sol, arka), ifadeler, pozlar, özel. */
export function cardSlotsOf(card: CharacterIdentityCard): CharacterCardSlot[] {
  return card.slots ? [...card.slots].sort((a, b) => orderOf(a) - orderOf(b)) : legacySlots(card);
}

/** Kusurlu görünüm ancak kullanıcı kabul ettiyse kullanılır. */
export const isSlotUsable = (slot: CharacterCardSlot): boolean => !slot.issues?.length || Boolean(slot.acceptedAt);

/** Referans olabilecek görünümler, `cardSlotsOf` sırasıyla. */
export const usableSlotsOf = (card: CharacterIdentityCard): CharacterCardSlot[] => cardSlotsOf(card).filter(isSlotUsable);

/** Onaylı mı: `approvedAt`, o yoksa eski `status: "ready"`. */
export const isCardApproved = (card: Pick<CharacterIdentityCard, "status" | "approvedAt"> | null | undefined): boolean =>
  Boolean(card && (card.approvedAt || card.status === "ready"));

/** Üretimde kullanılabilir mi: önden görünüm şarttır, onay şart değildir. */
export const isCardUsable = (card: CharacterIdentityCard | null | undefined): boolean =>
  Boolean(card && usableSlotsOf(card).some((s) => s.slotId === "front"));

/**
 * Kullanılabilir görseli olmayan kutuların kimlikleri. "angles" dört yön; "full" 12'li set (yönler, 4 ifade, 4 poz).
 * İfade ve poz kimliği ya da adı eşleşmese de dört görsel tam sayılır (eski kayıtlar).
 */
export function missingSlots(card: CharacterIdentityCard, set: "angles" | "full"): string[] {
  const usable = usableSlotsOf(card);
  const directions: string[] = CARD_DIRECTIONS.filter((id) => !usable.some((s) => s.group === "direction" && s.slotId === id));
  if (set === "angles") return directions;
  const missing = (group: "expression" | "pose", labels: readonly string[]) => {
    const have = usable.filter((s) => s.group === group);
    const unmatched = labels
      .map((label, i) => ({ id: `${group}-${i + 1}`, label }))
      .filter((want) => !have.some((s) => s.slotId === want.id || s.label.toLowerCase() === want.label));
    return unmatched.slice(0, Math.max(0, labels.length - have.length)).map((want) => want.id);
  };
  return [...directions, ...missing("expression", CARD_EXPRESSIONS), ...missing("pose", CARD_POSES)];
}

/**
 * Yandan ve arkadan çekimlerin kayabileceği kart: onaysız ya da sağ/arka görünüşü yok. Soldan görünüm sayılmaz: eski
 * tam kartlarda yoktur. Stüdyo formları, CLI ve MCP aynı kuralla uyarır.
 */
export const isCardShaky = (card: CharacterIdentityCard): boolean =>
  !isCardApproved(card) || missingSlots(card, "angles").some((id) => id !== "left");

/** Kimliği sabit kalsın diye gönderilen yön referansları: ön, sağ (yoksa sol), arka. */
export function directionRefs(card: CharacterIdentityCard): CharacterCardSlot[] {
  const usable = new Map(usableSlotsOf(card).filter((s) => s.group === "direction").map((s) => [s.slotId, s]));
  return [usable.get("front"), usable.get("right") ?? usable.get("left"), usable.get("back")].filter((s): s is CharacterCardSlot => Boolean(s));
}

/** Eski on bir görsel tamam mı (eski şemanın "ready" şartı). */
const legacyComplete = (card: Pick<CharacterIdentityCard, "views" | "expressions" | "poses">) =>
  Boolean(card.views.front && card.views.side && card.views.back) && card.expressions.length === 4 && card.poses.length === 4;

/** Kartı yeni görünümlerle yazar: `slots` saklanır, eski alanlar kullanılabilir görünümlerden türetilir (sağ → side). */
export function withCardSlots(card: CharacterIdentityCard, slots: readonly CharacterCardSlot[], now: string): CharacterIdentityCard {
  const usable = slots.filter(isSlotUsable);
  const direction = (slotId: string) => usable.find((s) => s.slotId === slotId)?.itemId;
  const items = (group: "expression" | "pose") => usable.filter((s) => s.group === group).map((s) => ({ id: s.slotId, label: s.label, itemId: s.itemId }));
  const front = direction("front");
  const side = direction("right");
  const back = direction("back");
  const legacy = {
    views: { ...(front ? { front } : {}), ...(side ? { side } : {}), ...(back ? { back } : {}) },
    expressions: items("expression"),
    poses: items("pose"),
  };
  // Onay, kullanıcının gördüğü görselleri kapsar: karta yeni görsel girince düşer. Eski onaylı kartta onay zamanı
  // yoktu: son yazılış onay anı sayılır.
  const { approvedAt: before, ...rest } = card;
  const seen = new Set(cardSlotsOf(card).map((s) => s.itemId));
  const approvedAt = slots.every((s) => seen.has(s.itemId)) ? before ?? (card.status === "ready" ? card.updatedAt : undefined) : undefined;
  return {
    ...rest,
    ...legacy,
    slots: [...slots],
    ...(approvedAt ? { approvedAt } : {}),
    status: approvedAt && legacyComplete(legacy) ? "ready" : "draft",
    updatedAt: now,
  };
}

/** Kartı onaylar; set eksik olabilir. "ready" yalnız eski on bir görsel tamamsa yazılır. */
export function approveCard(card: CharacterIdentityCard, now: string): CharacterIdentityCard {
  return { ...card, approvedAt: now, status: legacyComplete(card) ? "ready" : "draft", updatedAt: now };
}
