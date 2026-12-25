import { createHash } from "node:crypto";
import { directionRefs, isCardUsable, LocalizedError, msg, parseGameAssetProductionInput, stylePackOf } from "@ys/core";
import type { GenerationRequest, MediaGateway } from "@ys/media-gateway";
import type { AssetStore } from "@ys/storage";
import { CharacterRepository } from "./characters.ts";
import { customStylePrompt, loadCustomStyle } from "./custom-styles.ts";
import { processGameAssetImage } from "./game-asset-transparency.ts";
import { createGameAssetAtlas } from "./game-asset-atlas.ts";
import { runGameAssetItems } from "./game-asset.ts";
import { addGalleryItem, listGallery, ProjectRepo, type WorkModule, type WorkState } from "./works.ts";
import { logWorkModelChoices, workGatewayWithActivity } from "./work-activity.ts";

const outputKeyTag = (key: string) => `output-key:${createHash("sha256").update(key).digest("hex")}`;

export function GameAssetWorkModule(deps: { store: AssetStore; gateway: Pick<MediaGateway, "generate">; retryItems?: number[] }): WorkModule {
  const inputOf = (state: WorkState) => {
    const input = parseGameAssetProductionInput(state.input);
    if (input.projectId !== state.projectId) throw new LocalizedError(msg("err.gameAsset.changed"));
    return input;
  };
  return {
    kind: "game-asset",
    paidCalls: (state) => {
      const items = state.items ?? [];
      return Number(state.input.count) - items.filter((item) => item.status === "done" || item.status === "review").length;
    },
    stages: {
      brief: async (state) => {
        const input = inputOf(state);
        if (input.styleLockId && !stylePackOf(input.styleLockId)) throw new LocalizedError(msg("err.photo.stylePack"));
        if (input.customStyleId && !await loadCustomStyle(deps.store, input.customStyleId)) throw new LocalizedError(msg("err.photo.stylePack"));
        const characters = new CharacterRepository(deps.store);
        for (const id of new Set([...input.characterIds, ...(input.characterId ? [input.characterId] : [])])) {
          const character = await characters.get(id);
          const card = await characters.getIdentityCard(id);
          if (!character) throw new LocalizedError(msg("err.photo.characterNotReady", { id }));
          if (!isCardUsable(card)) throw new LocalizedError(msg("err.card.notReady", { name: character.name }));
        }
      },
      prompt: async (state) => {
        const input = inputOf(state);
        const custom = input.customStyleId ? await loadCustomStyle(deps.store, input.customStyleId) : undefined;
        // Yeni işte paketin sahne/zemin sözü, istemin istediği düz zeminle çelişmesin diye sahnesiz tarifle değişir.
        const pack = stylePackOf(input.styleLockId);
        const locked = (input.plainGround ? pack?.character.look : undefined) ?? pack?.promptPrefix;
        const style = input.customStyleId ? custom && customStylePrompt(custom.recipe) : input.styleLockId ? locked : input.styleDescription;
        if (!style) throw new LocalizedError(msg("err.photo.stylePack"));
        state.input.resolvedPrompts = Array.from({ length: input.count }, (_, index) => `${style}\n${input.assetType}: ${input.names[index % input.names.length]}. ${input.description} ${input.variants[index % (input.variants.length || 1)] ?? ""}. Isolated on a solid ${input.backgroundColor} background.`);
      },
      generate: async (state, { signal, log }) => {
        const input = inputOf(state);
        logWorkModelChoices(log, "generate", input.providerId, input.agentModels);
        const gateway = workGatewayWithActivity(deps.gateway, log, "generate");
        const prompts = state.input.resolvedPrompts;
        if (!Array.isArray(prompts) || prompts.length !== input.count || prompts.some((value) => typeof value !== "string")) throw new LocalizedError(msg("err.photo.promptMissing"));
        const refs: NonNullable<GenerationRequest["refs"]> = [];
        const characterIds = [...new Set([...input.characterIds, ...(input.characterId ? [input.characterId] : [])])];
        if (characterIds.length) {
          const characters = new CharacterRepository(deps.store);
          const gallery = await listGallery(deps.store);
          for (const id of characterIds) {
            const card = await characters.getIdentityCard(id);
            if (!isCardUsable(card)) throw new LocalizedError(msg("err.card.notReady", { name: (await characters.get(id))?.name ?? id }));
            // Tek karakterde üç görünüm (ön, yan, arka); çoklu karakterde yalnızca ön görünüm gönderilir.
            const views = directionRefs(card!).map((slot) => slot.itemId);
            const viewIds = characterIds.length === 1 ? views : views.slice(0, 1);
            for (const referenceId of viewIds) {
              const item = gallery.find((candidate) => candidate.id === referenceId);
              const bytes = item && await deps.store.get(item.key);
              if (!item || !bytes) throw new LocalizedError(msg("err.character.referenceMissing", { id: referenceId }));
              refs.push({ role: "character", bytes, mimeType: item.mimeType });
            }
          }
        }
        const requests: GenerationRequest[] = prompts.map((prompt, index) => ({ capability: refs.length ? "i2i_multiref" : "t2i", quality: "standard", ...(input.providerId ? { providerId: input.providerId } : {}), prompt, negativePrompt: input.negativePrompt || undefined, aspectRatio: "1:1", seed: createHash("sha256").update(`${state.projectId}/${state.id}/${index}`).digest().readUInt32BE(), ...(refs.length ? { refs } : {}) }));
        try {
          await runGameAssetItems(state, { ...deps, gateway, requests, signal });
        } finally {
          const repo = new ProjectRepo(deps.store);
          const existing = await listGallery(deps.store, { kind: "game-asset", sourceProjectId: state.projectId, workId: state.id });
          for (const item of state.items ?? []) {
            const outputKey = item.outputKey;
            if (item.status !== "done" || !outputKey) continue;
            const keyTag = outputKeyTag(outputKey);
            if (existing.some((candidate) => candidate.source.stage === "generate" && candidate.tags.includes(`index:${item.index}`) && candidate.tags.includes(keyTag))) continue;
            const bytes = await deps.store.get(outputKey);
            if (!bytes) throw new LocalizedError(msg("err.photo.outputMissing"));
            const characterIds = [...new Set([...input.characterIds, ...(input.characterId ? [input.characterId] : [])])];
            await addGalleryItem(deps.store, bytes, { media: "image", mimeType: item.outputMimeType ?? "image/png", source: { kind: "game-asset", projectId: state.projectId, workId: state.id, stage: "generate" }, title: input.names[item.index % input.names.length], prompt: prompts[item.index] as string, characterIds, stylePack: input.styleLockId, tags: ["game-asset", `index:${item.index}`, `type:${input.assetType}`, keyTag, "transparency:pending"], costMicros: item.drawCostMicroUsd ?? item.paidImageCostMicroUsd, ...((item.drawCostMicroUsd === undefined ? item.priceKnown === false : item.drawPriceUnknown) ? { priceKnown: false as const } : {}), providerId: item.providerId });
            await repo.saveWork(state);
          }
        }
      },
      transparency: async (state, { log }) => {
        const input = inputOf(state);
        const repo = new ProjectRepo(deps.store);
        // Üretilen kayıtlar bu aşamada değişmez: bir kez okunur.
        const generated = (await listGallery(deps.store, { kind: "game-asset", sourceProjectId: state.projectId, workId: state.id }))
          .filter((candidate) => candidate.source.stage === "generate");
        for (const item of state.items ?? []) {
          const outputKey = item.outputKey;
          if (!outputKey || item.transparencyKey) continue;
          const keyTag = outputKeyTag(outputKey);
          const bytes = await deps.store.get(outputKey);
          if (!bytes) throw new LocalizedError(msg("err.photo.outputMissing"));
          let result;
          try {
            result = await processGameAssetImage(bytes, { size: input.size, backgroundColor: input.backgroundColor, backgroundMode: input.backgroundMode });
          } catch {
            throw new LocalizedError(msg("err.gameAsset.transparency"));
          }
          const original = generated.find((candidate) => candidate.tags.includes(`index:${item.index}`) && candidate.tags.includes(keyTag));
          const preview = await addGalleryItem(deps.store, result.png, {
            media: "image", mimeType: "image/png", source: { kind: "game-asset", projectId: state.projectId, workId: state.id, stage: "transparency" },
            title: input.names[item.index % input.names.length], prompt: original?.prompt, characterIds: [...new Set([...input.characterIds, ...(input.characterId ? [input.characterId] : [])])],
            stylePack: input.styleLockId, parentId: original?.id, tags: ["game-asset", `index:${item.index}`, `type:${input.assetType}`, result.usedChromaKey ? "transparency:chroma-key" : "transparency:alpha", result.issues.length ? "qc:review" : "qc:pass", ...result.issues.map((issue) => `qc:${issue}`)],
          });
          item.transparencyKey = preview.key;
          item.transparencyStatus = result.issues.length ? "review" : "ready";
          item.transparencyIssues = result.issues;
          item.status = "review";
          log?.({
            stage: "transparency",
            level: result.issues.length ? "warn" : "info",
            text: msg(result.issues.length ? "log.work.transparencyIssues" : "log.work.transparencyOk", {
              index: item.index + 1,
              issues: result.issues.join(", "),
            }),
          });
          await repo.saveWork(state);
        }
      },
      review: async (state, { log }) => {
        const repo = new ProjectRepo(deps.store);
        for (const item of state.items ?? []) if (item.status === "review") {
          if (item.transparencyStatus === "review" && !item.excluded) {
            item.userAccepted = true;
            log?.({ stage: "review", level: "info", text: msg("log.work.reviewAccepted", { index: item.index + 1 }) });
          }
          item.status = "done";
        }
        await repo.saveWork(state);
      },
      atlas: async (state) => createGameAssetAtlas(deps.store, state),
      export: async (state) => {
        if (!state.approved.review) throw new LocalizedError(msg("err.gameAsset.atlasApproval"));
        const keys = [state.input.atlasManifestKey, state.input.atlasSheetKey, state.input.atlasPreviewKey];
        if (keys.some((key) => typeof key !== "string")) throw new LocalizedError(msg("err.gameAsset.atlasMissing"));
        for (const key of keys) if (typeof key === "string" && !(await deps.store.get(key))) throw new LocalizedError(msg("err.gameAsset.atlasMissing"));
      },
    },
  };
}
