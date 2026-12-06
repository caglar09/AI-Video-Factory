import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  formatText,
  isLocalizedError,
  redactSecrets,
  setRuntimeEnv,
  type MessageLocale,
} from "@ys/core";
import { createDb, DbCostLedger } from "@ys/db";
import {
  createProvidersFromEnv,
  groupCosts,
  JsonlLedger,
  measuredLatency,
  mediaSpentMicros,
  type CostEntry,
  type CostLedger,
  type ProviderAdapter,
} from "@ys/media-gateway";
import {
  draftBelow,
  EpisodeRepo,
  liveLock,
  loadAgentSettings,
  loadDotenvInto,
  progressOf,
  resolveEffectiveEnvSync,
  runStatusOf,
  summarizeEpisode,
  summaryStatus,
  type EpisodeEstimate,
  type EstimateContext,
  type MotionMode,
} from "@ys/pipeline/light";
import {
  approveEpisodeGate,
  assertValidEpisodeId,
  createNormalEpisode,
  estimateProduction,
  getEpisodeOutputs,
  parseStageName,
  resolveLiveEpisodeStatus,
  type CreateEpisodeBody,
  type EstimateRequestBody,
} from "@ys/pipeline/service";
import { createStoreFromEnv, type AssetStore } from "@ys/storage";
import { createJobRunner, type McpJobRunner } from "./jobs.ts";

export interface McpServerDeps {
  rootDir: string;
  store: AssetStore;
  repo: EpisodeRepo;
  ledgerSnapshot: () => Promise<{ entries: CostEntry[]; revision: string }>;
  estimateContext: (entries?: readonly CostEntry[]) => Promise<EstimateContext>;
  providers: readonly ProviderAdapter[];
  jobs: McpJobRunner;
  workDirOf: (episodeId: string) => string;
  locale?: MessageLocale;
  maxBudgetUsd?: number;
}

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

function redactValue(value: unknown): unknown {
  if (typeof value === "string") return redactSecrets(value);
  if (Array.isArray(value)) return value.map(redactValue);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) out[key] = redactValue(item);
    }
    return out;
  }
  return value;
}

function formatToolError(err: unknown, locale: MessageLocale) {
  const code = isLocalizedError(err) ? err.text.key : "err.unknown";
  const raw = isLocalizedError(err)
    ? formatText(locale, err.text)
    : err instanceof Error
      ? err.message
      : String(err);
  const text = redactSecrets(raw);
  return {
    isError: true as const,
    content: [{ type: "text" as const, text }],
    structuredContent: { code, error: text },
  };
}

function formatToolResult<T extends Record<string, unknown>>(data: T) {
  const clean = redactValue(data) as Record<string, unknown>;
  return {
    content: [{ type: "text" as const, text: JSON.stringify(clean, null, 2) }],
    structuredContent: clean,
  };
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
    const [{ models }, list] = await Promise.all([
      loadAgentSettings(store),
      entries ? Promise.resolve(entries) : ledger.list(),
    ]);
    return { providers, latency: measuredLatency(list), models };
  };

  return {
    rootDir,
    store,
    repo: new EpisodeRepo(store),
    ledgerSnapshot,
    estimateContext,
    providers,
    jobs: createJobRunner({ rootDir, store, dotenvLoadedKeys: loadedKeys }),
    workDirOf: (episodeId) => join(rootDir, ".data", "episodes", episodeId),
    locale: resolveMcpLocale(envCopy.YS_MCP_LOCALE),
    maxBudgetUsd: resolveMaxBudgetUsd(baseEnv.YS_MCP_MAX_BUDGET_USD),
  };
}

function formatEstimatePayload(
  raw: ReturnType<typeof estimateProduction>,
  locale: MessageLocale,
): Record<string, unknown> {
  if ("capability" in raw) return raw as unknown as Record<string, unknown>;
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
      })),
      warnings: est.warnings.map((w) => formatText(locale, w)),
    };
  }
  return { estimates: modes };
}

