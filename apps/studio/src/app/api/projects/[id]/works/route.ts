import { AgentModelOverrides, CharacterWorkInput, LocalizedError, Model3dWorkInput, parseGameAssetProductionInput, PhotoWorkInput, isLocalizedError, msg, stylePackOf, WORK_KINDS, type WorkKindId } from "@ys/core";
import { ProjectRepo } from "@ys/pipeline/light";
import { apiError, errorResponse, readJson } from "../../../../../lib/api";
import { catalog, startJob, store } from "../../../../../lib/server";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const repo = new ProjectRepo(store());
    if (!(await repo.get(id))) return apiError(req, msg("err.work.projectMissing", { id }), 404);
    const kind = new URL(req.url).searchParams.get("kind");
    if (kind && !WORK_KINDS.includes(kind as WorkKindId)) return apiError(req, msg("api.badJson"));
    const works = await repo.listWorks(id);
    return Response.json({ works: kind ? works.filter((work) => work.kind === kind) : works });
  } catch (e) {
    const notFound = isLocalizedError(e) && e.text.key === "err.work.invalidId";
    return errorResponse(req, e, notFound ? 404 : 500);
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const body = await readJson<{ input?: unknown; workId?: unknown; kind?: unknown; budgetUsd?: unknown; retryItems?: unknown }>(req);
    const repo = new ProjectRepo(store());
    const resumeId = typeof body.workId === "string" ? body.workId : undefined;
    const kind: WorkKindId = body.kind === "character" ? "character" : body.kind === "game-asset" ? "game-asset" : body.kind === "model3d" ? "model3d" : "photo";
    let work = resumeId ? await repo.getWork(id, resumeId) : null;
    if (!resumeId) {
      const rawInput = body.input && typeof body.input === "object" && !Array.isArray(body.input) ? body.input as Record<string, unknown> : {};
      const parsedAgentModels = AgentModelOverrides.safeParse(rawInput.agentModels ?? {});
      if (!parsedAgentModels.success) throw new LocalizedError(msg("api.agentModel.invalid", { agent: String(parsedAgentModels.error.issues[0]?.path[0] ?? "?") }));
      if (kind === "character") {
        const input = CharacterWorkInput.parse(body.input);
        if (input.providerId && !catalog().providers.some((provider) => provider.id === input.providerId && provider.capabilities.includes("t2i") && provider.capabilities.includes("i2i_multiref"))) throw new LocalizedError(msg("api.provider.unavailable", { provider: input.providerId }));
        work = await repo.createWork(id, kind, input);
      }
      else if (kind === "game-asset") {
        const input = parseGameAssetProductionInput(body.input);
        if (input.projectId !== id) throw new LocalizedError(msg("err.gameAsset.changed"));
        const capability = input.characterIds.length || input.characterId ? "i2i_multiref" : "t2i";
        if (input.providerId && !catalog().providers.some((provider) => provider.id === input.providerId && provider.capabilities.includes(capability))) throw new LocalizedError(msg("api.provider.unavailable", { provider: input.providerId }));
        work = await repo.createWork(id, kind, input);
      } else if (kind === "model3d") {
        const input = Model3dWorkInput.parse(body.input);
        if (input.stylePackId && !stylePackOf(input.stylePackId)) throw new LocalizedError(msg("err.model3d.stylePack"));
        work = await repo.createWork(id, kind, input);
      } else {
        const input = PhotoWorkInput.parse(body.input);
        if (input.budgetUsd === undefined) throw new LocalizedError(msg("err.photo.budgetRequired"));
        if (input.providerId && !catalog().providers.some((provider) => provider.id === input.providerId && provider.capabilities.includes(input.characterIds.length || input.characterId || input.referenceItemIds.length ? "i2i_multiref" : "t2i"))) throw new LocalizedError(msg("api.provider.unavailable", { provider: input.providerId }));
        work = await repo.createWork(id, kind, input);
      }
    }
    if (!work || !(work.kind === "photo" || work.kind === "character" || work.kind === "game-asset" || work.kind === "model3d")) return apiError(req, msg("api.notFound"), 404);
    const retryItems = body.retryItems;
    if (work.kind === "game-asset") {
      const input = parseGameAssetProductionInput(work.input);
      if (input.projectId !== id) throw new LocalizedError(msg("err.gameAsset.changed"));
      if (resumeId && retryItems !== undefined && (!Array.isArray(retryItems) || retryItems.some((index) => !Number.isInteger(index) || index < 0 || index >= input.count))) {
        throw new LocalizedError(msg("err.gameAsset.retryItems"));
      }
    }
    if (resumeId) {
      if (work.kind === "character") CharacterWorkInput.parse(work.input);
      else if (work.kind === "model3d") Model3dWorkInput.parse(work.input);
      else if (work.kind === "photo") {
        const budgetUsd = PhotoWorkInput.shape.budgetUsd.parse(body.budgetUsd !== undefined ? body.budgetUsd : work.input.budgetUsd);
        if (budgetUsd === undefined) throw new LocalizedError(msg("err.photo.budgetRequired"));
        if (body.budgetUsd !== undefined) {
          work.input = { ...work.input, budgetUsd };
          await repo.saveWork(work);
        }
      }
    }
    if (work.kind === "game-asset" && work.waitingFor === "review" && !work.approved.review) return Response.json({ work, job: null });
    try {
      const args = [work.kind, "run", id, work.id];
      if (work.kind === "game-asset" && Array.isArray(retryItems)) for (const index of retryItems) args.push("--retry-item", String(index));
      const label = ({ photo: "job.photo", character: "job.character", "game-asset": "job.gameAsset", model3d: "job.model3d" } as const)[work.kind];
      const job = await startJob(work.id, label, args);
      return Response.json({ work, job }, { status: resumeId ? 200 : 201 });
    } catch (e) {
      if (!resumeId) await repo.deleteWork(id, work.id);
      return errorResponse(req, e, 409);
    }
  } catch (e) {
    const missingProject = isLocalizedError(e) && (e.text.key === "err.work.projectMissing" || e.text.key === "err.work.invalidId");
    const invalidInput = e instanceof Error && e.name === "ZodError";
    return errorResponse(req, e, missingProject ? 404 : isLocalizedError(e) || invalidInput ? 400 : 500);
  }
}
