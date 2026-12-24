"use client";

import type { AcpBackend } from "@ys/core/models";
import { useEffect, useRef, useState } from "react";
import type { StudioConfigSnapshot } from "../../../lib/config-types";
import { afterProbe, failing, forgetError, kindOfRow, serviceRowId, serviceRows, serviceWarnings, type HealthMap, type ServiceRow, type ServiceWarning } from "../../../lib/connections";
import type { Translate } from "../../../lib/i18n";
import { omnirouteMigration, savedPayloads } from "../../../lib/openai-draft";
import { Dugme } from "../../../ui/kit/button";
import { Bildirim } from "../../../ui/kit/toast";
import { useI18n } from "../../locale-provider";
import { call, errorLine, probeService, type OpenAiSaved, type ProbeNote } from "./connections-api";
import { ServisPenceresi, type DialogTarget } from "./service-dialog";
import { DenemeSonucu, type ServiceDesk } from "./service-forms";
import { BuBilgisayar } from "./this-computer";

const LOOK = {
  works: { dot: "bg-kit-green", ink: "text-kit-green" },
  error: { dot: "bg-kit-red", ink: "text-kit-red" },
  ready: { dot: "bg-kit-soft", ink: "text-kit-soft" },
  missing: { dot: "bg-kit-accent", ink: "text-kit-accent" },
  off: { dot: "bg-kit-dim", ink: "text-kit-soft" },
} as const;

const nameOf = (row: ServiceRow, t: Translate) => row.name ?? t(`connections.name.${row.kind as Exclude<ServiceRow["kind"], "openai" | "acp">}`);

/** "Resim, video ve yazı modelleri" */
function purposeOf(row: ServiceRow, t: Translate, locale: string): string {
  if (row.kind === "codex") return t(row.caps?.length === 1 ? (row.caps[0] === "text" ? "connections.purpose.codexText" : "connections.purpose.codexImage") : "connections.purpose.codex");
  if (row.kind !== "openai" && row.kind !== "acp") return t(`connections.purpose.${row.kind}`);
  if (!row.caps?.length) return t("connections.purpose.empty");
  const list = new Intl.ListFormat(locale).format(row.caps.map((cap) => t(`connections.cap.${cap}`)));
  return t("connections.purpose.models", { list: list.charAt(0).toLocaleUpperCase(locale) + list.slice(1) });
}

