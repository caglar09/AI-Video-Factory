import { spendLimits } from "./cost-approval.ts";
import { CostApprovalRequiredError, SubmittedJobError } from "@ys/media-gateway";
import sharp from "sharp";
import { shrinkRef } from "./card-refs.ts";
import {
  CARD_EXPRESSIONS,
  CARD_ISSUE_CODES,
  CARD_POSES,
  CHARACTER_SLOT_LIMITS,
  CharacterIdentityCard,
  CharacterWorkInput,
  GalleryItem,
  LocalizedError,
  QUALITY_GATE,
  approveCard,
  betterGate,
  cardSlotsOf,
  isCardApproved,
  isCardUsable,
  usableSlotsOf,
  withCardSlots,
  gatePasses,
  isDrawnCharacter,
  drawingKeyOf,
  sanitizeSvg,
  PhotoLook,
  stylePackOf,
  msg,
  type CharacterCardSlot,
  type CharacterIdentityCard as IdentityCard,
  type CustomSlotSpec,
  type GateScores,
  type SharedCharacter,
} from "@ys/core";
import { AgentError, assetGate, assetGuess, describeFromPhotos, type AgentDeps, type AgentImage } from "@ys/agents";
import { NoProviderError, type MediaGateway } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import { addGalleryItem, deleteGalleryItem, listGallery, ProjectRepo, WorkGateWait, type WorkModule, type WorkStageOptions, type WorkState } from "./works.ts";
import { appendWorkActivity, logQualityGate, logWorkModelChoices, workAgentDepsWithActivity, workGatewayWithActivity } from "./work-activity.ts";
import { CharacterRepository, withPhotoLook } from "./characters.ts";
import { customStylePrompt, loadCustomStyle } from "./custom-styles.ts";

type IssueCode = (typeof CARD_ISSUE_CODES)[number];

/** Kartın bir kutusu ve onu çizen istem. `view`, denetime giden görünüm adıdır (kusur kodları ona göre verilir). */
interface SlotSpec {
  slotId: string;
  group: CharacterCardSlot["group"];
  label: string;
  prompt: string;
  view: string;
  description?: string;
}

/**
 * Yönler kareye göre yazılır (§F6 adım 5): "karakterin kendi sağı" modelden modele ters anlaşılıyordu. Sağdan görünümde
 * yüz resmin sağ kenarına bakar; videodaki yan çizimler de sağa bakar.
 */
const DIRECTIONS = {
  front: { slotId: "front", group: "direction", label: "front", view: "front view facing the camera", prompt: "front view facing the camera, neutral expression" },
  right: {
    slotId: "right", group: "direction", label: "right", view: "side profile, the face points toward the RIGHT edge of the image",
    prompt: "side profile view, neutral expression: the head and body are turned so the face points toward the RIGHT edge of the image and the nose points to the right",
  },
  left: {
    slotId: "left", group: "direction", label: "left", view: "side profile, the face points toward the LEFT edge of the image",
    prompt: "side profile view, neutral expression: the head and body are turned so the face points toward the LEFT edge of the image and the nose points to the left",
  },
  back: {
    slotId: "back", group: "direction", label: "back", view: "rear view from behind, the face is not visible",
    prompt: "rear view from behind, neutral stance: we see the back of the head and body and the face is not visible",
  },
} as const satisfies Record<string, SlotSpec>;
const EXPRESSION_SLOTS: SlotSpec[] = CARD_EXPRESSIONS.map((label, i) => ({ slotId: `expression-${i + 1}`, group: "expression", label, view: `${label} facial expression, front view`, prompt: `${label} facial expression, front view` }));
const POSE_SLOTS: SlotSpec[] = CARD_POSES.map((label, i) => ({ slotId: `pose-${i + 1}`, group: "pose", label, view: `${label} full-body pose, front three-quarter view`, prompt: `${label} full-body pose, front three-quarter view` }));

/** Kutusuz (eski) akışın on bir görseli, bugünkü sırayla: ön, sağ, arka, dört ifade, dört poz. */
const LEGACY_SLOTS: readonly SlotSpec[] = [DIRECTIONS.front, DIRECTIONS.right, DIRECTIONS.back, ...EXPRESSION_SLOTS, ...POSE_SLOTS];
/** Seçmeli akışta çizilebilen hazır kutular (önden görünüm ana resimdir, ayrıca seçilir). */
const PICKABLE: readonly SlotSpec[] = [DIRECTIONS.right, DIRECTIONS.left, DIRECTIONS.back, ...EXPRESSION_SLOTS, ...POSE_SLOTS];

/** Bir kimlik kartının görsel sayısı (kutusuz akış; tahmin için). */
export const CHARACTER_CARD_IMAGES = LEGACY_SLOTS.length;
/** Ana resim için her turda çizilen aday sayısı. */
export const MAIN_CANDIDATES = 2;

/** Sonucu bilinmeyen çizimde işin durduğu hata: sağlayıcının yanıtı yazılmaz, yalnız kutu ve iş kimliği. */
const unknownDraw = (slot: string, jobId?: string) => new LocalizedError(msg("err.character.drawUnknown", { slot, job: jobId ?? "?" }));
/** Kullanıcı bu kutuları yeniden istedi (ya da ana resmi seçti): sonucu bilinmeyen kaydı artık engel değildir. */
function forgetUnknownDraws(state: WorkState, ids: readonly string[]): void {
  const unknown = CharacterWorkInput.parse(state.input).unknownDraws;
  if (unknown) state.input.unknownDraws = Object.fromEntries(Object.entries(unknown).filter(([id]) => !ids.includes(id)));
}

/** Kaldırılan fotoğraf görünümünün işi karta bir daha yazmaz. */
const assertAttached = (input: CharacterWorkInput) => {
  if (input.detachedAt) throw new LocalizedError(msg("err.character.photoLookRemoved"));
};
/** Eski işlerin ilerleme ve galeri anahtarı: yan görünüş "side" adıyla kayıtlı. */
const progressKey = (slotId: string) => (slotId === "right" ? "side" : slotId);
const customNumber = (slotId: string) => Number(slotId.slice("custom-".length));
const slotOrder = (slotId: string) => {
  const direction = ["front", "right", "left", "back"].indexOf(slotId);
  if (direction >= 0) return direction;
  const [group, n] = slotId.split("-");
  return (group === "expression" ? 10 : group === "pose" ? 20 : 30) + Number(n);
};

/** Seçmeli akış mı: `slots` verildiyse iş duraklarda bekler. */
export const isGatedCharacterWork = (input: Record<string, unknown>): boolean => Array.isArray(input.slots);

