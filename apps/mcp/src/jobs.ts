import { LocalizedError, msg, redactSecrets } from "@ys/core";
import {
  cancelCliJob,
  checkEpisodeBusy,
  spawnCliJob,
  toCliJobView,
  type CliJob,
  type CliJobView,
  type SpawnFn,
} from "@ys/pipeline/service";
import type { AssetStore } from "@ys/storage";

export interface McpJobStartResult {
  jobId: string;
  episodeId: string;
  status: "running";
}

export interface McpJobRunner {
  start(
    episodeId: string,
    label: string,
    args: string[],
    busyState?: { heartbeatAt?: string; fileStatus: string },
  ): Promise<McpJobStartResult>;
  get(episodeId: string): CliJobView | undefined;
  isBusy(episodeId: string, state: { heartbeatAt?: string }, fileStatus: string): Promise<boolean>;
  cancel(episodeId: string): void;
  forget(episodeId: string): void;
  recentLogs(episodeId: string, limit?: number): string[];
}

export interface CreateJobRunnerOptions {
  rootDir: string;
  store: AssetStore;
  dotenvLoadedKeys?: ReadonlySet<string>;
  spawnImpl?: SpawnFn;
}

/**
 * MCP sunucusunun başlattığı uzun CLI işlerini yönetir.
 * Stüdyo ile aynı süreç temizliği, ayrık başlatma (`detached`) ve çalışma kilidi kurallarını paylaşır.
 */
export function createJobRunner(options: CreateJobRunnerOptions): McpJobRunner {
  const jobs = new Map<string, CliJob>();

  const isBusy = async (episodeId: string, state: { heartbeatAt?: string }, fileStatus: string): Promise<boolean> =>
    checkEpisodeBusy({
      store: options.store,
      episodeId,
      state,
      fileStatus,
      job: jobs.get(episodeId),
    });

  return {
    async start(episodeId, label, args, busyState) {
      const current = jobs.get(episodeId);
      if (current?.status === "running") {
        throw new LocalizedError(msg("api.busy"));
      }
      if (busyState && await isBusy(episodeId, { heartbeatAt: busyState.heartbeatAt }, busyState.fileStatus)) {
        throw new LocalizedError(msg("api.busy"));
      }

      const job = spawnCliJob({
        rootDir: options.rootDir,
        store: options.store,
        episodeId,
        label,
        args,
        dotenvLoadedKeys: options.dotenvLoadedKeys,
        spawnImpl: options.spawnImpl,
      });
      jobs.set(episodeId, job);
      return { jobId: job.jobId, episodeId, status: "running" };
    },

    get(episodeId) {
      const job = jobs.get(episodeId);
      return job && toCliJobView(job);
    },

    isBusy,

    cancel(episodeId) {
      cancelCliJob(jobs.get(episodeId));
    },

    forget(episodeId) {
      jobs.delete(episodeId);
    },

    recentLogs(episodeId, limit = 50) {
      const job = jobs.get(episodeId);
      if (!job) return [];
      const count = Math.max(1, Math.min(400, Math.trunc(limit)));
      return job.log.slice(-count).map((line) => redactSecrets(line));
    },
  };
}
