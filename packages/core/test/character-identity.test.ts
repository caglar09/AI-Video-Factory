import { describe, expect, it } from "vitest";
import { CharacterIdentityCard, CharacterWorkInput, WORK_KINDS_BY_ID } from "../src/index.ts";

const now = "2026-12-03T00:00:00.000Z";
const card = {
  id: "card-1", characterId: "mina", views: { front: "front", side: "side", back: "back" },
  expressions: Array.from({ length: 4 }, (_, i) => ({ id: `e${i}`, label: `expression ${i}`, itemId: `ei${i}` })),
  poses: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, label: `pose ${i}`, itemId: `pi${i}` })),
  status: "ready", createdAt: now, updatedAt: now,
};

describe("character identity work", () => {
  it("marks character work ready with its approved stage sequence", () => {
    expect(WORK_KINDS_BY_ID.character).toMatchObject({ status: "ready", stages: ["brief", "identity", "references", "generate", "review"] });
  });

  it("takes an optional USD cap and validates the character identifier", () => {
    expect(CharacterWorkInput.parse({ characterId: "mina", budgetUsd: 1 })).toMatchObject({ characterId: "mina", budgetUsd: 1, tier: "economy" });
    expect(CharacterWorkInput.parse({ characterId: "mina" })).not.toHaveProperty("budgetUsd");
    expect(CharacterWorkInput.safeParse({ characterId: "../mina", budgetUsd: 1 }).success).toBe(false);
    expect(CharacterWorkInput.safeParse({ characterId: "mina", budgetUsd: 0 }).success).toBe(false);
  });

  it("accepts draft cards but requires three views, four expressions and four poses for ready", () => {
    expect(CharacterIdentityCard.safeParse({ ...card, status: "draft", views: {}, expressions: [], poses: [] }).success).toBe(true);
    expect(CharacterIdentityCard.parse(card).expressions).toHaveLength(4);
    expect(CharacterIdentityCard.parse(card).poses).toHaveLength(4);
    expect(CharacterIdentityCard.safeParse({ ...card, poses: card.poses.slice(0, 3) }).success).toBe(false);
    expect(CharacterIdentityCard.safeParse({ ...card, views: { front: "front" } }).success).toBe(false);
  });
});
