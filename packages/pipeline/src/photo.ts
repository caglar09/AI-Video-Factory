import { spendLimits } from "./cost-approval.ts";
import { customStylePrompt, loadCustomStyle } from "./custom-styles.ts";
import { createHash } from "node:crypto";
import { improvePhotoPrompt, type AgentDeps, type AgentError, type AgentResult, type PhotoPromptResult } from "@ys/agents";
import { betterGate, gatePasses, LocalizedError, directionRefs, isCardUsable, msg, parsePhotoWorkInput, photoDrawLimit, PhotoWorkInput, stylePackOf, usd, type GateScores, type PhotoWorkInput as PhotoInput } from "@ys/core";
import { CharacterRepository } from "./characters.ts";
import { scoreCharacterImage, type CharacterWorkDependencies } from "./character-work.ts";
import { addGalleryItem, galleryBlobKey, listGallery, ProjectRepo, referenceGallery, type WorkModule, type WorkStageLogInput, type WorkState } from "./works.ts";
import { logQualityGate, logWorkModelChoices, workAgentDepsWithActivity, workGatewayWithActivity } from "./work-activity.ts";
import type { AssetStore } from "@ys/storage";
import type { MediaGateway, RunOptions } from "@ys/media-gateway";

interface PhotoOutput {
  index: number;
  prompt: string;
  fileKey: string;
  mimeType: string;
  providerId: string;
  costMicros: number;
  priceKnown?: false;
  cacheHit: boolean;
  draws?: number;
  galleryItemId?: string;
  attempts?: number;
  scores?: GateScores;
  passed?: boolean;
  /** Puan bekleyen yeni çekim: puanlanana kadar en iyi çekimin yerine geçmez; bu sürede kayıtta `passed` yoktur. */
  pending?: PhotoOutput;
}

/** Puanı alınmış çekimi en iyiyle tartar; kalan kayıt en iyidir ve harcanan toplam çekimi tutar. */
function settle(best: PhotoOutput | undefined, candidate: PhotoOutput, draws: number): PhotoOutput {
  const bestWins = best?.scores && !candidate.passed && !betterGate("character", candidate.scores!, best.scores);
  const { pending: _pending, ...winner } = bestWins ? best : candidate;
  // Puan beklerken silinen `passed`, geçemeyen en iyiye geri yazılır.
  return { ...winner, passed: winner.passed ?? false, draws };
}

/** Geçemeyen her çekimden sonra tarife eklenen uyarı; devam eden iş aynı tarifi kurar (aynı istek önbellekten döner). */
const LIKENESS_HINT = " Keep the same facial identity and distinctive features more closely aligned with the provided reference card.";

export interface PhotoWorkDependencies {
  store: AssetStore;
  gateway: Pick<MediaGateway, "generate">;
  agentDeps?: AgentDeps;
  onAgentResult?: (result: AgentResult<PhotoPromptResult>) => Promise<void> | void;
  onAgentFailure?: (error: AgentError) => Promise<void> | void;
  improvePrompt?: (prompt: string, opts: { signal?: AbortSignal }) => Promise<string>;
  onQualityResult?: CharacterWorkDependencies["onAgentResult"];
  onQualityFailure?: CharacterWorkDependencies["onAgentFailure"];
}

const parsedInput = (state: WorkState): PhotoInput => parsePhotoWorkInput(state.input);

function outputsOf(state: WorkState): PhotoOutput[] {
  const outputs = state.input.photoOutputs ?? [];
  const invalid = (output: unknown): boolean => {
    if (!output || typeof output !== "object") return true;
    const value = output as Partial<PhotoOutput>;
    return (value.pending !== undefined && invalid(value.pending)) || !Number.isInteger(value.index) || typeof value.prompt !== "string" || typeof value.fileKey !== "string" ||
      typeof value.mimeType !== "string" || typeof value.providerId !== "string" || typeof value.costMicros !== "number" || typeof value.cacheHit !== "boolean" ||
      (value.attempts !== undefined && !Number.isInteger(value.attempts)) || (value.draws !== undefined && !Number.isInteger(value.draws)) || (value.passed !== undefined && typeof value.passed !== "boolean") ||
      (value.scores !== undefined && (!value.scores || typeof value.scores !== "object" || typeof value.scores.recognizable !== "number"));
  };
  if (!Array.isArray(outputs) || outputs.some(invalid)) throw new LocalizedError(msg("err.photo.outputInvalid"));
  // Eski sürümün aynı kare için yazdığı ikinci kayıt sayılmaz.
  return (outputs as PhotoOutput[]).filter((output, at, all) => all.findIndex((other) => other.index === output.index) === at);
}

