import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CharacterIdentityCard, type CharacterCardSlot, type CharacterIdentityCard as Card } from "../src/characters.ts";
import { approveCard, cardSlotsOf, directionRefs, isCardApproved, isCardShaky, isCardUsable, isSlotUsable, missingSlots, usableSlotsOf, withCardSlots } from "../src/character-card.ts";
import { msg } from "../src/messages/index.ts";

const AT = "2026-12-01T00:00:00.000Z";
const NOW = "2026-12-22T00:00:00.000Z";
const MOODS = ["happy", "sad", "angry", "surprised"];
const POSES = ["standing", "walking", "sitting", "gesturing"];

function legacy(over: Partial<Card> = {}): Card {
  return CharacterIdentityCard.parse({
    id: "c-card", characterId: "c1",
    views: { front: "f", side: "s", back: "b" },
    expressions: MOODS.map((label, i) => ({ id: `expression-${i + 1}`, label, itemId: `e${i}` })),
    poses: POSES.map((label, i) => ({ id: `pose-${i + 1}`, label, itemId: `p${i}` })),
    status: "ready", createdAt: AT, updatedAt: AT, ...over,
  });
}
const blank = (): Card => legacy({ views: {}, expressions: [], poses: [], status: "draft" });
const view = (slotId: string, itemId: string, over: Partial<CharacterCardSlot> = {}): CharacterCardSlot => ({ slotId, group: "direction", label: slotId, itemId, ...over });
const flaw = { issues: [{ code: "wrong_person" as const, text: msg("err.character.cardMismatch") }] };
const shape = (card: Card) => cardSlotsOf(card).map((s) => `${s.slotId}:${s.group}:${s.label}:${s.itemId}`);

describe("eski kartın okunması", () => {
  it("yan görünüş Sağdan kutusunda 'side' etiketiyle durur, Soldan boştur", () => {
    expect(shape(legacy())).toEqual([
      "front:direction:front:f", "right:direction:side:s", "back:direction:back:b",
      "expression-1:expression:happy:e0", "expression-2:expression:sad:e1", "expression-3:expression:angry:e2", "expression-4:expression:surprised:e3",
      "pose-1:pose:standing:p0", "pose-2:pose:walking:p1", "pose-3:pose:sitting:p2", "pose-4:pose:gesturing:p3",
    ]);
  });
  it("onaylı 11'li kart onaylı ve kullanılabilirdir; eksik yalnız Soldan'dır", () => {
    expect(isCardApproved(legacy())).toBe(true);
    expect(isCardUsable(legacy())).toBe(true);
    expect(missingSlots(legacy(), "full")).toEqual(["left"]);
    expect(missingSlots(legacy(), "angles")).toEqual(["left"]);
  });
  it("taslak kart onaylı değildir; yalnız önden görünümle kullanılabilir", () => {
    const front = legacy({ views: { front: "f" }, expressions: [], poses: [], status: "draft" });
    expect(isCardApproved(front)).toBe(false);
    expect(isCardUsable(front)).toBe(true);
    expect(missingSlots(front, "angles")).toEqual(["right", "left", "back"]);
    expect(missingSlots(front, "full")).toEqual(["right", "left", "back", "expression-1", "expression-2", "expression-3", "expression-4", "pose-1", "pose-2", "pose-3", "pose-4"]);
  });
  it("kimliği farklı dört ifade tam sayılır; eksik sayısı adıyla eşleşmeyenlerden seçilir", () => {
    const odd = legacy({ expressions: ["a", "b", "c", "d"].map((id) => ({ id, label: id, itemId: id })), poses: [{ id: "x", label: "sitting", itemId: "x" }], status: "draft" });
    expect(missingSlots(odd, "full")).toEqual(["left", "pose-1", "pose-2", "pose-4"]);
  });
  it("kart yoksa hiçbiri", () => {
    expect(isCardApproved(null)).toBe(false);
    expect(isCardApproved(undefined)).toBe(false);
    expect(isCardUsable(null)).toBe(false);
    expect(isCardUsable(undefined)).toBe(false);
  });
});

