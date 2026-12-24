import { CostApproval } from "./cost.ts";
import { CUSTOM_STYLE_ID } from "./custom-style.ts";
import { z } from "zod";
import { isMsg, type Msg } from "./messages/index.ts";
import { AgentModelOverrides } from "./models.ts";

const CharacterId = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);

export const SharedCharacter = z.object({
  id: CharacterId,
  name: z.string().trim().min(1),
  description: z.string(),
  distinctive: z.array(z.string()).default([]),
  reference: z.string().optional(),
  stylePack: z.string().optional(),
  artStyle: z.string().optional(),
  lineStyle: z.string().optional(),
  /** Karakterin kendi stili (`library/custom-styles`); yeni görünüm işleri stil adı vermezse bunu alır. */
  customStyleId: z.string().regex(CUSTOM_STYLE_ID).optional(),
  source: z.discriminatedUnion("type", [
    z.object({ type: z.literal("bank"), key: z.string().regex(/^library\/vector\/character\/[0-9a-f]{32}\.svg$/) }),
    z.object({ type: z.literal("studio") }),
  ]),
  vector: z.object({ bankKey: z.string().regex(/^library\/vector\/character\/[0-9a-f]{32}\.svg$/) }).optional(),
  referenceItemIds: z.array(z.string()).default([]),
  identityCardId: z.string().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type SharedCharacter = z.infer<typeof SharedCharacter>;

/**
 * Çizimden doğan (banka) karakter: karakterin kendisi o çizimdir. Fotoğraf görünümü yalnız ayrı bir onayla istenir,
 * resmi yine çizimdir. Sonradan çizim bağlanan stüdyo kaydı karmadır: foto akışı eskisi gibi yürür.
 */
export const isDrawnCharacter = (character: Pick<SharedCharacter, "source">): boolean => character.source.type === "bank";

/** Karakterin çizgi çizimi: banka kaydının kendisi ya da stüdyo kaydına bağlanan çizim. */
export const drawingKeyOf = (character: Pick<SharedCharacter, "source" | "vector">): string | undefined =>
  character.vector?.bankKey ?? (character.source.type === "bank" ? character.source.key : undefined);

/** Çizim karakterinin fotoğraf görünümü onayı ve görünen stil seçimi: çizimin stili ya da gerçekçi fotoğraf. */
export const PhotoLook = z.enum(["drawing", "realistic"]);
export type PhotoLook = z.infer<typeof PhotoLook>;

export const NewCharacter = z.object({
  name: z.string().trim().min(1),
  description: z.string(),
  distinctive: z.array(z.string()).default([]),
  reference: z.string().optional(),
  stylePack: z.string().optional(),
  artStyle: z.string().optional(),
  lineStyle: z.string().optional(),
  customStyleId: z.string().regex(CUSTOM_STYLE_ID).optional(),
  referenceItemIds: z.array(z.string()).default([]),
});
export type NewCharacter = z.input<typeof NewCharacter>;

export const CharacterUpdate = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().optional(),
  distinctive: z.array(z.string()).optional(),
  reference: z.string().optional(),
  stylePack: z.string().optional(),
  artStyle: z.string().optional(),
  lineStyle: z.string().optional(),
  customStyleId: z.string().regex(CUSTOM_STYLE_ID).optional(),
  referenceItemIds: z.array(z.string()).optional(),
  identityCardId: z.string().optional(),
  vector: z.object({ bankKey: z.string().regex(/^library\/vector\/character\/[0-9a-f]{32}\.svg$/) }).optional(),
});
export type CharacterUpdate = z.input<typeof CharacterUpdate>;

const IdentityItem = z.object({ id: z.string().min(1), label: z.string().min(1), itemId: z.string().min(1) });

/** Kartın yön kutuları; eski `side` görünüşü `right` kutusunda durur. */
export const CARD_DIRECTIONS = ["front", "right", "left", "back"] as const;
/** Denetimin bir görünümde bulduğu kusur türleri (modelin döndürebildikleri). */
export const VIEW_ISSUE_CODES = ["no_face", "wrong_person", "cut_off", "wrong_view"] as const;
/** Karttaki kusur kodları: model kodu, ya da kodsuz düşük puan için `low_score` (kod yazar, model döndürmez). */
export const CARD_ISSUE_CODES = [...VIEW_ISSUE_CODES, "low_score"] as const;
const CUSTOM_SLOT = /^custom-\d+$/;

