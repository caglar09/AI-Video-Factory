"use client";

import type { OpenAiProviderBilling } from "@ys/core";
import { useState } from "react";
import { buildProviderPayload, draftNeedsPrice, editDraft, MODEL_FIELDS, openaiKeyName, savedPayloads, type OpenAiDraft } from "../../../lib/openai-draft";
import { GelismisBolum } from "../../../ui/kit/advanced";
import { Dugme } from "../../../ui/kit/button";
import { SecimKutusu } from "../../../ui/kit/select-box";
import { Anahtar } from "../../../ui/kit/switch";
import { MetinKutusu } from "../../../ui/kit/text-field";
import { useI18n } from "../../locale-provider";
import { ModelMultiSelect } from "../../models/chat-model-picker";
import { AnahtarAlani } from "./config-fields";
import { call, draftModels, errorLine, type OpenAiSaved, type ProbeNote } from "./connections-api";
import { FormAlti, Kaldir, type ServiceDesk } from "./service-forms";

const CAPS = ["chat", "t2i", "video", "tts"] as const;
/** Her yapılan işin fiyat alanları; yalnız açık olanlar sorulur. */
const PRICES = [
  ["chat", "chatInputUsd", "connections.open.price.chatIn"],
  ["chat", "chatOutputUsd", "connections.open.price.chatOut"],
  ["t2i", "t2iUsd", "connections.open.price.t2i"],
  ["video", "videoUsd", "connections.open.price.video"],
  ["tts", "ttsUsd", "connections.open.price.tts"],
] as const;

const namesOf = (text: string) => text.split(",").map((name) => name.trim()).filter(Boolean);
const hasModels = (draft: OpenAiDraft) => MODEL_FIELDS.some(([cap, field]) => draft[cap] && namesOf(draft[field]).length > 0);
const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).hostname : "");
/** Yeni serviste modeli seçilmeyen işler kapanır: kullanıcı yalnız kullandığını seçer. Adı yazılmadıysa adresi ad olur. */
const usedOnly = (draft: OpenAiDraft): OpenAiDraft => ({ ...draft, label: draft.label.trim() || hostOf(draft.baseUrl) || draft.id, ...Object.fromEntries(MODEL_FIELDS.map(([cap, field]) => [cap, draft[cap] && namesOf(draft[field]).length > 0])) });

/**
 * OpenAI uyumlu servisin penceresi (OmniRoute, OpenAI, Ollama ve benzerleri). `saved` yoksa yeni servistir: ilk basış adresi dener ve
 * modelleri getirir, model seçilince kaydeder; sunucu açık bir işin modelsiz kaydını kabul etmez.
 */