describe("yeni kart", () => {
  const twelve = () => withCardSlots(blank(), [
    view("back", "b"), view("left", "l"), view("front", "f"), view("right", "r"),
    ...MOODS.map((label, i): CharacterCardSlot => ({ slotId: `expression-${i + 1}`, group: "expression", label, itemId: `e${i}` })),
    ...POSES.map((label, i): CharacterCardSlot => ({ slotId: `pose-${i + 1}`, group: "pose", label, itemId: `p${i}` })),
  ], NOW);

  it("12'li kart yön sırasıyla okunur ve eski alanlar da yazılır (sağ → side)", () => {
    const card = twelve();
    expect(cardSlotsOf(card).slice(0, 4).map((s) => s.slotId)).toEqual(["front", "right", "left", "back"]);
    expect(card.views).toEqual({ front: "f", side: "r", back: "b" });
    expect(card.expressions).toHaveLength(4);
    expect(card.poses.map((p) => p.itemId)).toEqual(["p0", "p1", "p2", "p3"]);
    expect(card.status).toBe("draft");
    expect(card.approvedAt).toBeUndefined();
    expect(card.updatedAt).toBe(NOW);
    expect(missingSlots(card, "full")).toEqual([]);
    expect(CharacterIdentityCard.parse(card)).toEqual(card);
  });
  it("yalnız önden görünümlü kart kullanılabilir ve eksik listesiyle onaylanır", () => {
    const card = withCardSlots(blank(), [view("front", "f")], NOW);
    expect(isCardUsable(card)).toBe(true);
    const approved = approveCard(card, NOW);
    expect(approved.approvedAt).toBe(NOW);
    expect(approved.status).toBe("draft");
    expect(isCardApproved(approved)).toBe(true);
    expect(missingSlots(approved, "full")).toHaveLength(11);
  });
  it("eski on bir görsel tamam ve onaylıysa status ready yazılır", () => {
    expect(approveCard(twelve(), NOW).status).toBe("ready");
  });
  it("onay aynı görsellerle yazılınca korunur; karta yeni görsel girince düşer, yeniden onaylanınca ready olur", () => {
    const front = approveCard(withCardSlots(blank(), [view("front", "f")], AT), AT);
    expect(withCardSlots(front, [view("front", "f")], NOW).approvedAt).toBe(AT);
    const filled = withCardSlots(front, cardSlotsOf(twelve()), NOW);
    expect(filled.approvedAt).toBeUndefined();
    expect(filled.status).toBe("draft");
    expect(approveCard(filled, NOW).status).toBe("ready");
  });
  it("onaysız taslak aynı görsellerle yazılınca onaylı sayılmaz", () => {
    const draft = withCardSlots(blank(), [view("front", "f")], AT);
    expect(withCardSlots(draft, [view("front", "f")], NOW)).not.toHaveProperty("approvedAt");
  });
  it("eski onaylı kart yazılırken onay zamanı updatedAt'ten taşınır; yeni görsel eski onayı da düşürür", () => {
    const same = withCardSlots(legacy(), cardSlotsOf(legacy()), NOW);
    expect(same.approvedAt).toBe(AT);
    expect(same.status).toBe("ready");
    const added = withCardSlots(legacy(), [...cardSlotsOf(legacy()), view("left", "l")], NOW);
    expect(added.approvedAt).toBeUndefined();
    expect(added.status).toBe("draft");
    expect(added.views).toEqual({ front: "f", side: "s", back: "b" });
  });
  it("uyarılacak kart: onaysız ya da sağ/arka görünüşü olmayan; soldan eksikliği sayılmaz", () => {
    const approved = (...ids: string[]) => approveCard(withCardSlots(blank(), ids.map((id) => view(id, id)), AT), AT);
    expect(isCardShaky(approved("front", "right", "back"))).toBe(false);
    expect(isCardShaky(approved("front", "back"))).toBe(true);
    expect(isCardShaky(approved("front"))).toBe(true);
    expect(isCardShaky(withCardSlots(blank(), ["front", "right", "back"].map((id) => view(id, id)), AT))).toBe(true);
    expect(isCardShaky(legacy())).toBe(false);
  });
  it("özel görünüm sonda durur ve eski alanlara yazılmaz", () => {
    const hat: CharacterCardSlot = { slotId: "custom-1", group: "custom", label: "red hat", description: "wearing a red hat", itemId: "h" };
    const card = withCardSlots(blank(), [hat, view("front", "f")], NOW);
    expect(cardSlotsOf(card).map((s) => s.slotId)).toEqual(["front", "custom-1"]);
    expect([card.views, card.expressions, card.poses]).toEqual([{ front: "f" }, [], []]);
  });
  it("kusurlu ve kabul edilmemiş görünüm kullanılmaz, eski alanlara da yazılmaz", () => {
    const card = withCardSlots(blank(), [view("front", "f"), view("right", "r", flaw), view("back", "b", { ...flaw, acceptedAt: NOW, score: 6 }), view("left", "l", { issues: [] })], NOW);
    expect(cardSlotsOf(card)).toHaveLength(4);
    expect(usableSlotsOf(card).map((s) => s.slotId)).toEqual(["front", "left", "back"]);
    expect(card.views).toEqual({ front: "f", back: "b" });
    expect(missingSlots(card, "angles")).toEqual(["right"]);
    expect(isSlotUsable(view("x", "x", flaw))).toBe(false);
  });
  it("kusurlu önden görünümle kart kullanılamaz", () => {
    expect(isCardUsable(withCardSlots(blank(), [view("front", "f", flaw)], NOW))).toBe(false);
  });
  it("referans yönleri: ön, sağ (yoksa sol), arka", () => {
    expect(directionRefs(twelve()).map((s) => s.itemId)).toEqual(["f", "r", "b"]);
    expect(directionRefs(withCardSlots(blank(), [view("front", "f"), view("left", "l")], NOW)).map((s) => s.itemId)).toEqual(["f", "l"]);
    expect(directionRefs(legacy()).map((s) => s.itemId)).toEqual(["f", "s", "b"]);
    expect(directionRefs(blank())).toEqual([]);
  });
});