/** AI Video Factory MCP sunucusunu oluşturur ve Faz 1 araçlarını kaydeder. */
export function createMcpServer(deps: McpServerDeps): McpServer {
  const locale = deps.locale ?? resolveMcpLocale();
  const server = new McpServer({ name: "ai-video-factory", version: readPackageVersion(deps.rootDir) });

  const runTool = async <T extends Record<string, unknown>>(fn: () => Promise<T>) => {
    try {
      return formatToolResult(await fn());
    } catch (e) {
      return formatToolError(e, locale);
    }
  };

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
    (args) =>
      runTool(async () => {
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
      }),
  );

  server.registerTool(
    "episode_show",
    {
      description: "Show episode summary, waiting gates, draftBelow scenes, publishing package, and costs (without timeline).",
      inputSchema: {
        episodeId: z.string(),
      },
    },
    (args) =>
      runTool(async () => {
        const episodeId = args.episodeId;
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
        const claudeUsd =
          entries.filter((e) => e.capability === "llm" && !e.cacheHit).reduce((n, e) => n + e.estimateMicros, 0) /
          1_000_000;

        return {
          summary,
          status,
          job: job ? { jobId: job.jobId, label: job.label, status: job.status, startedAt: job.startedAt, endedAt: job.endedAt } : null,
          waitingFor: state.waitingFor ?? null,
          waitingGates: state.waitingFor ? [state.waitingFor] : [],
          approvals: state.approvals ?? {},
          draftBelow: below,
          package: state.package ?? null,
          lastError: state.lastError
            ? {
                stage: state.lastError.stage,
                at: state.lastError.at,
                message: state.lastError.text ? formatText(locale, state.lastError.text) : state.lastError.message,
              }
            : null,
          costs: {
            budgetUsd: state.input.budgetUsd,
            spentUsd,
            claudeUsd,
            agentCostUsd: state.agentCostUsd,
            byStage: groupCosts(entries, (e) => e.stage ?? "—"),
            byProvider: groupCosts(entries, (e) => e.providerId),
          },
        };
      }),
  );

  server.registerTool(
    "episode_status",
    {
      description: "Read live run status, progress, active run lock, and recent redacted logs of jobs started by this server.",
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
          logs: deps.jobs.recentLogs(episodeId, args.logLines),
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
        motionMode: z.string().optional(),
        voiceId: z.string().optional(),
        budgetUsd: z.number().optional(),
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
        agentModels: z.record(z.string(), z.string()).optional(),
      },
    },
    (args) =>
      runTool(async () => {
        const result = estimateProduction(args as EstimateRequestBody, await deps.estimateContext());
        return formatEstimatePayload(result, locale);
      }),
  );

  server.registerTool(
    "episode_create",
    {
      description:
        "Create a normal topic-based episode with Studio validation. Does not start production by default (startRun defaults to false; pass startRun: true to start run --until script).",
      inputSchema: {
        topic: z.string().optional(),
        lang: z.string().optional(),
        minutes: z.number().optional(),
        tier: z.string().optional(),
        motionMode: z.string().optional(),
        voiceId: z.string().optional(),
        styleHint: z.string().optional(),
        customStyleId: z.string().optional(),
        budgetUsd: z.number().optional(),
        vertical: z.boolean().optional(),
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
        presenter: z.string().optional(),
        bankCast: z.array(z.string()).optional(),
        lineStyle: z.string().optional(),
        stylePack: z.string().optional(),
        series: z.string().optional(),
        videoPreset: z.string().optional(),
        providerId: z.string().optional(),
        agentModels: z.record(z.string(), z.string()).optional(),
        projectId: z.string().optional(),
        startRun: z.boolean().optional(),
      },
    },
    (args) =>
      runTool(async () => {
        const created = await createNormalEpisode(
          {
            store: deps.store,
            repo: deps.repo,
            providers: deps.providers,
            startJob: (episodeId, label, cliArgs) => deps.jobs.start(episodeId, label, cliArgs),
          },
          args as CreateEpisodeBody,
          { startRun: args.startRun === true, maxBudgetUsd: deps.maxBudgetUsd },
        );
        return {
          episodeId: created.id,
          workId: created.workId,
          projectId: created.projectId,
          ...(created.job !== undefined ? { job: created.job } : { status: "idle" }),
        };
      }),
  );

  server.registerTool(
    "episode_run",
    {
      description: "Start a detached pipeline run for an episode (supporting until/from/only stage filters); refuses if busy.",
      inputSchema: {
        episodeId: z.string(),
        until: z.string().optional(),
        from: z.string().optional(),
        only: z.string().optional(),
      },
    },
    (args) =>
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
        ];
        const job = await deps.jobs.start(
          episodeId,
          until === "script" ? "job.script" : "job.resume",
          cliArgs,
          { heartbeatAt: state.heartbeatAt, fileStatus: runStatusOf(state).status },
        );
        return { ...job };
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
      },
    },
    (args) =>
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
          },
        );
        return { ...result };
      }),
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

  return server;
}