function promptsFor(input: PhotoInput): string[] {
  if (input.mode === "batch") return input.batchPrompts;
  return Array.from({ length: input.mode === "single" ? 1 : input.count }, () => input.prompt);
}

async function persistGalleryItem(deps: PhotoWorkDependencies, state: WorkState, input: PhotoInput, outputs: PhotoOutput[], output: PhotoOutput, repo: ProjectRepo): Promise<void> {
  const own = (await listGallery(deps.store, { kind: "photo", sourceProjectId: state.projectId }))
    .filter((item) => item.source.workId === state.id && item.tags.includes(`photo-index:${output.index}`));
  if (own.some((item) => item.id === output.galleryItemId)) return;
  const bytes = await deps.store.get(output.fileKey);
  if (!bytes) throw new LocalizedError(msg("err.photo.outputMissing"));
  // Yeni çizim eski (reddedilen) karenin kaydına bağlanmaz: eşleşme dosyanın içeriğiyledir.
  const key = await galleryBlobKey(bytes, output.mimeType);
  const current = own.find((item) => item.key === key);
  if (current) {
    output.galleryItemId = current.id;
    return;
  }
  const parent = input.mode === "variations" && output.index > 0 ? outputs.find((item) => item.index === 0)?.galleryItemId : undefined;
  const item = await addGalleryItem(deps.store, bytes, {
    media: "image",
    mimeType: output.mimeType,
    source: { kind: "photo", projectId: state.projectId, workId: state.id, stage: "generate" },
    title: output.prompt.slice(0, 80),
    prompt: output.prompt,
    stylePack: input.stylePackId,
    characterIds: [...new Set([...input.characterIds, ...(input.characterId ? [input.characterId] : [])])],
    tags: ["photo", input.mode, `photo-index:${output.index}`, "size:medium", ...(input.characterId || input.characterIds.length ? [`quality:${output.passed ? "passed" : "rejected"}`] : [])],
    providerId: output.providerId,
    costMicros: output.costMicros,
    ...(output.priceKnown === false ? { priceKnown: false as const } : {}),
    ...(parent ? { parentId: parent } : {}),
  });
  output.galleryItemId = item.id;
  state.input.photoOutputs = outputs;
  await repo.saveWork(state);
}

const ALLOWED_REFERENCE_KINDS = new Set(["photo", "character", "game-asset", "video"]);

type CharacterRecord = NonNullable<Awaited<ReturnType<CharacterRepository["get"]>>>;
interface CharacterGateTarget {
  character: CharacterRecord;
  qualityRefs: { data: Uint8Array; mimeType: string }[];
}

function mergeGateScores(results: readonly GateScores[]): GateScores {
  const limbs = results.map((s) => s.limbs).filter((v): v is number => v !== undefined);
  return {
    recognizable: Math.min(...results.map((s) => s.recognizable)),
    fidelity: Math.min(...results.map((s) => s.fidelity as number)),
    ...(limbs.length ? { limbs: Math.min(...limbs) } : {}),
  };
}

