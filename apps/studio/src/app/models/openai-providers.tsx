"use client";

import type { ConfigSource, OpenAiProviderBilling, OpenAiProviderConfig } from "@ys/core";
import { useEffect, useState } from "react";
import type { OpenAiProviderView, StudioConfigSnapshot } from "../../lib/config-types";
import type { MessageKey } from "../../lib/i18n";
import { useI18n } from "../locale-provider";
import { ChatModelPicker } from "./chat-model-picker";

export interface OpenAiDraft {
  uid: string;
  id: string;
  label: string;
  baseUrl: string;
  enabled: boolean;
  chat: boolean;
  t2i: boolean;
  tts: boolean;
  video: boolean;
  i2i: boolean;
  /** i2i'de bir istekte en çok kaç referans resim (boş = varsayılan 3). */
  i2iMaxRefs?: string;
  chatModelsText: string;
  t2iModel: string;
  ttsModel: string;
  ttsVoice: string;
  videoModel: string;
  billingKind: "free" | "paid";
  chatInputUsd: string;
  chatOutputUsd: string;
  t2iUsd: string;
  ttsUsd: string;
  videoUsd: string;
  qualityPrior: string;
  secretConfigured: boolean;
  secretSource: ConfigSource;
}

export interface OpenAiTemplate {
  key: string;
  id: string;
  label: string;
  baseUrl: string;
  chat: boolean;
  t2i: boolean;
  tts: boolean;
  video: boolean;
  billingKind: "free" | "paid";
}

