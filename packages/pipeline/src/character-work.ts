import { spendLimits } from "./cost-approval.ts";
import { CostApprovalRequiredError } from "@ys/media-gateway";
import {
  CharacterIdentityCard,
  CharacterWorkInput,
  GalleryItem,
  LocalizedError,
  QUALITY_GATE,
  betterGate,
  cardSlotsOf,
  usableSlotsOf,
  withCardSlots,
  gatePasses,
  msg,
  type CharacterIdentityCard as IdentityCard,
  type GateScores,
} from "@ys/core";
import { AgentError, assetGate, assetGuess, type AgentDeps, type AgentImage } from "@ys/agents";
import { NoProviderError, type MediaGateway } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import { addGalleryItem, deleteGalleryItem, listGallery, ProjectRepo, type WorkModule, type WorkState } from "./works.ts";
import { logQualityGate, logWorkModelChoices, workAgentDepsWithActivity, workGatewayWithActivity } from "./work-activity.ts";
import { CharacterRepository } from "./characters.ts";

const EXPRESSIONS = ["happy", "sad", "angry", "surprised"] as const;
const POSES = ["standing", "walking", "sitting", "gesturing"] as const;
/** Referans olabilen kart görselleri, yuva sırasıyla. */
const cardItemIds = (card: IdentityCard) => usableSlotsOf(card).map((slot) => slot.itemId);
/** Üretim sırasındaki yan görünüş kartta Sağdan kutusuna yazılır. */
const slotIdOf = (slot: { id: string }) => (slot.id === "side" ? "right" : slot.id);
const allSlots = [
  { id: "front", kind: "view", label: "front", prompt: "front view, neutral expression" },
  { id: "side", kind: "view", label: "side", prompt: "side profile view, neutral expression" },
  { id: "back", kind: "view", label: "back", prompt: "rear view, neutral expression" },
  ...EXPRESSIONS.map((label, i) => ({ id: `expression-${i + 1}`, kind: "expression" as const, label, prompt: `${label} facial expression, front view` })),
  ...POSES.map((label, i) => ({ id: `pose-${i + 1}`, kind: "pose" as const, label, prompt: `${label} full-body pose, front three-quarter view` })),
] as const;

/** Bir kimlik kartının görsel sayısı (tahmin için). */
export const CHARACTER_CARD_IMAGES = allSlots.length;

export interface CharacterWorkDependencies {
  store: AssetStore;
  gateway: Pick<MediaGateway, "generate"> & Partial<Pick<MediaGateway, "refLimit">>;
  agentDeps?: AgentDeps;
  onAgentResult?: (result: { name: string; model: string; costUsd: number; durationMs: number }) => Promise<void> | void;
  onAgentFailure?: (error: { message: string; costUsd: number; model?: string; name?: string; agent?: string }) => Promise<void> | void;
}

export async function scoreCharacterImage(
  character: { name: string; description: string; distinctive: string[] },
  drawing: AgentImage,
  references: AgentImage[],
  deps: CharacterWorkDependencies,
  signal?: AbortSignal,
): Promise<GateScores> {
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
    result = await assetGate({ kind: "character", media: "photo", name: character.name, description: [character.description, ...character.distinctive].join("; "), guess: guess.data, drawing, references, signal }, deps.agentDeps);
  } catch (error) {
    if (error instanceof AgentError) await deps.onAgentFailure?.(error);
    throw error;
  }
  await deps.onAgentResult?.(result);
  if (references.length && result.data.fidelity === null) throw new LocalizedError(msg("err.character.gateUnscored"));
  return {
    recognizable: result.data.recognizable,
    ...(result.data.fidelity === null ? {} : { fidelity: result.data.fidelity }),
    ...(result.data.limbs === null ? {} : { limbs: result.data.limbs }),
  };
}

/**
 * Referans önceliği: kartın ön yüzü, kullanıcının ilk fotoğrafı, sonra kalan kart görselleri, en son kalan fotoğraflar.
 * Sınır (en çok 3 ya da sağlayıcının sınırı) bu sırayla uygulanır: kimlik sabit kalır, kaynak fotoğraf da hiç düşmez.
 */