/** Seçili tüm karakterlerin kimlik kartı kalite kapısını tek tek değerlendirir. */
async function scorePhotoCharacters(
  targets: readonly CharacterGateTarget[],
  drawing: { data: Uint8Array; mimeType: string },
  deps: PhotoWorkDependencies,
  agentModels: PhotoInput["agentModels"],
  signal?: AbortSignal,
  log?: (entry: WorkStageLogInput) => void,
): Promise<{ scores: GateScores; passed: boolean }> {
  const agentDeps = workAgentDepsWithActivity(deps.agentDeps, log, "generate");
  const results: GateScores[] = [];
  for (const target of targets) {
    const scores = await scoreCharacterImage(
      target.character,
      drawing,
      target.qualityRefs,
      { store: deps.store, gateway: deps.gateway, agentDeps: { ...agentDeps, models: { ...agentDeps?.models, ...agentModels } }, onAgentResult: deps.onQualityResult, onAgentFailure: deps.onQualityFailure },
      signal,
    );
    logQualityGate(log, "generate", target.character.name, scores, gatePasses("character", scores));
    results.push(scores);
  }
  return { scores: mergeGateScores(results), passed: results.every((s) => gatePasses("character", s)) };
}

const seedFor = (projectId: string, workId: string, index: number): number =>
  createHash("sha256").update(`${projectId}/${workId}/${index}`).digest().readUInt32BE(0);

