"use client";

import {
  AGENT_ROLES,
  DEFAULT_TIER_MODEL,
  type AcpBackend,
  type AgentRole,
  type ModelSetting,
  type ModelSettings,
} from "@ys/core/models";
import type { OpenAiProviderConfig } from "@ys/core/openai-providers";
import { useMemo, useState } from "react";
import type { StudioConfigSnapshot } from "../../lib/config-types";
import type { MessageKey } from "../../lib/i18n";
import { useI18n } from "../locale-provider";
import { AcpAgents } from "./acp-agents";
import { ConfigCenter } from "./config-center";
import { ModelPicker, pickerOptions } from "./model-picker";
import { ModelRefresh, type ClaudeStatus } from "./model-refresh";

/** Aşamaya göre gruplu ajanlar: kullanıcı hangi işin hangi modelle yapıldığını bir bakışta görür. */
const GROUPS: { title: MessageKey; roles: AgentRole[] }[] = [
  { title: "models.group.story", roles: ["style-picker", "art-director", "story-architect", "screenwriter", "script-doctor", "casting-director", "pronouncer"] },
  {
    title: "models.group.vector",
    roles: ["vector-director", "asset-planner", "likeness-analyst", "vector-designer:character", "vector-designer:background", "vector-designer:prop", "vector-designer:redraw", "prop-physics", "figure-designer", "set-dresser"],
  },
  { title: "models.group.check", roles: ["asset-guess", "asset-gate", "scene-critic", "frame-inspector", "identity-checker", "lesson-curator"] },
  { title: "models.group.publish", roles: ["packager"] },
  { title: "models.group.footage", roles: ["footage-editor", "footage-inspector"] },
  { title: "models.group.youtube", roles: ["youtube-analyst", "youtube-curator"] },
  { title: "models.group.motion", roles: ["motion-director", "film-critic"] },
  { title: "models.group.model3d", roles: ["model3d-designer"] },
  { title: "models.group.image", roles: ["director"] },
];

const ALL_ROLES = GROUPS.flatMap((g) => g.roles);

export function ModelsForm({
  initial,
  acp = [],
  claude: initialClaude = { models: [] },
  openaiProviders = [],
  initialConfig,
}: {
  initial: ModelSettings;
  acp?: AcpBackend[];
  claude?: ClaudeStatus;
  openaiProviders?: OpenAiProviderConfig[];
  initialConfig?: StudioConfigSnapshot;
}) {
  const { t } = useI18n();
  const [settings, setSettings] = useState<ModelSettings>(initial);
  const [backends, setBackends] = useState<AcpBackend[]>(acp);
  const [claude, setClaude] = useState<ClaudeStatus>(initialClaude);
  const [config, setConfig] = useState<StudioConfigSnapshot | undefined>(initialConfig);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const effectiveOpenAi = config ? config.openaiProviders.items : openaiProviders;
  const options = useMemo(
    () => pickerOptions(backends, t("models.group.claude"), effectiveOpenAi, claude.models.length ? claude.models : undefined),
    [backends, claude, effectiveOpenAi, t],
  );

  /** Birden çok role aynı modeli tek kayıtla uygular; boş değer varsayılana döndürür. */
  const applyTo = (roles: AgentRole[], value: string) => {
    const next = { ...settings };
    for (const r of roles) {
      if (value) next[r] = value as ModelSetting;
      else delete next[r];
    }
    void save(next);
  };

  const save = async (next: ModelSettings) => {
    setSettings(next);
    setSaved("saving");
    try {
      const res = await fetch("/api/settings/models", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(next) });
      if (!res.ok) throw new Error(String(res.status));
      setSettings((await res.json()) as ModelSettings);
      setSaved("saved");
    } catch {
      setSaved("error");
    }
  };

  const agentsContent = (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className={saved === "error" ? "text-bad" : "text-muted"}>
          {saved === "idle" ? t("models.hint") : t(`models.${saved}` as MessageKey)}
        </span>
        {Object.keys(settings).length > 0 && (
          <button className="btn-ghost py-1 text-xs" onClick={() => save({})}>
            {t("models.reset")}
          </button>
        )}
      </div>
      <section className="card flex flex-wrap items-center justify-between gap-3 text-sm">
        <div>
          <div className="font-medium">{t("models.bulk.title")}</div>
          <div className="text-xs text-muted">{t("models.bulk.hint")}</div>
        </div>
        <ModelPicker value="" options={options} defaultLabel={t("models.bulk.pick")} disabled={saved === "saving"} resetLabel={t("models.bulk.resetAll")} onChange={(v) => applyTo(ALL_ROLES, v)} />
      </section>
      <ModelRefresh
        claude={claude}
        backends={backends}
        onRefreshed={(r) => {
          setBackends(r.acp.backends);
          setSettings(r.models);
          setClaude(r.claude);
        }}
      />
      <AcpAgents
        backends={backends}
        allowedCommands={config?.allowedAcpCommands}
        onSaved={(saved) => {
          setBackends(saved.acp.backends);
          setSettings(saved.models);
        }}
      />
      {GROUPS.map((g) => (
        <section key={g.title} className="card">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{t(g.title)}</h2>
            <ModelPicker value="" options={options} defaultLabel={t("models.bulk.group")} disabled={saved === "saving"} resetLabel={t("models.bulk.resetGroup")} onChange={(v) => applyTo(g.roles, v)} className="text-xs" />
          </div>
          <div className="grid gap-2.5">
            {g.roles.map((role) => {
              const fallback = DEFAULT_TIER_MODEL[AGENT_ROLES[role]];
              const chosen = settings[role];
              return (
                <div key={role} className="flex flex-wrap items-center justify-between gap-3 border-b border-line/50 pb-2.5 text-sm last:border-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="font-medium">{t(`models.role.${role}` as MessageKey)}</div>
                    <div className="text-xs text-muted">
                      <code>{role}</code> · {t("models.default", { model: fallback })}
                    </div>
                  </div>
                  <ModelPicker
                    value={chosen ?? ""}
                    options={options}
                    defaultLabel={t("models.useDefault", { model: fallback })}
                    disabled={saved === "saving"}
                    highlight={!!chosen && chosen !== fallback}
                    onChange={(v) => applyTo([role], v)}
                  />
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );

  if (config) {
    return (
      <ConfigCenter
        config={config}
        onConfigChange={setConfig}
        onOpenAiModelsChange={setSettings}
        agentsSlot={agentsContent}
      />
    );
  }
  return agentsContent;
}
