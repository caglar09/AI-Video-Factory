// Bağlantılar testlerinin ortak ayar görüntüsü: her şey boş ve kapalı başlar, test yalnız kendi alanını yazar.
import { AGY_BACKEND, type AcpBackend } from "@ys/core/models";
import type { OpenAiProviderView, StudioConfigSnapshot } from "../src/lib/config-types.ts";

const none = { configured: false, source: "none" } as const;

export function snapshot(over: Partial<StudioConfigSnapshot> = {}): StudioConfigSnapshot {
  return {
    values: {},
    effectiveValues: { YS_IMAGE_CLI: "", YS_TTS_LOCAL: "", YS_RENDER_GL: "angle", OMNIROUTE_I2I_ENABLED: "0", YS_UPDATE_CHECK: "1" },
    sources: {},
    secrets: { GEMINI_API_KEY: none, FAL_KEY: none, ELEVENLABS_API_KEY: none, VOYSLITY_API_KEY: none, ANTHROPIC_API_KEY: none, OMNIROUTE_KEY: none },
    bootstrap: [],
    flags: { allowSecrets: true, allowExecPaths: false, allowRemoteUrls: false, studioHostsConfigured: false, platform: "darwin" },
    execCandidates: { YS_WHISPER: [], YS_WHISPER_MODEL: [], YS_BROWSER_EXECUTABLE: [], YS_MANIM: [], YS_LATEX_BIN: [], YS_YTDLP: [] },
    allowedAcpCommands: [],
    comfyWorkflows: [],
    catalog: { providers: [], skipped: [] },
    openaiProviders: { items: [], source: "panel", warnings: [], allowedRemoteHosts: [] },
    ...over,
  };
}

export function openAi(over: Partial<OpenAiProviderView> = {}): OpenAiProviderView {
  return {
    id: "omni", label: "OmniRoute", baseUrl: "http://localhost:20128", enabled: true,
    capabilities: { chat: true, t2i: true, i2i: true, video: true }, models: { chat: ["gpt"], t2i: "seedream", video: "wan" },
    billing: { kind: "unknown" }, qualityPrior: 0.8, secretConfigured: true, secretSource: "panel", ...over,
  };
}

export const withOpenAi = (items: OpenAiProviderView[], over: Partial<StudioConfigSnapshot> = {}) =>
  snapshot({ openaiProviders: { items, source: "panel", warnings: [], allowedRemoteHosts: [] }, ...over });

export const agy: AcpBackend = { ...AGY_BACKEND, images: true, models: [{ id: "gemini-4-neon", name: "Gemini 4 Neon" }] };