/** Kutunun çizim tarifi; bilinmeyen ya da tanımlanmamış özel kutuda undefined. */
function specOf(slotId: string, customs: readonly CustomSlotSpec[]): SlotSpec | undefined {
  const ready = PICKABLE.find((spec) => spec.slotId === slotId);
  if (ready) return ready;
  const custom = customs.find((spec) => spec.slotId === slotId);
  return custom && {
    slotId, group: "custom", label: custom.label, ...(custom.description ? { description: custom.description } : {}),
    view: custom.description ? `${custom.label}: ${custom.description}` : custom.label,
    prompt: custom.description ? `${custom.label}: ${custom.description}` : custom.label,
  };
}

/** Özel kutu tarifleri: bu işte eklenenler ve kartta önceki işlerden kalanlar. */
function customsOf(input: CharacterWorkInput, card: IdentityCard | null): CustomSlotSpec[] {
  const own = input.customSlots ?? [];
  const fromCard = card ? cardSlotsOf(card).filter((s) => s.group === "custom" && !own.some((o) => o.slotId === s.slotId)).map((s) => ({ slotId: s.slotId, label: s.label, ...(s.description ? { description: s.description } : {}) })) : [];
  return [...own, ...fromCard];
}

/** Açılışta ya da eylemle verilen bir işin kaç çizim isteyeceği (tahmin için). */
export function characterDrawCount(input: { slots?: readonly string[]; mainItemId?: string }): number {
  if (!input.slots) return CHARACTER_CARD_IMAGES;
  return (input.mainItemId ? 0 : MAIN_CANDIDATES) + new Set(input.slots.filter((id) => id !== "front")).size;
}

export interface CharacterWorkDependencies {
  store: AssetStore;
  gateway: Pick<MediaGateway, "generate"> & Partial<Pick<MediaGateway, "refLimit">>;
  agentDeps?: AgentDeps;
  onAgentResult?: (result: { name: string; model: string; costUsd: number; durationMs: number }) => Promise<void> | void;
  onAgentFailure?: (error: { message: string; costUsd: number; model?: string; name?: string; agent?: string }) => Promise<void> | void;
}

/**
 * Görünümü denetler: puanlar ve (görünüm verilince) kusur kodları. Fotoğraf işi görünüm vermez ve eskisi gibi yalnız
 * puan alır.
 */
export async function checkCharacterImage(
  character: { name: string; description: string; distinctive: string[] },
  drawing: AgentImage,
  references: AgentImage[],
  deps: CharacterWorkDependencies,
  signal?: AbortSignal,
  view?: string,
): Promise<{ scores: GateScores; issues: IssueCode[] }> {
  let guess;
  try {
    guess = await assetGuess(drawing, deps.agentDeps, "photo", signal);
  } catch (error) {
    if (error instanceof AgentError) await deps.onAgentFailure?.(error);
    throw error;
  }
  await deps.onAgentResult?.(guess);
  let result;
  try {
    result = await assetGate({ kind: "character", media: "photo", name: character.name, description: [character.description, ...character.distinctive].join("; "), guess: guess.data, drawing, references, signal, ...(view ? { view } : {}) }, deps.agentDeps);
  } catch (error) {
    if (error instanceof AgentError) await deps.onAgentFailure?.(error);
    throw error;
  }
  await deps.onAgentResult?.(result);
  if (references.length && result.data.fidelity === null) throw new LocalizedError(msg("err.character.gateUnscored"));
  return {
    scores: {
      recognizable: result.data.recognizable,
      ...(result.data.fidelity === null ? {} : { fidelity: result.data.fidelity }),
      ...(result.data.limbs === null ? {} : { limbs: result.data.limbs }),
    },
    issues: [...new Set(result.data.issues ?? [])],
  };
}

export async function scoreCharacterImage(
  character: { name: string; description: string; distinctive: string[] },
  drawing: AgentImage,
  references: AgentImage[],
  deps: CharacterWorkDependencies,
  signal?: AbortSignal,
): Promise<GateScores> {
  return (await checkCharacterImage(character, drawing, references, deps, signal)).scores;
}

/**
 * Referans önceliği: kartın ön yüzü, kullanıcının ilk fotoğrafı, sonra kalan kart görselleri, en son kalan fotoğraflar.
 * Sınır (en çok 3 ya da sağlayıcının sınırı) bu sırayla uygulanır: kimlik sabit kalır, kaynak fotoğraf da hiç düşmez.
 * Yeniden çizilen kutunun eski resmi kendine örnek olmaz.
 */
const refIdsOf = (referenceItemIds: string[], card: IdentityCard, except?: string) => {
  const [firstPhoto, ...photos] = referenceItemIds;
  const usable = usableSlotsOf(card).filter((slot) => slot.slotId !== except);
  const front = usable.find((slot) => slot.slotId === "front")?.itemId;
  return [...new Set([front, firstPhoto, ...usable.map((slot) => slot.itemId), ...photos].filter((id): id is string => !!id))];
};

async function imagesFor(store: AssetStore, ids: string[]): Promise<{ items: GalleryItem[]; images: AgentImage[] }> {
  const all = await listGallery(store);
  const byId = new Map(all.map((item) => [item.id, item]));
  const items: GalleryItem[] = [];
  const images: AgentImage[] = [];
  for (const id of [...new Set(ids)].slice(0, QUALITY_GATE.maxReferences)) {
    const item = byId.get(id);
    const bytes = item && await store.get(item.key);
    if (!item || !bytes) throw new LocalizedError(msg("err.character.referenceMissing", { id }));
    items.push(item);
    images.push({ data: bytes, mimeType: item.mimeType });
  }
  return { items, images };
}

/**
 * Karakterin çizimi referans görseli olarak: temizlenmiş SVG rasterlenir ve öbür referanslar gibi küçültülür. Yalnız
 * onaylı fotoğraf görünümünün ana resmine gider; çizim başka hiçbir yerde kimlik referansı değildir.
 */
async function drawingImage(store: AssetStore, character: SharedCharacter): Promise<AgentImage> {
  const key = drawingKeyOf(character)!;
  const bytes = await store.get(key);
  if (!bytes) throw new LocalizedError(msg("err.character.referenceMissing", { id: key }));
  const clean = sanitizeSvg(new TextDecoder().decode(bytes));
  const svg = clean.includes(" xmlns=") ? clean : `<svg xmlns="http://www.w3.org/2000/svg"${clean.slice("<svg".length)}`;
  // Çizim tuvali 400×520'dir: 192 dpi uzun kenarı küçültme sınırının üstüne çıkarır.
  const png = await sharp(Buffer.from(svg), { density: 192 }).png().toBuffer();
  const small = await shrinkRef(png);
  return { data: small.bytes, mimeType: small.mimeType };
}

/** Çizim referans gittiğinde isteme eklenen cümle: kimliğin kaynağı çizimdir; gerçekçi görünümde çizgi hali istenmez. */
const drawingNote = (look: "drawing" | "realistic") => look === "realistic"
  ? "The first reference image is a drawing of this character: keep its identity, face, hair, clothing and colors, and show them as a real photograph, not as a drawing."
  : "The first reference image is the drawing of this character: keep its identity, face, hair, clothing, colors and art style.";

