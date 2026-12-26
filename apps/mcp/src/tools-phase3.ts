import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  formatText,
  LocalizedError,
  msg,
  NewCharacter,
  redactSecrets,
  usd,
  WORK_KINDS_BY_ID,
  type MessageLocale,
  markUnpriced,
  UNPRICED_LABEL,
} from "@ys/core";
import {
  attemptSummary,
  jobLog,
  CHARACTER_BANK_ID,
  CHARACTER_WORK_ACTIONS,
  CharacterRepository,
  getInboxProject,
  INBOX_PROJECT_ID,
  liveLockForKey,
  listCustomStyles,
  ProjectRepo,
  updateLinks,
  workStatus,
  type WorkState,
  shakyCardWarning,
  createSeries,
  deleteSeries,
  episodesOfSeries,
  findSeries,
  listSeries,
  updateSeries,
} from "@ys/pipeline/light";
import {
  createOrResumeProjectWork,
  deleteProjectById,
  findWorkById,
  getBankCharacterDetail,
  getGalleryImage,
  getProjectWorkDetail,
  getWorkOutputs,
  handleProjectWorkAction,
  listBankCharacters,
  listStylePacksWithSamples,
  listWorksWithStatus,
  MAX_MCP_IMAGE_BYTES,
  queryStudioGallery,
  startBankCharacterAdd,
  validateWorkCreateInput,
} from "@ys/pipeline/service";
import {
  DEFAULT_MAX_WAIT_SEC,
  DEFAULT_POLL_INTERVAL_MS,
  formatErrorMessage,
  formatToolError,
  formatToolResult,
  redactValue,
  runTool,
  sleepWithSignal,
  type McpServerDeps,
  type ProgressExtra,
} from "./shared.ts";

function formatWorkLastError(work: WorkState, locale: MessageLocale) {
  if (!work.lastError) return null;
  return {
    stage: work.lastError.stage,
    at: work.lastError.at,
    message: work.lastError.text ? formatText(locale, work.lastError.text) : work.lastError.message,
  };
}

/** Fotoğraf ve oyun varlığında kullanılan onaysız ya da eksik kartlar cevapta `warnings` olarak söylenir. */
async function cardWarnings(store: McpServerDeps["store"], work: WorkState, locale: MessageLocale) {
  if (work.kind !== "photo" && work.kind !== "game-asset") return {};
  const warning = await shakyCardWarning(store, work.input as { characterId?: string; characterIds?: string[] });
  return warning ? { warnings: [formatText(locale, warning)] } : {};
}

/**
 * İsteğe bağlı `wait` süresi boyunca bir Media Studio işinin ilerlemesini izler
 * ve istemci `progressToken` gönderdiyse `notifications/progress` bildirimi yollar.
 */
async function waitForWorkRun(
  deps: McpServerDeps,
  projectId: string,
  workId: string,
  waitSec: number | undefined,
  extra: ProgressExtra,
  locale: MessageLocale,
): Promise<Record<string, unknown> | undefined> {
  if (waitSec === undefined || !Number.isFinite(waitSec) || waitSec <= 0) {
    return undefined;
  }
  const maxWait = deps.maxWaitSec ?? DEFAULT_MAX_WAIT_SEC;
  const boundedWaitSec = Math.min(maxWait, Math.max(0, waitSec));
  const pollMs = Math.max(5, deps.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS);
  const deadline = Date.now() + boundedWaitSec * 1000;
  const token = extra._meta?.progressToken;
  let lastSignature = "";

  for (;;) {
    const work = await findWorkById(deps.store, workId, projectId);
    const job = deps.jobs.get(workId);
    const locked = Boolean(
      await liveLockForKey(deps.store, `${projectId}/${workId}`, `projects/${projectId}/works/${workId}/lock`).catch(
        () => Boolean(work.activeStage),
      ),
    );
    const status = workStatus(work, { jobStatus: job?.status === "running" ? "running" : undefined, locked });
    const stages = WORK_KINDS_BY_ID[work.kind].stages;
    const doneCount = stages.filter((s) => Boolean(work.done[s])).length;
    const pct = status.status === "done" ? 100 : Math.round((doneCount / stages.length) * 100);
    const lastActivity = work.activity?.at(-1);
    const activityText = lastActivity
      ? lastActivity.text
        ? formatText(locale, lastActivity.text)
        : lastActivity.msg
      : undefined;
    const running = status.status === "running";
    const stageName = status.stage ?? work.kind;
    const message =
      activityText ??
      (running
        ? formatText(locale, msg("mcp.progress.running", { stage: stageName }))
        : status.status === "error"
          ? formatText(locale, msg("mcp.progress.error"))
          : formatText(locale, msg("mcp.progress.done")));

    const signature = `${pct}:${work.heartbeatAt ?? ""}:${work.activity?.length ?? 0}:${status.status}:${message}`;
    if (token !== undefined && signature !== lastSignature) {
      lastSignature = signature;
      try {
        await extra.sendNotification({
          method: "notifications/progress",
          params: {
            progressToken: token,
            progress: pct,
            total: 100,
            message: redactSecrets(message),
          },
        });
      } catch {
        // İstemci bildirim kanalını kapatsa bile iş durumu dönülmelidir.
      }
    }

    const timedOut = running && Date.now() >= deadline;
    if (!running || extra.signal.aborted || timedOut) {
      return {
        waited: true,
        completed: !running,
        timedOut,
        status,
        waitingFor: work.waitingFor ?? null,
        ...(work.costRequest ? { costRequest: markUnpriced(work.costRequest, UNPRICED_LABEL[locale]) } : {}),
        lastError: formatWorkLastError(work, locale),
        logs: deps.jobs.recentLogs(workId),
      };
    }

    const remaining = deadline - Date.now();
    await sleepWithSignal(Math.min(pollMs, Math.max(1, remaining)), extra.signal);
  }
}

