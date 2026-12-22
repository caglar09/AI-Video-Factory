"use client";

import { RENDER_GL_VALUES, type ConfigFieldKey, type ConfigSource, type ExecPathKey, type SecretKey } from "@ys/core/config";
import type { Billing } from "@ys/core/model-tasks";
import type { ModelSettings } from "@ys/core/models";
import { useState, type ReactNode } from "react";
import type { ConfigUpdateBody, ProbeResponse, StudioConfigSnapshot } from "../../lib/config-types";
import type { MessageKey } from "../../lib/i18n";
import { useI18n } from "../locale-provider";
import { legacyOmniRouteCovered, OmniRouteMigration, OpenAiProvidersSection } from "./openai-providers";

type TabId = "image" | "video" | "audio" | "agents" | "tools" | "infra";

const TABS: TabId[] = ["image", "video", "audio", "agents", "tools", "infra"];

const BILLING_LABEL: Record<Billing, MessageKey> = {
  free: "config.badge.free",
  subscription: "config.badge.subscription",
  paid: "config.badge.paid",
  unknown: "config.badge.unknown",
};

function SourceBadge({ source }: { source: ConfigSource }) {
  const { t } = useI18n();
  return <span className="rounded bg-panel-2 px-1.5 py-0.5 text-[11px] text-muted">{t(`config.source.${source}` as MessageKey)}</span>;
}

function ProviderCard({
  title,
  desc,
  billing,
  ready,
  enabled,
  toggleBusy,
  onToggle,
  probeTarget,
  probeBusy,
  probeResult,
  onProbe,
  children,
}: {
  title: string;
  desc: string;
  billing: Billing;
  ready: boolean;
  enabled?: boolean;
  toggleBusy?: boolean;
  onToggle?: () => void;
  probeTarget?: string;
  probeBusy?: boolean;
  probeResult?: ProbeResponse;
  onProbe?: () => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const statusKey: MessageKey = ready ? "config.status.ready" : enabled === false ? "config.status.off" : "config.status.missing";
  const statusTone = ready ? "text-ok" : enabled === false ? "text-muted" : "text-warn";
  return (
    <section className="card grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{title}</h3>
            <span className="rounded-full border border-line bg-panel-2 px-2 py-0.5 text-[11px] text-muted">{t(BILLING_LABEL[billing])}</span>
            <span className={`text-xs font-medium ${statusTone}`}>{t(statusKey)}</span>
          </div>
          <p className="mt-1 text-xs text-muted">{desc}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onToggle && (
            <button
              type="button"
              className={enabled ? "btn-ghost py-1 text-xs" : "btn-primary py-1 text-xs"}
              disabled={toggleBusy}
              onClick={onToggle}
            >
              {t(enabled ? "config.action.disable" : "config.action.enable")}
            </button>
          )}
          {probeTarget && onProbe && (
            <button type="button" className="btn-ghost py-1 text-xs" disabled={probeBusy} onClick={onProbe}>
              {t(probeBusy ? "config.action.testing" : "config.action.test")}
            </button>
          )}
        </div>
      </div>
      {probeResult && (
        <p className={`text-xs ${probeResult.status === "ok" ? "text-ok" : probeResult.status === "warn" ? "text-warn" : "text-bad"}`} role="status">
          {probeResult.detail}
        </p>
      )}
      {children && <div className="grid gap-2.5 border-t border-line/50 pt-3">{children}</div>}
    </section>
  );
}

