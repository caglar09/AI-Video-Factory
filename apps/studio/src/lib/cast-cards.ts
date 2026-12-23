import { isCardShaky, isCardUsable, usableSlotsOf } from "@ys/core";
import { CharacterRepository, listGallery } from "@ys/pipeline/light";
import type { AssetStore } from "@ys/storage";
import type { CastCards } from "./types";

/**
 * Kadro durağının kimlik kartı bilgisi (gerçekçi modlar): kadroya bağlı karakterler ve seçilebilecek kullanılabilir
 * kartlar. Vektör bölümünde kimlik kartı kullanılmaz, kütüphane `EpisodeResponse.library`'dir.
 */
export async function castCardsOf(store: AssetStore, cardCast: Record<string, string> = {}): Promise<CastCards> {
  const repo = new CharacterRepository(store);
  const [characters, gallery] = await Promise.all([repo.list(), listGallery(store)]);
  const keys = new Map(gallery.map((item) => [item.id, item.key]));
  const usable = new Map<string, CastCards["options"][number]>();
  for (const character of characters) {
    const card = await repo.getIdentityCard(character.id);
    if (!isCardUsable(card)) continue;
    const front = usableSlotsOf(card!).find((slot) => slot.slotId === "front");
    const image = front && keys.get(front.itemId);
    usable.set(character.id, { id: character.id, name: character.name, shaky: isCardShaky(card!), ...(image ? { image } : {}) });
  }
  const cards: CastCards["cards"] = {};
  for (const [castId, characterId] of Object.entries(cardCast)) {
    const found = usable.get(characterId);
    if (found) cards[castId] = { characterId, name: found.name, shaky: found.shaky };
  }
  return { cards, options: [...usable.values()] };
}
