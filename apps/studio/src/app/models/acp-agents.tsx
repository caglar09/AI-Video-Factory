"use client";

import { ACP_PRESETS, acpCommandLine, type AcpBackend, type ModelSettings } from "@ys/core/models";
import { useState } from "react";
import { useI18n } from "../locale-provider";

/** Hazır tanımların düğme metinleri (anahtarlar türlü olduğundan elle eşlenir). */
const PRESET_LABEL: Record<string, "models.acp.add.agy" | "models.acp.add.codex" | "models.acp.add.opencode"> = {
  agy: "models.acp.add.agy",
  codex: "models.acp.add.codex",
  opencode: "models.acp.add.opencode",
};

export interface AcpSaved {
  acp: { backends: AcpBackend[] };
  models: ModelSettings;
}

export const modelIdFromDraft = (draft: Record<string, string>, backendId: string) => (draft[backendId] ?? "").trim();

/** Sunucunun JSON yanıtı; hata gövdesindeki `error` metni fırlatılır (yoksa durum kodu). */
async function call<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "content-type": "application/json" } });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? String(res.status));
  return body;
}

/**
 * ACP ajanları (Modeller sayfası): Agent Client Protocol konuşan ajan CLI'ları. Antigravity tek tıkla eklenir, başka bir
 * ajan komutuyla tanımlanır; modeller ajanın kendisinden bulunur (istem gönderilmez, kota harcanmaz).
 */