const CardSlot = z.object({
  /** front | right | left | back | expression-N | pose-N | custom-N */
  slotId: z.string().min(1),
  group: z.enum(["direction", "expression", "pose", "custom"]),
  label: z.string().min(1),
  description: z.string().optional(),
  itemId: z.string().min(1),
  issues: z.array(z.object({ code: z.enum(CARD_ISSUE_CODES), text: z.custom<Msg>(isMsg) })).optional(),
  /** Kusuruna rağmen kullanıcının kabul ettiği an; kabul edilmeyen kusurlu görünüm referans olmaz. */
  acceptedAt: z.string().datetime().optional(),
  score: z.number().optional(),
});
export type CharacterCardSlot = z.infer<typeof CardSlot>;

export const CharacterIdentityCard = z.object({
  id: z.string().min(1),
  characterId: CharacterId,
  views: z.object({ front: z.string().min(1).optional(), side: z.string().min(1).optional(), back: z.string().min(1).optional() }),
  expressions: z.array(IdentityItem).max(4),
  poses: z.array(IdentityItem).max(4),
  /** Yalnız eski on bir görsel tamamsa "ready" (eski kod için); onayın kaynağı `approvedAt`. */
  status: z.enum(["draft", "ready"]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  /** Bütün görünümler; varsa okuyucular eski alanlar yerine bunu kullanır (`character-card.ts`). */
  slots: z.array(CardSlot).optional(),
  approvedAt: z.string().datetime().optional(),
}).superRefine((card, ctx) => {
  const slots = card.slots ?? [];
  const issue = (message: string) => ctx.addIssue({ code: "custom", path: ["slots"], message });
  if (new Set(slots.map((s) => s.slotId)).size !== slots.length) issue("Duplicate slot id");
  if (slots.some((s) => s.group === "direction" && !(CARD_DIRECTIONS as readonly string[]).includes(s.slotId))) issue("Unknown direction");
  if (slots.some((s) => s.group === "custom" && !CUSTOM_SLOT.test(s.slotId))) issue("Custom slots are named custom-<n>");
  for (const group of ["expression", "pose"] as const) {
    if (slots.filter((s) => s.group === group).length > 4) issue(`At most four ${group} slots`);
  }
  if (card.status !== "ready") return;
  for (const view of ["front", "side", "back"] as const) {
    if (!card.views[view]) ctx.addIssue({ code: "custom", path: ["views", view], message: `Missing ${view} view` });
  }
  if (card.expressions.length !== 4) ctx.addIssue({ code: "custom", path: ["expressions"], message: "Ready cards require four expressions" });
  if (card.poses.length !== 4) ctx.addIssue({ code: "custom", path: ["poses"], message: "Ready cards require four poses" });
});
export type CharacterIdentityCard = z.infer<typeof CharacterIdentityCard>;

/** Karakter işinin seçmeli akışındaki sınırlar (§7.4). */
export const CHARACTER_SLOT_LIMITS = { custom: 6, label: 40, description: 200, note: 300 } as const;
/** Kartın çizilebilen kutuları: dört yön, dört ifade, dört poz ve en çok altı özel görünüm. */
export const CHARACTER_SLOT_ID = /^(front|right|left|back|expression-[1-4]|pose-[1-4]|custom-[1-6])$/;
const SlotId = z.string().regex(CHARACTER_SLOT_ID);
const SlotNote = z.string().trim().max(CHARACTER_SLOT_LIMITS.note);

/** Kullanıcının yazdığı özel görünüm (çizilmeden önce iş girdisinde durur). */
export const CustomSlotSpec = z.object({
  slotId: z.string().regex(/^custom-[1-6]$/),
  label: z.string().trim().min(1).max(CHARACTER_SLOT_LIMITS.label),
  description: z.string().trim().max(CHARACTER_SLOT_LIMITS.description).optional(),
});
export type CustomSlotSpec = z.infer<typeof CustomSlotSpec>;

export const CharacterWorkInput = z.object({
  characterId: CharacterId,
  /** Yalnız çizim karakterinde: ücretli fotoğraf görünümünün onayı; iş açılırken şarttır (`ProjectRepo.createWork`). */
  photoLook: PhotoLook.optional(),
  /** Karakterin fotoğraf görünümü kaldırıldı: iş kapandı, karta yeniden yazmaz. İş yazar. */
  detachedAt: z.string().optional(),
  /**
   * Seçmeli akış: verilirse iş `main` (aday seç), `views` (kutuları seç) ve `review` (onayla) duraklarında bekler ve yalnız
   * istenen kutuları çizer. Verilmezse (eski CLI, MCP, eski iş) bugünkü gibi durmadan on bir görselin tamamı çizilir.
   */
  slots: z.array(SlotId).max(18).optional(),
  /** Ana resim adayları (galeri kimlikleri); iş yazar. */
  mainCandidates: z.array(z.string().min(1)).optional(),
  /** Ana resim (önden görünüm). Açılışta verilirse aday çizilmez: o görsel önden görünüm olur. */
  mainItemId: z.string().min(1).optional(),
  /** Bu işin karta yazdığı ana resim: bir kez yazılır, sonradan kartta başkası seçildiyse geri alınmaz. İş yazar. */
  mainApplied: z.string().optional(),
  /**
   * Sonucu bilinmeyen (ücretlendirilmiş olabilecek) çizimler: kutu kimliği ya da ana resim adayı için "main". Kullanıcı
   * devam etmeden ya da kutuyu yeniden istemeden gönderilmez. İş yazar.
   */
  unknownDraws: z.record(z.string(), z.object({ jobId: z.string().optional(), at: z.string() })).optional(),
  /** Kaç aday olmalı: `redraw-main` iki artırır; iş yazar. */
  mainTarget: z.number().int().min(0).optional(),
  mainNote: SlotNote.optional(),
  customSlots: z.array(CustomSlotSpec).max(CHARACTER_SLOT_LIMITS.custom).optional(),
  /** Yeniden çizilecek kutular ve notları; çizilince silinir. */
  redraw: z.record(z.string(), z.object({ note: SlotNote.optional() })).optional(),
  /** Kutunun kaçıncı yeniden çizimi (galeri etiketi ve önbellek için). */
  slotRounds: z.record(z.string(), z.number().int().min(0)).optional(),
  /** Kutusuz işin kusurla kapattığı yuvalar: devamda yeniden çizilmez (yeni iş çizer). İş yazar. */
  settledSlots: z.array(z.string()).optional(),
  /** Fotoğrafta birden çok kişi çıktı: kullanıcının yazdığı tarif, kişiyi seçmek için benzerlik ajanına gider. */
  describe: z.literal("pending").optional(),
  budgetUsd: z.number().finite().positive().optional(),
  /** Görünümler bu stille çizilir (karakterin `artStyle` alanı yoksa paketin stil cümlesi). Verilmezse eski istem. */
  stylePackId: z.string().trim().min(1).optional(),
  customStyleId: z.string().min(1).optional(),
  /**
   * İş açılırken çözülen stil cümlesi ("" = stil cümlesi yok). Varsa istemde bu kullanılır, karakter sonradan değişse de iş
   * aynı kalır. Yoksa (eski iş) eski kural geçer. İş yazar.
   */
  artStyle: z.string().optional(),
  /**
   * İstemler tek karakteri düz zeminde ister ve paketin sahnesiz tarifini kullanır. İş açılırken yazılır; eski işte yoktur,
   * istemi aynı kalır.
   */
  plainGround: z.boolean().optional(),
  /** Onaylı fotoğraf görünümü: ana resme karakterin çizimi de kimlik referansı gider. İş yazar. */
  drawingRef: z.boolean().optional(),
  tier: z.enum(["economy", "standard", "premium"]).default("economy"),
  providerId: z.string().optional(),
  /** Sınır yazılmadıysa kullanıcının verdiği harcama onayı. */
  costApproval: CostApproval.optional(),
  /** "Olmazsa denenecek": doluysa görevin sırası yerine geçer. */
  fallbackProviderIds: z.array(z.string().min(1)).max(8).optional(),
  agentModels: AgentModelOverrides.optional(),
});
export type CharacterWorkInput = z.infer<typeof CharacterWorkInput>;
