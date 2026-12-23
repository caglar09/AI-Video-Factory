"use client";

import { RENDER_GL_VALUES, type ConfigFieldKey, type ExecPathKey, type SecretKey } from "@ys/core/config";
import type { ReactNode } from "react";
import type { StudioConfigSnapshot } from "../../../lib/config-types";
import type { FieldDraft, FieldSpec } from "../../../lib/connections";
import type { MessageKey } from "../../../lib/i18n";
import { SecimKutusu } from "../../../ui/kit/select-box";
import { Anahtar } from "../../../ui/kit/switch";
import { MetinKutusu } from "../../../ui/kit/text-field";
import { useI18n } from "../../locale-provider";

const LINK = "kit-focus cursor-pointer self-start rounded text-kit-small text-kit-soft underline hover:text-kit-text disabled:cursor-not-allowed disabled:opacity-40";

/** Anahtar kutusu. Kayıtlı anahtar hiç geri okunmaz: yalnız "kayıtlı" bilgisi gelir, yenisi üstüne yazılır. `value` null "kaldır" demektir. */
export function AnahtarAlani({ label, configured, removable, locked, allowed, value, onChange, disabled, autofocus }: {
  label: string;
  configured: boolean;
  /** Anahtar Stüdyo'dan kaydedilmiş: buradan kaldırılabilir. */
  removable: boolean;
  locked: boolean;
  allowed: boolean;
  value: string | null | undefined;
  onChange: (value: string | null | undefined) => void;
  disabled?: boolean;
  autofocus?: boolean;
}) {
  const { t } = useI18n();
  const removing = value === null;
  const hint = !allowed ? t("connections.keyOff") : locked ? t("connections.locked") : removing ? t("connections.keyRemoveNote") : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <MetinKutusu
        label={label}
        type="password"
        value={value ?? ""}
        placeholder={configured ? t("connections.keySaved") : t("connections.keyNew")}
        hint={hint}
        disabled={disabled || locked || !allowed || removing}
        autofocus={autofocus}
        onChange={(next) => onChange(next || undefined)}
      />
      {removable && allowed && (
        <button type="button" className={LINK} disabled={disabled} onClick={() => onChange(removing ? undefined : null)}>
          {t(removing ? "common.undo" : "connections.keyRemove")}
        </button>
      )}
    </div>
  );
}

/**
 * Ayar alanları (`FieldSpec`). Değişiklik taslakta birikir, pencere tek istekle kaydeder. Terminalden ayarlı değer kilitlidir; Stüdyo'dan
 * değiştirilmiş değer "Eski değere dön" ile bırakılır.
 */
export function AyarAlanlari({ fields, config, draft, onDraft, disabled, autofocus }: {
  fields: readonly FieldSpec[];
  config: StudioConfigSnapshot;
  draft: FieldDraft;
  onDraft: (next: FieldDraft) => void;
  disabled?: boolean;
  /** Bu alan pencere açılınca odaklanır. */
  autofocus?: string;
}) {
  const { t } = useI18n();
  const labelOf = (key: string) => t(`connections.field.${key}` as MessageKey);
  const put = (part: keyof FieldDraft, key: string, value: string | null | undefined, drop?: keyof FieldDraft) => {
    const next: FieldDraft = { ...draft, [part]: { ...draft[part] } };
    if (value === undefined) delete next[part][key];
    else next[part][key] = value;
    if (drop) {
      next[drop] = { ...next[drop] };
      delete next[drop][key];
    }
    onDraft(next);
  };

  const secret = (key: SecretKey) => (
    <AnahtarAlani
      key={key}
      label={labelOf(key)}
      configured={config.secrets[key].configured}
      removable={config.secrets[key].source === "panel"}
      locked={config.secrets[key].source === "shell"}
      allowed={config.flags.allowSecrets}
      value={draft.secrets[key]}
      onChange={(value) => put("secrets", key, value)}
      disabled={disabled}
      autofocus={autofocus === key}
    />
  );

  /** Ayar satırının ortak yanı: kilit yazısı ve "Eski değere dön". */
  const setting = (key: ConfigFieldKey, part: "values" | "programs", field: (value: string, locked: boolean, hint?: string) => ReactNode, extra?: string) => {
    const locked = config.sources[key] === "shell";
    const resetting = draft[part][key] === null;
    const value = resetting ? "" : draft.values[key] ?? config.effectiveValues[key] ?? "";
    const hint = locked ? t("connections.locked") : resetting ? t("connections.resetNote") : extra;
    return (
      <div key={key} data-field={key} className="flex flex-col gap-1.5">
        {field(value, locked, hint)}
        {config.sources[key] === "panel" && (
          <button type="button" className={LINK} disabled={disabled} onClick={() => put(part, key, resetting ? undefined : null, part === "programs" ? "values" : undefined)}>
            {t(resetting ? "common.undo" : "connections.reset")}
          </button>
        )}
      </div>
    );
  };

  const program = (key: ExecPathKey) => {
    const candidates = config.execCandidates[key] ?? [];
    return setting(key, "programs", (value, locked, hint) => {
      const chosen = draft.programs[key] ?? (key in draft.values ? "" : candidates.find((c) => c.path === value)?.id ?? "");
      // Bulunanlar arasında olmayan kayıtlı yol da görünür; yoksa kutu boşmuş gibi durur.
      const empty = value && !chosen ? value : t(candidates.length > 0 ? "connections.program.pick" : "connections.program.none");
      return (
        <>
          <SecimKutusu label={labelOf(key)} value={chosen} disabled={disabled || locked} onChange={(id) => put("programs", key, id || null, "values")}>
            <option value="">{empty}</option>
            {candidates.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </SecimKutusu>
          {config.flags.allowExecPaths && (
            <MetinKutusu label={t("connections.program.path", { name: labelOf(key) })} value={value} disabled={disabled || locked} onChange={(path) => put("values", key, path, "programs")} />
          )}
          {hint && <p className="text-kit-tiny text-kit-soft">{hint}</p>}
        </>
      );
    }, config.flags.allowExecPaths ? undefined : t("connections.program.locked"));
  };

  return (
    <>
      {fields.map((field) => {
        if (field.type === "secret") return secret(field.key);
        if (field.type === "program") return program(field.key);
        const label = labelOf(field.key);
        if (field.type === "switch") {
          return setting(field.key, "values", (value, locked, hint) => (
            <Anahtar label={label} hint={hint} checked={value === field.on} disabled={disabled || locked} onChange={(on) => put("values", field.key, on ? field.on : field.off)} />
          ));
        }
        if (field.type === "choice") {
          return setting(field.key, "values", (value, locked, hint) => (
            <>
              <SecimKutusu label={label} value={value || RENDER_GL_VALUES[0]} disabled={disabled || locked} onChange={(next) => put("values", field.key, next)}>
                {RENDER_GL_VALUES.map((gl) => <option key={gl} value={gl}>{gl}</option>)}
              </SecimKutusu>
              {hint && <p className="text-kit-tiny text-kit-soft">{hint}</p>}
            </>
          ));
        }
        const local = field.type === "address" && !config.flags.allowRemoteUrls ? t("connections.addressLocal") : undefined;
        return setting(field.key, "values", (value, locked, hint) => (
          <MetinKutusu
            label={label}
            type={field.type === "number" ? "number" : "text"}
            value={value}
            placeholder={field.example}
            hint={hint}
            disabled={disabled || locked}
            autofocus={autofocus === field.key}
            onChange={(next) => put("values", field.key, next)}
          />
        ), local);
      })}
    </>
  );
}
