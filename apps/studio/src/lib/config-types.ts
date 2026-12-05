import type { ConfigFieldKey, ConfigSource, ExecPathKey, SecretKey } from "@ys/core";
import type { ComfyWorkflowSlotStatus, ExecCandidate } from "@ys/pipeline/light";

export interface SecretStatus {
  configured: boolean;
  source: ConfigSource;
}

export interface BootstrapStatus {
  key: string;
  configured: boolean;
  value?: string;
}

export interface StudioConfigSnapshot {
  values: Partial<Record<ConfigFieldKey, string>>;
  effectiveValues: Partial<Record<ConfigFieldKey, string>>;
  sources: Record<string, ConfigSource>;
  secrets: Record<SecretKey, SecretStatus>;
  bootstrap: BootstrapStatus[];
  flags: {
    allowSecrets: boolean;
    allowExecPaths: boolean;
    allowRemoteUrls: boolean;
    studioHostsConfigured: boolean;
    platform: NodeJS.Platform;
  };
  execCandidates: Record<ExecPathKey, ExecCandidate[]>;
  allowedAcpCommands: string[];
  comfyWorkflows: ComfyWorkflowSlotStatus[];
  catalog: {
    providers: { id: string; local: boolean; billing: "free" | "subscription" | "paid"; capabilities: readonly string[] }[];
    skipped: string[];
  };
}

export interface ConfigUpdateBody {
  values?: Record<string, string | null>;
  execCandidateIds?: Record<string, string | null>;
  secrets?: Record<string, string | null>;
}

export interface ProbeResponse {
  target: string;
  ok: boolean;
  status: "ok" | "warn" | "fail";
  detail: string;
}
