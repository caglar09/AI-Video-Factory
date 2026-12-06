import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { MessageLocale } from "@ys/core";
import {
  getModelSettingsSummary,
  getProvidersSettingsSummary,
  updateModelSettingsForService,
} from "@ys/pipeline/service";
import { runTool, type McpServerDeps } from "./shared.ts";

/** Faz 4 araçlarını (`settings_models_get`, `settings_models_set`, `settings_providers_get`) MCP sunucusuna kaydeder. */
export function registerPhase4Tools(
  server: McpServer,
  deps: McpServerDeps,
  locale: MessageLocale,
): void {
  server.registerTool(
    "settings_models_get",
    {
      description:
        "Return per-agent model overrides, effective defaults, role list, and selectable model choices (Claude catalog, ACP backends, enabled OpenAI chat instances).",
      inputSchema: {},
    },
    () =>
      runTool(locale, async () => {
        const summary = await getModelSettingsSummary(deps.store);
        return { ...summary };
      }),
  );

  server.registerTool(
    "settings_models_set",
    {
      description:
        "Save per-agent model selections using the same validation as Studio /api/settings/models (unknown roles or unavailable models are dropped and reported in ignoredKeys). Pass merge: true to patch existing overrides instead of replacing.",
      inputSchema: {
        models: z.record(z.string(), z.string()),
        merge: z.boolean().optional(),
      },
    },
    (args) =>
      runTool(locale, async () => {
        const updated = await updateModelSettingsForService(deps.store, args.models, {
          merge: args.merge === true,
        });
        const summary = await getModelSettingsSummary(deps.store);
        return {
          ok: true,
          ignoredKeys: updated.ignoredKeys,
          ...summary,
        };
      }),
  );

  server.registerTool(
    "settings_providers_get",
    {
      description:
        "Return configured OpenAI-compatible provider instances (with hasKey boolean only, never key values), read-only ACP backends filtered by acpAllowed/YS_ACP_COMMANDS, and media providers. Setting secrets or writing ACP backends via MCP is disabled.",
      inputSchema: {},
    },
    () =>
      runTool(locale, async () => {
        const summary = await getProvidersSettingsSummary({
          store: deps.store,
          rootDir: deps.rootDir,
          baseEnv: deps.baseEnv,
          dotenv: deps.dotenv,
          dotenvLoadedKeys: deps.dotenvLoadedKeys,
          providers: deps.providers,
        });
        return { ...summary };
      }),
  );
}