const issueEntries = (codes: readonly IssueCode[]) => codes.map((code) => ({ code, text: msg(`character.issue.${code}`) }));

/** Kartın son hâlinin üstüne yazar: çizim sürerken karta yazılan değişiklik (ör. onay) eski kopyayla ezilmez. */
async function updateCard(characters: CharacterRepository, id: string, change: (card: IdentityCard) => IdentityCard): Promise<IdentityCard> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const saved = await characters.updateIdentityCard(id, (card) => CharacterIdentityCard.parse(change(card)));
    if (saved) return saved;
  }
  throw new LocalizedError(msg("err.character.cardChanged"));
}

/** Kutuya görsel yazar; her yeni görsel `withCardSlots`tan geçer ki kart onayı düşsün (F5 kuralı). */
function placeSlot(characters: CharacterRepository, id: string, spec: SlotSpec, itemId: string, issues: readonly IssueCode[] = []): Promise<IdentityCard> {
  const added: CharacterCardSlot = {
    slotId: spec.slotId, group: spec.group, label: spec.label, itemId,
    ...(spec.description ? { description: spec.description } : {}),
    ...(issues.length ? { issues: issueEntries(issues) } : {}),
  };
  return updateCard(characters, id, (card) => withCardSlots(card, [...cardSlotsOf(card).filter((s) => s.slotId !== spec.slotId), added], new Date().toISOString()));
}

/** Kusurlu görsel de yuvayı doldurur: yeniden çizim kullanıcının eylemidir. */
const hasSlot = (card: IdentityCard, slotId: string) => cardSlotsOf(card).some((entry) => entry.slotId === slotId);
const usableSlot = (card: IdentityCard, slotId: string) => usableSlotsOf(card).some((entry) => entry.slotId === slotId);

/**
 * Kutusuz akışta çizilecek yuvalar: kartta kullanılabilir görseli olmayanlar. Önceki işin işaretli bıraktığı görünüm
 * yeni işte yeniden çizilir; bu işin kendi işaretlediği (`settledSlots`) ise devamda yeniden ödenmez.
 */
const legacyQueue = (input: CharacterWorkInput, card: IdentityCard) =>
  LEGACY_SLOTS.filter((spec) => !usableSlot(card, spec.slotId) && !(input.settledSlots ?? []).includes(spec.slotId));

interface SlotProgress {
  attempts: number;
  bestItemId?: string;
  scores?: GateScores;
  issues?: IssueCode[];
  passed?: boolean;
  pending?: { attempt: number; fileKey: string; mimeType: string; prompt: string; providerId: string; costMicros: number; priceKnown?: false; scores?: GateScores; issues?: IssueCode[] };
}

type SlotProgressMap = Record<string, SlotProgress>;

const slotProgressOf = (state: WorkState): SlotProgressMap => {
  const progress = state.input.identityProgress;
  return progress && typeof progress === "object" && !Array.isArray(progress) ? progress as SlotProgressMap : {};
};

/** Seçmeli akışta çizilecek kutular: istenenler ve yeniden çizilecekler, kartta henüz olmayanlar, sabit sırayla. */
function gatedQueue(input: CharacterWorkInput, card: IdentityCard): SlotSpec[] {
  const redraw = input.redraw ?? {};
  const ids = [...new Set([...input.slots!, ...Object.keys(redraw)])].filter((id) => id !== "front").sort((a, b) => slotOrder(a) - slotOrder(b));
  return ids
    .filter((id) => redraw[id] || !hasSlot(card, id))
    .map((id) => specOf(id, customsOf(input, card)))
    .filter((spec): spec is SlotSpec => Boolean(spec));
}

/** Kalan ücretli çağrı: aday ve kutular. Harcama onayında sorulacak tutar bununla çarpılır. */
function remainingDraws(state: WorkState): number {
  const input = state.input;
  if (!isGatedCharacterWork(input)) return CHARACTER_CARD_IMAGES - Number(input.generatedCount ?? 0);
  const candidates = Array.isArray(input.mainCandidates) ? input.mainCandidates.length : 0;
  const main = input.mainItemId ? 0 : Math.max(0, Number(input.mainTarget ?? MAIN_CANDIDATES) - candidates);
  return main + Number(input.pendingDraws ?? (input.slots as unknown[]).length);
}

