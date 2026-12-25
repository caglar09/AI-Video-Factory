"use client";

import { useId, useRef } from "react";
import type { Billing } from "@ys/core";
import type { Translate } from "../../lib/i18n";
import { useI18n } from "../locale-provider";
import { limitOf } from "../../lib/limit";
import type { Estimate } from "../../ui/kit/cost-line";
import { LimitNote } from "../../ui/limit-note";
import type { StartedWork } from "./photo-panel";
import type { StudioCharacter } from "./types";
import { useQuote } from "./use-quote";

/** Karakter, oyun varlığı ve 3D panellerinin ortak parçaları: istek, tutar tahmini, metin alanları, harcama sınırı. */

/** Seçili stil projenin varsayılanı mı. Kendi stillerin hepsinin paket kimliği "custom" olduğundan kayıt kimliği de tutmalı. */
export const isProjectStyle = (project: { defaultStylePackId?: string; defaultCustomStyleId?: string } | undefined, style: string, customStyleId = ""): boolean =>
  Boolean(project?.defaultStylePackId) && style === project!.defaultStylePackId && (!project!.defaultCustomStyleId || customStyleId === project!.defaultCustomStyleId);

interface StyleFields { style: string; customStyleId?: string }

/**
 * Seçili karakterin kayıtlı stili ön seçilir. Kullanıcı stili kendisi seçtiyse (ya da taslaktaki stil panelin
 * varsayılanından farklıysa) kendi seçimi kalır ve undefined döner.
 */
export function characterStyleOf(values: StyleFields & { styleChosen?: boolean }, defaults: StyleFields, characters: readonly StudioCharacter[], selected: readonly string[]): StyleFields | undefined {
  if (values.styleChosen || values.style !== defaults.style || (values.customStyleId ?? "") !== (defaults.customStyleId ?? "")) return undefined;
  const own = selected.map((id) => characters.find((c) => c.id === id)).find((c) => c?.style);
  return own && { style: own.style!, customStyleId: own.customStyleId ?? "" };
}

export const FIELD = "kit-focus block w-full rounded-xl border border-kit-line bg-kit-field p-3 text-kit/[21px] text-kit-text placeholder:text-kit-dim";

export interface Sent<T> { ok: boolean; status: number; body: T & { error?: string } }

export async function postJson<T>(url: string, body: unknown): Promise<Sent<T>> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { ok: response.ok, status: response.status, body: (await response.json().catch(() => ({}))) as T & { error?: string } };
}

/**
 * Yeni iş isteği: her kullanıcı gönderiminin bir kimliği vardır. İş açıldığı bilinmeden (yanıt kaybı, hata) aynı
 * gövdenin tekrarı aynı kimlikle gider ve sunucu ikinci iş açmaz; gövde değişince ya da iş açılınca kimlik yenilenir.
 */
export function useWorkRequest() {
  const pending = useRef<{ key: string; id: string }>(undefined);
  return async (project: string | undefined, body: { kind?: string; input: unknown }) => {
    const url = `/api/projects/${encodeURIComponent(project ?? "projesiz")}/works`;
    const key = JSON.stringify([url, body]);
    // `crypto.randomUUID` yalnız güvenli bağlamda vardır; Stüdyo ağdaki bir adla http'den de açılabilir.
    if (pending.current?.key !== key) pending.current = { key, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}` };
    const sent = await postJson<{ work?: StartedWork }>(url, { ...body, request: pending.current.id });
    if (sent.ok && sent.body.work) pending.current = undefined;
    return sent;
  };
}

interface EstimateAnswer { totalUsd?: number | null; providerId?: string | null; priceKnown?: boolean; unknownProviders?: string[]; billing?: Billing; local?: boolean; drawingUnused?: boolean; tooManyRefs?: { needed: number; max?: number } }

/**
 * Düğmenin altındaki tutar (§6.11): gövde değişince kısa bekleyip sunucudan sorulur. `body` yoksa sorulmaz. Fiyat
 * bilinmiyorsa sayı yazılmaz. `missing`: cevap geldi ama işi yapabilecek servis yok. `failed`: güncel girdinin tutarı
 * hesaplanamadı.
 */
export function useEstimate(body: string | undefined): { cost?: Estimate; missing: boolean; failed: boolean; unknown: string[]; providerId?: string; billing?: Billing; local?: boolean; drawingUnused?: boolean; tooManyRefs?: { needed: number; max?: number } } {
  const { value, failed } = useQuote<EstimateAnswer>(body);
  return {
    cost: value?.providerId ? { usd: value.totalUsd ?? null, priceKnown: value.priceKnown ?? value.totalUsd !== null, unknownProviders: value.unknownProviders ?? [] } : undefined,
    missing: Boolean(value && !value.providerId),
    failed,
    unknown: value?.unknownProviders ?? [],
    ...(value?.providerId ? { providerId: value.providerId } : {}),
    ...(value?.billing ? { billing: value.billing } : {}),
    ...(value?.local ? { local: true } : {}),
    ...(value?.drawingUnused ? { drawingUnused: true } : {}),
    ...(value?.tooManyRefs ? { tooManyRefs: value.tooManyRefs } : {}),
  };
}

/** Model bu kadar referansı almıyorsa başlatmayı kapatan cümle. */
export const refsSentence = (short: { needed: number; max?: number }, t: Translate): string =>
  short.max === undefined ? t("tools.ref.noService", { needed: short.needed }) : t("tools.ref.modelMax", { needed: short.needed, max: short.max });

/** Etiketli metin alanı; `rows` 1 ise tek satır. */
export function Alan({ label, value, onChange, rows = 1, maxLength, placeholder, hint, part }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
  hint?: string;
  part?: string;
}) {
  const id = useId();
  const shared = { id, value, maxLength, placeholder, "aria-describedby": hint ? `${id}-hint` : undefined };
  return (
    <div data-part={part} className="flex flex-col gap-2">
      <label htmlFor={id} className="font-medium">{label}</label>
      {rows > 1
        ? <textarea {...shared} rows={rows} onChange={(event) => onChange(event.target.value)} className={`${FIELD} resize-y`} />
        : <input {...shared} type="text" autoComplete="off" onChange={(event) => onChange(event.target.value)} className={`${FIELD} min-h-11 py-2`} />}
      {hint && <p id={`${id}-hint`} className="text-kit-tiny text-kit-soft">{hint}</p>}
    </div>
  );
}

/** İsteğe bağlı harcama sınırı; boş "Sınır yok". Yazıldıysa fiyat bildirmeyen servisler için uyarı görünür. */
export function SinirAlani({ value, onChange, services }: { value: string; onChange: (value: string) => void; services: string[] }) {
  const { t } = useI18n();
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-medium">{t("studio.photo.limit")}</label>
      <input id={id} type="number" inputMode="decimal" min="0.01" step="0.01" value={value} placeholder={t("studio.photo.limitNone")} onChange={(event) => onChange(event.target.value)} className={`${FIELD} min-h-11 py-2`} />
      {limitOf(value) !== undefined && <LimitNote services={services} />}
    </div>
  );
}