function buildWorkCreateInput(
  args: Record<string, unknown>,
  projectId: string,
): Record<string, unknown> {
  const wrapperKeys = new Set(["kind", "projectId", "input", "startRun", "wait", "newCharacter", "maxCostUsd"]);
  const topLevel: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) {
    if (!wrapperKeys.has(k) && v !== undefined) topLevel[k] = v;
  }
  const nested =
    args.input && typeof args.input === "object" && !Array.isArray(args.input)
      ? (args.input as Record<string, unknown>)
      : {};
  const merged: Record<string, unknown> = { ...topLevel, ...nested };

  if (args.kind === "game-asset") {
    if (merged.projectId === undefined) merged.projectId = projectId;
    const rawUsd = merged.maxCostUsd ?? args.maxCostUsd;
    if (merged.maxCostMicroUsd === undefined && typeof rawUsd === "number") {
      if (Number.isFinite(rawUsd) && rawUsd > 0) {
        merged.maxCostMicroUsd = usd(rawUsd);
      } else {
        throw new LocalizedError(msg("err.gameAsset.capRequired"));
      }
      delete merged.maxCostUsd;
    }
  } else if (args.kind === "photo" || args.kind === "character") {
    // Şema tek sınır adı ilan eder (`maxCostUsd`); bu iki türde alanın adı `budgetUsd`: sessizce atılırsa çağıran "sınır gerekli" alır.
    const rawUsd = merged.maxCostUsd ?? args.maxCostUsd;
    if (merged.budgetUsd === undefined && typeof rawUsd === "number") merged.budgetUsd = rawUsd;
    delete merged.maxCostUsd;
  }
  return merged;
}

