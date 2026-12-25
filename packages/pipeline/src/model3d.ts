import { designModel3d, type AgentDeps, type AgentError, type AgentResult, type Model3dOut, type Model3dPlanInput } from "@ys/agents";
import { LocalizedError, Model3dBuildOutput, Model3dRecipe, Model3dWorkInput, msg, stylePackOf, trText } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import { addGalleryItem, galleryBlobKey, listGallery, ProjectRepo, referenceGallery, type WorkModule, type WorkState } from "./works.ts";
import { logWorkModelChoices, workAgentDepsWithActivity } from "./work-activity.ts";
import { CharacterRepository } from "./characters.ts";
import { customStylePrompt, loadCustomStyle } from "./custom-styles.ts";
import { measureImage } from "./image-profile.ts";

export interface Model3dWorkDependencies {
  store: AssetStore;
  agentDeps?: AgentDeps;
  onAgentResult?: (result: AgentResult<Model3dOut>) => Promise<void> | void;
  onAgentFailure?: (error: AgentError) => Promise<void> | void;
  planModel?: (input: Model3dPlanInput, opts: { signal?: AbortSignal }) => Promise<Model3dRecipe>;
  log?: (line: string) => void;
}

/** İşin kayıtlı 3D çıktısı: dosyası yerinde ve geçerli bir GLB olmalı. İnceleme aşaması ve onay aynı denetimi kullanır. */
export async function checkedModel3dOutput(store: AssetStore, value: unknown): Promise<Model3dBuildOutput> {
  const output = Model3dBuildOutput.safeParse(value);
  const bytes = output.success ? await store.get(output.data.fileKey) : null;
  if (!output.success || !bytes) throw new LocalizedError(msg("err.model3d.outputMissing"));
  const { isValidGlb } = await import("./model3d-glb.ts");
  if (!isValidGlb(bytes)) throw new LocalizedError(msg("err.model3d.outputInvalid"));
  return output.data;
}