/** Bağlantılar (17): servisler tek listede, düzelecek şeyler üstte tek düğmeyle. Buradaki hiçbir düğme üretim yapmaz. */
export function ConnectionsView({ initialConfig, initialAcp, initialHealth, service }: { initialConfig: StudioConfigSnapshot; initialAcp: AcpBackend[]; initialHealth: HealthMap; service?: string }) {
  const { t, locale } = useI18n();
  const [config, setConfig] = useState(initialConfig);
  const [acp, setAcp] = useState(initialAcp);
  const [health, setHealth] = useState(initialHealth);
  const [probes, setProbes] = useState<Record<string, ProbeNote>>({});
  const [target, setTarget] = useState<DialogTarget>();
  const [running, setRunning] = useState<string>();
  const [fixing, setFixing] = useState<string>();
  const [toast, setToast] = useState<{ text: string; id: number }>();
  const [error, setError] = useState<string>();
  const [computer, setComputer] = useState(false);
  const localeRef = useRef(locale);

  useEffect(() => {
    if (localeRef.current === locale) return;
    localeRef.current = locale;
    setProbes((current) => Object.fromEntries(Object.keys(current).map((id) => [id, { status: "warn", text: t("connections.probe.languageChanged") }])));
  }, [locale, t]);

  const focus = service ? serviceRowId(service) : undefined;
  const rows = serviceRows(config, acp, health, focus);
  const warnings = serviceWarnings(config, rows, health);
  const focused = rows.find((row) => row.id === focus);
  const focusRef = useRef<HTMLLIElement>(null);
  const computerRef = useRef<HTMLDivElement>(null);
  // Adresle gelinen satır ("Bağlantılarda düzelt") açık, vurgulu ve odakta açılır.
  useEffect(() => {
    focusRef.current?.scrollIntoView({ block: "center" });
    focusRef.current?.focus({ preventScroll: true });
  }, []);

  const say = (text: string) => setToast({ text, id: Date.now() });
  const test = async (id: string): Promise<boolean> => {
    const requestedLocale = locale;
    setProbes((cur) => ({ ...cur, [id]: { status: "busy", text: t("connections.testing") } }));
    const { note, acp: saved } = await probeService(id, t, locale);
    if (localeRef.current !== requestedLocale) return false;
    if (saved) setAcp(saved.acp.backends);
    setProbes((cur) => ({ ...cur, [id]: note }));
    if (note.status === "ok") setHealth((cur) => ({ ...cur, [id]: afterProbe(kindOfRow(id), cur[id], new Date().toISOString()) }));
    return note.status !== "fail";
  };
  const forget = (id: string) => setHealth((cur) => ({ ...cur, [id]: forgetError(cur[id]) }));
  const desk: ServiceDesk = { config, acp, probes, setConfig, setAcp, test: async (id) => void (await test(id)), keyChanged: forget };

  const testAll = async () => {
    // Sırayla: aynı anda çok istek zayıf bir yerel servisi gereksiz yere hatalı gösterirdi. Kapalı servis denenmez.
    let ok = 0;
    const list = rows.filter((row) => row.state !== "off");
    for (const row of list) {
      setRunning(nameOf(row, t));
      if (await test(row.id)) ok++;
    }
    setRunning(undefined);
    say(t("connections.tested", { n: list.length, ok }));
  };

  /** Servis listesini yazan düzeltmeler: örnek resim sınırı ve eski OmniRoute ayarının taşınması. */
  const saveProviders = async (id: string, body: object, done: string) => {
    setFixing(id);
    setError(undefined);
    try {
      const { config: next } = await call<OpenAiSaved>("/api/settings/openai-providers", "PUT", body);
      if (next) setConfig(next);
      say(done);
    } catch (e) {
      setError(errorLine(e, t));
    } finally {
      setFixing(undefined);
    }
  };
  const fix = ({ id, kind, row }: ServiceWarning) => {
    if (kind === "hosts") {
      setComputer(true);
      return computerRef.current?.scrollIntoView({ block: "start" });
    }
    const service = row!;
    if (kind === "refs") {
      const providers = savedPayloads(config.openaiProviders.items).map((p) => (p.id === service.ref ? { ...p, capabilities: { ...p.capabilities, i2iMaxRefs: 1 } } : p));
      return void saveProviders(id, { providers }, t("connections.done.refs"));
    }
    if (kind === "migrate") {
      const next = omnirouteMigration(config)!;
      return void saveProviders(id, { providers: [...savedPayloads(config.openaiProviders.items), next], migrateLegacyKeyTo: next.id }, t("connections.done.migrate"));
    }
    if (kind === "session") forget(service.id);
    if (kind === "session" || kind === "network") return void test(service.id);
    setTarget({ id: service.id, focus: kind });
  };

  return (
    <div data-part="baglantilar" className="flex flex-col gap-[22px] text-kit text-kit-text">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-[1_1_320px]">
          <h1 data-part="baslik" className="text-kit-title font-semibold tracking-[-.02em]">{t("connections.title")}</h1>
          <p className="text-[15px]/[22px] text-kit-soft">{t("connections.sub")}</p>
        </div>
        <Dugme size={48} busy={!!running} onClick={() => void testAll()}>{t("connections.testAll")}</Dugme>
        <Dugme size={48} look="primary" onClick={() => setTarget("add")}>{t("connections.add")}</Dugme>
      </div>
      <p role="status" className={running ? "text-kit-small text-kit-soft" : "sr-only"}>{running && t("connections.testingAll", { name: running })}</p>
      {service && !focused && <p role="note" className="rounded-[18px] border border-kit-accent bg-kit-card px-5 py-4">{t("connections.focusMissing")}</p>}
      {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
      {warnings.length > 0 && (
        <ul aria-label={t("connections.warnings")} className="flex flex-col gap-3">
          {warnings.map((warning) => {
            const name = warning.row ? nameOf(warning.row, t) : "";
            return (
              <li key={warning.id} data-part="uyari" className="flex flex-wrap items-center gap-3 rounded-[18px] border border-kit-accent bg-kit-card px-5 py-[18px]">
                <div className="flex-[1_1_340px]">
                  <h2 className="text-base/[23px] font-semibold">{t(`connections.warn.${warning.kind}.title`, { name })}</h2>
                  <p className="text-kit-soft">{t(`connections.warn.${warning.kind}.text`)}</p>
                </div>
                <Dugme look="light" size={48} busy={fixing === warning.id} onClick={() => fix(warning)}>{t(`connections.warn.${warning.kind}.button`)}</Dugme>
              </li>
            );
          })}
        </ul>
      )}
      <ul aria-label={t("connections.list")} data-part="servis-listesi" className="overflow-hidden rounded-2xl border border-kit-line bg-kit-card">
        {rows.map((row) => {
          const name = nameOf(row, t);
          const on = row === focused;
          const note = probes[row.id];
          const own = health[row.id];
          const state = note?.status === "fail" ? "unreachable" : row.state;
          const { dot, ink } = LOOK[state === "unreachable" ? "error" : state];
          return (
            <li
              key={row.id}
              ref={on ? focusRef : undefined}
              tabIndex={on ? -1 : undefined}
              data-part="servis"
              data-service={row.id}
              aria-current={on || undefined}
              className={`kit-focus flex flex-wrap items-center gap-x-5 gap-y-2.5 px-5 py-[18px] not-first:border-t not-first:border-kit-line ${on ? "bg-kit-selected-row" : ""}`}
            >
              <div className="min-w-0 flex-[1_1_260px]">
                <h2 className="text-[15px]/[22px] font-semibold">{name}</h2>
                <p className="text-kit-soft">{purposeOf(row, t, locale)}</p>
              </div>
              <div className="flex-[0_1_180px] text-kit-small">
                <p className={`flex items-center gap-2 ${ink}`}><span aria-hidden="true" className={`size-2 flex-none rounded-full ${dot}`} />{t(row.kind === "codex" && note?.status === "ok" ? "connections.state.probed" : `connections.state.${state}`)}</p>
                <p className="text-kit-soft">{t(`connections.billing.${row.billing}`)}</p>
              </div>
              <div className="flex gap-2">
                <Dugme size={40} label={t("connections.testName", { name })} busy={note?.status === "busy"} disabled={!!running} onClick={() => void test(row.id)}>{t("connections.test")}</Dugme>
                <Dugme size={40} look="ghost" label={t("connections.editName", { name })} onClick={() => setTarget({ id: row.id })}>{t("connections.edit")}</Dugme>
              </div>
              {(note || (on && failing(own))) && (
                <div className="flex basis-full flex-col gap-1">
                  {on && failing(own) && <p className="text-kit-small text-kit-red">{own!.error!.sentence}</p>}
                  <DenemeSonucu note={note} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-kit-small text-kit-soft">{t("connections.foot")}</p>
      <div ref={computerRef}><BuBilgisayar config={config} setConfig={setConfig} open={computer} onToggle={setComputer} /></div>
      {target && (
        <ServisPenceresi
          desk={desk}
          target={target}
          onTarget={setTarget}
          onClose={() => setTarget(undefined)}
          onRemoved={(name) => { setTarget(undefined); say(t("connections.done.removed", { name })); }}
        />
      )}
      <Bildirim text={toast?.text} id={toast?.id} onClose={() => setToast(undefined)} />
    </div>
  );
}