/** Faz 3 araçlarını ve kaynaklarını (`bank`, `gallery`, `works`, `styles`) MCP sunucusuna kaydeder. */
export function registerPhase3ToolsAndResources(
  server: McpServer,
  deps: McpServerDeps,
  locale: MessageLocale,
): void {
  // ---------------- Faz 3 Kaynakları ----------------

  server.registerResource(
    "bank",
    "ys://bank",
    {
      title: "Character Bank",
      description: "Approved characters in the shared character bank library.",
      mimeType: "application/json",
    },
    async (uri) => {
      const characters = await listBankCharacters(deps.store);
      const payload = redactValue({
        characters,
        total: characters.length,
        job: deps.jobs.get(CHARACTER_BANK_ID) ?? null,
      });
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    "gallery",
    "ys://gallery",
    {
      title: "Gallery",
      description: "Shared gallery items across Media Studio and video works.",
      mimeType: "application/json",
    },
    async (uri) => {
      const page = await queryStudioGallery(deps.store, { kind: "all", limit: 100 });
      const payload = redactValue(markUnpriced(page, UNPRICED_LABEL[locale]));
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(payload, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    "work",
    new ResourceTemplate("ys://works/{id}", {
      list: async () => {
        const works = await listWorksWithStatus({ store: deps.store, getJob: deps.jobs.get });
        return {
          resources: works.map(({ work }) => ({
            uri: `ys://works/${work.id}`,
            name: work.id,
            title: redactSecrets(`${work.kind}: ${String(work.input.prompt ?? work.input.title ?? work.id).slice(0, 80)}`),
            mimeType: "application/json",
          })),
        };
      },
    }),
    {
      title: "Work Detail",
      description: "Media Studio or video work state, live status, and gallery outputs.",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      try {
        /* v8 ignore next */
        const rawId = (Array.isArray(variables.id) ? variables.id[0] : variables.id) ?? "";
        const found = await findWorkById(deps.store, rawId);
        const [detail, outputs] = await Promise.all([
          getProjectWorkDetail({ store: deps.store, episodeRepo: deps.repo, getJob: deps.jobs.get }, found.projectId, found.id),
          getWorkOutputs({ store: deps.store }, { workId: found.id, projectId: found.projectId }),
        ]);
        const payload = redactValue(markUnpriced({ ...detail, outputs }, UNPRICED_LABEL[locale]));
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "application/json",
              text: JSON.stringify(payload, null, 2),
            },
          ],
        };
      } catch (e) {
        throw new Error(formatErrorMessage(e, locale));
      }
    },
  );

  // ---------------- Karakter Bankası Araçları ----------------

  server.registerTool(
    "bank_list",
    {
      description: "List approved characters in the shared character bank with optional pack, lineStyle, series, bankOnly, or search filters.",
      inputSchema: {
        pack: z.string().optional(),
        lineStyle: z.string().optional(),
        series: z.string().optional(),
        bankOnly: z.boolean().optional(),
        q: z.string().optional(),
      },
    },
    (args) =>
      runTool(locale, async () => {
        const characters = await listBankCharacters(deps.store, args);
        return {
          characters,
          total: characters.length,
          job: deps.jobs.get(CHARACTER_BANK_ID) ?? null,
        };
      }),
  );

  server.registerTool(
    "bank_show",
    {
      description: "Show a character bank entry by id (full 32-hex id or unique >=6 char prefix) with optional preview PNG image.",
      inputSchema: {
        id: z.string(),
        includeImage: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        const detail = await getBankCharacterDetail(
          { store: deps.store, maxImageBytes: deps.maxImageBytes ?? MAX_MCP_IMAGE_BYTES },
          { id: args.id, includeImage: args.includeImage === true },
        );
        const clean = redactValue({
          character: detail.character,
          meta: detail.meta,
          ...(detail.previewImage
            ? {
                previewImage: {
                  key: detail.previewImage.key,
                  mimeType: detail.previewImage.mimeType,
                  byteLength: detail.previewImage.byteLength,
                },
              }
            : {}),
        }) as Record<string, unknown>;
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(clean, null, 2) },
            ...(detail.previewImage
              ? [{ type: "image" as const, data: detail.previewImage.data, mimeType: detail.previewImage.mimeType }]
              : []),
          ],
          structuredContent: clean,
        };
      } catch (e) {
        return formatToolError(e, locale);
      }
    },
  );

  server.registerTool(
    "bank_add",
    {
      description:
        "Start a detached bank character drawing job (same path as Studio / `bank add` CLI). Local referenceImages are allowed only inside YS_MCP_ALLOWED_DIRS.",
      inputSchema: {
        name: z.string(),
        description: z.string(),
        pack: z.string(),
        lineStyle: z.string().optional(),
        role: z.string().optional(),
        reference: z.string().optional(),
        referenceImages: z.array(z.string()).optional(),
      },
    },
    (args) =>
      runTool(locale, async () => {
        const result = await startBankCharacterAdd(
          {
            store: deps.store,
            allowedDirs: deps.allowedDirs,
            startJob: (id, label, cliArgs) => deps.jobs.start(id, label, cliArgs),
            isBankBusy: async () => deps.jobs.get(CHARACTER_BANK_ID)?.status === "running",
          },
          args,
          { allowReferenceImages: true },
        );
        return {
          ok: true,
          ...result,
        };
      }),
  );

  // ---------------- Seri Araçları ----------------

  server.registerTool(
    "series_list",
    { description: "List saved series: the setup (cast with voices, look, language, aspect, setting, format) that dialogue episodes are made from.", inputSchema: {} },
    () =>
      runTool(locale, async () => {
        const series = await listSeries(deps.store);
        return { series, total: series.length };
      }),
  );

  server.registerTool(
    "series_show",
    { description: "Show one saved series by id or name, with its episodes.", inputSchema: { series: z.string().describe("Series id or name") } },
    (args) =>
      runTool(locale, async () => {
        const series = await findSeries(deps.store, args.series);
        const episodes = episodesOfSeries(series, (await deps.repo.summaries()).episodes).map((e) => ({ id: e.id, topic: e.input.topic, createdAt: e.createdAt }));
        return { series, episodes };
      }),
  );

  server.registerTool(
    "series_save",
    {
      description:
        "Create a series, or change one when id is given (only the given fields change). Cast members left out stay as inactive and keep their voice. Look and line style come from the characters. No paid call; only new episodes are affected.",
      inputSchema: {
        id: z.string().optional().describe("Omit to create"),
        version: z.number().int().optional().describe("The version you read; the change is refused if the record moved on"),
        name: z.string().optional(),
        cast: z
          .array(
            z.object({
              characterId: z.string().describe("Character bank id (bank_list)"),
              name: z.string().optional().describe("Name used in the dialogue lines"),
              role: z.string().optional(),
              voices: z.record(z.string(), z.object({ providerId: z.string(), voiceId: z.string().optional() }).nullable()).optional().describe("Per language, e.g. tr; null removes that language. Omit to copy the character's default voices"),
              active: z.boolean().optional(),
            }),
          )
          .optional()
          .describe("Required when creating: 1-4 active members drawn in the same style"),
        lang: z.string().optional(),
        aspect: z.enum(["16:9", "9:16", "1:1"]).optional(),
        setting: z.string().optional().describe("Where the episodes happen; the same background every time. Empty removes it"),
        captions: z.boolean().optional(),
        music: z.boolean().optional(),
        sfx: z.boolean().optional(),
        fontChoice: z.object({ heading: z.string().optional(), body: z.string().optional(), captionLook: z.enum(["plain", "bold"]).optional() }).nullable().optional(),
        format: z.object({ tempo: z.enum(["relaxed", "normal", "brisk"]).optional(), layout: z.enum(["auto", "wide", "close", "split"]).optional() }).optional(),
      },
    },
    ({ id, version, ...setup }) =>
      runTool(locale, async () => {
        const ctx = { store: deps.store, providers: deps.providers };
        return { series: id === undefined ? await createSeries(setup, ctx) : await updateSeries(id, setup, ctx, version) };
      }),
  );

  server.registerTool(
    "series_delete",
    {
      description: "Delete a series setup record. Episodes and characters stay.",
      inputSchema: { id: z.string(), version: z.number().int().optional() },
    },
    (args) =>
      runTool(locale, async () => ({ ok: true, deleted: (await deleteSeries(deps.store, args.id, args.version)).name })),
  );

  // ---------------- Galeri Araçları ----------------

  server.registerTool(
    "gallery_list",
    {
      description:
        "Query shared gallery items by kind (all, photo, character, game-asset, model3d, video) and optional filters. `project` (or `projectId`) lists the items a project shows, including linked ones; `project: \"none\"` lists items that are in no project.",
      inputSchema: {
        kind: z.enum(["all", "photo", "character", "game-asset", "model3d", "video"]).optional(),
        projectId: z.string().optional(),
        project: z.string().optional(),
        work: z.string().optional(),
        sort: z.enum(["new", "old", "name"]).optional(),
        characterId: z.string().optional(),
        stylePack: z.string().optional(),
        status: z.enum(["completed"]).optional(),
        q: z.string().optional(),
        from: z.string().optional(),
        to: z.string().optional(),
        offset: z.number().optional(),
        limit: z.number().optional(),
      },
    },
    (args) => runTool(locale, async () => ({ ...(await queryStudioGallery(deps.store, args)) })),
  );

  server.registerTool(
    "gallery_get_image",
    {
      description:
        "Return a gallery PNG/JPEG/WebP image as MCP image content by itemId or gallery blob key. Checks gallery membership, image extension before reading, magic bytes, and size cap.",
      inputSchema: {
        itemId: z.string().optional(),
        key: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const result = await getGalleryImage(
          { store: deps.store, maxBytes: deps.maxImageBytes ?? MAX_MCP_IMAGE_BYTES },
          { itemId: args.itemId, key: args.key },
        );
        const meta = redactValue({
          itemId: result.item.id,
          key: result.key,
          mimeType: result.mimeType,
          byteLength: result.byteLength,
          kind: result.item.source.kind,
          projectId: result.item.source.projectId,
          workId: result.item.source.workId,
          title: result.item.title ?? null,
        }) as Record<string, unknown>;
        return {
          content: [{ type: "image" as const, data: result.data, mimeType: result.mimeType }],
          structuredContent: meta,
        };
      } catch (e) {
        return formatToolError(e, locale);
      }
    },
  );

  // ---------------- Media Studio İş Araçları ----------------

  server.registerTool(
    "work_list",
    {
      description: "List Media Studio works (photo, character, model3d, game-asset, or all) across all projects or a single project.",
      inputSchema: {
        projectId: z.string().optional(),
        kind: z.enum(["all", "photo", "character", "model3d", "game-asset", "video"]).optional(),
        status: z.enum(["draft", "running", "waiting", "error", "stalled", "done"]).optional(),
      },
    },
    (args) =>
      runTool(locale, async () => {
        const works = await listWorksWithStatus(
          { store: deps.store, getJob: deps.jobs.get },
          args,
        );
        return { works, total: works.length };
      }),
  );

  server.registerTool(
    "work_show",
    {
      description: "Show work details, live status, gallery outputs, and a redacted attempt summary.",
      inputSchema: {
        workId: z.string(),
        projectId: z.string().optional(),
      },
    },
    (args) =>
      runTool(locale, async () => {
        const found = await findWorkById(deps.store, args.workId, args.projectId);
        const [detail, outputs, log] = await Promise.all([
          getProjectWorkDetail({ store: deps.store, episodeRepo: deps.repo, getJob: deps.jobs.get }, found.projectId, found.id),
          getWorkOutputs({ store: deps.store }, { workId: found.id, projectId: found.projectId }),
          jobLog(deps.store, found.id, found.projectId),
        ]);
        return {
          ...detail,
          outputs,
          attempts: attemptSummary(log?.attempts),
        };
      }),
  );

  server.registerTool(
    "work_logs",
    {
      description: "Read redacted provider and agent attempts for a work or episode. Older records include activity instead.",
      inputSchema: {
        workId: z.string().optional(),
        projectId: z.string().optional(),
        episodeId: z.string().optional(),
        errors: z.boolean().optional(),
        limit: z.number().int().min(1).max(500).optional(),
      },
    },
    ({ workId, projectId, episodeId, errors, limit = 50 }) => runTool(locale, async () => {
      if (workId ? episodeId : !episodeId || projectId) throw new LocalizedError(msg("api.badJson"));
      const found = workId ? await findWorkById(deps.store, workId, projectId) : undefined;
      const log = await jobLog(deps.store, found?.id ?? episodeId!, found?.projectId, errors);
      if (!log) throw new LocalizedError(msg("err.work.recordMissing"));
      return { ...log, attempts: log.attempts?.slice(-limit) ?? null, activity: log.activity.slice(-limit) };
    }),
  );

  server.registerTool(
    "work_create",
    {
      description:
        "Create a Media Studio work (photo, character, model3d, game-asset) with Studio form validation and USD cap checks (honouring YS_MCP_MAX_BUDGET_USD). Does not start paid execution unless startRun: true.",
      inputSchema: {
        kind: z.enum(["photo", "character", "model3d", "game-asset"]),
        projectId: z.string().optional(),
        input: z.record(z.string(), z.unknown()).optional(),
        // Fotoğraf, karakter, 3D model ve oyun varlığı için Studio form alanları (doğrudan veya `input` içinde verilebilir).
        mode: z.enum(["single", "variations", "batch"]).optional(),
        prompt: z.string().optional(),
        batchPrompts: z.array(z.string()).optional(),
        count: z.number().optional(),
        aspectRatio: z.enum(["16:9", "9:16", "1:1"]).optional(),
        sizePreset: z.enum(["small", "medium", "large"]).optional(),
        stylePackId: z.string().optional(),
        customStyleId: z.string().optional(),
        styleLock: z.boolean().optional(),
        improvePrompt: z.boolean().optional(),
        tier: z.enum(["economy", "standard", "premium"]).optional(),
        quality: z.enum(["draft", "standard", "hero"]).optional(),
        providerId: z.string().optional(),
        agentModels: z.record(z.string(), z.string()).optional(),
        characterId: z.string().optional(),
        photoLook: z.enum(["drawing", "realistic"]).optional().describe("character works of a drawn (bank) character only, required there: confirms that an image service draws a photo look (may cost money); drawing keeps the drawing's style, realistic asks for photographs"),
        characterIds: z.array(z.string()).optional(),
        referenceItemId: z.string().optional(),
        referenceItemIds: z.array(z.string()).optional(),
        paletteColors: z.array(z.string()).optional(),
        budgetUsd: z.number().optional(),
        newCharacter: z
          .object({
            name: z.string(),
            description: z.string(),
            distinctive: z.array(z.string()).optional(),
            reference: z.string().optional(),
            stylePack: z.string().optional(),
            artStyle: z.string().optional(),
            customStyleId: z.string().optional(),
            lineStyle: z.string().optional(),
            referenceItemIds: z.array(z.string()).optional(),
          })
          .optional(),
        assetType: z.enum(["icon", "item", "tile", "ui"]).optional(),
        description: z.string().optional(),
        names: z.array(z.string()).optional(),
        variants: z.array(z.string()).optional(),
        negativePrompt: z.string().optional(),
        size: z.number().optional(),
        atlasSize: z.number().optional(),
        padding: z.number().optional(),
        extrude: z.number().optional(),
        backgroundMode: z.enum(["auto", "chroma-key"]).optional(),
        backgroundColor: z.string().optional(),
        styleLockId: z.string().optional(),
        styleDescription: z.string().optional(),
        maxCostMicroUsd: z.number().optional(),
        maxCostUsd: z.number().optional(),
        startRun: z.boolean().optional(),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(locale, async () => {
        const projectRepo = new ProjectRepo(deps.store);
        const existingProject = args.projectId ? await projectRepo.get(args.projectId) : null;
        // "projesiz" sistem projesidir; kaydı ilk projesiz işte açılır.
        if (args.projectId && args.projectId !== INBOX_PROJECT_ID && !existingProject) {
          throw new LocalizedError(msg("err.work.projectMissing", { id: args.projectId }));
        }
        const checkProjectId = existingProject?.id ?? "general";

        const validationInput = buildWorkCreateInput(args as unknown as Record<string, unknown>, checkProjectId);
        const needsNewCharacter = args.kind === "character" && !validationInput.characterId && args.newCharacter !== undefined;
        const parsedNewCharacter = needsNewCharacter ? NewCharacter.parse(args.newCharacter) : undefined;
        const candidateForCheck = parsedNewCharacter
          ? { ...validationInput, characterId: "placeholder-char" }
          : validationInput;

        // Tüm bütçe (YS_MCP_MAX_BUDGET_USD dahil), şema ve sağlayıcı doğrulamalarını General projesi
        // veya yeni karakter diske yazılmadan önce tamamla.
        validateWorkCreateInput(args.kind, checkProjectId, candidateForCheck, deps.providers, deps.maxBudgetUsd, true);

        const projectId = existingProject?.id ?? (await getInboxProject(deps.store)).id;
        const mergedInput = buildWorkCreateInput(args as unknown as Record<string, unknown>, projectId);
        if (parsedNewCharacter) {
          const createdChar = await new CharacterRepository(deps.store).create(parsedNewCharacter);
          mergedInput.characterId = createdChar.id;
        }

        const result = await createOrResumeProjectWork(
          {
            store: deps.store,
            providers: deps.providers,
            startJob: (workId, label, cliArgs) => deps.jobs.start(workId, label, cliArgs),
          },
          projectId,
          { kind: args.kind, input: mergedInput },
          { startRun: args.startRun === true, maxBudgetUsd: deps.maxBudgetUsd, requireLimit: true },
        );

        const waitResult =
          result.job !== null
            ? await waitForWorkRun(deps, result.work.projectId, result.work.id, args.wait, extra as ProgressExtra, locale)
            : undefined;

        return {
          projectId: result.work.projectId,
          workId: result.work.id,
          work: result.work,
          job: result.job,
          ...(await cardWarnings(deps.store, result.work, locale)),
          ...(waitResult ?? {}),
        };
      }),
  );

  server.registerTool(
    "work_run",
    {
      description:
        "Start or resume a detached CLI job for an existing Media Studio work (honouring YS_MCP_MAX_BUDGET_USD). Supports optional wait with progress notifications.",
      inputSchema: {
        workId: z.string(),
        projectId: z.string().optional(),
        budgetUsd: z.number().optional(),
        retryItems: z.array(z.number()).optional(),
        from: z.string().optional(),
        providerId: z.string().optional().describe("image service to continue this work with"),
        agentModels: z.record(z.string(), z.string()).optional().describe("agent role -> model, added to the work's own choice"),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(locale, async () => {
        const found = await findWorkById(deps.store, args.workId, args.projectId);
        const result = await createOrResumeProjectWork(
          {
            store: deps.store,
            providers: deps.providers,
            startJob: (workId, label, cliArgs) => deps.jobs.start(workId, label, cliArgs),
            isBusy: async (workId) => deps.jobs.get(workId)?.status === "running",
          },
          found.projectId,
          {
            workId: found.id,
            budgetUsd: args.budgetUsd,
            retryItems: args.retryItems,
            from: args.from,
            providerId: args.providerId,
            agentModels: args.agentModels,
          },
          { startRun: true, maxBudgetUsd: deps.maxBudgetUsd, requireLimit: true },
        );
        const waitResult =
          result.job !== null
            ? await waitForWorkRun(deps, found.projectId, found.id, args.wait, extra as ProgressExtra, locale)
            : undefined;
        return {
          projectId: found.projectId,
          workId: found.id,
          work: result.work,
          job: result.job,
          ...(await cardWarnings(deps.store, result.work, locale)),
          ...(waitResult ?? {}),
        };
      }),
  );

  server.registerTool(
    "work_approve",
    {
      description:
        "Approve or rebuild a waiting Media Studio work gate matching Studio behaviour (`model3d`: action approve/rebuild or gate preview; `game-asset`: approve/gate review (every item) or action approve-items {indices} (only these items go into the sheet); `character` stepped works: select-main {itemId}, redraw-main {note?}, generate-slots {slots}, redraw-slots {slots, note?}, add-slot {label, description?}, accept-slot {slotId, itemId?} (answers `accepted`; pass the itemId you looked at to refuse a changed box), approve, confirm-photo-look {look} (older unconfirmed work of a drawn character)).",
      inputSchema: {
        workId: z.string(),
        projectId: z.string().optional(),
        gate: z.string().optional(),
        action: z.enum(["approve", "rebuild", "approve-items", ...CHARACTER_WORK_ACTIONS.filter((a) => a !== "approve")]).optional(),
        approve: z.string().optional(),
        indices: z.array(z.number().int().min(0)).optional().describe("game-asset approve-items: item numbers (from 0) to keep"),
        itemId: z.string().optional().describe("character select-main: one of the work's mainCandidates; accept-slot: the picture you looked at"),
        look: z.enum(["drawing", "realistic"]).optional().describe("character confirm-photo-look: the style of the next pictures"),
        slots: z.array(z.string()).optional().describe("character generate-slots / redraw-slots: right, left, back, expression-1..4, pose-1..4, custom-N"),
        note: z.string().optional().describe("character redraw-main / redraw-slots: optional note for the image model"),
        label: z.string().optional().describe("character add-slot: up to 40 characters"),
        description: z.string().optional().describe("character add-slot: up to 200 characters"),
        slotId: z.string().optional().describe("character accept-slot: the flagged view to accept as it is"),
        fileKey: z.string().optional().describe("model3d approve: model3dOutput.fileKey of the model you looked at; refused if it changed. Without it the current model is approved"),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(locale, async () => {
        const found = await findWorkById(deps.store, args.workId, args.projectId);
        if (args.action === undefined && args.approve === undefined && args.gate === undefined) {
          throw new LocalizedError(msg("mcp.work.approveMissing"));
        }
        if (found.kind === "character") {
          const { workId: _w, projectId: _p, wait: _wait, gate, approve, ...rest } = args;
          const result = await handleProjectWorkAction(
            { store: deps.store, getJob: deps.jobs.get, startJob: (workId, label, cliArgs) => deps.jobs.start(workId, label, cliArgs) },
            found.projectId,
            found.id,
            { ...rest, action: args.action ?? (gate === "review" || approve === "review" ? "approve" : gate) },
          );
          const waitResult = result.job !== undefined && result.job !== null
            ? await waitForWorkRun(deps, found.projectId, found.id, args.wait, extra as ProgressExtra, locale)
            : undefined;
          return { ok: true, projectId: found.projectId, workId: found.id, ...result, ...(waitResult ?? {}) };
        }
        const action =
          found.kind === "model3d"
            ? (args.action ?? (args.gate === "preview" ? "approve" : args.gate))
            : args.action;
        const approve =
          found.kind === "game-asset"
            ? (args.approve ?? args.gate)
            : args.approve;

        const result = await handleProjectWorkAction(
          {
            store: deps.store,
            getJob: deps.jobs.get,
            startJob: (workId, label, cliArgs) => deps.jobs.start(workId, label, cliArgs),
          },
          found.projectId,
          found.id,
          { action, approve, ...(args.indices ? { indices: args.indices } : {}), ...(args.fileKey ? { fileKey: args.fileKey } : {}) },
        );
        const waitResult =
          result.job !== undefined && result.job !== null
            ? await waitForWorkRun(deps, found.projectId, found.id, args.wait, extra as ProgressExtra, locale)
            : undefined;
        return {
          ok: true,
          projectId: found.projectId,
          workId: found.id,
          ...result,
          ...(waitResult ?? {}),
        };
      }),
  );

  server.registerTool(
    "work_cancel",
    {
      description: "Cancel a running Media Studio work CLI job started by this MCP server.",
      inputSchema: {
        workId: z.string(),
        projectId: z.string().optional(),
      },
    },
    (args) =>
      runTool(locale, async () => {
        const found = await findWorkById(deps.store, args.workId, args.projectId);
        const before = deps.jobs.get(found.id);
        deps.jobs.cancel(found.id);
        return {
          ok: true,
          projectId: found.projectId,
          workId: found.id,
          cancelled: before?.status === "running",
          job: deps.jobs.get(found.id) ?? null,
        };
      }),
  );

  server.registerTool(
    "work_outputs",
    {
      description:
        "Return work outputs (gallery items, model3d GLB metadata, photo outputs, game-asset atlas keys). Optionally exports approved game-asset atlas files only to a directory inside YS_MCP_ALLOWED_DIRS.",
      inputSchema: {
        workId: z.string(),
        projectId: z.string().optional(),
        exportDir: z.string().optional(),
        overwrite: z.boolean().optional(),
      },
    },
    (args) =>
      runTool(locale, async () => ({
        ...(await getWorkOutputs(
          { store: deps.store, allowedDirs: deps.allowedDirs },
          { workId: args.workId, projectId: args.projectId, exportDir: args.exportDir, overwrite: args.overwrite },
        )),
      })),
  );

  // ---------------- Proje Bağlantıları ----------------

  server.registerTool(
    "links_set",
    {
      description:
        "Add works, gallery items or characters to projects, or remove them from projects. Membership only: no file is deleted or copied, and something in no project shows under \"No project\".",
      inputSchema: {
        targets: z.array(z.object({ type: z.enum(["item", "work", "character"]), id: z.string() })).min(1),
        add: z.array(z.string()).optional(),
        remove: z.array(z.string()).optional(),
      },
    },
    (args) => runTool(locale, async () => ({ ok: true, projects: await updateLinks(deps.store, args) })),
  );

  server.registerTool(
    "project_delete",
    {
      description:
        "Delete a project. `mode` is required: `keep` moves its productions to No project and deletes nothing else; `with-works` permanently deletes the works, outputs and videos that no other project or character uses. Refuses while a work is running. Ask the user which mode before calling.",
      inputSchema: {
        projectId: z.string(),
        mode: z.enum(["keep", "with-works"]),
      },
      annotations: { destructiveHint: true },
    },
    (args) =>
      runTool(locale, async () => ({
        ok: true,
        projectId: args.projectId,
        ...(await deleteProjectById(
          {
            store: deps.store,
            repo: deps.repo,
            workDirOf: deps.workDirOf,
            forgetJob: deps.jobs.forget,
            isBusy: deps.jobs.isBusy,
            getJob: deps.jobs.get,
          },
          args.projectId,
          args.mode,
        )),
      })),
  );

  // ---------------- Stil Paketleri ----------------

  server.registerTool(
    "styles_list",
    {
      description: "List built-in styles and sample keys; includeCustom also lists saved own style ids (free).",
      inputSchema: {
        locale: z.enum(["en", "tr"]).optional(),
        hasSamples: z.boolean().optional(),
        figureOnly: z.boolean().optional(),
        includeCustom: z.boolean().optional(),
      },
    },
    (args) =>
      runTool(locale, async () => {
        const all = await listStylePacksWithSamples(deps.store, args.locale ?? locale);
        const filtered = all.filter((item) => {
          if (args.hasSamples && !item.sample) return false;
          if (args.figureOnly && !item.figure) return false;
          return true;
        });
        const customStyles = args.includeCustom ? (await listCustomStyles(deps.store)).map(({ id, recipe }) => ({ id, name: recipe.name, palette: recipe.palette, realistic: Boolean(recipe.realistic) })) : undefined;
        return { styles: filtered, total: filtered.length, ...(customStyles ? { customStyles } : {}) };
      }),
  );
}