export function CharacterWorkModule(deps: CharacterWorkDependencies): WorkModule {
  const agentDepsOf = (input: CharacterWorkInput, log: WorkStageOptions["log"], stage: string): AgentDeps | undefined => {
    const base = workAgentDepsWithActivity(deps.agentDeps, log, stage);
    return input.agentModels ? { ...base, models: { ...base?.models, ...input.agentModels } } : base;
  };
  return {
    kind: "character",
    paidCalls: remainingDraws,
    stages: {
      brief: async (state, { log }) => {
        const input = CharacterWorkInput.parse(state.input);
        if (input.customStyleId && !await loadCustomStyle(deps.store, input.customStyleId)) throw new LocalizedError(msg("api.style.missing"));
        const characters = new CharacterRepository(deps.store);
        const character = await characters.get(input.characterId);
        if (!character) throw new LocalizedError(msg("err.character.notFound", { id: input.characterId }));
        // §7.15: "Nasıl biri?" boş ve fotoğraf varsa görünüşü benzerlik ajanı yazar. Birden çok kişi varsa kullanıcı
        // tarife hangisi olduğunu yazar; o zaman tarif seçme ipucudur ve görünüş yine fotoğraftan yazılır.
        const pending = input.describe === "pending";
        if (!character.referenceItemIds.length || (character.description.trim() && !pending)) return;
        const { images } = await imagesFor(deps.store, character.referenceItemIds);
        let described;
        try {
          described = await describeFromPhotos(
            { references: images, ...(pending ? { subject: character.description } : {}) },
            agentDepsOf(input, log, "brief"),
            (result) => deps.onAgentResult?.(result),
          );
        } catch (error) {
          if (error instanceof AgentError) await deps.onAgentFailure?.(error);
          else if (error instanceof LocalizedError && error.text.key === "err.character.photoMultiple" && !pending) {
            state.input.describe = "pending";
            await new ProjectRepo(deps.store).saveWork(state);
          }
          throw error;
        }
        // Ajan çalışırken kullanıcı tarifi yazdıysa onunki kalır.
        await characters.update(character.id, (current) => (current.description !== character.description ? undefined
          : { description: described.description, distinctive: current.distinctive.length ? current.distinctive : described.distinctive }));
        delete state.input.describe;
        log?.({ stage: "brief", level: "info", text: msg("log.character.described") });
      },
      identity: async (state) => {
        const input = CharacterWorkInput.parse(state.input);
        assertAttached(input);
        const characters = new CharacterRepository(deps.store);
        const character = await characters.get(input.characterId);
        if (!character) throw new LocalizedError(msg("err.character.notFound", { id: input.characterId }));
        let card = await characters.readIdentityCard(character.id);
        if (!card) {
          const now = new Date().toISOString();
          card = CharacterIdentityCard.parse({ id: character.identityCardId ?? `${character.id}-identity-card`, characterId: character.id, views: {}, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
          await characters.saveIdentityCard(character.id, card);
        }
        state.input.identityCardId = card.id;
      },
      references: async (state) => {
        const input = CharacterWorkInput.parse(state.input);
        const characters = new CharacterRepository(deps.store);
        const character = await characters.get(input.characterId);
        const card = await characters.readIdentityCard(input.characterId);
        if (!character || !card) throw new LocalizedError(msg("err.character.notFound", { id: input.characterId }));
        const ids = refIdsOf(character.referenceItemIds, card);
        await imagesFor(deps.store, ids);
        state.input.referenceItemIds = [...new Set(ids)];
      },
      generate: async (state, { signal, log }) => {
        const input = CharacterWorkInput.parse(state.input);
        assertAttached(input);
        logWorkModelChoices(log, "generate", input.providerId, input.agentModels);
        const gateway = workGatewayWithActivity(deps.gateway, log, "generate");
        const agentDeps = agentDepsOf(input, log, "generate");
        const characters = new CharacterRepository(deps.store);
        const character = await characters.get(input.characterId);
        let card = await characters.readIdentityCard(input.characterId);
        if (!character || !card) throw new LocalizedError(msg("err.character.notFound", { id: input.characterId }));
        const repo = new ProjectRepo(deps.store);
        const gated = isGatedCharacterWork(state.input);
        const throwIfAborted = () => {
          if (signal?.aborted) throw signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
        };
        // Yeni işin stili açılışta çözülmüştür (`artStyle`). Onsuz (eski) işte eski kural: karaktere kaydedilen stil, seçilen
        // proje stilinden önce gelir; stil seçilmediyse istem değişmez.
        const custom = input.customStyleId ? await loadCustomStyle(deps.store, input.customStyleId) : undefined;
        if (input.customStyleId && !custom) throw new LocalizedError(msg("api.style.missing"));
        const chosen = custom ? customStylePrompt(custom.recipe) : input.stylePackId ? stylePackOf(input.stylePackId)?.promptPrefix : undefined;
        // Çizim karakterinde görünen seçim geçerlidir: çizimin stili ya da gerçekçi fotoğraf.
        const artStyle = input.photoLook === "realistic" ? "photorealistic photograph"
          : input.artStyle !== undefined ? input.artStyle
            : input.photoLook === "drawing" ? character.artStyle || chosen || "hand-drawn illustration, not a photograph"
              : custom || input.stylePackId ? character.artStyle || chosen : undefined;
        // Yeni işte paketin kendi cümlesi (kullanıcının yazdığı stil değil) sahnesiz tarifiyle değişir. Kayıtlı `artStyle`
        // değişmez: video karesi onu okur.
        const pack = input.plainGround ? stylePackOf(input.stylePackId) : undefined;
        const own = pack && (artStyle === pack.promptPrefix || artStyle === pack.artStyle) ? pack.character : undefined;
        const drawnStyle = own?.look ?? artStyle;
        const groundRule = (asked: boolean) => input.plainGround
          ? ` Show one single character only, alone on a plain ${own?.ground ? `${own.ground} ` : ""}ground: no scene, no scenery, no text${asked ? " beyond what the view or the user's note above asks for" : ""}.`
          : "";
        const promptOf = (spec: SlotSpec, note?: string) =>
          `${character.name}: ${character.description}. Distinctive features: ${character.distinctive.join(", ") || character.description}. ${spec.prompt}. Keep the same character identity, face, hair, colors and clothing.${drawnStyle ? ` Art style: ${drawnStyle}.` : ""}${note ? ` Note from the user: ${note}.` : ""}${groundRule(Boolean(note) || spec.group === "custom")}`;

        /**
         * Tek çizim isteği. Yönlendirmedeki ilk sağlayıcı daha az referans kabul ediyorsa fazlası gönderilmez; elle seçilen
         * model yeteneği taşımıyorsa otomatik seçime, çok referans düşerse tek referansa iner.
         */
        const draw = async (slot: string, prompt: string, images: AgentImage[], refId: string, noCache: boolean) => {
          let sendImages = images;
          if (images.length > 1 && typeof deps.gateway.refLimit === "function") {
            const limit = await deps.gateway.refLimit(
              { capability: "i2i_multiref", quality: "standard", prompt: "", aspectRatio: "1:1", ...(input.providerId ? { providerId: input.providerId } : {}) },
              { tier: input.tier, useLocal: true, allow: input.providerId ? [input.providerId] : undefined },
            ).catch(() => undefined);
            if (limit !== undefined && limit >= 1 && limit < images.length) {
              sendImages = images.slice(0, limit);
              log?.({ stage: "generate", level: "info", text: msg("log.character.refsTrimmed", { used: String(limit), total: String(images.length) }) });
            }
          }
          const request = {
            capability: sendImages.length ? "i2i_multiref" as const : "t2i" as const,
            quality: "standard" as const,
            ...(input.providerId ? { providerId: input.providerId } : {}),
            prompt,
            aspectRatio: "1:1" as const,
            refs: sendImages.map((image) => ({ role: "character" as const, bytes: image.data, mimeType: image.mimeType })),
          };
          const run = {
            policy: { tier: input.tier, useLocal: true, allow: input.providerId ? [input.providerId] : undefined },
            episodeId: state.id,
            stage: "generate",
            refId,
            ...spendLimits(input.budgetUsd, input.costApproval),
            fallbackProviderIds: input.fallbackProviderIds,
            // Reddedilen ya da yeniden istenen resim önbellekten aynen geri gelmesin.
            noCache,
            signal,
          };
          // Yedek çağrıya geçilirse tekrar da onu kullanır: sabitlenmiş sağlayıcıya geri dönmez.
          let sent: { request: typeof request; run: typeof run } = { request, run };
          try {
            try {
              return await gateway.generate(request, run);
            } catch (error) {
              // Elle seçilen model bu yuvanın yeteneğini (yalnız yazıdan resim ya da referanslı) taşımıyorsa o yuva otomatik seçimle üretilir.
              if (!(error instanceof NoProviderError) || !input.providerId || signal?.aborted) throw error;
              log?.({ stage: "generate", level: "warn", text: msg("log.character.providerFallback", { provider: input.providerId, capability: request.capability }) });
              // Yedek çağrıda hem sağlayıcı sabitlemesi hem izin listesi kalkar; yoksa yönlendirici yine yalnız o sağlayıcıya bakar.
              const { providerId: _pinned, ...open } = request;
              sent = { request: open as typeof request, run: { ...run, policy: { ...run.policy, allow: undefined } } };
              return await gateway.generate(sent.request, sent.run);
            }
          } catch (error) {
            // İlk model çok referansı kabul ederken yedeklerin sınırı düşükse, yedekler bu istekte elenir; tek referansla bir kez daha denenir.
            // Harcama sorusu "tek referansla dene"ye düşmez: iş bekler.
            // Kabul edilmiş ama sonucu gelmemiş iş de tekrar gönderilmez: ücretlendirilmiş olabilir.
            if (signal?.aborted || error instanceof CostApprovalRequiredError || error instanceof SubmittedJobError || request.refs.length < 2) throw error;
            log?.({ stage: "generate", level: "warn", text: msg("log.character.refsRetry", { count: String(request.refs.length) }) });
            return await gateway.generate({ ...sent.request, refs: request.refs.slice(0, 1) }, sent.run);
          }
        };
        /** Çizer; sonucu bilinmeyen gönderimi iş kaydına yazıp işi durdurur. */
        const drawOnce: typeof draw = async (slot, ...args) => {
          try {
            return await draw(slot, ...args);
          } catch (error) {
            // Tek referanslı tekrar da buraya düşer: o da gönderilmiş olabilir.
            if (!(error instanceof SubmittedJobError)) throw error;
            state.input.unknownDraws = { ...CharacterWorkInput.parse(state.input).unknownDraws, [slot]: { ...(error.jobId ? { jobId: error.jobId } : {}), at: new Date().toISOString() } };
            await repo.saveWork(state);
            throw unknownDraw(slot, error.jobId);
          }
        };

        if (gated) {
          // Ana resim: açılışta verildiyse ya da kartta önden görünüm varsa aday çizilmez.
          let mainItemId = input.mainItemId;
          const current = usableSlotsOf(card).find((s) => s.slotId === "front")?.itemId;
          // İş ana resmini bir kez yazar. Daha önce çalışmış bir iş, kartta sonradan seçilen ana resmi geri almaz.
          // `mainApplied` yazmayan eski kayıtta çalışmış olmanın izi çizilmiş ya da yarım kalmış bir kutudur.
          const ran = input.mainApplied !== undefined || state.input.generatedCount !== undefined || Object.keys(slotProgressOf(state)).length > 0;
          if (mainItemId && current && current !== mainItemId && ran) {
            log?.({ stage: "generate", level: "warn", text: msg("log.character.mainMoved") });
            mainItemId = current;
            state.input.mainItemId = current;
          }
          // Kullanıcının seçtiği ana resim işaretli olsa da kusursuz yazılır: seçim kabul demektir.
          if (mainItemId && current !== mainItemId) {
            const item = (await listGallery(deps.store)).find((entry) => entry.id === mainItemId);
            if (!item || item.media !== "image") throw new LocalizedError(msg("err.character.referenceMissing", { id: mainItemId }));
            card = await placeSlot(characters, character.id, DIRECTIONS.front, mainItemId);
          }
          if (mainItemId) {
            state.input.mainApplied = mainItemId;
            await repo.saveWork(state);
          }
          // Önceki işin işaretli bıraktığı ön görünüm ana resim sayılmaz: kimliksiz yan görünüm çizilmez, aday çizilir.
          const front = usableSlotsOf(card).find((s) => s.slotId === "front");
          if (!mainItemId && front && input.mainTarget === undefined) {
            mainItemId = front.itemId;
            state.input.mainItemId = mainItemId;
            await repo.saveWork(state);
          }
          if (!mainItemId) {
            const unknownMain = input.unknownDraws?.main;
            if (unknownMain) throw unknownDraw("main", unknownMain.jobId);
            const target = input.mainTarget ?? MAIN_CANDIDATES;
            state.input.mainTarget = target;
            const candidates = [...(input.mainCandidates ?? [])];
            const photos = await imagesFor(deps.store, character.referenceItemIds);
            const drawing = input.drawingRef && input.photoLook ? await drawingImage(deps.store, character) : undefined;
            while (candidates.length < target) {
              throwIfAborted();
              const index = candidates.length + 1;
              let pending = state.input.mainPending as SlotProgress["pending"] | undefined;
              if (!pending || pending.attempt !== index) {
                const plain = promptOf(DIRECTIONS.front, input.mainNote);
                let prompt = drawing ? `${plain} ${drawingNote(input.photoLook!)}` : plain;
                let generated;
                try {
                  generated = await drawOnce("main", prompt, drawing ? [drawing, ...photos.images] : photos.images, `identity-main-${index}`, index > 1);
                } catch (error) {
                  // Referans alan servis yoksa (hiçbir çağrı yapılmadı) çizim bırakılır; onay ekranı bunu önceden yazar.
                  if (!drawing || !(error instanceof NoProviderError) || signal?.aborted) throw error;
                  log?.({ stage: "generate", level: "warn", text: msg("log.character.drawingSkipped") });
                  prompt = plain;
                  generated = await drawOnce("main", prompt, photos.images, `identity-main-${index}`, index > 1);
                }
                const file = generated.files[0];
                if (!file) throw new LocalizedError(msg("err.photo.noOutput"));
                pending = { attempt: index, fileKey: file.key, mimeType: file.mimeType, prompt, providerId: generated.providerId, costMicros: generated.costMicros, ...(generated.priceKnown === false ? { priceKnown: false as const } : {}) };
                state.input.mainPending = pending;
                await repo.saveWork(state);
              }
              const bytes = await deps.store.get(pending.fileKey);
              if (!bytes) throw new LocalizedError(msg("err.photo.outputMissing"));
              const tag = `candidate:${index}`;
              const gallery = await listGallery(deps.store, { kind: "character", sourceProjectId: state.projectId });
              const item = gallery.find((entry) => entry.source.workId === state.id && entry.tags.includes("identity:main") && entry.tags.includes(tag)) ?? await addGalleryItem(deps.store, bytes, {
                media: "image", mimeType: pending.mimeType,
                source: { kind: "character", projectId: state.projectId, workId: state.id, stage: "generate" },
                title: `${character.name} · main`, prompt: pending.prompt, characterIds: [character.id],
                tags: ["identity-card", "identity:main", tag],
                providerId: pending.providerId, costMicros: pending.costMicros, ...(pending.priceKnown === false ? { priceKnown: false as const } : {}),
              });
              candidates.push(item.id);
              state.input.mainCandidates = [...candidates];
              delete state.input.mainPending;
              await repo.saveWork(state);
            }
            throw new WorkGateWait("main");
          }
        }

        const queue = gated ? gatedQueue(CharacterWorkInput.parse(state.input), card) : legacyQueue(CharacterWorkInput.parse(state.input), card);
        // Kutusuz akışta kuyrukta olmayan (kartta kullanılabilir) yuvaların kalmış ilerleme kaydı temizlenir.
        for (const spec of LEGACY_SLOTS) {
          const key = progressKey(spec.slotId);
          if (!gated && !queue.includes(spec) && slotProgressOf(state)[key]) {
            const allProgress = { ...slotProgressOf(state) };
            delete allProgress[key];
            state.input.identityProgress = allProgress;
            await repo.saveWork(state);
          }
        }
        // Sonucu bilinmeyen kutu gönderilmez; öbürleri çizilir ve iş sonunda aynı soruyla durur. Kutusuz işte ön görünüm
        // kimliği taşır: o belirsizken hiçbiri çizilmez.
        const unknown = CharacterWorkInput.parse(state.input).unknownDraws ?? {};
        const held = queue.filter((spec) => unknown[spec.slotId]);
        const open = !gated && unknown.front ? [] : queue.filter((spec) => !unknown[spec.slotId]);
        if (gated) {
          state.input.pendingDraws = open.length;
          await repo.saveWork(state);
        }

        for (const [index, spec] of open.entries()) {
          throwIfAborted();
          const key = progressKey(spec.slotId);
          const round = input.slotRounds?.[spec.slotId] ?? 0;
          const note = CharacterWorkInput.parse(state.input).redraw?.[spec.slotId]?.note;
          let progress = slotProgressOf(state)[key] ?? { attempts: 0 };
          let draws = progress.attempts;
          let bestItemId = progress.bestItemId;
          let bestScores = progress.scores;
          let bestIssues = progress.issues ?? [];
          let bestPassed = progress.passed ?? false;
          const prompt = promptOf(spec, note);
          const refs = await imagesFor(deps.store, refIdsOf(character.referenceItemIds, card, spec.slotId));
          const saveProgress = async () => {
            state.input.identityProgress = { ...slotProgressOf(state), [key]: progress };
            await repo.saveWork(state);
          };
          /** Kutuyu kapatır: geçen görsel temiz, hakkı dolan en iyi deneme kusur koduyla karta girer. */
          const settle = async (issues: readonly IssueCode[]) => {
            card = await placeSlot(characters, character.id, spec, bestItemId!, issues);
            state.input.identityCardId = card.id;
            state.input.generatedCount = cardSlotsOf(card).length;
            const allProgress = { ...slotProgressOf(state) };
            delete allProgress[key];
            state.input.identityProgress = allProgress;
            const redraw = { ...CharacterWorkInput.parse(state.input).redraw };
            if (redraw[spec.slotId]) {
              delete redraw[spec.slotId];
              state.input.redraw = redraw;
            }
            if (gated) state.input.pendingDraws = open.length - index - 1;
            else if (issues.length) state.input.settledSlots = [...new Set([...CharacterWorkInput.parse(state.input).settledSlots ?? [], spec.slotId])];
            await repo.saveWork(state);
          };
          const flagged = async () => {
            // Kutusuz akışta ön görünüm geçmezse iş eskisi gibi durur: kimliği o taşır, kalan on resim ona dayanır.
            // İlerleme kalır, devam sağlayıcıyı çağırmadan aynı hatayı verir; yeni iş ön görünümü yeniden dener.
            if (!gated && spec.slotId === "front") throw new LocalizedError(msg("err.character.qualityGate", { slot: spec.label }));
            // Puanı düşük ama kodsuz deneme de işaretlenir: işaretsiz görsel referans olur, kalite barajı gevşemez.
            const issues = bestIssues.length ? bestIssues : ["low_score" as const];
            log?.({ stage: "generate", level: "warn", text: msg("log.character.slotFlagged", { slot: spec.label, issues: issues.join(", ") }) });
            await settle(issues);
          };

          if (bestPassed && bestItemId) {
            await settle([]);
            continue;
          }
          // Hakkı önceki çalıştırmada dolmuş kutu: sağlayıcı yeniden çağrılmaz, en iyi deneme işaretli olarak girer.
          if (draws >= QUALITY_GATE.maxDraws) {
            if (!bestItemId) throw new LocalizedError(msg("err.character.drawsExhausted", { slot: spec.label }));
            await flagged();
            continue;
          }
          while (draws < QUALITY_GATE.maxDraws && !bestPassed) {
            throwIfAborted();
            let pending = progress.pending;
            if (!pending) {
              const attempt = draws + 1;
              const refId = round ? `identity-${key}-r${round}-${attempt}` : `identity-${key}-${attempt}`;
              const generated = await drawOnce(spec.slotId, prompt, refs.images, refId, attempt > 1 || round > 0);
              const file = generated.files[0];
              if (!file) throw new LocalizedError(msg("err.photo.noOutput"));
              draws = attempt;
              pending = { attempt, fileKey: file.key, mimeType: file.mimeType, prompt, providerId: generated.providerId, costMicros: generated.costMicros, ...(generated.priceKnown === false ? { priceKnown: false as const } : {}) };
              progress = { attempts: draws, bestItemId, scores: bestScores, issues: bestIssues, passed: bestPassed, pending };
              await saveProgress();
            }

            const bytes = await deps.store.get(pending.fileKey);
            if (!bytes) throw new LocalizedError(msg("err.photo.outputMissing"));
            const checked = pending.scores
              ? { scores: pending.scores, issues: pending.issues ?? [] }
              : await checkCharacterImage(character, { data: bytes, mimeType: pending.mimeType }, refs.images, { ...deps, agentDeps }, signal, spec.view);
            pending = { ...pending, scores: checked.scores, ...(checked.issues.length ? { issues: checked.issues } : {}) };
            progress = { attempts: draws, bestItemId, scores: bestScores, issues: bestIssues, passed: bestPassed, pending };
            await saveProgress();
            const passed = gatePasses("character", checked.scores) && !checked.issues.length;
            logQualityGate(log, "generate", `${spec.label} #${pending.attempt}`, checked.scores, passed);
            const isBest = !bestScores || passed || checked.issues.length < bestIssues.length || (checked.issues.length === bestIssues.length && betterGate("character", checked.scores, bestScores));
            if (isBest) {
              const identityAttempt = round ? `attempt:${round}.${pending.attempt}` : `attempt:${pending.attempt}`;
              const gallery = await listGallery(deps.store, { kind: "character", sourceProjectId: state.projectId });
              const existing = gallery.find((item) => item.source.workId === state.id && item.tags.includes(`identity:${key}`) && item.tags.includes(identityAttempt));
              const item = existing ?? await addGalleryItem(deps.store, bytes, {
                media: "image", mimeType: pending.mimeType,
                source: { kind: "character", projectId: state.projectId, workId: state.id, stage: "generate" },
                title: `${character.name} · ${spec.label}`, prompt: pending.prompt, characterIds: [character.id],
                tags: ["identity-card", `identity:${key}`, `quality:${passed ? "passed" : "rejected"}`, identityAttempt],
                providerId: pending.providerId, costMicros: pending.costMicros, ...(pending.priceKnown === false ? { priceKnown: false as const } : {}),
              });
              // Aynı turdaki daha kötü deneme silinir; karttaki eski resim (yeniden çizimde) galeride kalır.
              if (bestItemId && bestItemId !== item.id) await deleteGalleryItem(deps.store, bestItemId);
              bestItemId = item.id;
              bestScores = checked.scores;
              bestIssues = checked.issues;
              bestPassed = passed;
            }
            progress = { attempts: draws, bestItemId, scores: bestScores, issues: bestIssues, passed: bestPassed };
            await saveProgress();
          }
          if (bestPassed) await settle([]);
          else await flagged();
        }
        if (held.length) throw unknownDraw(held[0]!.slotId, unknown[held[0]!.slotId]!.jobId);
        if (gated && !CharacterWorkInput.parse(state.input).slots?.length) throw new WorkGateWait("views");
      },
      review: async (state) => {
        const input = CharacterWorkInput.parse(state.input);
        const card = await new CharacterRepository(deps.store).readIdentityCard(input.characterId);
        if (isGatedCharacterWork(state.input)) {
          // Seçmeli akış: eksik setle de onaylanır (Q5); yalnız önden görünüm şarttır. Hazır durumunu kullanıcı verir.
          if (!card || !isCardUsable(card)) throw new LocalizedError(msg("err.character.mainFirst"));
          if (!isCardApproved(card)) throw new WorkGateWait("review");
          return;
        }
        // Kutusuz akış: eski on bir yuva dolu olmalı (işaretli görünüm de yuvayı doldurur).
        const slots = card ? cardSlotsOf(card) : [];
        const groupSize = (group: "expression" | "pose") => slots.filter((s) => s.group === group).length;
        if (["front", "right", "back"].some((id) => !slots.some((s) => s.slotId === id)) || groupSize("expression") !== 4 || groupSize("pose") !== 4) {
          throw new LocalizedError(msg("err.character.cardIncomplete"));
        }
        // Hazır durumu, Stüdyo'daki açık insan onayı verir.
      },
    },
  };
}

// ---------------- eylemler (§7.4) ----------------

export const CHARACTER_WORK_ACTIONS = ["select-main", "redraw-main", "generate-slots", "redraw-slots", "add-slot", "accept-slot", "approve", "confirm-photo-look"] as const;
export type CharacterWorkActionName = (typeof CHARACTER_WORK_ACTIONS)[number];
export interface CharacterWorkAction {
  action: CharacterWorkActionName;
  itemId?: unknown;
  note?: unknown;
  slots?: unknown;
  label?: unknown;
  description?: unknown;
  slotId?: unknown;
  look?: unknown;
}

export interface CharacterWorkActionResult {
  work: WorkState;
  run: boolean;
  slotId?: string;
  /** İş açıldığından beri kartın ana resmi değişti: istek güncel karta göre yapılır. */
  mainMoved?: true;
  /** `accept-slot`: kabul edilen resim. */
  accepted?: { slotId: string; itemId: string };
  /** `approve`: onaylanan resimler. */
  approved?: string[];
}

export const isCharacterWorkAction = (value: unknown): value is CharacterWorkActionName => CHARACTER_WORK_ACTIONS.includes(value as CharacterWorkActionName);

const badRequest = (text: ReturnType<typeof msg>) => Object.assign(new LocalizedError(text), { ysHttpStatus: 400 });
const conflict = (text: ReturnType<typeof msg>) => Object.assign(new LocalizedError(text), { ysHttpStatus: 409 });

const optionalText = (value: unknown, max: number): string | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.trim().length > max) throw badRequest(msg("api.badJson"));
  return value.trim() || undefined;
};