export function OpenAiForm({ initial, saved, desk, focus, onSaved, onRemoved }: {
  initial: OpenAiDraft;
  saved: boolean;
  desk: ServiceDesk;
  focus?: "key" | "address" | "price";
  onSaved: (id: string) => void;
  onRemoved: (name: string) => void;
}) {
  const { t } = useI18n();
  const { openaiProviders: list, flags } = desk.config;
  const [draft, setDraft] = useState(initial);
  const [key, setKey] = useState<string | null>();
  const [found, setFound] = useState<string[]>([]);
  // Kutuya yazılıp eklenmemiş model adları sessizce kaybolmasın: kayıt önce bunları söyler.
  const [pending, setPending] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(focus === "price");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<ProbeNote>();
  const locked = list.source === "shell";
  const off = busy || locked;
  const rowId = `openai:${draft.id.trim()}`;
  const patch = (next: Partial<OpenAiDraft>) => setDraft((cur) => ({ ...cur, ...next }));
  /** Fiyat bildirmeyen serviste fiyat yazmak onu ücretli yapar: harcama onayı ve sınırı böyle uygulanır (§7.10). */
  const price = (field: (typeof PRICES)[number][1], value: string) => patch({ [field]: value, ...(draft.billingKind === "unknown" && value.trim() ? { billingKind: "paid" as const } : {}) });

  const failWith = (e: unknown) => setError(errorLine(e, t));
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (e) {
      failWith(e);
    } finally {
      setBusy(false);
    }
  };
  const fetchModels = () => run(async () => {
    setNote({ status: "busy", text: t("connections.open.fetching") });
    try {
      const models = await draftModels(draft, key ?? "");
      setFound(models);
      setOpen(true);
      setNote({ status: "ok", text: hasModels(draft) ? t("connections.probe.models", { n: models.length }) : t("connections.open.pickModels", { n: models.length }) });
    } catch (e) {
      setNote({ status: "fail", text: errorLine(e, t) });
    }
  });

  const save = async () => {
    setNote(undefined);
    setError(undefined);
    const waiting = MODEL_FIELDS.find(([cap]) => draft[cap] && pending[cap]);
    if (waiting && !locked) {
      setOpen(true);
      setError(t("connections.open.pending", { name: pending[waiting[0]]!, field: t(`connections.open.models.${waiting[0]}`) }));
      return;
    }
    if (!saved && !hasModels(draft)) return fetchModels();
    const body: { providers?: unknown[]; secrets?: Record<string, string | null> } = {};
    if (!locked) {
      try {
        const next = buildProviderPayload(saved ? draft : usedOnly(draft), t("connections.open.badPrice"));
        const others = savedPayloads(list.items);
        body.providers = saved ? others.map((p, at) => (list.items[at]!.id === initial.id ? next : p)) : [...others, next];
      } catch (e) {
        setOpen(true);
        return failWith(e);
      }
    }
    const typed = key === null ? null : key?.trim();
    if (typed !== undefined && typed !== "") body.secrets = { [openaiKeyName(draft.id)]: typed };
    await run(async () => {
      if (Object.keys(body).length > 0) {
        const { config } = await call<OpenAiSaved>("/api/settings/openai-providers", "PUT", body);
        if (config) {
          desk.setConfig(config);
          const now = config.openaiProviders.items.find((p) => p.id === draft.id.trim());
          if (now) setDraft(editDraft(now));
        }
        setKey(undefined);
        if (body.secrets) desk.keyChanged(rowId);
      }
      onSaved(rowId);
      await desk.test(rowId);
    });
  };

  const remove = () => run(async () => {
    const { config } = await call<OpenAiSaved>("/api/settings/openai-providers", "PUT", { providers: savedPayloads(list.items.filter((p) => p.id !== initial.id)) });
    if (config) desk.setConfig(config);
    onRemoved(initial.label || initial.id);
  });

  const known = [...new Set([...found, ...(desk.probes[rowId]?.models ?? [])])];
  return (
    <>
      {locked && <p role="note" className="text-kit-small text-kit-accent">{t("connections.open.locked")}</p>}
      <MetinKutusu
        label={t("connections.address")}
        value={draft.baseUrl}
        hint={flags.allowRemoteUrls ? undefined : t("connections.addressRemote")}
        disabled={off}
        autofocus={focus === "address"}
        onChange={(baseUrl) => patch({ baseUrl })}
      />
      <AnahtarAlani
        label={t("connections.key")}
        configured={draft.secretConfigured}
        removable={draft.secretSource === "panel"}
        locked={draft.secretSource === "shell"}
        allowed={flags.allowSecrets}
        value={key}
        onChange={setKey}
        disabled={busy}
        autofocus={focus === "key"}
      />
      {saved && draftNeedsPrice(draft) && <p role="note" className="text-kit-small text-kit-accent">{t("connections.open.needsPrice")}</p>}
      <GelismisBolum label={t("connections.details")} open={open} onToggle={setOpen}>
        <Dugme disabled={busy} onClick={() => void fetchModels()}>{t("connections.open.fetch")}</Dugme>
        <div role="group" aria-label={t("connections.open.usedFor")} className="flex flex-col">
          <p className="text-kit-small text-kit-soft">{t("connections.open.usedFor")}</p>
          {CAPS.map((cap) => <Anahtar key={cap} label={t(`connections.open.cap.${cap}`)} checked={draft[cap]} disabled={off} onChange={(on) => patch({ [cap]: on })} />)}
          {draft.t2i && <Anahtar label={t("connections.open.cap.i2i")} hint={t("connections.open.cap.i2iHint")} checked={draft.i2i} disabled={off} onChange={(i2i) => patch({ i2i })} />}
        </div>
        {draft.t2i && draft.i2i && (
          <MetinKutusu label={t("connections.open.refs")} type="number" value={draft.i2iMaxRefs ?? ""} placeholder="3" hint={t("connections.open.refsHint")} disabled={off} onChange={(i2iMaxRefs) => patch({ i2iMaxRefs })} />
        )}
        {MODEL_FIELDS.map(([cap, field]) => draft[cap] && (
          <ModelMultiSelect
            key={cap}
            label={t(`connections.open.models.${cap}`)}
            models={known}
            selected={namesOf(draft[field])}
            disabled={off}
            showDefault={cap !== "chat"}
            onChange={(next) => patch({ [field]: next.join(", ") })}
            onPendingChange={(text) => setPending((cur) => ((cur[cap] ?? "") === text ? cur : { ...cur, [cap]: text }))}
          />
        ))}
        {(draft.t2i || draft.video || draft.tts) && <p className="text-kit-tiny text-kit-soft">{t("connections.open.modelsHint")}</p>}
        {draft.tts && <MetinKutusu label={t("connections.open.voice")} value={draft.ttsVoice} disabled={off} onChange={(ttsVoice) => patch({ ttsVoice })} />}
        <SecimKutusu label={t("connections.open.billing")} value={draft.billingKind} disabled={off} onChange={(kind) => patch({ billingKind: kind as OpenAiProviderBilling["kind"] })}>
          {(["free", "paid", "unknown"] as const).map((kind) => <option key={kind} value={kind}>{t(`connections.billing.${kind}`)}</option>)}
        </SecimKutusu>
        {draft.billingKind !== "free" && (
          <>
            {draft.billingKind === "unknown" && <p className="text-kit-tiny text-kit-soft">{t("connections.open.priceHint")}</p>}
            <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
              {PRICES.filter(([cap]) => draft[cap]).map(([, field, label], at) => (
                <MetinKutusu key={field} label={t(label)} type="number" value={draft[field]} disabled={off} autofocus={focus === "price" && at === 0} onChange={(value) => price(field, value)} />
              ))}
            </div>
          </>
        )}
        <MetinKutusu label={t("connections.open.name")} value={draft.label} disabled={off} onChange={(label) => patch({ label })} />
        {/* Kimlik değişince anahtar ve görev seçimleri eski adda kalırdı; kayıtlı servisin kimliği bu yüzden sabittir. */}
        <MetinKutusu label={t("connections.open.id")} value={draft.id} hint={saved ? undefined : t("connections.open.idHint")} disabled={off || saved} onChange={(id) => patch({ id })} />
        <MetinKutusu label={t("connections.open.quality")} type="number" value={draft.qualityPrior} disabled={off} onChange={(qualityPrior) => patch({ qualityPrior })} />
        {saved && <Anahtar label={t("connections.open.enabled")} checked={draft.enabled} disabled={off} onChange={(enabled) => patch({ enabled })} />}
      </GelismisBolum>
      <FormAlti error={error} note={note ?? (saved ? desk.probes[rowId] : undefined)} busy={busy} onSave={() => void save()}>
        {saved && !locked && <Kaldir name={initial.label || initial.id} busy={busy} onRemove={() => void remove()} />}
      </FormAlti>
    </>
  );
}