const refIdsOf = (referenceItemIds: string[], card: IdentityCard) => {
  const [firstPhoto, ...photos] = referenceItemIds;
  const front = usableSlotsOf(card).find((slot) => slot.slotId === "front")?.itemId;
  return [...new Set([front, firstPhoto, ...cardItemIds(card), ...photos].filter((id): id is string => !!id))];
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

function assignItem(card: IdentityCard, slot: (typeof allSlots)[number], itemId: string): IdentityCard {
  const slotId = slotIdOf(slot);
  const added = { slotId, group: slot.kind === "view" ? "direction" as const : slot.kind, label: slot.label, itemId };
  return CharacterIdentityCard.parse(withCardSlots(card, [...cardSlotsOf(card).filter((s) => s.slotId !== slotId), added], new Date().toISOString()));
}

/** Kartın son hâlinin üstüne yazar: çizim sürerken karta yazılan değişiklik (ör. onay) eski kopyayla ezilmez. */
async function saveSlot(characters: CharacterRepository, id: string, slot: (typeof allSlots)[number], itemId: string): Promise<IdentityCard> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const saved = await characters.updateIdentityCard(id, (card) => assignItem(card, slot, itemId));
    if (saved) return saved;
  }
  throw new LocalizedError(msg("err.character.cardChanged"));
}

/** Kusurlu görsel de yuvayı doldurur: yeniden çizim bu aşamanın işi değil. */
function hasSlot(card: IdentityCard, slot: (typeof allSlots)[number]): boolean {
  return cardSlotsOf(card).some((entry) => entry.slotId === slotIdOf(slot));
}

interface SlotProgress {
  attempts: number;
  bestItemId?: string;
  scores?: GateScores;
  passed?: boolean;
  pending?: { attempt: number; fileKey: string; mimeType: string; prompt: string; providerId: string; costMicros: number; priceKnown?: false; scores?: GateScores };
}

type SlotProgressMap = Record<string, SlotProgress>;

const slotProgressOf = (state: WorkState): SlotProgressMap => {
  const progress = state.input.identityProgress;
  return progress && typeof progress === "object" && !Array.isArray(progress) ? progress as SlotProgressMap : {};
};