/** Eylemin kutu listesi: bilinen, tekrarsız, önden görünüm hariç; özel kutu tanımlı olmalı. */
function slotList(value: unknown, input: CharacterWorkInput, card: IdentityCard | null): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 18 || value.some((id) => typeof id !== "string")) throw badRequest(msg("api.badJson"));
  const ids = [...new Set(value as string[])];
  const customs = customsOf(input, card);
  for (const id of ids) {
    if (id === "front") throw badRequest(msg("err.character.frontRedraw"));
    if (!specOf(id, customs)) throw badRequest(msg("err.character.badSlot", { slot: id }));
  }
  return ids;
}

/**
 * Karakter işi eylemi: iş kaydını ve kartı değiştirir, `run` doğruysa çağıran işi başlatır (Stüdyo ve MCP iş
 * süreci, CLI aynı süreçte). Çağıran iş kilidini tutar ve işin çalışmadığını denetler.
 */
export async function applyCharacterWorkAction(store: AssetStore, work: WorkState, body: CharacterWorkAction): Promise<CharacterWorkActionResult> {
  if (work.kind !== "character") throw badRequest(msg("err.work.unsupportedActionKind", { kind: work.kind }));
  const input = CharacterWorkInput.parse(work.input);
  if (input.detachedAt) throw conflict(msg("err.character.photoLookRemoved"));
  const characters = new CharacterRepository(store);
  const card = await characters.readIdentityCard(input.characterId);
  const now = new Date().toISOString();
  /** Harcama sorusunun tutarı: kuyrukta gerçekten çizilecek kutular (çizilmiş ve sonucu bilinmeyen olanlar sayılmaz). */
  const countDraws = () => {
    const parsed = CharacterWorkInput.parse(work.input);
    work.input.pendingDraws = card ? gatedQueue(parsed, card).filter((spec) => !parsed.unknownDraws?.[spec.slotId]).length : new Set(parsed.slots!.filter((id) => id !== "front")).size;
  };
  /** Yan görünüm isteği güncel kartla çizilir; ana resim yalnız açık seçimle değişir. */
  const followCard = (): { mainMoved?: true } => {
    // Çağıranlar ön görünümü kullanılabilen bir kart ister.
    const front = usableSlotsOf(card!).find((s) => s.slotId === "front")!.itemId;
    const moved = input.mainItemId !== undefined && input.mainItemId !== front;
    work.input.mainItemId = front;
    work.input.mainApplied = front;
    if (!moved) return {};
    appendWorkActivity(work, { at: now, stage: "generate", level: "warn", text: msg("log.character.mainMoved") });
    return { mainMoved: true };
  };
  const reopen = () => {
    // Eylem kullanan iş seçmeli akışa geçer; çizim aşaması yeniden açılır.
    if (!Array.isArray(work.input.slots)) work.input.slots = [];
    delete work.done.generate;
    delete work.done.review;
    delete work.waitingFor;
    delete work.costRequest;
    delete work.lastError;
  };

  switch (body.action) {
    case "select-main": {
      const itemId = typeof body.itemId === "string" ? body.itemId : "";
      // Adaylar ya da karttaki ön görünüm: "Yeniden çiz"den sonra eski ana resme dönülebilir.
      const current = card ? cardSlotsOf(card).find((s) => s.slotId === "front")?.itemId : undefined;
      if (!itemId || ![...(input.mainCandidates ?? []), current].includes(itemId)) throw badRequest(msg("err.character.notCandidate", { id: itemId || "-" }));
      await placeSlot(characters, input.characterId, DIRECTIONS.front, itemId);
      reopen();
      work.input.mainItemId = itemId;
      work.input.mainApplied = itemId;
      forgetUnknownDraws(work, ["main"]);
      countDraws();
      return { work, run: true };
    }
    case "redraw-main": {
      const note = optionalText(body.note, CHARACTER_SLOT_LIMITS.note);
      reopen();
      work.input.mainTarget = (input.mainCandidates ?? []).length + MAIN_CANDIDATES;
      if (note) work.input.mainNote = note;
      else delete work.input.mainNote;
      delete work.input.mainItemId;
      delete work.input.mainApplied;
      forgetUnknownDraws(work, ["main"]);
      countDraws();
      return { work, run: true };
    }
    case "generate-slots": {
      if (!card || !isCardUsable(card)) throw conflict(msg("err.character.mainFirst"));
      const slots = slotList(body.slots, input, card);
      reopen();
      const moved = followCard();
      work.input.slots = [...new Set([...(input.slots ?? []), ...slots])];
      forgetUnknownDraws(work, slots);
      countDraws();
      return { work, run: true, ...moved };
    }
    case "redraw-slots": {
      const note = optionalText(body.note, CHARACTER_SLOT_LIMITS.note);
      const slots = slotList(body.slots, input, card);
      const missing = slots.find((id) => !card || !hasSlot(card, id));
      if (missing) throw badRequest(msg("err.character.slotMissing", { slot: missing }));
      reopen();
      const rounds = { ...input.slotRounds };
      const redraw = { ...input.redraw };
      const progress = { ...slotProgressOf(work) };
      for (const id of slots) {
        // Çizim hakkı yeni istekle sıfırlanır; eski resim galeride kalır, yenisi kutuya girer.
        rounds[id] = (rounds[id] ?? 0) + 1;
        redraw[id] = note ? { note } : {};
        delete progress[progressKey(id)];
      }
      work.input.slotRounds = rounds;
      work.input.redraw = redraw;
      work.input.identityProgress = progress;
      work.input.slots = [...new Set([...(input.slots ?? []), ...slots])];
      const moved = followCard();
      forgetUnknownDraws(work, slots);
      countDraws();
      return { work, run: true, ...moved };
    }
    case "add-slot": {
      const label = optionalText(body.label, CHARACTER_SLOT_LIMITS.label);
      const description = optionalText(body.description, CHARACTER_SLOT_LIMITS.description);
      if (!label) throw badRequest(msg("api.badJson"));
      const used = new Set([...(input.customSlots ?? []).map((s) => s.slotId), ...(card ? cardSlotsOf(card).filter((s) => s.group === "custom").map((s) => s.slotId) : [])]);
      if (used.size >= CHARACTER_SLOT_LIMITS.custom) throw badRequest(msg("err.character.customLimit", { max: CHARACTER_SLOT_LIMITS.custom }));
      const slotId = `custom-${Math.max(0, ...[...used].map(customNumber)) + 1}`;
      work.input.customSlots = [...(input.customSlots ?? []), { slotId, label, ...(description ? { description } : {}) }];
      if (!Array.isArray(work.input.slots)) work.input.slots = [];
      return { work, run: false, slotId };
    }
    case "accept-slot": {
      const slotId = typeof body.slotId === "string" ? body.slotId : "";
      if (!card || !hasSlot(card, slotId)) throw badRequest(msg("err.character.slotMissing", { slot: slotId || "-" }));
      // Aynı görsel kalır: kullanıcının kabulü kart onayını düşürmez. Kullanıcı gördüğü resmi adıyla gönderir; kutuya
      // arada başka resim girdiyse kabul edilmez. Ad vermeyen çağıran (CLI, MCP) o anki resmi kabul eder ve adını alır.
      const seen = typeof body.itemId === "string" && body.itemId ? body.itemId : undefined;
      let itemId = "";
      await updateCard(characters, input.characterId, (current) => {
        const slot = cardSlotsOf(current).find((s) => s.slotId === slotId);
        if (!slot || (seen && slot.itemId !== seen)) throw conflict(msg("err.character.slotChanged", { slot: slotId }));
        itemId = slot.itemId;
        return withCardSlots(current, cardSlotsOf(current).map((s) => (s.slotId === slotId && s.issues?.length && !s.acceptedAt ? { ...s, acceptedAt: now } : s)), now);
      });
      return { work, run: false, accepted: { slotId, itemId } };
    }
    case "confirm-photo-look": {
      // Onaydan önce açılmış çizim karakteri işi: seçim kaydedilir, hiçbir şey çizdirilmez.
      const look = PhotoLook.safeParse(body.look).data;
      if (!look) throw badRequest(msg("api.badJson"));
      const character = await characters.get(input.characterId);
      if (!character || !isDrawnCharacter(character)) throw badRequest(msg("err.character.photoLookDrawingOnly"));
      work.input = withPhotoLook(character, { ...work.input, photoLook: look });
      return { work, run: false };
    }
    case "approve": {
      if (work.waitingFor && work.waitingFor !== "views" && work.waitingFor !== "review") throw conflict(msg("err.character.notApprovable"));
      if (!card || !isCardUsable(card)) throw badRequest(msg("err.character.mainFirst"));
      const approvedCard = await updateCard(characters, input.characterId, (current) => (isCardApproved(current) ? current : approveCard(current, now)));
      // Bekleyen iş burada biter; yarım kalmış (çizim süren, hata veren) iş ise kendi sırasıyla sürer.
      if (work.waitingFor || work.done.generate) {
        work.done = { ...work.done, generate: work.done.generate ?? now, review: now };
        work.approved = { ...work.approved, review: now };
        delete work.waitingFor;
      }
      return { work, run: false, approved: cardSlotsOf(approvedCard).map((s) => s.itemId) };
    }
  }
}

/**
 * Kart Stüdyo'nun onay ucundan onaylanınca o karakterin `views` ya da `review` durağında bekleyen işleri biter (eksik
 * setle onay, `approve` eylemi gibi): aksi hâlde iş "bekliyor" kalır. Çalışan işe dokunulmaz (onay ucu zaten reddeder).
 */
export async function settleCharacterReviews(store: AssetStore, characterId: string): Promise<number> {
  const repo = new ProjectRepo(store);
  let settled = 0;
  for (const project of await repo.list()) {
    for (const work of await repo.listWorks(project.id)) {
      if (work.kind !== "character" || work.input.characterId !== characterId || (work.waitingFor !== "review" && work.waitingFor !== "views")) continue;
      const now = new Date().toISOString();
      work.done = { ...work.done, generate: work.done.generate ?? now, review: now };
      work.approved = { ...work.approved, review: now };
      delete work.waitingFor;
      await repo.saveWork(work);
      settled++;
    }
  }
  return settled;
}