/** Tek bir yapılandırma merkezi bileşeni: yetenek sekmeleri, tek tıkla abonelik/yerel kurulum, probe ve ComfyUI workflow yükleme. */
export function ConfigCenter({
  config,
  onConfigChange,
  onOpenAiModelsChange,
  agentsSlot,
}: {
  config: StudioConfigSnapshot;
  onConfigChange: (next: StudioConfigSnapshot) => void;
  onOpenAiModelsChange?: (nextModels: ModelSettings) => void;
  agentsSlot: ReactNode;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<TabId>("image");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [secretDrafts, setSecretDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [probes, setProbes] = useState<Record<string, ProbeResponse>>({});

  const hasProvider = (prefix: string) => config.catalog.providers.some((p) => p.id === prefix || p.id.startsWith(`${prefix}:`));
  const valueOf = (key: ConfigFieldKey) => drafts[key] ?? config.effectiveValues[key] ?? "";
  const sourceOf = (key: string): ConfigSource => config.sources[key] ?? "none";

  const applyUpdate = async (busyKey: string, body: ConfigUpdateBody, clearKeys: string[] = []) => {
    setBusy(busyKey);
    setError(undefined);
    try {
      const res = await fetch("/api/settings/config", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as StudioConfigSnapshot & { error?: string };
      if (!res.ok) throw new Error(data.error ?? String(res.status));
      onConfigChange(data);
      if (clearKeys.length > 0) {
        setDrafts((prev) => {
          const next = { ...prev };
          for (const k of clearKeys) delete next[k];
          return next;
        });
        setSecretDrafts((prev) => {
          const next = { ...prev };
          for (const k of clearKeys) delete next[k];
          return next;
        });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };

  const runProbe = async (target: string) => {
    setBusy(`probe-${target}`);
    setError(undefined);
    try {
      const res = await fetch("/api/settings/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ target }),
      });
      const data = (await res.json().catch(() => ({}))) as ProbeResponse & { error?: string };
      if (!res.ok) throw new Error(data.error ?? String(res.status));
      setProbes((prev) => ({ ...prev, [target]: data }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };

  const uploadComfy = async (slotId: string, file: File) => {
    setBusy(`comfy-up-${slotId}`);
    setError(undefined);
    try {
      const json = await file.text();
      const res = await fetch(`/api/settings/comfy-workflows/${encodeURIComponent(slotId)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ json }),
      });
      const data = (await res.json().catch(() => ({}))) as { config?: StudioConfigSnapshot; error?: string };
      if (!res.ok) throw new Error(data.error ?? String(res.status));
      if (data.config) onConfigChange(data.config);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };

  const removeComfy = async (slotId: string) => {
    setBusy(`comfy-rm-${slotId}`);
    setError(undefined);
    try {
      const res = await fetch(`/api/settings/comfy-workflows/${encodeURIComponent(slotId)}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { config?: StudioConfigSnapshot; error?: string };
      if (!res.ok) throw new Error(data.error ?? String(res.status));
      if (data.config) onConfigChange(data.config);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };

  const renderTextField = (key: ConfigFieldKey, placeholder?: string, hint?: string) => {
    const src = sourceOf(key);
    const lockedByShell = src === "shell";
    const val = valueOf(key);
    return (
      <div key={key} className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <label htmlFor={`cfg-${key}`} className="font-mono font-medium">
              {key}
            </label>
            <SourceBadge source={src} />
          </div>
          {src === "panel" && (
            <button
              type="button"
              className="text-xs text-muted underline hover:text-white"
              disabled={!!busy}
              onClick={() => applyUpdate(`rst-${key}`, { values: { [key]: null } }, [key])}
            >
              {t("config.action.reset")}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            id={`cfg-${key}`}
            className="field min-w-0 flex-1 py-1.5 text-sm"
            value={val}
            placeholder={placeholder}
            disabled={!!busy || lockedByShell}
            onChange={(e) => setDrafts((prev) => ({ ...prev, [key]: e.target.value }))}
          />
          <button
            type="button"
            className="btn-ghost py-1 text-xs"
            disabled={!!busy || lockedByShell}
            onClick={() => applyUpdate(`save-${key}`, { values: { [key]: val } }, [key])}
          >
            {t("config.action.save")}
          </button>
        </div>
        {hint && <p className="text-[11px] text-muted">{hint}</p>}
      </div>
    );
  };

  const renderToggleField = (key: ConfigFieldKey, onVal: string, offVal: string) => {
    const src = sourceOf(key);
    const lockedByShell = src === "shell";
    const isOn = config.effectiveValues[key] === onVal;
    return (
      <div key={key} className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <code className="font-medium">{key}</code>
          <SourceBadge source={src} />
        </div>
        <div className="flex items-center gap-2">
          {src === "panel" && (
            <button
              type="button"
              className="text-xs text-muted underline hover:text-white"
              disabled={!!busy}
              onClick={() => applyUpdate(`rst-${key}`, { values: { [key]: null } }, [key])}
            >
              {t("config.action.reset")}
            </button>
          )}
          <button
            type="button"
            className={isOn ? "btn-ghost py-1 text-xs" : "btn-primary py-1 text-xs"}
            disabled={!!busy || lockedByShell}
            onClick={() => applyUpdate(`tog-${key}`, { values: { [key]: isOn ? offVal : onVal } })}
          >
            {t(isOn ? "config.action.disable" : "config.action.enable")}
          </button>
        </div>
      </div>
    );
  };

  const renderSecretField = (key: SecretKey) => {
    const st = config.secrets[key];
    const draft = secretDrafts[key] ?? "";
    const disabled = !config.flags.allowSecrets || st.source === "shell";
    return (
      <div key={key} className="grid gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <label htmlFor={`sec-${key}`} className="font-mono font-medium">
              {key}
            </label>
            <span className={st.configured ? "text-ok" : "text-muted"}>
              {st.configured ? t("config.secret.configured", { source: t(`config.source.${st.source}` as MessageKey) }) : t("config.secret.missing")}
            </span>
          </div>
          {st.source === "panel" && config.flags.allowSecrets && (
            <button
              type="button"
              className="text-xs text-muted underline hover:text-white"
              disabled={!!busy}
              onClick={() => applyUpdate(`rm-sec-${key}`, { secrets: { [key]: null } }, [key])}
            >
              {t("config.action.remove")}
            </button>
          )}
        </div>
        {!config.flags.allowSecrets ? (
          <p className="text-xs text-muted">{t("config.secret.disabled")}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <input
              id={`sec-${key}`}
              type="password"
              autoComplete="off"
              className="field min-w-0 flex-1 py-1.5 text-sm"
              placeholder={t("config.secret.placeholder")}
              value={draft}
              disabled={!!busy || disabled}
              onChange={(e) => setSecretDrafts((prev) => ({ ...prev, [key]: e.target.value }))}
            />
            <button
              type="button"
              className="btn-ghost py-1 text-xs"
              disabled={!!busy || disabled || !draft.trim()}
              onClick={() => applyUpdate(`save-sec-${key}`, { secrets: { [key]: draft } }, [key])}
            >
              {t("config.action.save")}
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderExecField = (key: ExecPathKey) => {
    const src = sourceOf(key);
    const lockedByShell = src === "shell";
    const candidates = config.execCandidates[key] ?? [];
    const currentPath = config.effectiveValues[key] ?? "";
    const matchedCand = candidates.find((c) => c.path === currentPath)?.id ?? "";
    return (
      <div key={key} className="grid gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <label htmlFor={`exec-${key}`} className="font-mono font-medium">
              {key}
            </label>
            <SourceBadge source={src} />
          </div>
          {src === "panel" && (
            <button
              type="button"
              className="text-xs text-muted underline hover:text-white"
              disabled={!!busy}
              onClick={() => applyUpdate(`rst-${key}`, { execCandidateIds: { [key]: null } }, [key])}
            >
              {t("config.action.reset")}
            </button>
          )}
        </div>
        <select
          id={`exec-${key}`}
          className="field py-1.5 text-sm"
          value={matchedCand}
          disabled={!!busy || lockedByShell}
          onChange={(e) => {
            const nextId = e.target.value || null;
            void applyUpdate(`cand-${key}`, { execCandidateIds: { [key]: nextId } });
          }}
        >
          <option value="">{candidates.length > 0 ? t("config.exec.pick") : t("config.exec.noneDetected")}</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        {!config.flags.allowExecPaths ? (
          <p className="text-[11px] text-muted">{t("config.exec.lockedHint")}</p>
        ) : (
          renderTextField(key)
        )}
      </div>
    );
  };

  const codexEnabled = config.effectiveValues.YS_IMAGE_CLI === "codex";
  const sayEnabled = config.effectiveValues.YS_TTS_LOCAL === "say";
  const urlHint = config.flags.allowRemoteUrls ? undefined : t("config.url.loopbackHint");

  // OpenAI uyumlu örnekler görsel, video ve ses sekmelerinde de görünür (aynı liste; yetenekler kartta açılır).
  const openAiSection = (
    <OpenAiProvidersSection
      state={config.openaiProviders}
      allowSecrets={config.flags.allowSecrets}
      onSaved={(next) => {
        onConfigChange(next.config);
        if (next.models) onOpenAiModelsChange?.(next.models);
      }}
    />
  );

  return (
    <div className="grid gap-5">
      {config.flags.studioHostsConfigured && (
        <div className="rounded-xl border border-warn/60 bg-warn/10 px-4 py-3 text-sm text-warn" role="alert">
          {t("config.warn.studioHosts")}
        </div>
      )}

      <section className="card grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">{t("config.summary.quickTitle")}</h2>
            <p className="text-xs text-muted">{t("config.summary.quickHint")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-ok/15 px-2.5 py-1 font-medium text-ok">
              {t("config.summary.ready", { n: config.catalog.providers.length })}
            </span>
            {!codexEnabled && (
              <button
                type="button"
                className="btn-primary py-1 text-xs"
                disabled={!!busy || sourceOf("YS_IMAGE_CLI") === "shell"}
                onClick={() => applyUpdate("quick-codex", { values: { YS_IMAGE_CLI: "codex" } })}
              >
                {t("config.summary.enableCodex")}
              </button>
            )}
            {config.flags.platform === "darwin" && !sayEnabled && (
              <button
                type="button"
                className="btn-primary py-1 text-xs"
                disabled={!!busy || sourceOf("YS_TTS_LOCAL") === "shell"}
                onClick={() => applyUpdate("quick-say", { values: { YS_TTS_LOCAL: "say" } })}
              >
                {t("config.summary.enableSay")}
              </button>
            )}
          </div>
        </div>
        {config.catalog.skipped.length > 0 && (
          <details className="text-xs text-muted">
            <summary className="cursor-pointer font-medium hover:text-white">
              {t("config.summary.warnings", { n: config.catalog.skipped.length })}
            </summary>
            <ul className="mt-2 grid gap-1 pl-4">
              {config.catalog.skipped.map((reason, idx) => (
                <li key={idx} className="list-disc">
                  {reason}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {error && (
        <p className="rounded-xl border border-bad/60 bg-bad/10 px-4 py-2 text-xs text-bad" role="alert">
          {error}
        </p>
      )}

      <div role="tablist" className="flex flex-wrap gap-2 border-b border-line pb-3">
        {TABS.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={tab === id ? "chip chip-on" : "chip"}
          >
            {t(`config.tab.${id}` as MessageKey)}
          </button>
        ))}
      </div>

      {tab === "image" && (
        <div className="grid gap-4">
          <ProviderCard
            title={t("config.provider.codex.title")}
            desc={t("config.provider.codex.desc")}
            billing="subscription"
            ready={hasProvider("cli-image:codex")}
            enabled={codexEnabled}
            toggleBusy={!!busy || sourceOf("YS_IMAGE_CLI") === "shell"}
            onToggle={() => applyUpdate("tog-codex", { values: { YS_IMAGE_CLI: codexEnabled ? "" : "codex" } })}
            probeTarget="codex"
            probeBusy={busy === "probe-codex"}
            probeResult={probes.codex}
            onProbe={() => runProbe("codex")}
          />

          {!legacyOmniRouteCovered(config) && (
          <ProviderCard
            title={t("config.provider.omniroute.title")}
            desc={t("config.provider.omniroute.desc")}
            billing="unknown"
            ready={hasProvider("omniroute")}
            probeTarget="omniroute"
            probeBusy={busy === "probe-omniroute"}
            probeResult={probes.omniroute}
            onProbe={() => runProbe("omniroute")}
          >
            <OmniRouteMigration config={config} onSaved={onConfigChange} />
            {renderTextField("OMNIROUTE_IMAGE_MODEL", "provider/model")}
            {renderTextField("OMNIROUTE_URL", "http://localhost:20128", urlHint)}
            {renderSecretField("OMNIROUTE_KEY")}
            {renderToggleField("OMNIROUTE_I2I_ENABLED", "1", "0")}
          </ProviderCard>
          )}

          <ProviderCard
            title={t("config.provider.comfyui.title")}
            desc={t("config.provider.comfyui.desc")}
            billing="free"
            ready={hasProvider("comfy")}
            probeTarget="comfyui"
            probeBusy={busy === "probe-comfyui"}
            probeResult={probes.comfyui}
            onProbe={() => runProbe("comfyui")}
          >
            {renderTextField("COMFYUI_URL", "http://127.0.0.1:8188", urlHint)}
            <div className="grid gap-2 pt-2">
              <div className="text-xs font-medium">{t("config.comfy.workflows")}</div>
              <p className="text-[11px] text-muted">{t("config.comfy.uploadHint")}</p>
              <div className="grid gap-2">
                {config.comfyWorkflows.map((slot) => (
                  <div key={slot.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/60 bg-panel-2/50 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold">{slot.id}</span>
                        <span className="text-muted">({slot.file})</span>
                        <span className={slot.installed ? "text-ok" : "text-warn"}>
                          {slot.installed ? t("config.comfy.installed", { source: slot.source }) : t("config.comfy.missing")}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted">
                        {t("config.comfy.placeholders", { list: slot.expectedPlaceholders.map((p) => `{{${p}}}`).join(", ") })}
                      </div>
                      {slot.missingPlaceholders.length > 0 && (
                        <div className="mt-0.5 text-[11px] text-warn">
                          {t("config.comfy.missingPlaceholders", { list: slot.missingPlaceholders.map((p) => `{{${p}}}`).join(", ") })}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="btn-ghost cursor-pointer py-1 text-xs">
                        {t("config.action.upload")}
                        <input
                          type="file"
                          accept=".json,application/json"
                          aria-label={`${slot.id} ${t("config.action.upload")}`}
                          className="sr-only"
                          disabled={!!busy}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void uploadComfy(slot.id, f);
                            e.currentTarget.value = "";
                          }}
                        />
                      </label>
                      {slot.source === "user" && (
                        <button type="button" className="btn-ghost py-1 text-xs" disabled={!!busy} onClick={() => removeComfy(slot.id)}>
                          {t("config.action.remove")}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </ProviderCard>

          <ProviderCard
            title={t("config.provider.gemini.title")}
            desc={t("config.provider.gemini.desc")}
            billing="paid"
            ready={hasProvider("gemini")}
            probeTarget="gemini"
            probeBusy={busy === "probe-gemini"}
            probeResult={probes.gemini}
            onProbe={() => runProbe("gemini")}
          >
            {renderSecretField("GEMINI_API_KEY")}
            {renderTextField("GEMINI_IMAGE_MODEL")}
            {renderTextField("GEMINI_IMAGE_FAST_MODEL")}
            {renderTextField("GEMINI_IMAGE_CHEAP_MODEL")}
          </ProviderCard>

          <ProviderCard
            title={t("config.provider.fal.title")}
            desc={t("config.provider.fal.desc")}
            billing="paid"
            ready={hasProvider("fal")}
            probeTarget="fal"
            probeBusy={busy === "probe-fal"}
            probeResult={probes.fal}
            onProbe={() => runProbe("fal")}
          >
            {renderSecretField("FAL_KEY")}
          </ProviderCard>
          {openAiSection}
        </div>
      )}

      {tab === "video" && (
        <div className="grid gap-4">
          <ProviderCard title={t("config.provider.fal.title")} desc={t("config.provider.fal.desc")} billing="paid" ready={hasProvider("fal")}>
            {renderToggleField("FAL_ENABLE_UNVERIFIED", "1", "0")}
          </ProviderCard>
          <ProviderCard title={t("config.provider.gemini.title")} desc={t("config.provider.gemini.desc")} billing="paid" ready={hasProvider("gemini:omni-video") || hasProvider("gemini:veo")}>
            {renderToggleField("GEMINI_OMNI_VIDEO", "1", "0")}
            {renderTextField("GEMINI_OMNI_MODEL")}
            {renderTextField("GEMINI_VEO_MODEL")}
          </ProviderCard>
          {openAiSection}
        </div>
      )}

      {tab === "audio" && (
        <div className="grid gap-4">
          <ProviderCard
            title={t("config.provider.say.title")}
            desc={t("config.provider.say.desc")}
            billing="free"
            ready={hasProvider("local:say")}
            enabled={sayEnabled}
            toggleBusy={!!busy || sourceOf("YS_TTS_LOCAL") === "shell"}
            onToggle={() => applyUpdate("tog-say", { values: { YS_TTS_LOCAL: sayEnabled ? "" : "say" } })}
            probeTarget="say"
            probeBusy={busy === "probe-say"}
            probeResult={probes.say}
            onProbe={() => runProbe("say")}
          >
            {renderTextField("YS_SAY_VOICE", "Yelda / Samantha")}
            {renderTextField("YS_SAY_RATE", "80-400")}
          </ProviderCard>

          <ProviderCard
            title={t("config.provider.whisper.title")}
            desc={t("config.provider.whisper.desc")}
            billing="free"
            ready={hasProvider("local:whisper")}
            probeTarget="whisper"
            probeBusy={busy === "probe-whisper"}
            probeResult={probes.whisper}
            onProbe={() => runProbe("whisper")}
          >
            {renderExecField("YS_WHISPER")}
            {renderExecField("YS_WHISPER_MODEL")}
          </ProviderCard>

          <ProviderCard
            title={t("config.provider.elevenlabs.title")}
            desc={t("config.provider.elevenlabs.desc")}
            billing="paid"
            ready={hasProvider("elevenlabs")}
            probeTarget="elevenlabs"
            probeBusy={busy === "probe-elevenlabs"}
            probeResult={probes.elevenlabs}
            onProbe={() => runProbe("elevenlabs")}
          >
            {renderSecretField("ELEVENLABS_API_KEY")}
            {renderTextField("ELEVENLABS_TTS_MODEL")}
            {renderTextField("ELEVENLABS_MUSIC_MODEL")}
            {renderTextField("ELEVENLABS_STT_MODEL")}
          </ProviderCard>

          <ProviderCard title={t("config.provider.gemini.title")} desc={t("config.provider.gemini.desc")} billing="paid" ready={hasProvider("gemini:tts")}>
            {renderTextField("GEMINI_TTS_MODEL")}
          </ProviderCard>
          {openAiSection}
        </div>
      )}

      {tab === "agents" && (
        <div className="grid gap-4">
          <ProviderCard
            title={t("config.provider.anthropic.title")}
            desc={t("config.provider.anthropic.desc")}
            billing="subscription"
            ready={true}
            probeTarget="anthropic"
            probeBusy={busy === "probe-anthropic"}
            probeResult={probes.anthropic}
            onProbe={() => runProbe("anthropic")}
          >
            {renderSecretField("ANTHROPIC_API_KEY")}
            {renderTextField("YS_MODEL_CREATIVE")}
            {renderTextField("YS_MODEL_FAST")}
            {renderTextField("YS_MODEL_CHEAP")}
            {renderTextField("YS_AGENT_TIMEOUT_MS")}
            {renderTextField("YS_CLAUDE_CONCURRENCY")}
          </ProviderCard>
          {openAiSection}
          {agentsSlot}
        </div>
      )}

      {tab === "tools" && (
        <div className="grid gap-4">
          <ProviderCard
            title={t("config.provider.render.title")}
            desc={t("config.provider.render.desc")}
            billing="free"
            ready={true}
            probeTarget="browser"
            probeBusy={busy === "probe-browser"}
            probeResult={probes.browser}
            onProbe={() => runProbe("browser")}
          >
            <div className="grid gap-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <label htmlFor="cfg-YS_RENDER_GL" className="font-mono font-medium">
                    YS_RENDER_GL
                  </label>
                  <SourceBadge source={sourceOf("YS_RENDER_GL")} />
                </div>
                {sourceOf("YS_RENDER_GL") === "panel" && (
                  <button
                    type="button"
                    className="text-xs text-muted underline hover:text-white"
                    disabled={!!busy}
                    onClick={() => applyUpdate("rst-YS_RENDER_GL", { values: { YS_RENDER_GL: null } })}
                  >
                    {t("config.action.reset")}
                  </button>
                )}
              </div>
              <select
                id="cfg-YS_RENDER_GL"
                className="field py-1.5 text-sm"
                value={config.effectiveValues.YS_RENDER_GL ?? "angle"}
                disabled={!!busy || sourceOf("YS_RENDER_GL") === "shell"}
                onChange={(e) => applyUpdate("gl", { values: { YS_RENDER_GL: e.target.value } })}
              >
                {RENDER_GL_VALUES.map((gl) => (
                  <option key={gl} value={gl}>
                    {gl}
                  </option>
                ))}
              </select>
            </div>
            {renderExecField("YS_BROWSER_EXECUTABLE")}
          </ProviderCard>

          <ProviderCard title={t("config.provider.tools.title")} desc={t("config.provider.tools.desc")} billing="free" ready={true}>
            <div className="flex flex-wrap gap-2">
              {(["manim", "latex", "ytdlp"] as const).map((toolTarget) => (
                <button key={toolTarget} type="button" className="btn-ghost py-1 text-xs" disabled={busy === `probe-${toolTarget}`} onClick={() => runProbe(toolTarget)}>
                  {toolTarget}: {t(busy === `probe-${toolTarget}` ? "config.action.testing" : "config.action.test")}
                </button>
              ))}
            </div>
            {(["manim", "latex", "ytdlp"] as const).map(
              (toolTarget) =>
                probes[toolTarget] && (
                  <p key={toolTarget} className={`text-xs ${probes[toolTarget]!.ok ? "text-ok" : "text-bad"}`} role="status">
                    {toolTarget}: {probes[toolTarget]!.detail}
                  </p>
                ),
            )}
            {renderExecField("YS_MANIM")}
            {renderExecField("YS_LATEX_BIN")}
            {renderExecField("YS_YTDLP")}
            {renderTextField("YS_YOUTUBE_MAX_MIN")}
            {renderTextField("YS_FOOTAGE_MAX_MB")}
            {renderToggleField("YS_UPDATE_CHECK", "1", "0")}
          </ProviderCard>
        </div>
      )}

      {tab === "infra" && (
        <section className="card grid gap-3">
          <div>
            <h3 className="font-semibold">{t("config.infra.title")}</h3>
            <p className="mt-1 text-xs text-muted">{t("config.infra.hint")}</p>
          </div>
          <div className="grid gap-1.5 text-xs">
            {config.bootstrap.map((row) => (
              <div key={row.key} className="flex flex-wrap items-center justify-between gap-2 border-b border-line/40 pb-1.5 last:border-0 last:pb-0">
                <code className="font-medium">{row.key}</code>
                <span className={row.configured ? "text-ok" : "text-muted"}>
                  {row.value ? row.value : t(row.configured ? "config.infra.set" : "config.infra.unset")}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