export function AcpAgents({
  backends,
  allowedCommands = [],
  onSaved,
}: {
  backends: AcpBackend[];
  allowedCommands?: string[];
  onSaved: (saved: AcpSaved) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [modelDraft, setModelDraft] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState({ id: "", label: "", command: "", args: "" });

  const run = async (key: string, fn: () => Promise<AcpSaved>) => {
    setBusy(key);
    setError(undefined);
    try {
      onSaved(await fn());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };
  const save = (list: AcpBackend[]) => call<AcpSaved>("/api/settings/acp", { method: "PUT", body: JSON.stringify({ backends: list }) });
  const discover = (id: string) => call<AcpSaved>("/api/settings/acp/discover", { method: "POST", body: JSON.stringify({ id }) });

  const addPreset = (preset: AcpBackend) =>
    run(preset.id, async () => {
      await save([...backends, preset]);
      return discover(preset.id);
    });
  /** Ajanın listesinde görünmeyen bir modeli kimliğiyle ekler (Codex uygulamasındaki yeni modeller gibi). */
  const addModel = (b: AcpBackend) =>
    run(`model-${b.id}`, async () => {
      const id = modelIdFromDraft(modelDraft, b.id);
      const model = { id, name: id };
      const next = backends.map((x) => (x.id === b.id ? { ...x, custom: [...x.custom.filter((m) => m.id !== id), model], models: [...x.models.filter((m) => m.id !== id), model] } : x));
      const saved = await save(next);
      setModelDraft({ ...modelDraft, [b.id]: "" });
      return saved;
    });
  const addAllowed = (line: string) => {
    const parts = line.trim().split(/\s+/).filter(Boolean);
    const command = parts[0]!;
    const args = parts.slice(1);
    const base = command.split(/[\\/]/).pop()!.replace(/[^a-z0-9-]/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "acp";
    let id = base.slice(0, 28);
    let n = 2;
    while (backends.some((b) => b.id === id)) id = `${base.slice(0, 24)}-${n++}`;
    return run(`allowed-${line}`, async () => {
      const backend: AcpBackend = { id, label: command, command, args, models: [], custom: [], efforts: [], images: false };
      await save([...backends, backend]);
      return discover(id);
    });
  };
  const activeLines = new Set(backends.map((b) => acpCommandLine(b)));
  const addCustom = () =>
    run("new", async () => {
      const backend: AcpBackend = { id: draft.id.trim(), label: draft.label.trim() || draft.id.trim(), command: draft.command.trim(), args: draft.args.split(/\s+/).filter(Boolean), models: [], custom: [], efforts: [], images: false };
      const saved = await save([...backends, backend]);
      if (!saved.acp.backends.some((b) => b.id === backend.id)) throw new Error(t("models.acp.invalid"));
      setDraft({ id: "", label: "", command: "", args: "" });
      return discover(backend.id);
    });

  return (
    <section className="card">
      <h2 className="font-semibold">{t("models.acp.title")}</h2>
      <p className="mb-3 mt-1 text-xs text-muted">{t("models.acp.intro")}</p>
      <div className="grid gap-2.5">
        {backends.length === 0 && <p className="text-sm text-muted">{t("models.acp.none")}</p>}
        {backends.map((b) => (
          <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line/50 pb-2.5 text-sm last:border-0 last:pb-0">
            <div className="min-w-0">
              <div className="font-medium">{b.label}</div>
              <div className="text-xs text-muted">
                <code>{[b.command, ...b.args].join(" ")}</code> · {t("models.acp.count", { n: b.models.length })} · {t(b.images ? "models.acp.images" : "models.acp.noImages")}
              </div>
            </div>
            <div className="flex gap-2">
              <button className="btn-ghost py-1 text-xs" disabled={!!busy} onClick={() => run(b.id, () => discover(b.id))}>
                {busy === b.id ? t("models.acp.discovering") : t("models.acp.discover")}
              </button>
              <button className="btn-ghost py-1 text-xs" disabled={!!busy} onClick={() => run(`rm-${b.id}`, () => save(backends.filter((x) => x.id !== b.id)))}>
                {t("models.acp.remove")}
              </button>
            </div>
            <div className="flex w-full items-center gap-2">
              <input
                className="min-w-0 flex-1 rounded-md border border-line bg-panel-2 px-2 py-1 text-xs"
                placeholder={t("models.acp.modelId")}
                value={modelDraft[b.id] ?? ""}
                onChange={(e) => setModelDraft({ ...modelDraft, [b.id]: e.target.value })}
              />
              <button className="btn-ghost py-1 text-xs" disabled={!!busy || !/^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,99}$/.test(modelIdFromDraft(modelDraft, b.id))} onClick={() => addModel(b)}>
                {t("models.acp.addModel")}
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-2 text-sm">
        {ACP_PRESETS.filter((p) => !backends.some((b) => b.id === p.id)).map((p) => (
          <button key={p.id} className="btn-primary py-1 text-xs" disabled={!!busy} onClick={() => addPreset(p)}>
            {busy === p.id ? t("models.acp.discovering") : t(PRESET_LABEL[p.id]!)}
          </button>
        ))}
        {(["id", "label", "command", "args"] as const).map((field) => (
          <label key={field} className="grid gap-0.5 text-xs text-muted">
            {t(`models.acp.field.${field}`)}
            <input
              className="rounded-md border border-line bg-panel-2 px-2 py-1 text-sm"
              value={draft[field]}
              onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
            />
          </label>
        ))}
        <button className="btn-ghost py-1 text-xs" disabled={!!busy || !draft.id.trim() || !draft.command.trim()} onClick={addCustom}>
          {busy === "new" ? t("models.acp.discovering") : t("models.acp.add")}
        </button>
      </div>
      {allowedCommands.length > 0 && (
        <div className="mt-4 border-t border-line/50 pt-3">
          <div className="text-xs font-medium">{t("models.acp.allowedTitle")}</div>
          <p className="mt-0.5 text-xs text-muted">{t("models.acp.allowedHint")}</p>
          <ul className="mt-2 grid gap-1.5">
            {allowedCommands.map((cmdLine) => {
              const normalized = cmdLine.trim().replace(/\s+/g, " ");
              const added = activeLines.has(normalized);
              return (
                <li key={normalized} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <code className="rounded bg-panel-2 px-1.5 py-0.5">{normalized}</code>
                  {added ? (
                    <span className="text-ok">{t("models.acp.allowedAdded")}</span>
                  ) : (
                    <button type="button" className="btn-ghost py-1 text-xs" disabled={!!busy} onClick={() => addAllowed(normalized)}>
                      {busy === `allowed-${normalized}` ? t("models.acp.discovering") : t("models.acp.allowedAdd")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {error && <p className="mt-2 text-xs text-bad">{t("models.acp.failed", { error })}</p>}
    </section>
  );
}