export function PhotoWorkModule(deps: PhotoWorkDependencies): WorkModule {
  return {
    kind: "photo",
    paidCalls: (state) => {
      const total = Array.isArray(state.input.resolvedPrompts) ? state.input.resolvedPrompts.length : 1;
      return total - outputsOf(state).filter((output) => output.passed !== false).length;
    },
    stages: {
      brief: async (state) => {
        const input = parsedInput(state);
        if (input.customStyleId ? !await loadCustomStyle(deps.store, input.customStyleId) : input.styleLock && !stylePackOf(input.stylePackId)) throw new LocalizedError(msg("err.photo.stylePack"));
      },
      prompt: async (state, { signal, log }) => {
        const input = parsedInput(state);
        logWorkModelChoices(log, "prompt", undefined, input.agentModels);
        const custom = input.customStyleId ? await loadCustomStyle(deps.store, input.customStyleId) : undefined;
        const style = input.customStyleId ? custom && { promptPrefix: customStylePrompt(custom.recipe) } : input.styleLock ? stylePackOf(input.stylePackId) : undefined;
        if ((input.customStyleId || input.styleLock) && !style) throw new LocalizedError(msg("err.photo.stylePack"));
        const basePrompts = promptsFor(input);
        const resolved = Array.isArray(state.input.resolvedPrompts) ? state.input.resolvedPrompts.slice(0, basePrompts.length) as unknown[] : [];
        const repo = new ProjectRepo(deps.store);
        // Kullanıcının seçtiği model, ilk aşamada da (prompt iyileştirme) kullanılır.
        const chosen = input.agentModels && deps.agentDeps ? { ...deps.agentDeps, models: { ...deps.agentDeps.models, ...input.agentModels } } : deps.agentDeps;
        const agentDeps = workAgentDepsWithActivity(chosen, log, "prompt");
        for (const [index, prompt] of basePrompts.entries()) {
          if (typeof resolved[index] === "string") continue;
          let improved = prompt;
          if (input.improvePrompt) {
            improved = await (deps.improvePrompt ?? ((text, options) => improvePhotoPrompt(text, agentDeps, {
              ...options,
              onResult: deps.onAgentResult,
              onFailure: deps.onAgentFailure,
            })))(prompt, { signal });
          }
          resolved[index] = style ? `${style.promptPrefix}\n${improved}` : improved;
          state.input.resolvedPrompts = resolved;
          await repo.saveWork(state);
        }
        state.input.resolvedPrompts = resolved;
      },
      generate: async (state, { signal, log }) => {
        const input = parsedInput(state);
        logWorkModelChoices(log, "generate", input.providerId, input.agentModels);
        const gateway = workGatewayWithActivity(deps.gateway, log, "generate");
        const limits = spendLimits(input.budgetUsd, input.costApproval);
        const prompts = state.input.resolvedPrompts;
        if (!Array.isArray(prompts) || prompts.length !== promptsFor(input).length || prompts.some((prompt) => typeof prompt !== "string")) {
          throw new LocalizedError(msg("err.photo.promptMissing"));
        }
        const outputs = outputsOf(state);
        if (outputs.length) state.input.photoOutputs = outputs;
        const outputOfIndex = (index: number) => outputs.find((output) => output.index === index);
        const repo = new ProjectRepo(deps.store);
        const characterTargets: CharacterGateTarget[] = [];
        const generationRefs: { role: "character" | "style"; bytes: Uint8Array; mimeType: string }[] = [];
        const characterIds = [...new Set([...input.characterIds, ...(input.characterId ? [input.characterId] : [])])];
        if (characterIds.length) {
          const characters = new CharacterRepository(deps.store);
          const gallery = await listGallery(deps.store);
          for (const id of characterIds) {
            const found = await characters.get(id);
            const card = await characters.getIdentityCard(id);
            if (!found) throw new LocalizedError(msg("err.photo.characterNotReady", { id }));
            if (!isCardUsable(card)) throw new LocalizedError(msg("err.card.notReady", { name: found.name }));
            const qualityRefs: { data: Uint8Array; mimeType: string }[] = [];
            const viewIds = directionRefs(card!).map((slot) => slot.itemId);
            for (const [position, view] of viewIds.entries()) {
              const item = gallery.find((candidate) => candidate.id === view);
              const bytes = item && await deps.store.get(item.key);
              if (!item || !bytes) throw new LocalizedError(msg("err.character.referenceMissing", { id: view }));
              qualityRefs.push({ data: bytes, mimeType: item.mimeType });
              if ((characterIds.length === 1 && input.referenceItemIds.length === 0) || position === 0) {
                generationRefs.push({ role: "character", bytes, mimeType: item.mimeType });
              }
            }
            characterTargets.push({ character: found, qualityRefs });
          }
        }
        if (input.referenceItemIds.length) {
          const gallery = await referenceGallery(deps.store, state.projectId);
          for (const id of input.referenceItemIds) {
            const item = gallery.find((candidate) => candidate.id === id);
            const bytes = item?.media === "image" && item.mimeType.startsWith("image/") && ALLOWED_REFERENCE_KINDS.has(item.source.kind)
              ? await deps.store.get(item.key)
              : undefined;
            if (!item || !bytes) throw new LocalizedError(msg("err.photo.referenceMissing", { id }));
            generationRefs.push({ role: "style", bytes, mimeType: item.mimeType });
          }
        }
        const hasCharacters = characterTargets.length > 0;
        // Sıkı bağlılıkta stilin yasakları da gider; kendi stilininki tarifindedir.
        const banned = !input.styleLock ? undefined : input.customStyleId ? (await loadCustomStyle(deps.store, input.customStyleId))?.recipe.negativeRules : stylePackOf(input.stylePackId)?.negativeRules;
        const negativePrompt = banned?.join(", ") || undefined;
        for (const [index, basePrompt] of prompts.entries()) {
          let prompt = basePrompt;
          let best = outputOfIndex(index);
          if (best && !hasCharacters) {
            await persistGalleryItem(deps, state, input, outputs, best, repo);
            continue;
          }
          if (best?.passed) continue;
          const store = async (output: PhotoOutput) => {
            const at = outputs.findIndex((item) => item.index === index);
            if (at < 0) outputs.push(output); else outputs[at] = output;
            state.input.photoOutputs = outputs;
            await repo.saveWork(state);
          };
          const score = async (candidate: PhotoOutput) => {
            const bytes = await deps.store.get(candidate.fileKey);
            if (!bytes) throw new LocalizedError(msg("err.photo.outputMissing"));
            const gate = await scorePhotoCharacters(characterTargets, { data: bytes, mimeType: candidate.mimeType }, deps, input.agentModels, signal, log);
            candidate.scores = gate.scores;
            candidate.passed = gate.passed;
          };
          // Kesintide puansız kalan çekim: ayrı tutulan `pending`, ya da eski kayıtta kaydın kendisi.
          const waiting = best && hasCharacters ? best.pending ?? (best.scores === undefined ? best : undefined) : undefined;
          if (waiting) {
            await score(waiting);
            best = settle(waiting === best ? undefined : best, waiting, best!.draws ?? best!.attempts ?? 0);
            await store(best);
            if (best.passed) {
              await persistGalleryItem(deps, state, input, outputs, best, repo);
              continue;
            }
          }
          // `attempts` en iyi görselin çekim sırasını, `draws` işte harcanan toplam çekimi tutar.
          let draws = best?.draws ?? best?.attempts ?? 0;
          if (hasCharacters) prompt += LIKENESS_HINT.repeat(draws);
          for (; hasCharacters && draws < photoDrawLimit(state.input, index) && !best?.passed;) {
            if (signal?.aborted) throw signal.reason ?? new LocalizedError(msg("err.work.cancelled"));
            const attempt = draws + 1;
            const result = await gateway.generate({
              capability: "i2i_multiref",
              quality: input.quality,
              ...(input.providerId ? { providerId: input.providerId } : {}),
              prompt,
              negativePrompt,
              aspectRatio: input.aspectRatio,
              sizePreset: input.sizePreset,
              seed: seedFor(state.projectId, state.id, index + attempt - 1),
              refs: generationRefs,
            }, {
              policy: { tier: input.tier, useLocal: true, allow: input.providerId ? [input.providerId] : undefined },
              episodeId: state.id,
              stage: "generate",
              refId: `photo-${index + 1}-attempt-${attempt}`,
              ...limits,
              holdUnknown: true,
              fallbackProviderIds: input.fallbackProviderIds,
              signal,
            });
            const file = result.files[0];
            if (!file) throw new LocalizedError(msg("err.photo.noOutput"));
            draws = attempt;
            const candidate: PhotoOutput = { index, prompt, fileKey: file.key, mimeType: file.mimeType, providerId: result.providerId, costMicros: result.costMicros, ...(result.priceKnown === false ? { priceKnown: false as const } : {}), cacheHit: result.cacheHit, attempts: attempt, draws };
            await store(best ? { ...best, passed: undefined, draws, pending: candidate } : candidate);
            await score(candidate);
            best = settle(best, candidate, draws);
            await store(best);
            if (!best.passed) prompt += LIKENESS_HINT;
          }
          if (!hasCharacters) {
            const result = await gateway.generate({ capability: generationRefs.length ? "i2i_multiref" : "t2i", quality: input.quality, ...(input.providerId ? { providerId: input.providerId } : {}), prompt, negativePrompt, aspectRatio: input.aspectRatio, sizePreset: input.sizePreset, seed: seedFor(state.projectId, state.id, index), ...(generationRefs.length ? { refs: generationRefs } : {}) }, {
              policy: { tier: input.tier, useLocal: true, allow: input.providerId ? [input.providerId] : undefined }, episodeId: state.id, stage: "generate", refId: `photo-${index + 1}`, ...limits,
              holdUnknown: true, fallbackProviderIds: input.fallbackProviderIds, signal,
            });
            const file = result.files[0];
            if (!file) throw new LocalizedError(msg("err.photo.noOutput"));
            best = { index, prompt, fileKey: file.key, mimeType: file.mimeType, providerId: result.providerId, costMicros: result.costMicros, ...(result.priceKnown === false ? { priceKnown: false as const } : {}), cacheHit: result.cacheHit };
            outputs.push(best);
            state.input.photoOutputs = outputs;
            await repo.saveWork(state);
          }
          state.input.photoOutputs = outputs;
          await repo.saveWork(state);
          await persistGalleryItem(deps, state, input, outputs, best!, repo);
          if (hasCharacters && !best!.passed) throw new LocalizedError(msg("err.photo.qualityGate", { index: index + 1 }));
        }
      },
      review: async (state) => {
        const input = parsedInput(state);
        const outputs = outputsOf(state);
        if ((input.characterId || input.characterIds.length > 0) && outputs.some((output) => !output.passed)) throw new LocalizedError(msg("err.photo.qualityGate", { index: outputs.find((output) => !output.passed)!.index + 1 }));
        const repo = new ProjectRepo(deps.store);
        for (const output of outputs.sort((a, b) => a.index - b.index)) {
          await persistGalleryItem(deps, state, input, outputs, output, repo);
        }
      },
    },
  };
}
