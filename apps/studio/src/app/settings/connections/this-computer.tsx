"use client";

import { useState } from "react";
import type { ProbeResponse, StudioConfigSnapshot } from "../../../lib/config-types";
import { COMPUTER_FIELDS, COMPUTER_PROBES, configUpdate, EMPTY_DRAFT, type FieldDraft } from "../../../lib/connections";
import { GelismisBolum } from "../../../ui/kit/advanced";
import { Dugme } from "../../../ui/kit/button";
import { useI18n } from "../../locale-provider";
import { AyarAlanlari } from "./config-fields";
import { call, errorLine, type ProbeNote } from "./connections-api";
import { DenemeSonucu } from "./service-forms";

type Tool = (typeof COMPUTER_PROBES)[number];

/** "Bu bilgisayar" (§5.5): video çizimi, yerel programlar, sınırlar, terminalden gelen ayarlar ve kullanılmayan servislerin nedenleri. */
export function BuBilgisayar({ config, setConfig, open, onToggle }: { config: StudioConfigSnapshot; setConfig: (next: StudioConfigSnapshot) => void; open: boolean; onToggle: (open: boolean) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<FieldDraft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<ProbeNote>();
  const [notes, setNotes] = useState<Partial<Record<Tool, ProbeNote>>>({});
  const body = configUpdate(draft);

  const save = async () => {
    setBusy(true);
    setMessage(undefined);
    try {
      setConfig(await call<StudioConfigSnapshot>("/api/settings/config", "PUT", body));
      setDraft(EMPTY_DRAFT);
      setMessage({ status: "ok", text: t("connections.saved") });
    } catch (e) {
      setMessage({ status: "fail", text: errorLine(e, t) });
    } finally {
      setBusy(false);
    }
  };
  const test = async (tool: Tool) => {
    const put = (note: ProbeNote) => setNotes((cur) => ({ ...cur, [tool]: note }));
    put({ status: "busy", text: t("connections.testing") });
    try {
      const { status, detail } = await call<Partial<ProbeResponse>>("/api/settings/test", "POST", { target: tool });
      put({ status: status ?? "fail", text: detail ?? "" });
    } catch (e) {
      put({ status: "fail", text: errorLine(e, t) });
    }
  };
  // Kayıttan düşen servisler de burada: neden listede olmadıkları yazar.
  const unused = [...config.openaiProviders.warnings, ...config.catalog.skipped];

  return (
    <GelismisBolum label={t("connections.computer")} summary={t("connections.computer.sub")} open={open} onToggle={onToggle} part="bu-bilgisayar">
      <div className="grid grid-cols-2 gap-x-5 gap-y-3.5 max-[820px]:grid-cols-1">
        <AyarAlanlari fields={COMPUTER_FIELDS} config={config} draft={draft} onDraft={setDraft} disabled={busy} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Dugme look="primary" busy={busy} disabled={!body} onClick={() => void save()}>{t("connections.computer.save")}</Dugme>
        <DenemeSonucu note={message} />
      </div>
      <ul className="flex flex-wrap gap-2.5">
        {COMPUTER_PROBES.map((tool) => (
          <li key={tool} className="flex flex-col gap-1">
            <Dugme size={40} busy={notes[tool]?.status === "busy"} onClick={() => void test(tool)}>{t("connections.computer.test", { name: t(`connections.computer.${tool}`) })}</Dugme>
            <DenemeSonucu note={notes[tool]} />
          </li>
        ))}
      </ul>
      {unused.length > 0 && (
        <section aria-label={t("connections.computer.skipped")} className="flex flex-col gap-1.5 text-kit-small">
          <h3 className="font-semibold">{t("connections.computer.skipped")}</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-kit-soft">{unused.map((reason, at) => <li key={at}>{reason}</li>)}</ul>
        </section>
      )}
      <section aria-label={t("connections.computer.fixed")} className="flex flex-col gap-1.5 text-kit-small">
        <h3 className="font-semibold">{t("connections.computer.fixed")}</h3>
        <p className="text-kit-soft">{t("connections.computer.fixedHint")}</p>
        <dl className="flex flex-col">
          {config.bootstrap.map((row) => (
            <div key={row.key} className="flex flex-wrap justify-between gap-2 border-t border-kit-line py-1.5">
              <dt><code>{row.key}</code></dt>
              <dd className={`break-all ${row.configured ? "text-kit-text" : "text-kit-soft"}`}>{row.value ?? t(row.configured ? "connections.computer.set" : "connections.computer.unset")}</dd>
            </div>
          ))}
        </dl>
      </section>
    </GelismisBolum>
  );
}
