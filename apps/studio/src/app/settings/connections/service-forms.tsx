"use client";

import type { AcpBackend } from "@ys/core/models";
import { useState, type ReactNode } from "react";
import type { StudioConfigSnapshot } from "../../../lib/config-types";
import { configUpdate, EMPTY_DRAFT, SERVICE_FIELDS, type BuiltIn, type FieldDraft } from "../../../lib/connections";
import type { MessageKey } from "../../../lib/i18n";
import { GelismisBolum } from "../../../ui/kit/advanced";
import { buttonClass, Dugme } from "../../../ui/kit/button";
import { MetinKutusu } from "../../../ui/kit/text-field";
import { useI18n } from "../../locale-provider";
import { call, errorLine, type AcpSaved, type ProbeNote } from "./connections-api";
import { AyarAlanlari } from "./config-fields";

/** Pencerenin ekranla paylaştığı durum ve işler; formlar kaydeder, ekran satırları ve denemeleri tutar. */
export interface ServiceDesk {
  config: StudioConfigSnapshot;
  acp: AcpBackend[];
  probes: Record<string, ProbeNote>;
  setConfig: (next: StudioConfigSnapshot) => void;
  setAcp: (next: AcpBackend[]) => void;
  /** Satırı dener; sonuç `probes`a yazılır. */
  test: (id: string) => Promise<void>;
  /** Anahtar değişti: bugünkü anahtar hatası artık geçersiz. */
  keyChanged: (id: string) => void;
}

const TONE = { busy: "text-kit-soft", ok: "text-kit-green", warn: "text-kit-accent", fail: "text-kit-red" } as const;

/** Denemenin sonucu: "Bağlandı, 14 model". */
export function DenemeSonucu({ note }: { note: ProbeNote | undefined }) {
  return <p role="status" data-part="deneme-sonucu" className={`text-kit-small ${note ? TONE[note.status] : "hidden"}`}>{note?.text}</p>;
}

/** Kayıt hatası, sonuç ve "Kaydet ve dene": bütün formların altı aynıdır. */
export function FormAlti({ error, note, busy, disabled, onSave, children }: { error?: string; note?: ProbeNote; busy: boolean; disabled?: boolean; onSave: () => void; children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <>
      {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
      <DenemeSonucu note={note} />
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {children ?? <span />}
        <Dugme look="primary" busy={busy} disabled={disabled} onClick={onSave}>{t("connections.save")}</Dugme>
      </div>
    </>
  );
}

/** Kaldırma tek basışta olmaz: aynı yerde sorulur. */
export function Kaldir({ name, busy, onRemove }: { name: string; busy: boolean; onRemove: () => void }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  if (!asking) return <Dugme look="ghost" disabled={busy} onClick={() => setAsking(true)}>{t("connections.remove")}</Dugme>;
  return (
    <div role="group" aria-label={t("connections.remove")} className="flex flex-wrap items-center gap-2 rounded-xl border border-kit-red px-3 py-2 text-kit-small">
      <p className="flex-[1_1_220px]">{t("connections.removeAsk", { name })}</p>
      <Dugme size={36} look="ghost" onClick={() => setAsking(false)}>{t("common.cancel")}</Dugme>
      <Dugme size={36} busy={busy} onClick={onRemove}>{t("connections.removeYes")}</Dugme>
    </div>
  );
}

/** Yerleşik servisin penceresi: ilk bakışta anahtar ya da adres, ötekiler "Ayrıntı"da. Tek istekle kaydeder, sonra dener. */
export function YerlesikForm({ kind, desk, focus, initial = EMPTY_DRAFT, onSaved, children }: { kind: BuiltIn; desk: ServiceDesk; focus?: string; initial?: FieldDraft; onSaved?: () => void; children?: ReactNode }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<FieldDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const { main, more } = SERVICE_FIELDS[kind];

  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const body = configUpdate(draft);
      if (body) {
        desk.setConfig(await call<StudioConfigSnapshot>("/api/settings/config", "PUT", body));
        setDraft(EMPTY_DRAFT);
        if (body.secrets) desk.keyChanged(kind);
      }
      onSaved?.();
      await desk.test(kind);
    } catch (e) {
      setError(errorLine(e, t));
    } finally {
      setBusy(false);
    }
  };

  const fields = { config: desk.config, draft, onDraft: setDraft, disabled: busy, autofocus: focus };
  return (
    <>
      <AyarAlanlari fields={main} {...fields} />
      {more.length > 0 && (
        <GelismisBolum label={t("connections.details")} defaultOpen={more.some((field) => field.key === focus)}>
          <AyarAlanlari fields={more} {...fields} />
        </GelismisBolum>
      )}
      {children}
      <FormAlti error={error} note={desk.probes[kind]} busy={busy} onSave={() => void save()} />
    </>
  );
}

