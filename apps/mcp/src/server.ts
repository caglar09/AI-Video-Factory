import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  DialogueAssistSchema,
  formatText,
  LocalizedError,
  msg,
  redactSecrets,
  setRuntimeEnv,
  type MessageLocale,
  markUnpriced,
  UNPRICED_LABEL,
  VideoLook,
  VIDEO_PROJECT_LANGS,
  CAST_ADD_KINDS,
  CAST_DESCRIPTION_MAX,
  CAST_NAME_MAX,
} from "@ys/core";
import { createDb, DbCostLedger } from "@ys/db";
import {
  createProvidersFromEnv,
  groupCosts,
  JsonlLedger,
  measuredLatency,
  mediaSpentMicros,
  routingFromSettings,
  type CostEntry,
  type CostLedger,
  type ProviderAdapter,
  unpricedCalls,
} from "@ys/media-gateway";
import {
  attemptSummary,
  jobLog,
  draftBelow,
  EpisodeRepo,
  liveLock,
  loadAgentSettings,
  loadDotenvInto,
  MOTION,
  progressOf,
  resolveEffectiveEnvSync,
  runStatusOf,
  summarizeEpisode,
  summaryStatus,
  type EpisodeEstimate,
  type EpisodeState,
  type EstimateContext,
  type MotionMode,
  shakyCardWarning,
  leftOutMascots,
  gateDigests,
} from "@ys/pipeline/light";
import {
  assistDialogue,
  approveEpisodeGate,
  assertValidEpisodeId,
  createFootageEpisode,
  createMotionEpisode,
  createNormalEpisode,
  createYoutubeEpisode,
  deleteEpisodeById,
  applyModelChoice,
  dispatchEpisodeAction,
  listVersions,
  estimateProduction,
  characterViewCounts,
  type PhotoEstimateResult,
  getEpisodeImage,
  getEpisodeOutputs,
  importLocalFootageFiles,
  makeYoutubeShorts,
  MAX_MCP_IMAGE_BYTES,
  parseStageName,
  recordMcpUse,
  resolveAllowedDirs,
  resolveLiveEpisodeStatus,
  type CreateEpisodeBody,
  type EpisodeAction,
  type EpisodeActionDeps,
  type EstimateRequestBody,
  retryUnknownArgs,
} from "@ys/pipeline/service";
import { createStoreFromEnv, type AssetStore } from "@ys/storage";
import { createJobRunner, type McpJobRunner } from "./jobs.ts";
import {
  DEFAULT_MAX_WAIT_SEC,
  DEFAULT_POLL_INTERVAL_MS,
  formatErrorMessage,
  formatToolError,
  redactValue,
  runTool as runMcpTool,
  sleepWithSignal,
  type McpServerDeps,
  type ProgressExtra,
} from "./shared.ts";
import { registerPhase3ToolsAndResources } from "./tools-phase3.ts";
import { registerPhase4Tools } from "./tools-phase4.ts";

/** Yazı tipi seçimi: katalog adı ya da kimliği; boş ad "stilin varsayılanı". */
const FONT_CHOICE = z
  .object({ heading: z.string().optional(), body: z.string().optional(), captionLook: z.enum(["plain", "bold"]).optional() })
  .optional()
  .describe("Fonts from the Google Fonts catalogue (name or id): heading, body (captions) and captionLook. Omit to let the planner choose");

export { DEFAULT_MAX_WAIT_SEC, type McpServerDeps };

/** MCP ajan mesajları için dil seçimi: varsayılan İngilizce, `YS_MCP_LOCALE=tr` ile Türkçe. */
export function resolveMcpLocale(raw: string | undefined = process.env.YS_MCP_LOCALE): MessageLocale {
  return raw?.trim().toLowerCase() === "tr" ? "tr" : "en";
}

