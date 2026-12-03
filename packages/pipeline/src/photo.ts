import { createHash } from "node:crypto";
import { improvePhotoPrompt, type AgentDeps, type AgentError, type AgentResult, type PhotoPromptResult } from "@ys/agents";
import { LocalizedError, msg, PhotoWorkInput, stylePackOf, usd, type PhotoWorkInput as PhotoInput } from "@ys/core";
import { addGalleryItem, listGallery, ProjectRepo, type WorkModule, type WorkState } from "./works.ts";
import type { AssetStore } from "@ys/storage";
import type { MediaGateway, RunOptions } from "@ys/media-gateway";

interface PhotoOutput {
  index: number;
  prompt: string;
  fileKey: string;
  mimeType: string;
  providerId: string;
  costMicros: number;
  cacheHit: boolean;
  galleryItemId?: string;
}

export interface PhotoWorkDependencies {
  store: AssetStore;
  gateway: Pick<MediaGateway, "generate">;
  agentDeps?: AgentDeps;
  onAgentResult?: (result: AgentResult<PhotoPromptResult>) => Promise<void> | void;
  onAgentFailure?: (error: AgentError) => Promise<void> | void;
  improvePrompt?: (prompt: string, opts: { signal?: AbortSignal }) => Promise<string>;
}

const parsedInput = (state: WorkState): PhotoInput => PhotoWorkInput.parse(state.input);

function outputsOf(state: WorkState): PhotoOutput[] {
  const outputs = state.input.photoOutputs ?? [];
  if (!Array.isArray(outputs) || outputs.some((output) => {
    if (!output || typeof output !== "object") return true;
    const value = output as Partial<PhotoOutput>;
    return !Number.isInteger(value.index) || typeof value.prompt !== "string" || typeof value.fileKey !== "string" ||
      typeof value.mimeType !== "string" || typeof value.providerId !== "string" || typeof value.costMicros !== "number" || typeof value.cacheHit !== "boolean";
  })) throw new LocalizedError(msg("err.photo.outputInvalid"));
  return outputs as PhotoOutput[];
}

function promptsFor(input: PhotoInput): string[] {
  if (input.mode === "batch") return input.batchPrompts;
  return Array.from({ length: input.mode === "single" ? 1 : input.count }, () => input.prompt);
}

async function persistGalleryItem(deps: PhotoWorkDependencies, state: WorkState, input: PhotoInput, outputs: PhotoOutput[], output: PhotoOutput, repo: ProjectRepo): Promise<void> {
  const current = (await listGallery(deps.store, { kind: "photo", projectId: state.projectId }))
    .find((item) => item.source.workId === state.id && item.tags.includes(`photo-index:${output.index}`));
  if (current) {
    output.galleryItemId = current.id;
    return;
  }
  const bytes = await deps.store.get(output.fileKey);
  if (!bytes) throw new LocalizedError(msg("err.photo.outputMissing"));
  const parent = input.mode === "variations" && output.index > 0 ? outputs.find((item) => item.index === 0)?.galleryItemId : undefined;
  const item = await addGalleryItem(deps.store, bytes, {
    media: "image",
    mimeType: output.mimeType,
    source: { kind: "photo", projectId: state.projectId, workId: state.id, stage: "generate" },
    title: output.prompt.slice(0, 80),
    prompt: output.prompt,
    stylePack: input.stylePackId,
    characterIds: [],
    tags: ["photo", input.mode, `photo-index:${output.index}`, "size:medium"],
    providerId: output.providerId,
    costMicros: output.costMicros,
    ...(parent ? { parentId: parent } : {}),
  });
  output.galleryItemId = item.id;
  state.input.photoOutputs = outputs;
  await repo.saveWork(state);
}

const seedFor = (projectId: string, workId: string, index: number): number =>
  createHash("sha256").update(`${projectId}/${workId}/${index}`).digest().readUInt32BE(0);

export function PhotoWorkModule(deps: PhotoWorkDependencies): WorkModule {
  return {
    kind: "photo",
    stages: {
      brief: async (state) => {
        const input = parsedInput(state);
        if (input.styleLock && !stylePackOf(input.stylePackId)) throw new LocalizedError(msg("err.photo.stylePack"));
      },
      prompt: async (state, { signal }) => {
        const input = parsedInput(state);
        const style = input.styleLock ? stylePackOf(input.stylePackId) : undefined;
        if (input.styleLock && !style) throw new LocalizedError(msg("err.photo.stylePack"));
        const basePrompts = promptsFor(input);
        const resolved = Array.isArray(state.input.resolvedPrompts) ? state.input.resolvedPrompts.slice(0, basePrompts.length) as unknown[] : [];
        const repo = new ProjectRepo(deps.store);
        for (const [index, prompt] of basePrompts.entries()) {
          if (typeof resolved[index] === "string") continue;
          let improved = prompt;
          if (input.improvePrompt) {
            improved = await (deps.improvePrompt ?? ((text, options) => improvePhotoPrompt(text, deps.agentDeps, {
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
      generate: async (state, { signal }) => {
        const input = parsedInput(state);
        const prompts = state.input.resolvedPrompts;
        if (!Array.isArray(prompts) || prompts.length !== promptsFor(input).length || prompts.some((prompt) => typeof prompt !== "string")) {
          throw new LocalizedError(msg("err.photo.promptMissing"));
        }
        const outputs = outputsOf(state);
        const existing = new Set(outputs.map((output) => output.index));
        const repo = new ProjectRepo(deps.store);
        for (const [index, prompt] of prompts.entries()) {
          if (existing.has(index)) continue;
          const result = await deps.gateway.generate({
            capability: "t2i",
            quality: input.quality,
            prompt,
            negativePrompt: input.styleLock ? stylePackOf(input.stylePackId)?.negativeRules.join(", ") : undefined,
            aspectRatio: input.aspectRatio,
            seed: seedFor(state.projectId, state.id, index),
          }, {
            policy: { tier: input.tier, useLocal: true, allow: input.providerId ? [input.providerId] : undefined },
            episodeId: state.id,
            stage: "generate",
            refId: `photo-${index + 1}`,
            budgetCapMicros: input.budgetUsd === undefined ? undefined : usd(input.budgetUsd),
            signal,
          });
          const file = result.files[0];
          if (!file) throw new LocalizedError(msg("err.photo.noOutput"));
          outputs.push({ index, prompt, fileKey: file.key, mimeType: file.mimeType, providerId: result.providerId, costMicros: result.costMicros, cacheHit: result.cacheHit });
          state.input.photoOutputs = outputs;
          existing.add(index);
          await repo.saveWork(state);
          await persistGalleryItem(deps, state, input, outputs, outputs.at(-1)!, repo);
        }
      },
      review: async (state) => {
        const input = parsedInput(state);
        const outputs = outputsOf(state);
        const repo = new ProjectRepo(deps.store);
        for (const output of outputs.sort((a, b) => a.index - b.index)) {
          await persistGalleryItem(deps, state, input, outputs, output, repo);
        }
      },
    },
  };
}