/** ComfyUI'nin iş dosyaları: her iş için kullanıcı kendi JSON dosyasını koyar ya da hazır dosyaya döner. */
export function ComfyDosyalari({ desk }: { desk: ServiceDesk }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const run = async (id: string, work: () => Promise<{ config?: StudioConfigSnapshot }>) => {
    setBusy(id);
    setError(undefined);
    try {
      const { config } = await work();
      if (config) desk.setConfig(config);
    } catch (e) {
      setError(errorLine(e, t));
    } finally {
      setBusy(undefined);
    }
  };
  const url = (id: string) => `/api/settings/comfy-workflows/${encodeURIComponent(id)}`;
  const list = (names: string[]) => names.map((name) => `{{${name}}}`).join(", ");
  return (
    <section aria-label={t("connections.comfy.title")} className="flex flex-col gap-2">
      <h3 className="font-semibold">{t("connections.comfy.title")}</h3>
      <p className="text-kit-small text-kit-soft">{t("connections.comfy.hint")}</p>
      <ul className="flex flex-col gap-2">
        {desk.config.comfyWorkflows.map((job) => (
          <li key={job.id} aria-busy={busy === job.id || undefined} className="flex flex-wrap items-center gap-2 rounded-xl border border-kit-line bg-kit-field px-3 py-2 text-kit-small">
            <div className="min-w-0 flex-[1_1_200px]">
              <p><code className="font-semibold">{job.id}</code> <span className="text-kit-soft">{job.file}</span></p>
              <p className={job.installed ? "text-kit-green" : "text-kit-soft"}>{t(job.source === "user" ? "connections.comfy.user" : job.installed ? "connections.comfy.builtin" : "connections.comfy.missing")}</p>
              <p className="text-kit-tiny text-kit-soft">{t("connections.comfy.needs", { list: list(job.expectedPlaceholders) })}</p>
              {job.missingPlaceholders.length > 0 && <p className="text-kit-tiny text-kit-accent">{t("connections.comfy.lost", { list: list(job.missingPlaceholders) })}</p>}
            </div>
            <label className={buttonClass("secondary", 36)}>
              {t("connections.comfy.upload")}
              <input
                type="file"
                accept=".json,application/json"
                aria-label={t("connections.comfy.uploadName", { name: job.id })}
                className="sr-only"
                disabled={!!busy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void run(job.id, async () => call(url(job.id), "POST", { json: await file.text() }));
                  event.currentTarget.value = "";
                }}
              />
            </label>
            {job.source === "user" && (
              <button type="button" disabled={!!busy} aria-label={t("connections.comfy.removeName", { name: job.id })} onClick={() => void run(job.id, () => call(url(job.id), "DELETE"))} className={buttonClass("ghost", 36)}>
                {t("connections.comfy.remove")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
    </section>
  );
}

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,99}$/;

export const saveAcp = (backends: AcpBackend[]) => call<AcpSaved>("/api/settings/acp", "PUT", { backends });

/** Kayıtlı komut satırı programı: komutu, modelleri, listede olmayan modeli ekleme ve kaldırma. `rowId`: Codex'te satır ortaktır. */
export function ProgramForm({ backend, desk, onRemoved, removeLabel }: { backend: AcpBackend; desk: ServiceDesk; onRemoved: (name: string) => void; removeLabel?: MessageKey }) {
  const { t } = useI18n();
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<ProbeNote>();
  const id = model.trim();

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (e) {
      setError(errorLine(e, t));
    } finally {
      setBusy(false);
    }
  };
  const find = () => run(async () => {
    setNote({ status: "busy", text: t("connections.open.fetching") });
    try {
      const { acp } = await call<AcpSaved>("/api/settings/acp/discover", "POST", { id: backend.id });
      desk.setAcp(acp.backends);
      setNote({ status: "ok", text: t("connections.probe.models", { n: acp.backends.find((b) => b.id === backend.id)?.models.length ?? 0 }) });
    } catch (e) {
      setNote({ status: "fail", text: errorLine(e, t) });
    }
  });
  /** Programın listesinde görünmeyen bir modeli adıyla ekler (yeni çıkan modeller gibi). */
  const addModel = () => run(async () => {
    const added = { id, name: id };
    const { acp } = await saveAcp(desk.acp.map((b) => (b.id === backend.id
      ? { ...b, custom: [...b.custom.filter((m) => m.id !== id), added], models: [...b.models.filter((m) => m.id !== id), added] }
      : b)));
    desk.setAcp(acp.backends);
    setModel("");
  });
  const remove = () => run(async () => {
    const { acp } = await saveAcp(desk.acp.filter((b) => b.id !== backend.id));
    desk.setAcp(acp.backends);
    onRemoved(backend.label);
  });

  return (
    <section aria-label={backend.label} className="flex flex-col gap-3">
      <p className="text-kit-small text-kit-soft">
        {t("connections.program.command")}: <code className="text-kit-text">{[backend.command, ...backend.args].join(" ")}</code>
        <br />
        {t("connections.program.count", { n: backend.models.length })} · {t(backend.images ? "connections.program.images" : "connections.program.noImages")}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex-[1_1_220px]"><MetinKutusu label={t("connections.program.modelId")} value={model} disabled={busy} onChange={setModel} /></div>
        <Dugme disabled={busy || !MODEL_ID.test(id)} onClick={() => void addModel()}>{t("connections.program.addModel")}</Dugme>
      </div>
      {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
      <DenemeSonucu note={note} />
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {removeLabel ? <Dugme look="ghost" disabled={busy} onClick={() => void remove()}>{t(removeLabel)}</Dugme> : <Kaldir name={backend.label} busy={busy} onRemove={() => void remove()} />}
        <Dugme busy={busy} onClick={() => void find()}>{t("connections.open.fetch")}</Dugme>
      </div>
    </section>
  );
}