/** Kabuk ortamından isteğe bağlı bölüm bütçe tavanını (`YS_MCP_MAX_BUDGET_USD`) okur. */
export function resolveMaxBudgetUsd(raw: string | undefined = process.env.YS_MCP_MAX_BUDGET_USD): number | undefined {
  if (!raw?.trim()) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function readPackageVersion(rootDir: string): string {
  try {
    const parsed = JSON.parse(readFileSync(join(rootDir, "package.json"), "utf8")) as { version?: unknown };
    return typeof parsed.version === "string" && parsed.version ? parsed.version : "0.0.0";
  } catch {
    return "0.0.0";
  }
}

type SnapshotLedger = CostLedger & { snapshot(): Promise<{ entries: CostEntry[]; revision: string }> };
function hasSnapshot(ledger: CostLedger): ledger is SnapshotLedger {
  return typeof (ledger as SnapshotLedger).snapshot === "function";
}

/** Diskteki depo, defter ve ortam yapılandırmasından varsayılan MCP bağımlılıklarını kurar. */
export function createDefaultMcpDeps(
  rootDir = resolve(process.env.YS_ROOT ?? process.cwd()),
  baseEnv: Readonly<Record<string, string | undefined>> = process.env,
): McpServerDeps {
  const envCopy: Record<string, string | undefined> = { ...baseEnv };
  const { dotenv, loadedKeys } = loadDotenvInto(join(rootDir, ".env"), envCopy);
  const store = createStoreFromEnv(envCopy as NodeJS.ProcessEnv, join(rootDir, ".data", "assets"));
  const ledger: CostLedger =
    envCopy.LEDGER === "db" && envCopy.DATABASE_URL
      ? new DbCostLedger(createDb(envCopy.DATABASE_URL))
      : new JsonlLedger(join(rootDir, ".data", "ledger.jsonl"));

  const effective = resolveEffectiveEnvSync({
    rootDir,
    baseEnv: envCopy,
    dotenv,
    dotenvLoadedKeys: loadedKeys,
  });
  setRuntimeEnv(effective.env, undefined, { rootDir, dotenv, dotenvLoadedKeys: loadedKeys });
  const { providers } = createProvidersFromEnv(effective.env, undefined, undefined, undefined, {
    providers: effective.openaiProviders,
    warnings: effective.openaiProviderWarnings,
  });

  const ledgerSnapshot = async (): Promise<{ entries: CostEntry[]; revision: string }> => {
    if (hasSnapshot(ledger)) return ledger.snapshot();
    const entries = await ledger.list();
    return { entries, revision: createHash("sha256").update(JSON.stringify(entries)).digest("hex") };
  };

  const estimateContext = async (entries?: readonly CostEntry[]): Promise<EstimateContext> => {
    const [{ models, routing }, list] = await Promise.all([
      loadAgentSettings(store),
      entries ? Promise.resolve(entries) : ledger.list(),
    ]);
    return { providers, latency: measuredLatency(list), models, routing: routingFromSettings(routing, providers) };
  };

  return {
    rootDir,
    dialogueAssist: (input) => assistDialogue(input, { store, ledger }),
    store,
    repo: new EpisodeRepo(store),
    ledgerSnapshot,
    estimateContext,
    providers,
    jobs: createJobRunner({ rootDir, store, dotenvLoadedKeys: loadedKeys }),
    workDirOf: (episodeId) => join(rootDir, ".data", "episodes", episodeId),
    locale: resolveMcpLocale(envCopy.YS_MCP_LOCALE),
    maxBudgetUsd: resolveMaxBudgetUsd(baseEnv.YS_MCP_MAX_BUDGET_USD),
    allowedDirs: resolveAllowedDirs(baseEnv.YS_MCP_ALLOWED_DIRS),
    baseEnv: envCopy,
    dotenv,
    dotenvLoadedKeys: loadedKeys,
  };
}

function formatEstimatePayload(
  raw: ReturnType<typeof estimateProduction>,
  locale: MessageLocale,
): Record<string, unknown> {
  if ("capability" in raw) {
    const media = raw as PhotoEstimateResult;
    return { ...media, ...(media.reason ? { reason: formatText(locale, media.reason) } : {}) };
  }
  const modes: Record<string, unknown> = {};
  for (const [mode, est] of Object.entries(raw as Record<MotionMode, EpisodeEstimate>)) {
    modes[mode] = {
      ...est,
      rows: est.rows.map((row) => ({
        ...row,
        label: formatText(locale, row.label),
        via: row.via ? formatText(locale, row.via) : undefined,
        unit: formatText(locale, row.unit),
        basis: formatText(locale, row.basis),
        reason: row.reason ? formatText(locale, row.reason) : undefined,
      })),
      warnings: est.warnings.map((w) => formatText(locale, w)),
    };
  }
  return { estimates: modes };
}

async function buildEpisodeListPayload(
  deps: McpServerDeps,
  args: { status?: string; series?: string; q?: string; offset?: number; limit?: number } = {},
) {
  const list = await deps.repo.summaries();
  const q = args.q?.trim().toLowerCase();
  const series = args.series?.trim();
  const statusFilter = args.status?.trim();
  const offset = Math.max(0, Math.trunc(args.offset ?? 0));
  const limit = Math.max(1, Math.min(100, Math.trunc(args.limit ?? 50)));

  const filtered = list.episodes
    .map((item) => ({
      id: item.id,
      createdAt: item.createdAt,
      topic: item.input.topic,
      title: item.title ?? null,
      lang: item.input.lang,
      series: item.input.series ?? null,
      motionMode: item.input.motionMode ?? null,
      status: summaryStatus(item),
      waitingFor: item.waitingFor ?? null,
      done: Object.keys(item.done),
      counts: item.counts,
      hasVideo: Boolean(item.render),
      render: item.render ?? null,
    }))
    .filter((item) => {
      if (statusFilter && item.status.status !== statusFilter) return false;
      if (series && item.series !== series) return false;
      if (q && !`${item.id} ${item.topic} ${item.title ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });

  return {
    episodes: filtered.slice(offset, offset + limit),
    total: filtered.length,
    offset,
    limit,
    notices: list.notices,
  };
}

function formatLastError(state: EpisodeState, locale: MessageLocale) {
  if (!state.lastError) return null;
  return {
    stage: state.lastError.stage,
    at: state.lastError.at,
    message: state.lastError.text ? formatText(locale, state.lastError.text) : state.lastError.message,
  };
}

async function buildEpisodeShowPayload(deps: McpServerDeps, episodeId: string, locale: MessageLocale) {
  assertValidEpisodeId(episodeId);
  const [state, costSnapshot] = await Promise.all([deps.repo.load(episodeId), deps.ledgerSnapshot()]);
  const entries = costSnapshot.entries.filter((e) => e.episodeId === episodeId);
  const summary = summarizeEpisode(state);
  const { status, job } = await resolveLiveEpisodeStatus({
    id: episodeId,
    state,
    status: runStatusOf(state),
    getJob: deps.jobs.get,
    isBusy: deps.jobs.isBusy,
  });
  const below = draftBelow(state);
  const spentUsd = mediaSpentMicros(entries, episodeId) / 1_000_000;
  const unpriced = unpricedCalls(entries, episodeId);
  const claudeUsd =
    entries.filter((e) => e.capability === "llm" && !e.cacheHit).reduce((n, e) => n + e.estimateMicros, 0) /
    1_000_000;

  return {
    summary,
    status,
    job: job ? { jobId: job.jobId, label: job.label, status: job.status, startedAt: job.startedAt, endedAt: job.endedAt } : null,
    waitingFor: state.waitingFor ?? null,
    waitingGates: state.waitingFor && state.waitingFor !== "cost" ? [state.waitingFor] : [],
    // "cost": harcama onayı yalnız Stüdyo ya da CLI'dan verilir; MCP'de onay aracı yoktur.
    ...(state.costRequest ? { costRequest: markUnpriced(state.costRequest, UNPRICED_LABEL[locale]) } : {}),
    approvals: state.approvals ?? {},
    // episode_approve'un `seen` alanı: okunan içerik değiştiyse onay reddedilir.
    gateDigests: gateDigests(state),
    draftBelow: below,
    // Uygulanmamış bir değişikliğin öncesi saklı: episode_discard_change ona döner.
    keptDraft: state.keptDraft ?? null,
    package: state.package ?? null,
    lastError: formatLastError(state, locale),
    costs: {
      budgetUsd: state.input.budgetUsd,
      // Fiyatı bilinmeyen harcama varsa 0 yazılmaz; bilinen tutar ayrı kalır.
      spentUsd: unpriced && !spentUsd ? null : spentUsd,
      ...(unpriced ? { unpriced, price: UNPRICED_LABEL[locale] } : {}),
      claudeUsd,
      agentCostUsd: state.agentCostUsd,
      byStage: groupCosts(entries, (e) => e.stage ?? "—"),
      byProvider: groupCosts(entries, (e) => e.providerId),
    },
  };
}

function buildActionDeps(deps: McpServerDeps): EpisodeActionDeps {
  return {
    store: deps.store,
    repo: deps.repo,
    isBusy: deps.jobs.isBusy,
    startJob: (episodeId, label, cliArgs) => deps.jobs.start(episodeId, label, cliArgs),
    cancelJob: deps.jobs.cancel,
    providers: deps.providers,
  };
}

const DIALOGUE_LINE = z.object({
  speaker: z.string().optional().describe("Speaker id or name; may be omitted when there is one speaker"),
  text: z.string(),
  note: z.string().optional().describe("For the producer only: meaning, why it is funny, slang warning"),
});
const DIALOGUE = z.object({
  speakers: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().optional(),
        character: z.string().optional().describe("Character bank id (bank_list); omit for an off-screen narrator"),
        voice: z.object({ providerId: z.string(), voiceId: z.string().optional() }).optional().describe("Omit to use the character's default voice for the video's language"),
      }),
    )
    .min(1)
    .max(4)
    .optional()
    .describe("Required without seriesId; with seriesId the speakers are read from the line names"),
  scenes: z.array(z.object({ location: z.string().optional(), lines: z.array(DIALOGUE_LINE) })).optional(),
  lines: z.array(DIALOGUE_LINE).optional(),
  elements: z.array(z.object({
    text: z.string(), kind: z.enum(["card", "strip", "list", "label"]).optional(), items: z.array(z.string()).optional(),
    speaker: z.string().optional().describe("Owner's speaker name or ID"), scene: z.string().optional(), line: z.string().optional(), note: z.string().optional(),
  })).optional().describe("Ready on-screen text, preserved verbatim and drawn in the video. Scene and line use s1 and l1 identifiers."),
});

function buildCreateDeps(deps: McpServerDeps) {
  return {
    store: deps.store,
    repo: deps.repo,
    providers: deps.providers,
    startJob: (episodeId: string, label: string, cliArgs: string[]) => deps.jobs.start(episodeId, label, cliArgs),
  };
}

function describeEpisodeProgress(state: EpisodeState, busy: boolean, statusName: string, locale: MessageLocale) {
  const progressRaw = progressOf(state);
  const progress = progressRaw ? { ...progressRaw, label: formatText(locale, progressRaw.label) } : null;
  const lastActivity = state.activity?.at(-1);
  const activityMessage = lastActivity
    ? lastActivity.text
      ? formatText(locale, lastActivity.text)
      : lastActivity.msg
    : undefined;
  const stageLabel = progress?.label ?? formatText(locale, msg("mcp.progress.running", { stage: statusName }));
  const message = activityMessage ?? (busy ? stageLabel : statusName === "error" ? formatText(locale, msg("mcp.progress.error")) : formatText(locale, msg("mcp.progress.done")));
  const pct =
    !busy && statusName !== "error"
      ? 100
      : (state.renderPct ??
        (progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0));
  return { progress, pct, message };
}

/**
 * İsteğe bağlı `wait` süresi boyunca bölüm işini izler ve istemci `progressToken` gönderdiyse
 * `state.heartbeatAt` / `state.activity` değişikliklerinden `notifications/progress` bildirimi yollar.
 */
async function waitForEpisodeRun(
  deps: McpServerDeps,
  episodeIds: readonly string[],
  waitSec: number | undefined,
  extra: ProgressExtra,
  locale: MessageLocale,
): Promise<Record<string, unknown> | undefined> {
  if (waitSec === undefined || !Number.isFinite(waitSec) || waitSec <= 0 || episodeIds.length === 0) {
    return undefined;
  }
  const maxWait = deps.maxWaitSec ?? DEFAULT_MAX_WAIT_SEC;
  const boundedWaitSec = Math.min(maxWait, Math.max(0, waitSec));
  const pollMs = Math.max(5, deps.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS);
  const deadline = Date.now() + boundedWaitSec * 1000;
  const token = extra._meta?.progressToken;
  let lastSignature = "";

  for (;;) {
    const snapshots = await Promise.all(
      episodeIds.map(async (id) => {
        const state = await deps.repo.load(id);
        const fileStatus = runStatusOf(state);
        const busy = await deps.jobs.isBusy(id, state, fileStatus.status);
        const live = await resolveLiveEpisodeStatus({
          id,
          state,
          status: { ...fileStatus },
          getJob: deps.jobs.get,
          isBusy: deps.jobs.isBusy,
        });
        const desc = describeEpisodeProgress(state, busy, live.status.status, locale);
        return { id, state, busy, live, ...desc };
      }),
    );

    const anyBusy = snapshots.some((s) => s.busy);
    const avgPct = Math.round(snapshots.reduce((sum, s) => sum + s.pct, 0) / snapshots.length);
    const lead = snapshots.find((s) => s.busy) ?? snapshots[snapshots.length - 1]!;
    const signature = snapshots
      .map((s) => `${s.id}:${s.pct}:${s.state.heartbeatAt ?? ""}:${s.state.activity?.length ?? 0}:${s.live.status.status}:${s.message}`)
      .join("|");

    if (token !== undefined && signature !== lastSignature) {
      lastSignature = signature;
      try {
        await extra.sendNotification({
          method: "notifications/progress",
          params: {
            progressToken: token,
            progress: avgPct,
            total: 100,
            message: redactSecrets(lead.message),
          },
        });
      } catch {
        // İstemci bildirim kanalını kapatsa veya reddetse bile iş sonucu dönmelidir.
      }
    }

    const timedOut = anyBusy && Date.now() >= deadline;
    if (!anyBusy || extra.signal.aborted || timedOut) {
      if (episodeIds.length === 1) {
        const one = snapshots[0]!;
        return {
          waited: true,
          completed: !one.busy,
          timedOut,
          status: one.live.status,
          progress: one.progress,
          waitingFor: one.state.waitingFor ?? null,
          lastError: formatLastError(one.state, locale),
          logs: deps.jobs.recentLogs(one.id),
        };
      }
      return {
        waited: true,
        completed: !anyBusy,
        timedOut,
        episodes: snapshots.map((s) => ({
          episodeId: s.id,
          status: s.live.status,
          progress: s.progress,
          waitingFor: s.state.waitingFor ?? null,
          lastError: formatLastError(s.state, locale),
        })),
      };
    }

    const remaining = deadline - Date.now();
    await sleepWithSignal(Math.min(pollMs, Math.max(1, remaining)), extra.signal);
  }
}

/**
 * Bundan sonra kaydedilen her aracın çağrısını bu oturumun dosyasına yazar (Stüdyo → MCP "Son kullanan"): program adı,
 * araç, zaman, sonuç. Girdi ve cevap yazılmaz; yazılamazsa çağrı etkilenmez.
 */
function recordToolUse(server: McpServer, rootDir: string): void {
  const session = randomUUID();
  const register = server.registerTool.bind(server) as (name: string, config: object, handler: (...args: unknown[]) => unknown) => unknown;
  server.registerTool = ((name: string, config: object, handler: (...args: unknown[]) => unknown) =>
    register(name, config, async (...args: unknown[]) => {
      let ok = false;
      try {
        const result = await handler(...args);
        ok = (result as { isError?: boolean }).isError !== true;
        return result;
      } finally {
        await recordMcpUse(rootDir, session, { client: server.server.getClientVersion()?.name ?? "", tool: name, ok, at: new Date().toISOString() });
      }
    })) as McpServer["registerTool"];
}

/** AI Video Factory MCP sunucusunu oluşturur; Faz 1–4 araçları ile kaynaklarını kaydeder. */
export function createMcpServer(deps: McpServerDeps): McpServer {
  const locale = deps.locale ?? resolveMcpLocale();
  const server = new McpServer({ name: "ai-video-factory", version: readPackageVersion(deps.rootDir) });

  const runTool = <T extends Record<string, unknown>>(fn: () => Promise<T>) => runMcpTool(locale, fn);
  recordToolUse(server, deps.rootDir);

  server.registerTool("dialogue_assist", {
    description: "Compose or revise a dialogue proposal. The result is never saved or applied; LLM usage is billed separately.",
    inputSchema: DialogueAssistSchema.shape,
  }, (args) => runTool(async () => {
    if (!deps.dialogueAssist) throw new LocalizedError(msg("err.dialogue.invalid", { what: "assist" }));
    return { ...await deps.dialogueAssist(args) };
  }));

  server.registerResource(
    "episodes",
    "ys://episodes",
    {
      title: "Episodes",
      description: "List of AI Video Factory episode summaries.",
      mimeType: "application/json",
    },
    async (uri) => {
      const payload = redactValue(await buildEpisodeListPayload(deps));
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
    "episode",
    new ResourceTemplate("ys://episodes/{id}", {
      list: async () => {
        const list = await deps.repo.summaries();
        return {
          resources: list.episodes.map((item) => ({
            uri: `ys://episodes/${item.id}`,
            name: item.id,
            title: redactSecrets(item.title ?? item.input.topic),
            mimeType: "application/json",
          })),
        };
      },
    }),
    {
      title: "Episode Detail",
      description: "Episode summary, gates, draftBelow scenes, publishing package, and costs (without timeline).",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      try {
        /* v8 ignore next */
        const rawId = (Array.isArray(variables.id) ? variables.id[0] : variables.id) ?? "";
        const payload = redactValue(markUnpriced(await buildEpisodeShowPayload(deps, rawId, locale), UNPRICED_LABEL[locale]));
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

  server.registerTool("episode_versions", {
    description: "List saved versions, ready voices and renders without changing the episode.",
    inputSchema: { episodeId: z.string() },
  }, (args) => runTool(async () => {
    assertValidEpisodeId(args.episodeId);
    return { ...await listVersions(deps.store, await deps.repo.load(args.episodeId)) };
  }));

  const versionSchema = { episodeId: z.string(), version: z.number().int().positive() };
  const versionAction = (type: "restore-version" | "pin-version" | "unpin-version" | "use-voice") =>
    (args: { episodeId: string; version: number }) => runTool(async () => {
      await dispatchEpisodeAction(buildActionDeps(deps), args.episodeId, { type, version: args.version });
      return { ok: true, episodeId: args.episodeId };
    });
  server.registerTool("episode_restore_version", { description: "Restore a saved version without production.", inputSchema: versionSchema }, versionAction("restore-version"));
  server.registerTool("episode_pin_version", { description: "Pin a saved version (at most three).", inputSchema: versionSchema }, versionAction("pin-version"));
  server.registerTool("episode_unpin_version", { description: "Unpin a saved version.", inputSchema: versionSchema }, versionAction("unpin-version"));
  server.registerTool("episode_use_voice", { description: "Switch to a compatible ready voice without TTS or rendering; preview approval is needed.", inputSchema: versionSchema }, versionAction("use-voice"));

  server.registerTool(
    "episode_list",
    {
      description: "List episode summaries with optional status, series, or search filters.",
      inputSchema: {
        status: z.string().optional(),
        series: z.string().optional(),
        q: z.string().optional(),
        offset: z.number().optional(),
        limit: z.number().optional(),
      },
    },
    (args) => runTool(() => buildEpisodeListPayload(deps, args)),
  );

  server.registerTool(
    "episode_show",
    {
      description: "Show episode summary, waiting gates, draftBelow scenes, publishing package, and costs (without timeline).",
      inputSchema: {
        episodeId: z.string(),
      },
    },
    (args) => runTool(() => buildEpisodeShowPayload(deps, args.episodeId, locale)),
  );

  server.registerTool(
    "episode_status",
    {
      description: "Read live run status, progress, active run lock, a redacted attempt summary, and recent job logs.",
      inputSchema: {
        episodeId: z.string(),
        logLines: z.number().optional(),
      },
    },
    (args) =>
      runTool(async () => {
        const episodeId = args.episodeId;
        assertValidEpisodeId(episodeId);
        const state = await deps.repo.load(episodeId);
        const fileStatus = runStatusOf(state);
        const lock = await liveLock(deps.store, episodeId);
        const busy = await deps.jobs.isBusy(episodeId, state, fileStatus.status);
        const { status, job } = await resolveLiveEpisodeStatus({
          id: episodeId,
          state,
          status: { ...fileStatus },
          getJob: deps.jobs.get,
          isBusy: deps.jobs.isBusy,
        });
        const progressRaw = progressOf(state);
        const progress = progressRaw ? { ...progressRaw, label: formatText(locale, progressRaw.label) } : null;

        return {
          episodeId,
          status,
          busy,
          progress,
          liveLock: lock ?? null,
          job: job ? { jobId: job.jobId, label: job.label, status: job.status, startedAt: job.startedAt, endedAt: job.endedAt } : null,
          stoppedAt: state.stoppedAt,
          logs: deps.jobs.recentLogs(episodeId, args.logLines),
          attempts: attemptSummary((await jobLog(deps.store, episodeId))?.attempts),
        };
      }),
  );

  server.registerTool(
    "episode_estimate",
    {
      description: "Calculate a free cost and duration estimate matching Studio /api/estimate.",
      inputSchema: {
        kind: z.string().optional(),
        lang: z.string().optional(),
        minutes: z.number().optional(),
        tier: z.string().optional(),
        quality: z.string().optional(),
        look: VideoLook.optional(),
        motionMode: z.string().optional(),
        motionBrief: z.string().optional().describe("With a note, amounts are upper bounds and clipUpperUsd is the clips' share"),
        aiClipRatio: z.number().optional().describe("Share of moving shots when motionMode is mixed, above 0 and up to 1; default 0.2"),
        voiceId: z.string().optional(),
        budgetUsd: z.number().optional(),
        aspect: z.enum(["16:9", "9:16", "1:1"]).optional(),
        vertical: z.boolean().optional(),
        qa: z.boolean().optional(),
        sideViews: z.boolean().optional(),
        reverseViews: z.boolean().optional(),
        setDressing: z.boolean().optional(),
        mode: z.string().optional(),
        count: z.number().optional(),
        batchPrompts: z.array(z.string()).optional(),
        aspectRatio: z.string().optional(),
        characterId: z.string().optional(),
        characterIds: z.array(z.string()).optional(),
        referenceItemIds: z.array(z.string()).optional(),
        providerId: z.string().optional(),
        fallbackProviderIds: z.array(z.string()).optional(),
        agentModels: z.record(z.string(), z.string()).optional(),
      },
    },
    (args) =>
      runTool(async () => {
        const body = args as EstimateRequestBody;
        const context = { ...(await deps.estimateContext()), characterViews: await characterViewCounts(deps.store, body) };
        const result = estimateProduction(body, context);
        return formatEstimatePayload(result, locale);
      }),
  );

  server.registerTool(
    "episode_create",
    {
      description:
        "Create a normal topic-based episode with Studio validation. Does not start production by default (startRun defaults to false; pass startRun: true to start run --until script). Optional wait seconds monitors progress when startRun is true.",
      inputSchema: {
        topic: z.string().optional(),
        lang: z.string().optional(),
        minutes: z.number().optional(),
        tier: z.string().optional(),
        look: VideoLook.optional().describe("animation (key moments move), drawing (vector) or realistic (every shot moves); fills motionMode, style and frame check. An explicit motionMode wins; animation with a photoreal stylePack becomes realistic"),
        motionMode: z.string().optional(),
        motionBrief: z.string().optional().describe("Which shots move and how, up to 300 characters; not for vector videos"),
        aiClipRatio: z.number().optional().describe("Share of moving shots when motionMode is mixed, above 0 and up to 1; default 0.2"),
        voiceId: z.string().optional(),
        styleHint: z.string().optional(),
        customStyleId: z.string().optional(),
        budgetUsd: z.number().optional(),
        vertical: z.boolean().optional(),
        aspect: z.enum(["16:9", "9:16", "1:1"]).optional().describe("Wins over vertical"),
        qa: z.boolean().optional(),
        realism: z.boolean().optional(),
        sideViews: z.boolean().optional(),
        world: z.boolean().optional(),
        reverseViews: z.boolean().optional(),
        setDressing: z.boolean().optional(),
        captions: z.boolean().optional(),
        sfx: z.boolean().optional(),
        music: z.boolean().optional(),
        short: z.boolean().optional(),
        fontChoice: FONT_CHOICE,
        presenter: z.string().optional(),
        bankCast: z.array(z.string()).optional(),
        cardCharacters: z.array(z.string()).optional(),
        sceneImages: z
          .array(z.object({ itemId: z.string(), note: z.string().optional().describe("Where it belongs, up to 200 characters") }))
          .optional()
          .describe("Up to 6 gallery images (ids from gallery_list) that must appear in the video, each filling one shot as it is"),
        lineStyle: z.string().optional(),
        stylePack: z.string().optional(),
        series: z.string().optional(),
        seriesId: z.string().optional().describe("A saved series (series_list): its cast, voices, language, aspect, setting and sound switches are copied into this episode. Needs dialogue; speakers come from its active cast"),
        videoPreset: z.string().optional(),
        providerId: z.string().optional(),
        agentModels: z.record(z.string(), z.string()).optional(),
        projectId: z.string().optional(),
        dialogue: DIALOGUE.optional().describe("A ready dialogue, used word for word (no agent rewrites it): a vector video with 1-4 speakers, each with their own voice. Give scenes, or lines for a single scene; minutes is not read"),
        startRun: z.boolean().optional(),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        const created = await createNormalEpisode(
          buildCreateDeps(deps),
          // Ajan arayüzünde kimseye sorulamaz: her MCP bölümünün yazılı bir sınırı olur.
          { ...args, budgetUsd: args.budgetUsd ?? 20 } as CreateEpisodeBody,
          { startRun: args.startRun === true, maxBudgetUsd: deps.maxBudgetUsd },
        );
        const waitResult =
          created.job !== undefined
            ? await waitForEpisodeRun(deps, [created.id], args.wait, extra as ProgressExtra, locale)
            : undefined;
        const made = await deps.repo.load(created.id);
        const warnings = [await shakyCardWarning(deps.store, { characterIds: args.cardCharacters }), await leftOutMascots(deps.store, made.input)].flatMap((warning) => (warning ? [formatText(locale, warning)] : []));
        return {
          episodeId: created.id,
          workId: created.workId,
          projectId: created.projectId,
          ...(created.job !== undefined ? { job: created.job } : { status: "idle" }),
          ...(warnings.length ? { warnings } : {}),
          ...(waitResult ?? {}),
        };
      }),
  );

  server.registerTool(
    "episode_create_footage",
    {
      description:
        "Create a vertical footage Short from local video/image files inside YS_MCP_ALLOWED_DIRS (startRun defaults to false; pass startRun: true to start run --until script).",
      inputSchema: {
        files: z.array(z.string()),
        topic: z.string().optional(),
        lang: z.string().optional(),
        targetSec: z.number().optional(),
        overlays: z.array(z.string()).optional(),
        narration: z.boolean().optional(),
        transcribe: z.boolean().optional(),
        tier: z.string().optional(),
        budgetUsd: z.number().optional(),
        voiceId: z.string().optional(),
        captions: z.boolean().optional(),
        sfx: z.boolean().optional(),
        music: z.boolean().optional(),
        fontChoice: FONT_CHOICE,
        projectId: z.string().optional(),
        startRun: z.boolean().optional(),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        const budget = Number(args.budgetUsd ?? 5);
        if (deps.maxBudgetUsd !== undefined && Number.isFinite(budget) && budget > deps.maxBudgetUsd) {
          throw new LocalizedError(msg("api.budget.exceedsMax", { max: deps.maxBudgetUsd }));
        }
        if (!args.files.length) throw new LocalizedError(msg("api.footage.uploads"));
        const uploads = await importLocalFootageFiles(deps.store, args.files, deps.allowedDirs ?? [], {
          maxCount: 20,
        });
        const created = await createFootageEpisode(
          buildCreateDeps(deps),
          {
            topic: args.topic,
            lang: args.lang,
            tier: args.tier,
            budgetUsd: budget,
            voiceId: args.voiceId,
            captions: args.captions,
            sfx: args.sfx,
            music: args.music,
            fontChoice: args.fontChoice,
            projectId: args.projectId,
            footage: {
              uploads: uploads.map((u) => ({ key: u.key, name: u.name })),
              sec: args.targetSec,
              narration: args.narration,
              transcribe: args.transcribe,
              texts: args.overlays,
            },
          },
          { startRun: args.startRun === true, maxBudgetUsd: deps.maxBudgetUsd },
        );
        const waitResult =
          created.job !== undefined
            ? await waitForEpisodeRun(deps, [created.id], args.wait, extra as ProgressExtra, locale)
            : undefined;
        return {
          episodeId: created.id,
          workId: created.workId,
          projectId: created.projectId,
          uploads: uploads.map((u) => ({ key: u.key, name: u.name, size: u.size })),
          ...(created.job !== undefined ? { job: created.job } : { status: "idle" }),
          ...(waitResult ?? {}),
        };
      }),
  );

  server.registerTool(
    "episode_create_motion",
    {
      description:
        "Create a motion-graphics film episode with optional local image assets inside YS_MCP_ALLOWED_DIRS (startRun defaults to false; pass startRun: true to start run --until script).",
      inputSchema: {
        topic: z.string().optional(),
        brief: z.string().optional(),
        sec: z.number().optional(),
        vertical: z.boolean().optional(),
        colors: z.array(z.string()).optional(),
        assets: z.array(z.string()).optional(),
        narration: z.boolean().optional(),
        lang: z.string().optional(),
        tier: z.string().optional(),
        budgetUsd: z.number().optional(),
        voiceId: z.string().optional(),
        captions: z.boolean().optional(),
        sfx: z.boolean().optional(),
        music: z.boolean().optional(),
        fontChoice: FONT_CHOICE,
        projectId: z.string().optional(),
        startRun: z.boolean().optional(),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        const topic = args.topic ?? args.brief;
        const budget = Number(args.budgetUsd ?? 5);
        if (deps.maxBudgetUsd !== undefined && Number.isFinite(budget) && budget > deps.maxBudgetUsd) {
          throw new LocalizedError(msg("api.budget.exceedsMax", { max: deps.maxBudgetUsd }));
        }
        const uploads = args.assets?.length
          ? await importLocalFootageFiles(deps.store, args.assets, deps.allowedDirs ?? [], {
              imagesOnly: true,
              maxCount: MOTION.images,
            })
          : [];
        const created = await createMotionEpisode(
          buildCreateDeps(deps),
          {
            topic,
            lang: args.lang,
            tier: args.tier,
            budgetUsd: budget,
            voiceId: args.voiceId,
            captions: args.captions,
            sfx: args.sfx,
            music: args.music,
            fontChoice: args.fontChoice,
            projectId: args.projectId,
            motion: {
              uploads: uploads.map((u) => ({ key: u.key, name: u.name })),
              sec: args.sec,
              vertical: args.vertical,
              colors: args.colors,
              narration: args.narration,
            },
          },
          { startRun: args.startRun === true, maxBudgetUsd: deps.maxBudgetUsd },
        );
        const waitResult =
          created.job !== undefined
            ? await waitForEpisodeRun(deps, [created.id], args.wait, extra as ProgressExtra, locale)
            : undefined;
        return {
          episodeId: created.id,
          workId: created.workId,
          projectId: created.projectId,
          ...(uploads.length ? { uploads: uploads.map((u) => ({ key: u.key, name: u.name, size: u.size })) } : {}),
          ...(created.job !== undefined ? { job: created.job } : { status: "idle" }),
          ...(waitResult ?? {}),
        };
      }),
  );

  server.registerTool(
    "episode_create_youtube",
    {
      description:
        "Create a YouTube analysis episode (requires rightsConfirmed: true; startRun defaults to false, pass startRun: true to start analysis).",
      inputSchema: {
        url: z.string(),
        rightsConfirmed: z.boolean(),
        count: z.number().optional(),
        minSec: z.number().optional(),
        maxSec: z.number().optional(),
        transcribe: z.boolean().optional(),
        topic: z.string().optional(),
        lang: z.string().optional(),
        tier: z.string().optional(),
        budgetUsd: z.number().optional(),
        captions: z.boolean().optional(),
        sfx: z.boolean().optional(),
        music: z.boolean().optional(),
        projectId: z.string().optional(),
        startRun: z.boolean().optional(),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        const created = await createYoutubeEpisode(
          buildCreateDeps(deps),
          {
            topic: args.topic,
            lang: args.lang,
            tier: args.tier,
            budgetUsd: args.budgetUsd ?? 5,
            captions: args.captions,
            sfx: args.sfx,
            music: args.music,
            projectId: args.projectId,
            youtube: {
              url: args.url,
              count: args.count,
              minSec: args.minSec,
              maxSec: args.maxSec,
              transcribe: args.transcribe,
              rights: args.rightsConfirmed === true,
            },
          },
          { startRun: args.startRun === true, maxBudgetUsd: deps.maxBudgetUsd },
        );
        const waitResult =
          created.job !== undefined
            ? await waitForEpisodeRun(deps, [created.id], args.wait, extra as ProgressExtra, locale)
            : undefined;
        return {
          episodeId: created.id,
          workId: created.workId,
          projectId: created.projectId,
          ...(created.job !== undefined ? { job: created.job } : { status: "idle" }),
          ...(waitResult ?? {}),
        };
      }),
  );

  server.registerTool(
    "episode_make_shorts",
    {
      description:
        "Create vertical Short episodes from selected candidates of a YouTube analysis episode (startRun defaults to false unless startRun: true and review is false).",
      inputSchema: {
        episodeId: z.string(),
        candidates: z.array(z.string()),
        review: z.boolean().optional(),
        music: z.boolean().optional(),
        startRun: z.boolean().optional(),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        const res = await makeYoutubeShorts(
          {
            store: deps.store,
            repo: deps.repo,
            isBusy: deps.jobs.isBusy,
            startJob: (episodeId, label, cliArgs) => deps.jobs.start(episodeId, label, cliArgs),
          },
          {
            episodeId: args.episodeId,
            candidates: args.candidates,
            review: args.review,
            music: args.music,
            startRun: args.startRun === true,
            maxBudgetUsd: deps.maxBudgetUsd,
          },
        );
        const waitResult =
          res.jobs.length > 0
            ? await waitForEpisodeRun(deps, res.ids, args.wait, extra as ProgressExtra, locale)
            : undefined;
        return {
          ...res,
          ...(waitResult ?? {}),
        };
      }),
  );

  server.registerTool(
    "episode_run",
    {
      description:
        "Start a detached pipeline run for an episode (supporting until/from/only stage filters); refuses if busy. Optional wait seconds polls and emits notifications/progress.",
      inputSchema: {
        episodeId: z.string(),
        until: z.string().optional(),
        from: z.string().optional(),
        only: z.string().optional(),
        providerId: z.string().optional().describe("image-to-video service for this episode's clips"),
        agentModels: z.record(z.string(), z.string()).optional().describe("agent role -> model, added to the episode's own choice"),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        const episodeId = args.episodeId;
        assertValidEpisodeId(episodeId);
        const until = args.until !== undefined ? parseStageName(args.until) : undefined;
        const from = args.from !== undefined ? parseStageName(args.from) : undefined;
        const only = args.only !== undefined ? parseStageName(args.only) : undefined;
        const state = await deps.repo.load(episodeId);
        const cliArgs = [
          "episode",
          "run",
          episodeId,
          ...(until ? ["--until", until] : []),
          ...(from ? ["--from", from] : []),
          ...(only ? ["--only", only] : []),
          ...(await retryUnknownArgs(deps.store, episodeId)),
        ];
        const job = await deps.jobs.start(
          episodeId,
          until === "script" ? "job.script" : "job.resume",
          cliArgs,
          { heartbeatAt: state.heartbeatAt, fileStatus: runStatusOf(state).status },
          // Süren bölümün girdisi değiştirilmez: seçim, başlatma hakkı alındıktan sonra yazılır.
          args.providerId !== undefined || args.agentModels !== undefined
            ? () => applyModelChoice({ repo: deps.repo, providers: deps.providers }, episodeId, args)
            : undefined,
        );
        const waitResult = await waitForEpisodeRun(deps, [episodeId], args.wait, extra as ProgressExtra, locale);
        return { ...job, ...(waitResult ?? {}) };
      }),
  );

  server.registerTool(
    "episode_approve",
    {
      description:
        "Select a concept candidate and/or approve a gate (script, concept, preview). Requires force: true when draftBelow scenes exist on preview.",
      inputSchema: {
        episodeId: z.string(),
        gate: z.string().optional(),
        entityId: z.string().optional(),
        index: z.number().optional(),
        force: z.boolean().optional(),
        startRun: z.boolean().optional(),
        wait: z.number().optional(),
        seen: z.string().optional().describe("gateDigests[gate] from episode_show, read before you looked: refused if that content changed. Without it the current record is approved"),
      },
    },
    (args, extra) =>
      runTool(async () => {
        const result = await approveEpisodeGate(
          {
            repo: deps.repo,
            isBusy: deps.jobs.isBusy,
            startJob: (episodeId, label, cliArgs) => deps.jobs.start(episodeId, label, cliArgs),
          },
          {
            episodeId: args.episodeId,
            gate: args.gate,
            entityId: args.entityId,
            index: args.index,
            force: args.force,
            startRun: args.startRun,
            seen: args.seen,
          },
        );
        const waitResult =
          result.job !== undefined
            ? await waitForEpisodeRun(deps, [args.episodeId], args.wait, extra as ProgressExtra, locale)
            : undefined;
        return { ...result, ...(waitResult ?? {}) };
      }),
  );

  server.registerTool(
    "episode_replan",
    {
      description: "Re-create vector shots with a producer note via dispatchEpisodeAction and run the episode.",
      inputSchema: {
        episodeId: z.string(),
        shotIds: z.array(z.string()),
        note: z.string(),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        if (!args.shotIds.length) throw new LocalizedError(msg("mcp.action.badShots"));
        await dispatchEpisodeAction(buildActionDeps(deps), args.episodeId, {
          type: "replan",
          shotIds: args.shotIds,
          note: args.note,
        });
        const job = deps.jobs.get(args.episodeId);
        const waitResult = await waitForEpisodeRun(deps, [args.episodeId], args.wait, extra as ProgressExtra, locale);
        return { ok: true, episodeId: args.episodeId, job, ...(waitResult ?? {}) };
      }),
  );

  server.registerTool(
    "episode_redraw",
    {
      description: "Redraw selected shots with a new seed and run the episode. note (max 300 characters, animated/mixed/still episodes only; use episode_replan for vector) tells what should change. moving true/false instead makes the shots moving or still without redrawing them; a new clip may be paid and waits for cost approval above the approved amount. note and moving cannot be combined.",
      inputSchema: {
        episodeId: z.string(),
        shotIds: z.array(z.string()),
        note: z.string().max(300).optional(),
        moving: z.boolean().optional(),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        if (!args.shotIds.length) throw new LocalizedError(msg("mcp.action.badShots"));
        if (args.moving !== undefined && args.note !== undefined) throw new LocalizedError(msg("mcp.action.noteAndMoving"));
        await dispatchEpisodeAction(buildActionDeps(deps), args.episodeId, args.moving === undefined
          ? { type: "redraw", shotIds: args.shotIds, note: args.note }
          : { type: "set-shot-motion", shotIds: args.shotIds, moving: args.moving });
        const job = deps.jobs.get(args.episodeId);
        const waitResult = await waitForEpisodeRun(deps, [args.episodeId], args.wait, extra as ProgressExtra, locale);
        return { ok: true, episodeId: args.episodeId, job, ...(waitResult ?? {}) };
      }),
  );

  server.registerTool(
    "episode_redraw_cast",
    {
      description: "Cast stop (before concept approval): redraw one cast member only, a person, place or thing, by its cast id (cast and props ids in episode_show); note (max 300 characters) tells what should change. Runs the episode up to the cast stop. A saved library drawing is never changed in place.",
      inputSchema: {
        episodeId: z.string(),
        castId: z.string(),
        note: z.string().max(300).optional(),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        await dispatchEpisodeAction(buildActionDeps(deps), args.episodeId, { type: "redraw-cast", castId: args.castId, note: args.note });
        const job = deps.jobs.get(args.episodeId);
        const waitResult = await waitForEpisodeRun(deps, [args.episodeId], args.wait, extra as ProgressExtra, locale);
        return { ok: true, episodeId: args.episodeId, job, ...(waitResult ?? {}) };
      }),
  );

  server.registerTool(
    "episode_add_cast",
    {
      description: "Cast stop (before concept approval): add a missing person, place or thing (kind with name and description), or a saved character (kind character with characterId for realistic videos, or key, a library drawing, for drawn videos). The director must show it in at least one shot. Only the new member is drawn; a saved character is not drawn again.",
      inputSchema: {
        episodeId: z.string(),
        kind: z.enum([...CAST_ADD_KINDS, "character"]),
        name: z.string().max(CAST_NAME_MAX).optional(),
        description: z.string().max(CAST_DESCRIPTION_MAX).optional(),
        characterId: z.string().optional(),
        key: z.string().optional(),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        const { episodeId, wait, ...add } = args;
        await dispatchEpisodeAction(buildActionDeps(deps), episodeId, { type: "add-cast", ...add });
        const job = deps.jobs.get(episodeId);
        const waitResult = await waitForEpisodeRun(deps, [episodeId], wait, extra as ProgressExtra, locale);
        return { ok: true, episodeId, job, ...(waitResult ?? {}) };
      }),
  );

  server.registerTool(
    "episode_set_voice",
    {
      description:
        "Change the narration voice of an episode in place. providerId is a voice service and model id (e.g. elevenlabs:tts, openai:<instance>:<model>); omit it for the automatic order of Settings. The shot plan and drawings are kept and re-timed. Set copy to create a separate episode instead. The chosen service is never replaced by another one. A paid or unpriced service still asks for spending approval in Studio or the CLI.",
      inputSchema: {
        episodeId: z.string(),
        providerId: z.string().optional(),
        voiceId: z.string().optional().describe("voice name or id of that service; omit for the service's default voice"),
        speaker: z.string().optional().describe("Dialogue videos only, and required there: the speaker id whose voice changes"),
        copy: z.boolean().optional().describe("create a separate episode instead"),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        assertValidEpisodeId(args.episodeId);
        const result = await dispatchEpisodeAction(buildActionDeps(deps), args.episodeId, {
          type: args.copy ? "copy-voice" : "set-voice",
          // Servis verilmemesi "Otomatik" demektir; boş istek sayılmasın.
          providerId: args.providerId ?? "",
          voiceId: args.voiceId,
          speaker: args.speaker,
        });
        const episodeId = result.ids?.[0] ?? args.episodeId;
        const job = deps.jobs.get(episodeId);
        const waitResult = await waitForEpisodeRun(deps, [episodeId], args.wait, extra as ProgressExtra, locale);
        return { ok: true, episodeId, copied: Boolean(args.copy), job, ...(waitResult ?? {}) };
      }),
  );

  server.registerTool(
    "episode_discard_change",
    {
      description:
        "Give up a change that has not reached the draft (e.g. a failed voice change) and go back to the last working draft, as episode_show marks with keptDraft. Starts no production and brings back no spending approval.",
      inputSchema: { episodeId: z.string() },
    },
    (args) =>
      runTool(async () => {
        assertValidEpisodeId(args.episodeId);
        await dispatchEpisodeAction(buildActionDeps(deps), args.episodeId, { type: "discard-change" });
        return { ok: true, episodeId: args.episodeId };
      }),
  );

  server.registerTool(
    "episode_edit_narration",
    {
      description: "Edit a scene's narration before script approval via dispatchEpisodeAction. In a dialogue video pass lineId: narration is then that line's new text (speaker and note can change too).",
      inputSchema: {
        episodeId: z.string(),
        sceneId: z.string(),
        narration: z.string().optional(),
        lineId: z.string().optional().describe("Dialogue videos: the line to edit"),
        speaker: z.string().optional().describe("With lineId: the speaker id who says the line"),
        note: z.string().optional().describe("With lineId: the producer's meaning note; empty removes it. Never spoken or shown in the video"),
        fingerprint: z.string().optional(),
      },
    },
    (args) =>
      runTool(async () => {
        await dispatchEpisodeAction(
          buildActionDeps(deps),
          args.episodeId,
          args.lineId === undefined
            ? { type: "edit-narration", sceneId: args.sceneId, narration: args.narration ?? "", fingerprint: args.fingerprint }
            : { type: "edit-line", sceneId: args.sceneId, lineId: args.lineId, text: args.narration, speaker: args.speaker, note: args.note },
        );
        return { ok: true, episodeId: args.episodeId, sceneId: args.sceneId };
      }),
  );

  server.registerTool(
    "episode_rewrite_script",
    {
      description: "Rewrite the episode script using gathered sources via dispatchEpisodeAction. With a note the writer starts from the current script and applies the note; approvals reopen and manual narration edits are replaced.",
      inputSchema: {
        episodeId: z.string(),
        note: z.string().max(600).optional(),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        await dispatchEpisodeAction(buildActionDeps(deps), args.episodeId, { type: "rewrite-script", ...(args.note === undefined ? {} : { note: args.note }) });
        const job = deps.jobs.get(args.episodeId);
        const waitResult = await waitForEpisodeRun(deps, [args.episodeId], args.wait, extra as ProgressExtra, locale);
        return { ok: true, episodeId: args.episodeId, job, ...(waitResult ?? {}) };
      }),
  );

  server.registerTool(
    "episode_set_lang",
    {
      description: "Change a topic video's language via dispatchEpisodeAction: the story stays, the script is written again in the new language and the run stops at the script gate. Works only until the script is approved; after that it is refused and nothing changes. Manual narration edits are dropped; manual pronunciations stay. Same language: nothing changes.",
      inputSchema: {
        episodeId: z.string(),
        lang: z.enum(VIDEO_PROJECT_LANGS),
        wait: z.number().optional(),
      },
    },
    (args, extra) =>
      runTool(async () => {
        await dispatchEpisodeAction(buildActionDeps(deps), args.episodeId, { type: "set-lang", lang: args.lang });
        const job = deps.jobs.get(args.episodeId);
        const waitResult = await waitForEpisodeRun(deps, [args.episodeId], args.wait, extra as ProgressExtra, locale);
        return { ok: true, episodeId: args.episodeId, job, ...(waitResult ?? {}) };
      }),
  );

  server.registerTool(
    "episode_set_options",
    {
      description: "Toggle episode options (captions, sfx, music, short, world) and change fonts via dispatchEpisodeAction. fontChoice keeps what it omits; an empty name returns that role to the style default.",
      inputSchema: {
        episodeId: z.string(),
        captions: z.boolean().optional(),
        sfx: z.boolean().optional(),
        music: z.boolean().optional(),
        short: z.boolean().optional(),
        world: z.boolean().optional(),
        fontChoice: FONT_CHOICE,
      },
    },
    (args) =>
      runTool(async () => {
        const updates: EpisodeAction[] = [];
        // Yazı tipi önce: indirilemiyorsa hiçbir ayar değişmeden durulur. Verilmeyen rol şimdiki yüzünde kalır.
        if (args.fontChoice) {
          const { fonts } = await deps.repo.load(args.episodeId);
          const merged = { heading: fonts?.heading?.id, body: fonts?.body?.id, ...args.fontChoice };
          updates.push({ type: "set-fonts", fontChoice: { ...(merged.heading ? { heading: merged.heading } : {}), ...(merged.body ? { body: merged.body } : {}), ...(merged.captionLook ? { captionLook: merged.captionLook } : {}) } });
        }
        if (args.captions !== undefined) updates.push({ type: "set-captions", enabled: args.captions });
        if (args.sfx !== undefined) updates.push({ type: "set-sfx", enabled: args.sfx });
        if (args.music !== undefined) updates.push({ type: "set-music", enabled: args.music });
        if (args.short !== undefined) updates.push({ type: "set-short", enabled: args.short });
        if (args.world !== undefined) updates.push({ type: "set-world", enabled: args.world });
        if (!updates.length) throw new LocalizedError(msg("mcp.options.empty"));
        const actionDeps = buildActionDeps(deps);
        for (const action of updates) {
          await dispatchEpisodeAction(actionDeps, args.episodeId, action);
        }
        const state = await deps.repo.load(args.episodeId);
        return {
          ok: true,
          episodeId: args.episodeId,
          options: {
            captions: state.input.captions !== false,
            sfx: state.input.sfx !== false,
            music: state.input.music !== false,
            short: state.input.short !== false,
            world: state.input.world === true,
            fonts: state.fonts ? { heading: state.fonts.heading?.family ?? null, body: state.fonts.body?.family ?? null, captionLook: state.fonts.captionLook } : null,
          },
        };
      }),
  );

  server.registerTool(
    "episode_delete",
    {
      description: "Delete an episode, its local render directory, and linked video works; refuses if busy.",
      inputSchema: {
        episodeId: z.string(),
      },
    },
    (args) =>
      runTool(async () => {
        await deleteEpisodeById(
          {
            store: deps.store,
            repo: deps.repo,
            workDirOf: deps.workDirOf,
            forgetJob: deps.jobs.forget,
            isBusy: deps.jobs.isBusy,
          },
          args.episodeId,
        );
        return { ok: true, episodeId: args.episodeId };
      }),
  );

  server.registerTool(
    "episode_cancel",
    {
      description: "Cancel a running CLI job started by this MCP server via cancelCliJob.",
      inputSchema: {
        episodeId: z.string(),
      },
    },
    (args) =>
      runTool(async () => {
        const before = deps.jobs.get(args.episodeId);
        await dispatchEpisodeAction(buildActionDeps(deps), args.episodeId, { type: "cancel" });
        const after = deps.jobs.get(args.episodeId) ?? null;
        return {
          ok: true,
          episodeId: args.episodeId,
          cancelled: before?.status === "running",
          job: after,
        };
      }),
  );

  server.registerTool(
    "episode_get_image",
    {
      description:
        "Return an episode still, preview, thumbnail, keyframe, or concept image as MCP image content (base64 PNG/JPEG/WebP). Validates store key ownership and size cap.",
      inputSchema: {
        episodeId: z.string(),
        key: z.string().optional(),
        kind: z.enum(["thumbnail", "still", "preview", "keyframe", "concept"]).optional(),
        shotId: z.string().optional(),
        entityId: z.string().optional(),
        index: z.number().optional(),
      },
    },
    async (args) => {
      try {
        const image = await getEpisodeImage(
          { store: deps.store, repo: deps.repo, rootDir: deps.rootDir, workDirOf: deps.workDirOf },
          {
            episodeId: args.episodeId,
            key: args.key,
            kind: args.kind,
            shotId: args.shotId,
            entityId: args.entityId,
            index: args.index,
            maxBytes: deps.maxImageBytes ?? MAX_MCP_IMAGE_BYTES,
          },
        );
        return {
          content: [{ type: "image" as const, data: image.data, mimeType: image.mimeType }],
          structuredContent: {
            episodeId: image.episodeId,
            key: redactSecrets(image.key),
            mimeType: image.mimeType,
            byteLength: image.byteLength,
          },
        };
      } catch (e) {
        return formatToolError(e, locale);
      }
    },
  );

  server.registerTool(
    "episode_outputs",
    {
      description: "Return absolute output paths (mp4, short, thumbnail, srt) and redacted publishing package text (no base64 video).",
      inputSchema: {
        episodeId: z.string(),
      },
    },
    (args) =>
      runTool(async () => {
        const result = await getEpisodeOutputs(
          { repo: deps.repo, rootDir: deps.rootDir, workDirOf: deps.workDirOf },
          args.episodeId,
        );
        return { ...result };
      }),
  );

  registerPhase3ToolsAndResources(server, deps, locale);
  registerPhase4Tools(server, deps, locale);

  return server;
}
