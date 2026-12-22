import type {
  ConfigFieldKey,
  ConfigSource,
  ExecPathKey,
  OpenAiProviderBilling,
  SecretKey,
} from "@ys/core";
import type { Billing } from "@ys/core/model-tasks";
import type { ComfyWorkflowSlotStatus, ExecCandidate } from "@ys/pipeline/light";

export interface OpenAiProviderView {
  id: string;
  label: string;
  baseUrl: string;
  enabled: boolean;
  capabilities: { chat?: boolean; t2i?: boolean; tts?: boolean; video?: boolean; i2i?: boolean; i2iMaxRefs?: number };
  models: { chat?: string[]; t2i?: string; t2iMore?: string[]; tts?: string; ttsMore?: string[]; ttsVoice?: string; video?: string; videoMore?: string[] };
  billing: OpenAiProviderBilling;
  qualityPrior: number;
  secretConfigured: boolean;
  secretSource: ConfigSource;
}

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
    providers: { id: string; local: boolean; billing: Billing; capabilities: readonly string[] }[];
    skipped: string[];
  };
  openaiProviders: {
    items: OpenAiProviderView[];
    source: ConfigSource;
    warnings: string[];
    allowedRemoteHosts: string[];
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