export const OPENAI_TEMPLATES: readonly OpenAiTemplate[] = [
  { key: "ollama", id: "ollama", label: "Ollama", baseUrl: "http://localhost:11434", chat: true, t2i: false, tts: false, video: false, billingKind: "free" },
  { key: "lm-studio", id: "lm-studio", label: "LM Studio", baseUrl: "http://localhost:1234", chat: true, t2i: false, tts: false, video: false, billingKind: "free" },
  { key: "omniroute", id: "omniroute", label: "OmniRoute", baseUrl: "http://localhost:20128", chat: true, t2i: true, tts: true, video: true, billingKind: "free" },
  { key: "openai", id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com", chat: true, t2i: true, tts: true, video: false, billingKind: "paid" },
  { key: "openrouter", id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", chat: true, t2i: false, tts: false, video: false, billingKind: "paid" },
  { key: "groq", id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai", chat: true, t2i: false, tts: false, video: false, billingKind: "paid" },
  { key: "together", id: "together", label: "Together", baseUrl: "https://api.together.xyz", chat: true, t2i: true, tts: false, video: false, billingKind: "paid" },
];

const microsToUsdInput = (micros: number | undefined): string =>
  micros === undefined ? "" : String(micros / 1_000_000);

function toUsdMicros(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return Number.NaN;
  return Math.round(num * 1_000_000);
}

function toDraft(item: OpenAiProviderView, index: number): OpenAiDraft {
  const paid = item.billing.kind === "paid" ? item.billing : undefined;
  return {
    uid: `saved-${index}-${item.id}`,
    id: item.id,
    label: item.label,
    baseUrl: item.baseUrl,
    enabled: item.enabled,
    chat: Boolean(item.capabilities.chat),
    t2i: Boolean(item.capabilities.t2i),
    tts: Boolean(item.capabilities.tts),
    video: Boolean(item.capabilities.video),
    i2i: Boolean(item.capabilities.i2i),
    i2iMaxRefs: item.capabilities.i2iMaxRefs ? String(item.capabilities.i2iMaxRefs) : "",
    chatModelsText: (item.models.chat ?? []).join(", "),
    t2iModel: [item.models.t2i, ...(item.models.t2iMore ?? [])].filter(Boolean).join(", "),
    ttsModel: [item.models.tts, ...(item.models.ttsMore ?? [])].filter(Boolean).join(", "),
    ttsVoice: item.models.ttsVoice ?? "",
    videoModel: [item.models.video, ...(item.models.videoMore ?? [])].filter(Boolean).join(", "),
    billingKind: paid ? "paid" : "free",
    chatInputUsd: microsToUsdInput(paid?.chatInputPer1M),
    chatOutputUsd: microsToUsdInput(paid?.chatOutputPer1M),
    t2iUsd: microsToUsdInput(paid?.t2iPerImage),
    ttsUsd: microsToUsdInput(paid?.ttsPer1kChars),
    videoUsd: microsToUsdInput(paid?.videoPerSec),
    qualityPrior: String(item.qualityPrior ?? 0.8),
    secretConfigured: item.secretConfigured,
    secretSource: item.secretSource,
  };
}

function uniqueId(base: string, list: readonly OpenAiDraft[]): string {
  const taken = new Set(list.map((d) => d.id.trim()));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

export function buildProviderPayload(draft: OpenAiDraft, badPriceMessage: string): OpenAiProviderConfig {
  const qualityNum = draft.qualityPrior.trim() ? Number(draft.qualityPrior) : 0.8;
  const chat = draft.chatModelsText.split(",").map((s) => s.trim()).filter(Boolean);
  const list = (text: string): string[] => text.split(",").map((s) => s.trim()).filter(Boolean);
  const [t2iFirst, ...t2iRest] = list(draft.t2iModel);
  const [ttsFirst, ...ttsRest] = list(draft.ttsModel);
  const [videoFirst, ...videoRest] = list(draft.videoModel);
  let billing: OpenAiProviderBilling = { kind: "free" };
  if (draft.billingKind === "paid") {
    const chatInputPer1M = draft.chat ? toUsdMicros(draft.chatInputUsd) : undefined;
    const chatOutputPer1M = draft.chat ? toUsdMicros(draft.chatOutputUsd) : undefined;
    const t2iPerImage = draft.t2i ? toUsdMicros(draft.t2iUsd) : undefined;
    const ttsPer1kChars = draft.tts ? toUsdMicros(draft.ttsUsd) : undefined;
    const videoPerSec = draft.video ? toUsdMicros(draft.videoUsd) : undefined;
    if ([chatInputPer1M, chatOutputPer1M, t2iPerImage, ttsPer1kChars, videoPerSec].some((v) => Number.isNaN(v))) {
      throw new Error(badPriceMessage);
    }
    billing = {
      kind: "paid",
      ...(chatInputPer1M !== undefined ? { chatInputPer1M } : {}),
      ...(chatOutputPer1M !== undefined ? { chatOutputPer1M } : {}),
      ...(t2iPerImage !== undefined ? { t2iPerImage } : {}),
      ...(ttsPer1kChars !== undefined ? { ttsPer1kChars } : {}),
      ...(videoPerSec !== undefined ? { videoPerSec } : {}),
    };
  }
  return {
    id: draft.id.trim(),
    label: draft.label.trim(),
    baseUrl: draft.baseUrl.trim(),
    enabled: draft.enabled,
    capabilities: { chat: draft.chat, t2i: draft.t2i, tts: draft.tts, video: draft.video, ...(draft.t2i && draft.i2i ? { i2i: true, ...(Number.isInteger(Number(draft.i2iMaxRefs)) && Number(draft.i2iMaxRefs) >= 1 && Number(draft.i2iMaxRefs) <= 10 ? { i2iMaxRefs: Number(draft.i2iMaxRefs) } : {}) } : {}) },
    models: {
      ...(chat.length > 0 ? { chat } : {}),
      ...(t2iFirst ? { t2i: t2iFirst } : {}),
      ...(t2iFirst && t2iRest.length > 0 ? { t2iMore: t2iRest } : {}),
      ...(ttsFirst ? { tts: ttsFirst } : {}),
      ...(ttsFirst && ttsRest.length > 0 ? { ttsMore: ttsRest } : {}),
      ...(draft.ttsVoice.trim() ? { ttsVoice: draft.ttsVoice.trim() } : {}),
      ...(videoFirst ? { video: videoFirst } : {}),
      ...(videoFirst && videoRest.length > 0 ? { videoMore: videoRest } : {}),
    },
    billing,
    qualityPrior: qualityNum,
  };
}

/**
 * Yapılandırma Merkezi içindeki OpenAI uyumlu sağlayıcılar bölümü: şablondan/özelden kart ekleme,
 * düzenleme, silme, ücretsiz `/v1/models` yoklama, çoklu sohbet modeli seçimi ve şifre/anahtar yönetimi.
 */
export function OpenAiProvidersSection({
  state,
  allowSecrets,
  onSaved,
}: {
  state: StudioConfigSnapshot["openaiProviders"];
  allowSecrets: boolean;
  onSaved: (next: { config: StudioConfigSnapshot; models?: Record<string, string> }) => void;
}) {
  const { t } = useI18n();
  const [drafts, setDrafts] = useState<OpenAiDraft[]>(() => state.items.map(toDraft));
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [fetched, setFetched] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    setDrafts(state.items.map(toDraft));
  }, [state.items]);

  const shellLocked = state.source === "shell";

  const updateDraft = (uid: string, patch: Partial<OpenAiDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.uid === uid ? { ...d, ...patch } : d)));
  };

  const addFromTemplate = (tpl: OpenAiTemplate) => {
    const id = uniqueId(tpl.id, drafts);
    setDrafts((prev) => [
      ...prev,
      {
        uid: `new-${Date.now()}-${id}`,
        id,
        label: tpl.label,
        baseUrl: tpl.baseUrl,
        enabled: true,
        chat: tpl.chat,
        t2i: tpl.t2i,
        tts: tpl.tts,
        video: tpl.video,
        i2i: false,
        chatModelsText: "",
        t2iModel: "",
        ttsModel: "",
        ttsVoice: "",
        videoModel: "",
        billingKind: tpl.billingKind,
        chatInputUsd: "",
        chatOutputUsd: "",
        t2iUsd: "",
        ttsUsd: "",
        videoUsd: "",
        qualityPrior: "0.8",
        secretConfigured: false,
        secretSource: "none",
      },
    ]);
    setError(undefined);
  };

  const addCustom = () => {
    addFromTemplate({
      key: "custom",
      id: "custom-openai",
      label: "Custom OpenAI",
      baseUrl: "http://localhost:11434",
      chat: true,
      t2i: false,
      tts: false,
      video: false,
      billingKind: "free",
    });
  };

  const saveList = async (nextDrafts: OpenAiDraft[], extraSecrets?: Record<string, string | null>, clearUid?: string) => {
    setBusy("save-list");
    setError(undefined);
    try {
      const providers = nextDrafts.map((d) => buildProviderPayload(d, t("config.openai.badPrice")));
      const res = await fetch("/api/settings/openai-providers", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          providers,
          ...(extraSecrets ? { secrets: extraSecrets } : {}),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        config?: StudioConfigSnapshot;
        models?: Record<string, string>;
        error?: string;
      };
      if (!res.ok) throw new Error(body.error ?? String(res.status));
      if (clearUid) {
        setKeyDrafts((prev) => {
          const copy = { ...prev };
          delete copy[clearUid];
          return copy;
        });
      }
      if (body.config) onSaved({ config: body.config, models: body.models });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };

  const updateKeyOnly = async (uid: string, instanceId: string, value: string | null) => {
    setBusy(`key-${uid}`);
    setError(undefined);
    try {
      const secretName = `OPENAI_COMPAT_KEY__${instanceId.trim().toUpperCase().replaceAll("-", "_")}`;
      const res = await fetch("/api/settings/openai-providers", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ secrets: { [secretName]: value } }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        config?: StudioConfigSnapshot;
        models?: Record<string, string>;
        error?: string;
      };
      if (!res.ok) throw new Error(body.error ?? String(res.status));
      setKeyDrafts((prev) => {
        const copy = { ...prev };
        delete copy[uid];
        return copy;
      });
      if (body.config) onSaved({ config: body.config, models: body.models });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };

  const fetchModels = async (draft: OpenAiDraft) => {
    setBusy(`probe-${draft.uid}`);
    setError(undefined);
    try {
      const apiKey = keyDrafts[draft.uid]?.trim();
      const res = await fetch("/api/settings/openai-providers/probe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          draft: {
            id: draft.id.trim(),
            baseUrl: draft.baseUrl.trim(),
            ...(apiKey ? { apiKey } : {}),
          },
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { models?: string[]; error?: string };
      if (!res.ok) throw new Error(body.error ?? String(res.status));
      setFetched((prev) => ({ ...prev, [draft.uid]: body.models ?? [] }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <section className="card grid gap-4" aria-label={t("config.openai.title")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">{t("config.openai.title")}</h2>
            <span className="rounded bg-panel-2 px-1.5 py-0.5 text-[11px] text-muted">
              {t(`config.source.${state.source}` as MessageKey)}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted">{t("config.openai.intro")}</p>
          <p className="mt-1 text-[11px] text-muted">{t("config.openai.remoteHint")}</p>
        </div>
      </div>

      {shellLocked && (
        <p className="rounded-lg border border-warn/60 bg-warn/10 px-3 py-2 text-xs text-warn" role="note">
          {t("config.openai.shellLocked")}
        </p>
      )}

      {state.warnings.length > 0 && (
        <div className="rounded-lg border border-warn/60 bg-warn/10 px-3 py-2 text-xs text-warn" role="alert">
          <ul className="grid gap-1 pl-4">
            {state.warnings.map((w, i) => (
              <li key={i} className="list-disc">
                {w}
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <p className="rounded-lg border border-bad/60 bg-bad/10 px-3 py-2 text-xs text-bad" role="alert">
          {error}
        </p>
      )}

      {!shellLocked && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted">{t("config.openai.templates")}</span>
          {OPENAI_TEMPLATES.map((tpl) => (
            <button
              key={tpl.key}
              type="button"
              className="btn-ghost py-1 text-xs"
              disabled={!!busy}
              onClick={() => addFromTemplate(tpl)}
            >
              + {tpl.label}
            </button>
          ))}
          <button type="button" className="btn-primary py-1 text-xs" disabled={!!busy} onClick={addCustom}>
            {t("config.openai.addCustom")}
          </button>
        </div>
      )}

      {drafts.length === 0 ? (
        <p className="text-xs text-muted">{t("config.openai.none")}</p>
      ) : (
        <div className="grid gap-3">
          {drafts.map((draft) => {
            const fetchedList = fetched[draft.uid] ?? [];
            const selectedChat = new Set(draft.chatModelsText.split(",").map((s) => s.trim()).filter(Boolean));
            const keyVal = keyDrafts[draft.uid] ?? "";
            const keyLocked = !allowSecrets || draft.secretSource === "shell";
            const savedMatch = state.items.some((i) => i.id === draft.id.trim());

            return (
              <div key={draft.uid} className="grid gap-3 rounded-lg border border-line/70 bg-panel-2/40 p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{draft.label || draft.id}</span>
                    <code className="text-muted">{draft.id}</code>
                    <span className={draft.secretConfigured ? "text-ok" : "text-muted"}>
                      {draft.secretConfigured
                        ? t("config.secret.configured", { source: t(`config.source.${draft.secretSource}` as MessageKey) })
                        : t("config.secret.missing")}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={draft.enabled}
                        disabled={!!busy || shellLocked}
                        onChange={(e) => updateDraft(draft.uid, { enabled: e.target.checked })}
                      />
                      <span>{t("config.openai.enabled")}</span>
                    </label>
                    <button
                      type="button"
                      className="btn-ghost py-1 text-xs"
                      disabled={!!busy}
                      onClick={() => fetchModels(draft)}
                    >
                      {t(busy === `probe-${draft.uid}` ? "config.openai.fetchingModels" : "config.openai.fetchModels")}
                    </button>
                    {!shellLocked && (
                      <button
                        type="button"
                        className="btn-ghost py-1 text-xs text-bad"
                        disabled={!!busy}
                        onClick={() => {
                          const remaining = drafts.filter((d) => d.uid !== draft.uid);
                          setDrafts(remaining);
                          if (savedMatch) void saveList(remaining);
                        }}
                      >
                        {t("config.openai.deleteCard")}
                      </button>
                    )}
                  </div>
                </div>

                {fetchedList.length > 0 && (
                  <p className="text-[11px] text-ok">{t("config.openai.fetchedCount", { n: fetchedList.length })}</p>
                )}

                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="grid gap-1">
                    <span className="text-muted">{t("config.openai.label")}</span>
                    <input
                      className="field py-1 text-xs"
                      value={draft.label}
                      disabled={!!busy || shellLocked}
                      onChange={(e) => updateDraft(draft.uid, { label: e.target.value })}
                    />
                  </label>
                  <label className="grid gap-1">
                    <span className="text-muted">{t("config.openai.id")}</span>
                    <input
                      className="field py-1 font-mono text-xs"
                      value={draft.id}
                      disabled={!!busy || shellLocked}
                      onChange={(e) => updateDraft(draft.uid, { id: e.target.value })}
                    />
                  </label>
                  <label className="grid gap-1">
                    <span className="text-muted">{t("config.openai.baseUrl")}</span>
                    <input
                      className="field py-1 text-xs"
                      value={draft.baseUrl}
                      disabled={!!busy || shellLocked}
                      onChange={(e) => updateDraft(draft.uid, { baseUrl: e.target.value })}
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <span className="text-muted">{t("config.openai.capabilities")}:</span>
                  {(["chat", "t2i", "tts", "video"] as const).map((cap) => (
                    <label key={cap} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={draft[cap]}
                        disabled={!!busy || shellLocked}
                        onChange={(e) => updateDraft(draft.uid, { [cap]: e.target.checked })}
                      />
                      <span>{t(`config.openai.cap.${cap}` as MessageKey)}</span>
                    </label>
                  ))}
                  {draft.t2i && (
                    <label className="flex items-center gap-1.5" title={t("config.openai.i2i.hint")}>
                      <input
                        type="checkbox"
                        checked={draft.i2i}
                        disabled={!!busy || shellLocked}
                        onChange={(e) => updateDraft(draft.uid, { i2i: e.target.checked })}
                      />
                      <span>{t("config.openai.cap.i2i")}</span>
                    </label>
                  )}
                </div>
                {draft.t2i && draft.i2i && <p className="text-xs text-muted">{t("config.openai.i2i.hint")}</p>}
                {draft.t2i && draft.i2i && (
                  <label className="flex items-center gap-1.5 text-xs">
                    <span>{t("config.openai.i2iMaxRefs")}</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      className="w-16 rounded border border-line px-1 py-0.5"
                      value={draft.i2iMaxRefs ?? ""}
                      placeholder="3"
                      disabled={!!busy || shellLocked}
                      onChange={(e) => updateDraft(draft.uid, { i2iMaxRefs: e.target.value })}
                    />
                    <span className="text-muted">{t("config.openai.i2iMaxRefs.hint")}</span>
                  </label>
                )}

                {draft.chat && (
                  <div className="grid gap-1.5">
                    <label className="grid gap-1">
                      <span className="text-muted">{t("config.openai.chatModels")}</span>
                      <input
                        className="field py-1 font-mono text-xs"
                        placeholder={t("config.openai.chatModelsPlaceholder")}
                        value={draft.chatModelsText}
                        disabled={!!busy || shellLocked}
                        onChange={(e) => updateDraft(draft.uid, { chatModelsText: e.target.value })}
                      />
                    </label>
                    {fetchedList.length > 0 && !shellLocked && (
                      <ChatModelPicker
                        models={fetchedList}
                        selected={[...selectedChat]}
                        disabled={!!busy}
                        onChange={(next) => updateDraft(draft.uid, { chatModelsText: next.join(", ") })}
                      />
                    )}
                  </div>
                )}

                {(draft.t2i || draft.tts || draft.video) && (
                  <div className="grid gap-2 sm:grid-cols-3">
                    {draft.t2i && (
                      <label className="grid gap-1">
                        <span className="text-muted">{t("config.openai.t2iModel")}</span>
                        <input
                          className="field py-1 font-mono text-xs"
                          list={fetchedList.length > 0 ? `oa-models-${draft.uid}` : undefined}
                          value={draft.t2iModel}
                          disabled={!!busy || shellLocked}
                          onChange={(e) => updateDraft(draft.uid, { t2iModel: e.target.value })}
                        />
                      </label>
                    )}
                    {draft.video && (
                      <label className="grid gap-1">
                        <span className="text-muted">{t("config.openai.videoModel")}</span>
                        <input
                          className="field py-1 font-mono text-xs"
                          list={fetchedList.length > 0 ? `oa-models-${draft.uid}` : undefined}
                          value={draft.videoModel}
                          disabled={!!busy || shellLocked}
                          onChange={(e) => updateDraft(draft.uid, { videoModel: e.target.value })}
                        />
                      </label>
                    )}
                    {draft.tts && (
                      <>
                        <label className="grid gap-1">
                          <span className="text-muted">{t("config.openai.ttsModel")}</span>
                          <input
                            className="field py-1 font-mono text-xs"
                            list={fetchedList.length > 0 ? `oa-models-${draft.uid}` : undefined}
                            value={draft.ttsModel}
                            disabled={!!busy || shellLocked}
                            onChange={(e) => updateDraft(draft.uid, { ttsModel: e.target.value })}
                          />
                        </label>
                        <label className="grid gap-1">
                          <span className="text-muted">{t("config.openai.ttsVoice")}</span>
                          <input
                            className="field py-1 font-mono text-xs"
                            value={draft.ttsVoice}
                            disabled={!!busy || shellLocked}
                            onChange={(e) => updateDraft(draft.uid, { ttsVoice: e.target.value })}
                          />
                        </label>
                      </>
                    )}
                    {fetchedList.length > 0 && (
                      <datalist id={`oa-models-${draft.uid}`}>
                        {fetchedList.map((mId) => (
                          <option key={mId} value={mId} />
                        ))}
                      </datalist>
                    )}
                  </div>
                )}
                {fetchedList.length > 0 && !shellLocked && (draft.t2i || draft.video || draft.tts) && (
                  <div className="grid gap-1.5">
                    <p className="text-[11px] text-muted">{t("config.openai.multiHint")}</p>
                    {([["t2i", "t2iModel", "config.openai.t2iModel"], ["video", "videoModel", "config.openai.videoModel"], ["tts", "ttsModel", "config.openai.ttsModel"]] as const).map(([cap, field, label]) =>
                      draft[cap] ? (
                        <ChatModelPicker
                          key={cap}
                          title={t(label)}
                          models={fetchedList}
                          selected={draft[field].split(",").map((x) => x.trim()).filter(Boolean)}
                          disabled={!!busy}
                          onChange={(next) => updateDraft(draft.uid, { [field]: next.join(", ") })}
                        />
                      ) : null,
                    )}
                  </div>
                )}

                <div className="grid gap-2 sm:grid-cols-2">
                  <label className="grid gap-1">
                    <span className="text-muted">{t("config.openai.billing")}</span>
                    <select
                      className="field py-1 text-xs"
                      value={draft.billingKind}
                      disabled={!!busy || shellLocked}
                      onChange={(e) => updateDraft(draft.uid, { billingKind: e.target.value as "free" | "paid" })}
                    >
                      <option value="free">{t("config.openai.billing.free")}</option>
                      <option value="paid">{t("config.openai.billing.paid")}</option>
                    </select>
                  </label>
                  <label className="grid gap-1">
                    <span className="text-muted">{t("config.openai.qualityPrior")}</span>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      className="field py-1 text-xs"
                      value={draft.qualityPrior}
                      disabled={!!busy || shellLocked}
                      onChange={(e) => updateDraft(draft.uid, { qualityPrior: e.target.value })}
                    />
                  </label>
                </div>

                {draft.billingKind === "paid" && (
                  <div className="grid gap-2 sm:grid-cols-4">
                    {draft.chat && (
                      <>
                        <label className="grid gap-1">
                          <span className="text-muted">{t("config.openai.priceChatInput")}</span>
                          <input
                            className="field py-1 text-xs"
                            value={draft.chatInputUsd}
                            disabled={!!busy || shellLocked}
                            onChange={(e) => updateDraft(draft.uid, { chatInputUsd: e.target.value })}
                          />
                        </label>
                        <label className="grid gap-1">
                          <span className="text-muted">{t("config.openai.priceChatOutput")}</span>
                          <input
                            className="field py-1 text-xs"
                            value={draft.chatOutputUsd}
                            disabled={!!busy || shellLocked}
                            onChange={(e) => updateDraft(draft.uid, { chatOutputUsd: e.target.value })}
                          />
                        </label>
                      </>
                    )}
                    {draft.t2i && (
                      <label className="grid gap-1">
                        <span className="text-muted">{t("config.openai.priceT2i")}</span>
                        <input
                          className="field py-1 text-xs"
                          value={draft.t2iUsd}
                          disabled={!!busy || shellLocked}
                          onChange={(e) => updateDraft(draft.uid, { t2iUsd: e.target.value })}
                        />
                      </label>
                    )}
                    {draft.video && (
                      <label className="grid gap-1">
                        <span className="text-muted">{t("config.openai.priceVideo")}</span>
                        <input
                          className="field py-1 text-xs"
                          value={draft.videoUsd}
                          disabled={!!busy || shellLocked}
                          onChange={(e) => updateDraft(draft.uid, { videoUsd: e.target.value })}
                        />
                      </label>
                    )}
                    {draft.tts && (
                      <label className="grid gap-1">
                        <span className="text-muted">{t("config.openai.priceTts")}</span>
                        <input
                          className="field py-1 text-xs"
                          value={draft.ttsUsd}
                          disabled={!!busy || shellLocked}
                          onChange={(e) => updateDraft(draft.uid, { ttsUsd: e.target.value })}
                        />
                      </label>
                    )}
                  </div>
                )}

                <div className="grid gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted">{t("config.openai.apiKey")}</span>
                    {draft.secretSource === "panel" && allowSecrets && (
                      <button
                        type="button"
                        className="text-xs text-muted underline hover:text-white"
                        disabled={!!busy}
                        onClick={() => void updateKeyOnly(draft.uid, draft.id, null)}
                      >
                        {t("config.openai.removeKey")}
                      </button>
                    )}
                  </div>
                  {!allowSecrets ? (
                    <p className="text-xs text-muted">{t("config.secret.disabled")}</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="password"
                        autoComplete="off"
                        className="field min-w-0 flex-1 py-1 text-xs"
                        aria-label={`${draft.id} ${t("config.openai.apiKey")}`}
                        placeholder={t("config.secret.placeholder")}
                        value={keyVal}
                        disabled={!!busy || keyLocked}
                        onChange={(e) => setKeyDrafts((prev) => ({ ...prev, [draft.uid]: e.target.value }))}
                      />
                      {savedMatch && (
                        <button
                          type="button"
                          className="btn-ghost py-1 text-xs"
                          disabled={!!busy || keyLocked || !keyVal.trim()}
                          onClick={() => void updateKeyOnly(draft.uid, draft.id, keyVal)}
                        >
                          {t("config.openai.saveKey")}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {!shellLocked && (
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      className="btn-primary py-1 text-xs"
                      disabled={!!busy}
                      onClick={() => {
                        const trimmedKey = keyVal.trim();
                        const secretPatch =
                          trimmedKey && allowSecrets
                            ? { [`OPENAI_COMPAT_KEY__${draft.id.trim().toUpperCase().replaceAll("-", "_")}`]: trimmedKey }
                            : undefined;
                        void saveList(drafts, secretPatch, trimmedKey ? draft.uid : undefined);
                      }}
                    >
                      {t("config.openai.saveList")}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

const sameRoot = (a: string, b: string): boolean => a.trim().replace(/\/+$/, "").replace(/\/v1$/i, "").toLowerCase() === b.trim().replace(/\/+$/, "").replace(/\/v1$/i, "").toLowerCase();

/** Eski OMNIROUTE_* ortam değişkenleriyle tanımlı OmniRoute'u tek bir OpenAI uyumlu bağlantıya taşıma önerisi (yoksa null). */
export function omnirouteMigration(config: StudioConfigSnapshot): OpenAiProviderConfig | null {
  const url = config.effectiveValues.OMNIROUTE_URL?.trim();
  const model = config.effectiveValues.OMNIROUTE_IMAGE_MODEL?.trim();
  if (!url || !model) return null;
  if (config.openaiProviders.items.some((p) => p.enabled && Boolean(p.capabilities.t2i) && sameRoot(p.baseUrl, url))) return null;
  const taken = new Set(config.openaiProviders.items.map((p) => p.id));
  let id = "omniroute";
  for (let n = 2; taken.has(id); n++) id = `omniroute-${n}`;
  const i2i = config.effectiveValues.OMNIROUTE_I2I_ENABLED === "1";
  return {
    id,
    label: "OmniRoute",
    baseUrl: url,
    enabled: true,
    capabilities: { t2i: true, ...(i2i ? { i2i: true } : {}) },
    models: { t2i: model },
    billing: { kind: "free" },
    qualityPrior: 0.85,
  };
}

/** Eski OMNIROUTE_URL zaten bir OpenAI uyumlu bağlantıyla karşılanıyorsa eski kart gizlenir. */
export function legacyOmniRouteCovered(config: StudioConfigSnapshot): boolean {
  const url = config.effectiveValues.OMNIROUTE_URL?.trim();
  if (!url) return false;
  return config.openaiProviders.items.some((p) => p.enabled && sameRoot(p.baseUrl, url));
}

/** Eski OmniRoute kartının üstünde çıkan "tek bağlantıya taşı" uyarısı. */
export function OmniRouteMigration({ config, onSaved }: { config: StudioConfigSnapshot; onSaved: (next: StudioConfigSnapshot) => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const proposal = omnirouteMigration(config);
  if (!proposal && !message) return null;
  const migrate = async (next: OpenAiProviderConfig) => {
    setBusy(true);
    try {
      const existing = config.openaiProviders.items.map((item, i) => buildProviderPayload(toDraft(item, i), ""));
      const res = await fetch("/api/settings/openai-providers", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ providers: [...existing, next], migrateLegacyKeyTo: next.id }),
      });
      const body = (await res.json().catch(() => ({}))) as { config?: StudioConfigSnapshot; error?: string };
      if (!res.ok || !body.config) {
        setMessage(body.error ?? String(res.status));
        return;
      }
      setMessage(t("omni.migrate.done"));
      onSaved(body.config);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm" role="status">
      {proposal && (
        <>
          <p className="font-medium">{t("omni.migrate.title")}</p>
          <p className="mt-1 text-xs text-muted">{t("omni.migrate.body")}</p>
          <button type="button" className="btn-ghost mt-2 py-1 text-xs" disabled={busy} onClick={() => migrate(proposal)}>{t("omni.migrate.button")}</button>
        </>
      )}
      {message && <p className="mt-1 text-xs">{message}</p>}
    </div>
  );
}