/** 3D model iş modülü: plan (ajan tarifi) → build (Node'da GLB ve galeri) → review (önizleme onayı). */
export function Model3dWorkModule(deps: Model3dWorkDependencies): WorkModule {
  return {
    kind: "model3d",
    stages: {
      plan: async (state, { signal, log }) => {
        const input = Model3dWorkInput.parse(state.input);
        const agentDeps = workAgentDepsWithActivity(deps.agentDeps, log, "plan");
        // Kendi stil seçildiyse hazır paket de karakterden ya da örnek resimden gelen paket de kullanılmaz.
        let stylePackId = input.customStyleId ? undefined : input.stylePackId;
        let characterIds: string[] = [];
        let characterStyle: { name?: string; artStyle?: string } | undefined;
        if (input.characterId) {
          const character = await new CharacterRepository(deps.store).get(input.characterId);
          if (!character) throw new LocalizedError(msg("err.photo.characterNotReady", { id: input.characterId }));
          if (!input.customStyleId) stylePackId ??= character.stylePack;
          characterStyle = { name: character.name, artStyle: character.artStyle };
          characterIds = [character.id];
        }
        let referenceBytes: Uint8Array | undefined;
        if (input.referenceItemId) {
          const item = (await referenceGallery(deps.store, state.projectId)).find((candidate) => candidate.id === input.referenceItemId);
          const bytes = item?.media === "image" && item.mimeType.startsWith("image/") ? await deps.store.get(item.key) : undefined;
          if (!item || !bytes) throw new LocalizedError(msg("err.photo.referenceMissing", { id: input.referenceItemId }));
          if (!input.customStyleId) stylePackId ??= item.stylePack;
          referenceBytes = bytes;
          characterIds = [...new Set([...characterIds, ...item.characterIds])];
        }
        const style = stylePackId ? stylePackOf(stylePackId) : undefined;
        if (stylePackId && !style) throw new LocalizedError(msg("err.model3d.stylePack"));
        const palette = referenceBytes ? (await measureImage(referenceBytes)).palette.map((color) => color.color) : input.paletteColors?.length ? input.paletteColors : style?.palette;
        state.input.resolvedStylePackId = stylePackId;
        state.input.resolvedCharacterIds = characterIds;
        if (Model3dRecipe.safeParse(state.input.model3dRecipe).success) return;
        const custom = input.customStyleId ? await loadCustomStyle(deps.store, input.customStyleId) : undefined;
        if (input.customStyleId && !custom) throw new LocalizedError(msg("err.model3d.stylePack"));
        // Örnek resimden ya da istekten gelen renkler kendi stilin paletinin yerini stil metninde de alır.
        const colors = custom && (palette ?? custom.recipe.palette);
        const own = custom && { name: custom.recipe.name, artStyle: customStylePrompt({ ...custom.recipe, palette: colors! }), palette: colors! };
        const styleName = own?.name ?? style?.name.en ?? characterStyle?.name;
        const artStyle = own?.artStyle ?? style?.artStyle ?? characterStyle?.artStyle;
        const planPalette = own?.palette ?? palette;
        logWorkModelChoices(log, "plan", undefined, input.agentModels);
        const planInput: Model3dPlanInput = {
          prompt: input.prompt,
          ...(styleName ? { styleName } : {}),
          ...(artStyle ? { artStyle } : {}),
          ...(planPalette?.length ? { palette: planPalette } : {}),
        };
        const selectedAgentDeps = input.agentModels ? { ...agentDeps, models: { ...agentDeps?.models, ...input.agentModels } } : agentDeps;
        const raw = await (deps.planModel ?? ((req, opts) => designModel3d(req, selectedAgentDeps, {
          ...opts,
          onResult: async (result) => {
            state.input.actualAgentModel = result.model;
            await new ProjectRepo(deps.store).saveWork(state);
            await deps.onAgentResult?.(result);
          },
          onFailure: deps.onAgentFailure,
        })))(planInput, { signal });
        const parsed = Model3dRecipe.safeParse(raw);
        if (!parsed.success) throw new LocalizedError(msg("err.model3d.recipeInvalid"));
        state.input.model3dRecipe = parsed.data;
        const plannedMsg = msg("log.model3d.planned", { title: parsed.data.title, parts: parsed.data.parts.length });
        deps.log?.(trText(plannedMsg));
        log?.({ stage: "plan", level: "info", text: plannedMsg });
      },
      build: async (state, { log }) => {
        const input = Model3dWorkInput.parse(state.input);
        const recipe = Model3dRecipe.safeParse(state.input.model3dRecipe);
        if (!recipe.success) throw new LocalizedError(msg("err.model3d.recipeMissing"));
        const stylePackId = typeof state.input.resolvedStylePackId === "string" ? state.input.resolvedStylePackId : input.stylePackId;
        const characterIds = Array.isArray(state.input.resolvedCharacterIds) ? state.input.resolvedCharacterIds.filter((id): id is string => typeof id === "string") : input.characterId ? [input.characterId] : [];

        const existingOutput = Model3dBuildOutput.safeParse(state.input.model3dOutput);
        if (existingOutput.success && (await deps.store.get(existingOutput.data.fileKey))) return;

        const { exportModel3dGlb } = await import("./model3d-glb.ts");
        const glb = await exportModel3dGlb(recipe.data);
        const groups = [...new Set(recipe.data.parts.map((part) => part.group).filter((group): group is string => Boolean(group)))];
        // Yalnız aynı içerikli kayıt yeniden kullanılır; yeniden kurulan model ayrı kayıt olur, eski sürüm durur.
        const key = await galleryBlobKey(glb, "model/gltf-binary");
        const existingGallery = (await listGallery(deps.store, { kind: "model3d", sourceProjectId: state.projectId }))
          .find((item) => item.source.workId === state.id && item.key === key);
        const item = existingGallery ?? await addGalleryItem(deps.store, glb, {
          media: "model3d",
          mimeType: "model/gltf-binary",
          source: { kind: "model3d", projectId: state.projectId, workId: state.id, stage: "build" },
          title: recipe.data.title,
          prompt: input.prompt,
          ...(stylePackId ? { stylePack: stylePackId } : {}),
          characterIds,
          ...(typeof state.input.actualAgentModel === "string" ? { providerId: `claude:${state.input.actualAgentModel}` } : {}),
          tags: ["model3d", `parts:${recipe.data.parts.length}`, ...(input.referenceItemId ? [`palette-reference:${input.referenceItemId}`] : []), ...groups.map((group) => `group:${group}`)],
        });
        state.input.model3dOutput = Model3dBuildOutput.parse({
          fileKey: item.key,
          mimeType: "model/gltf-binary",
          bytes: glb.byteLength,
          partsCount: recipe.data.parts.length,
          groups,
          galleryItemId: item.id,
        });
        const builtMsg = msg("log.model3d.built", { kb: Math.max(1, Math.round(glb.byteLength / 1024)), parts: recipe.data.parts.length });
        deps.log?.(trText(builtMsg));
        log?.({ stage: "build", level: "info", text: builtMsg });
      },
      review: async (state, { log }) => {
        await checkedModel3dOutput(deps.store, state.input.model3dOutput);
        const approvedMsg = msg("log.model3d.approved");
        deps.log?.(trText(approvedMsg));
        log?.({ stage: "review", level: "info", text: approvedMsg });
      },
    },
  };
}

/** İstemci/sunucu yardımcılarında iş durumundaki 3D çıktı ve tarif alanlarını tipli okumak için. */
export type Model3dWorkState = WorkState;