describe("şema", () => {
  const parse = (slots: unknown) => CharacterIdentityCard.safeParse({ ...blank(), slots }).success;
  it("yinelenen kimlik, yanlış yön, yanlış özel kimlik ve beşinci ifade reddedilir", () => {
    expect(parse([view("front", "a"), view("front", "b")])).toBe(false);
    expect(parse([view("up", "a")])).toBe(false);
    expect(parse([{ slotId: "hat", group: "custom", label: "hat", itemId: "a" }])).toBe(false);
    for (const group of ["expression", "pose"]) expect(parse([1, 2, 3, 4, 5].map((n) => ({ slotId: `${group}-${n}`, group, label: "x", itemId: "a" })))).toBe(false);
  });
  it("eski eksik set `ready` yazılamaz", () => {
    const short = CharacterIdentityCard.safeParse({ ...blank(), views: { front: "f", side: "s", back: "b" }, status: "ready" });
    expect(short.error?.issues.map((i) => i.path.join("."))).toEqual(["expressions", "poses"]);
  });
  it("bilinmeyen kusur kodu ve bilinmeyen mesaj reddedilir", () => {
    expect(parse([view("front", "a", { issues: [{ code: "blurry" as never, text: msg("err.character.cardMismatch") }] })])).toBe(false);
    expect(parse([view("front", "a", { issues: [{ code: "cut_off", text: { key: "yok" } as never }] })])).toBe(false);
  });
});

// F5 öncesi `CharacterIdentityCard` şemasının sabit kopyası: değiştirilmez. `main` bugün kartı bununla okur.
const OldItem = z.object({ id: z.string().min(1), label: z.string().min(1), itemId: z.string().min(1) });
const OldCard = z.object({
  id: z.string().min(1),
  characterId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  views: z.object({ front: z.string().min(1).optional(), side: z.string().min(1).optional(), back: z.string().min(1).optional() }),
  expressions: z.array(OldItem).max(4),
  poses: z.array(OldItem).max(4),
  status: z.enum(["draft", "ready"]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
}).superRefine((card, ctx) => {
  if (card.status !== "ready") return;
  for (const view of ["front", "side", "back"] as const) {
    if (!card.views[view]) ctx.addIssue({ code: "custom", path: ["views", view], message: `Missing ${view} view` });
  }
  if (card.expressions.length !== 4) ctx.addIssue({ code: "custom", path: ["expressions"], message: "Ready cards require four expressions" });
  if (card.poses.length !== 4) ctx.addIssue({ code: "custom", path: ["poses"], message: "Ready cards require four poses" });
});

describe("yeni kartı eski şema da okur", () => {
  /** Diske yazılan biçim (yeni şemadan geçmiş JSON) eski şemayla okunur. */
  const oldReads = (card: Card) => OldCard.parse(JSON.parse(JSON.stringify(CharacterIdentityCard.parse(card))));
  const twelve: CharacterCardSlot[] = [
    ...["front", "right", "left", "back"].map((id) => view(id, id)),
    ...MOODS.map((label, i): CharacterCardSlot => ({ slotId: `expression-${i + 1}`, group: "expression", label, itemId: label })),
    ...POSES.map((label, i): CharacterCardSlot => ({ slotId: `pose-${i + 1}`, group: "pose", label, itemId: label })),
    { slotId: "custom-1", group: "custom", label: "red hat", itemId: "hat" },
  ];
  it("12'li, özel görünümlü onaylı kart: eski alanlar dolu, sağdan görünüş side alanında, status ready", () => {
    const old = oldReads(approveCard(withCardSlots(blank(), twelve, NOW), NOW));
    expect(old.status).toBe("ready");
    expect(old.views).toEqual({ front: "front", side: "right", back: "back" });
    expect([old.expressions.length, old.poses.length]).toEqual([4, 4]);
  });
  it("yalnız önden görünümle onaylanan kart eski kodda taslak görünür, hata vermez", () => {
    expect(oldReads(approveCard(withCardSlots(blank(), [view("front", "f")], NOW), NOW))).toMatchObject({ status: "draft", views: { front: "f" } });
  });
});