export function CharacterWorkModule(deps: CharacterWorkDependencies): WorkModule {
  return {
    kind: "character",
    paidCalls: (state) => allSlots.length - Number(state.input.generatedCount ?? 0),
    stages: {
      brief: async (state) => {
        const input = CharacterWorkInput.parse(state.input);
        if (!(await new CharacterRepository(deps.store).get(input.characterId))) throw new LocalizedError(msg("err.character.notFound", { id: input.characterId }));
      },
      identity: async (state) => {
        const input = CharacterWorkInput.parse(state.input);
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
        logWorkModelChoices(log, "generate", input.providerId, input.agentModels);
        const gateway = workGatewayWithActivity(deps.gateway, log, "generate");
        const agentDeps = workAgentDepsWithActivity(deps.agentDeps, log, "generate");
        const characters = new CharacterRepository(deps.store);
        const character = await characters.get(input.characterId);
        let card = await characters.readIdentityCard(input.characterId);
        if (!character || !card) throw new LocalizedError(msg("err.character.notFound", { id: input.characterId }));
        const repo = new ProjectRepo(deps.store);
        for (const slot of allSlots) {
          let allProgress = slotProgressOf(state);
          if (hasSlot(card, slot)) {
            if (allProgress[slot.id]) {
              allProgress = { ...allProgress };
              delete allProgress[slot.id];
              state.input.identityProgress = allProgress;
              await repo.saveWork(state);
            }
            continue;
          }
          if (signal?.aborted) throw signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
          let progress = allProgress[slot.id] ?? { attempts: 0 };
          let draws = progress.attempts;
          let bestItemId = progress.bestItemId;
          let bestScores = progress.scores;
          let bestPassed = progress.passed ?? false;
          const basePrompt = `${character.name}: ${character.description}. Distinctive features: ${character.distinctive.join(", ") || character.description}. ${slot.prompt}. Keep the same character identity, face, hair, colors and clothing.`;
          const refs = await imagesFor(deps.store, refIdsOf(character.referenceItemIds, card));
          const saveProgress = async () => {
            allProgress = { ...slotProgressOf(state), [slot.id]: progress };
            state.input.identityProgress = allProgress;
            await repo.saveWork(state);
          };

          if (bestPassed && bestItemId) {
            card = await saveSlot(characters, character.id, slot, bestItemId);
            state.input.identityCardId = card.id;
            state.input.generatedCount = cardSlotsOf(card).length;
            allProgress = { ...slotProgressOf(state) };
            delete allProgress[slot.id];
            state.input.identityProgress = allProgress;
            await repo.saveWork(state);
            continue;
          }

          // Hakkı önceki çalıştırmada dolmuş görselde "Devam et" sağlayıcıyı çağırmadan aynı hatayla bitmesin: nedenini ve çıkış yolunu söyle.
          if (draws >= QUALITY_GATE.maxDraws && !bestPassed) throw new LocalizedError(msg("err.character.drawsExhausted", { slot: slot.label }));
          while (draws < QUALITY_GATE.maxDraws && !bestPassed) {
            if (signal?.aborted) throw signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
            let pending = progress.pending;
            if (!pending) {
              const attempt = draws + 1;
              // Yönlendirmedeki ilk sağlayıcı daha az referans kabul ediyorsa (ör. tek referans) fazlası gönderilmez; yoksa o sağlayıcı
              // sessizce elenir ya da istek reddedilir. Sıra `refIdsOf` ile belirlenir: ön yüz, ilk fotoğraf, kalanlar.
              let sendItems = refs.items;
              let sendImages = refs.images;
              if (refs.images.length > 1 && typeof deps.gateway.refLimit === "function") {
                const limit = await deps.gateway.refLimit(
                  { capability: "i2i_multiref", quality: "standard", prompt: "", aspectRatio: "1:1", ...(input.providerId ? { providerId: input.providerId } : {}) },
                  { tier: input.tier, useLocal: true, allow: input.providerId ? [input.providerId] : undefined },
                ).catch(() => undefined);
                if (limit !== undefined && limit >= 1 && limit < refs.images.length) {
                  sendItems = refs.items.slice(0, limit);
                  sendImages = refs.images.slice(0, limit);
                  log?.({ stage: "generate", level: "info", text: msg("log.character.refsTrimmed", { used: String(limit), total: String(refs.images.length) }) });
                }
              }
              const request = {
                capability: sendImages.length ? "i2i_multiref" as const : "t2i" as const,
                quality: "standard" as const,
                ...(input.providerId ? { providerId: input.providerId } : {}),
                prompt: basePrompt,
                aspectRatio: "1:1" as const,
                refs: sendItems.map((item, i) => ({ role: "character" as const, bytes: sendImages[i]!.data, mimeType: item.mimeType })),
              };
              const run = {
                policy: { tier: input.tier, useLocal: true, allow: input.providerId ? [input.providerId] : undefined },
                episodeId: state.id,
                stage: "generate",
                refId: `identity-${slot.id}-${attempt}`,
                ...spendLimits(input.budgetUsd, input.costApproval),
                fallbackProviderIds: input.fallbackProviderIds,
                // Reddedilen resim önbellekten aynen geri gelmesin: yeniden çekimde sağlayıcı yeniden çağrılır.
                noCache: attempt > 1,
                signal,
              };
              let generated;
              // Yedek çağrıya geçilirse tekrar da onu kullanır: sabitlenmiş sağlayıcıya geri dönmez.
              let sent: { request: typeof request; run: typeof run } = { request, run };
              try {
                try {
                  generated = await gateway.generate(request, run);
                } catch (error) {
                  // Elle seçilen model bu yuvanın yeteneğini (yalnız yazıdan resim ya da referanslı) taşımıyorsa o yuva otomatik seçimle üretilir.
                  if (!(error instanceof NoProviderError) || !input.providerId || signal?.aborted) throw error;
                  log?.({ stage: "generate", level: "warn", text: msg("log.character.providerFallback", { provider: input.providerId, capability: request.capability }) });
                  // Yedek çağrıda hem sağlayıcı sabitlemesi hem izin listesi kalkar; yoksa yönlendirici yine yalnız o sağlayıcıya bakar.
                  const { providerId: _pinned, ...open } = request;
                  sent = { request: open as typeof request, run: { ...run, policy: { ...run.policy, allow: undefined } } };
                  generated = await gateway.generate(sent.request, sent.run);
                }
              } catch (error) {
                // İlk model çok referansı kabul ederken yedeklerin sınırı düşükse, yedekler bu istekte elenir; tek referansla bir kez daha denenir.
                // Harcama sorusu "tek referansla dene"ye düşmez: iş bekler.
                if (signal?.aborted || error instanceof CostApprovalRequiredError || request.refs.length < 2) throw error;
                log?.({ stage: "generate", level: "warn", text: msg("log.character.refsRetry", { count: String(request.refs.length) }) });
                generated = await gateway.generate({ ...sent.request, refs: request.refs.slice(0, 1) }, sent.run);
              }
              const file = generated.files[0];
              if (!file) throw new LocalizedError(msg("err.photo.noOutput"));
              draws = attempt;
              pending = { attempt, fileKey: file.key, mimeType: file.mimeType, prompt: basePrompt, providerId: generated.providerId, costMicros: generated.costMicros, ...(generated.priceKnown === false ? { priceKnown: false as const } : {}) };
              progress = { attempts: draws, bestItemId, scores: bestScores, passed: bestPassed, pending };
              await saveProgress();
            }

            const bytes = await deps.store.get(pending.fileKey);
            if (!bytes) throw new LocalizedError(msg("err.photo.outputMissing"));
            const scores = pending.scores ?? await scoreCharacterImage(character, { data: bytes, mimeType: pending.mimeType }, refs.images, { ...deps, agentDeps: { ...agentDeps, models: { ...agentDeps?.models, ...input.agentModels } } }, signal);
            pending = { ...pending, scores };
            progress = { attempts: draws, bestItemId, scores: bestScores, passed: bestPassed, pending };
            await saveProgress();
            const passed = gatePasses("character", scores);
            logQualityGate(log, "generate", `${slot.label} #${pending.attempt}`, scores, passed);
            const isBest = !bestScores || passed || betterGate("character", scores, bestScores);
            if (isBest) {
              const identityAttempt = `attempt:${pending.attempt}`;
              const gallery = await listGallery(deps.store, { kind: "character", sourceProjectId: state.projectId });
              const existing = gallery.find((item) => item.source.workId === state.id && item.tags.includes(`identity:${slot.id}`) && item.tags.includes(identityAttempt));
              const item = existing ?? await addGalleryItem(deps.store, bytes, {
                media: "image", mimeType: pending.mimeType,
                source: { kind: "character", projectId: state.projectId, workId: state.id, stage: "generate" },
                title: `${character.name} · ${slot.label}`, prompt: pending.prompt, characterIds: [character.id],
                tags: ["identity-card", `identity:${slot.id}`, `quality:${passed ? "passed" : "rejected"}`, identityAttempt],
                providerId: pending.providerId, costMicros: pending.costMicros, ...(pending.priceKnown === false ? { priceKnown: false as const } : {}),
              });
              if (bestItemId && bestItemId !== item.id) await deleteGalleryItem(deps.store, bestItemId);
              bestItemId = item.id;
              bestScores = scores;
              bestPassed = passed;
            }
            progress = { attempts: draws, bestItemId, scores: bestScores, passed: bestPassed };
            await saveProgress();
            if (bestPassed && bestItemId) {
              card = await saveSlot(characters, character.id, slot, bestItemId);
              state.input.identityCardId = card.id;
              state.input.generatedCount = cardSlotsOf(card).length;
              allProgress = { ...slotProgressOf(state) };
              delete allProgress[slot.id];
              state.input.identityProgress = allProgress;
              await repo.saveWork(state);
            }
          }
          if (!bestPassed || !bestItemId) throw new LocalizedError(msg("err.character.qualityGate", { slot: slot.label }));
        }
      },
      review: async (state) => {
        const input = CharacterWorkInput.parse(state.input);
        const card = await new CharacterRepository(deps.store).readIdentityCard(input.characterId);
        // Soldan görünümü bu iş henüz çizmez; eski on bir yuva dolu olmalı.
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
