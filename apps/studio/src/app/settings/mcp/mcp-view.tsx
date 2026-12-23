"use client";

import { avfSkillsInstallCommand, MCP_CLIENTS, mcpEnv, mcpHttpCommand, mcpSetup, type McpPermissions, type McpSetupClient } from "@ys/pipeline/mcp-commands";
import type { McpStatus, McpTest } from "@ys/pipeline/service";
import { useId, useRef, useState, type ReactNode } from "react";
import type { MessageKey } from "../../../lib/i18n";
import { SPENDING_TOOLS } from "../../../lib/mcp-tools";
import { GelismisBolum } from "../../../ui/kit/advanced";
import { CopyButton, LogBox } from "../../../ui/kit/attempts";
import { Dugme } from "../../../ui/kit/button";
import { Secenek } from "../../../ui/kit/choice-group";
import { MetinKutusu } from "../../../ui/kit/text-field";
import { useI18n } from "../../locale-provider";

/** Programların MCP'de kendilerine verdikleri adlar; tanınmayan ad olduğu gibi gösterilir. */
const PROGRAM_NAMES: Record<string, string> = { "claude-code": "Claude Code", "codex-mcp-client": "Codex", "cursor-vscode": "Cursor" };
const CARD = "overflow-hidden rounded-2xl border border-kit-line bg-kit-card";
const ROW = "flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-kit-line px-5 py-4";
const LABEL = "flex-[0_1_160px] font-semibold";

function Komut({ text }: { text: string }) {
  return (
    <div data-part="komut" className="flex min-w-0 flex-col items-start gap-2">
      <div className="w-full min-w-0"><LogBox text={text} /></div>
      <div className="flex items-center gap-2"><CopyButton key={text} text={text} /></div>
    </div>
  );
}

/** Ayarlar → MCP (§6.21): sunucu açılıyor mu, programlara eklenmiş mi, kim kullandı; kurulum, skill'ler ve araçlar. */
export function McpView({ initial }: { initial: McpStatus }) {
  const { t, fmt } = useI18n();
  const [status, setStatus] = useState(initial);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string>();
  const stateOf = (id: McpSetupClient) => status.clients.find((c) => c.id === id)?.state;
  const [client, setClient] = useState<McpSetupClient>(() => (stateOf("claude") === "added" && stateOf("codex") !== "added" ? "codex" : "claude"));
  const [permissions, setPermissions] = useState<McpPermissions>({ budgetUsd: "", dirs: "", locale: "en" });
  const setupRef = useRef<HTMLElement>(null);
  const dirsId = useId();
  const { lastTest, lastUse, skills, install, http } = status;
  const env = mcpEnv(permissions, install.windows);
  const terminal = client === "claude" || client === "codex";

  const test = async () => {
    setTesting(true);
    setError(undefined);
    try {
      const res = await fetch("/api/mcp/test", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const body = (await res.json()) as McpTest & { error?: string };
      if (!res.ok) return setError(body.error);
      setStatus((cur) => ({ ...cur, lastTest: body }));
      const fresh = await fetch("/api/mcp");
      if (fresh.ok) setStatus((await fresh.json()) as McpStatus);
    } catch {
      setError(t("mcp.offline"));
    } finally {
      setTesting(false);
    }
  };
  const show = (id: McpSetupClient) => {
    setClient(id);
    setupRef.current?.scrollIntoView({ block: "start" });
    setupRef.current?.focus({ preventScroll: true });
  };
  const skillsText = skills.installed === 0 ? "missing" : skills.stale > 0 ? "stale" : skills.installed < skills.total ? "some" : "ready";
  const tools = lastTest?.tools ?? [];
  const toolName = (tool: string) => {
    const key = `mcp.tool.${tool}` as MessageKey;
    const name = t(key);
    return name === key ? tool : name;
  };
  const step = (n: number, children: ReactNode) => (
    <li className="flex min-w-0 gap-3">
      <span aria-hidden="true" className="flex size-6 flex-none items-center justify-center rounded-full bg-kit-field text-kit-small">{n}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">{children}</div>
    </li>
  );

  return (
    <div data-part="mcp" className="flex flex-col gap-[22px] text-kit text-kit-text">
      <div>
        <h1 className="text-kit-title font-semibold tracking-[-.02em]">{t("mcp.title")}</h1>
        <p className="text-[15px]/[22px] text-kit-soft">{t("mcp.sub")}</p>
      </div>
      {!status.clients.some((c) => c.state === "added") && (
        <p data-part="eklenmemis" role="note" className="rounded-[18px] border border-kit-accent bg-kit-card px-5 py-4">{t("mcp.none")}</p>
      )}

      <section data-part="durum" aria-label={t("mcp.status")} className={CARD}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <h2 className="text-base/[23px] font-semibold">{t("mcp.status")}</h2>
          <Dugme size={40} busy={testing} onClick={() => void test()}>{t("mcp.test")}</Dugme>
        </div>
        <div className={ROW}>
          <p className={LABEL}>{t("mcp.server")}</p>
          <div role="status" className="min-w-0 flex-[1_1_260px]">
            {testing ? <p className="text-kit-soft">{t("mcp.testing")}</p>
              : !lastTest ? <p className="text-kit-soft">{t("mcp.server.never")}</p>
              : <p className={lastTest.ok ? "text-kit-green" : "text-kit-red"}>
                  <span aria-hidden="true">{lastTest.ok ? "✓ " : "✗ "}</span>
                  {lastTest.ok ? t("mcp.server.ok", { n: lastTest.tools.length }) : t("mcp.server.fail")}
                  <span suppressHydrationWarning className="ml-3 text-kit-small text-kit-soft">{fmt.ago(lastTest.at)}</span>
                </p>}
            {!testing && lastTest && !lastTest.ok && <p className="text-kit-small break-words whitespace-pre-wrap text-kit-soft">{lastTest.timedOut ? t("mcp.server.timeout") : lastTest.error}</p>}
            {error && <p className="text-kit-small text-kit-red">{error}</p>}
          </div>
        </div>
        {status.clients.map(({ id, state }) => (
          <div key={id} data-client={id} className={ROW}>
            <p className={LABEL}>{t(`mcp.client.${id}`)}</p>
            <p className={`flex-[1_1_160px] ${state === "added" ? "text-kit-green" : "text-kit-soft"}`}>
              {state === "added" && <span aria-hidden="true">✓ </span>}
              {t(`mcp.state.${state}`)}
            </p>
            {state !== "added" && <Dugme size={36} label={t("mcp.howFor", { name: t(`mcp.client.${id}`) })} onClick={() => show(id)}>{t("mcp.how")}</Dugme>}
          </div>
        ))}
        <div data-part="son-kullanan" className={ROW}>
          <p className={LABEL}>{t("mcp.lastUse")}</p>
          {lastUse ? (
            <p className="min-w-0 flex-[1_1_260px]">
              {PROGRAM_NAMES[lastUse.client] ?? (lastUse.client || t("mcp.lastUse.unknownName"))}
              <span suppressHydrationWarning>{`, ${fmt.ago(lastUse.at)}, "${toolName(lastUse.tool)}"`}</span>
              {!lastUse.ok && <span className="text-kit-red">{` (${t("mcp.lastUse.failed")})`}</span>}
            </p>
          ) : <p className="flex-[1_1_260px] text-kit-soft">{t("mcp.lastUse.none")}</p>}
        </div>
        {http.listening && <p data-part="http-acik" className="border-t border-kit-line px-5 py-3 text-kit-small text-kit-soft">{t("mcp.http.on", { port: http.port })}</p>}
      </section>

      <section ref={setupRef} tabIndex={-1} data-part="kurulum" aria-label={t("mcp.setup")} className={`kit-focus flex flex-col gap-4 p-5 ${CARD}`}>
        <h2 className="text-base/[23px] font-semibold">{t("mcp.setup")}</h2>
        <div className="max-[600px]:[&>div]:!grid-cols-2">
          <Secenek label={t("mcp.setup.which")} options={MCP_CLIENTS.map((value) => ({ value, label: t(`mcp.client.${value}`) }))} value={client} onChange={setClient} />
        </div>
        <ol className="flex flex-col gap-4">
          {step(1, <>
            <p>{t(terminal ? "mcp.step.terminal" : client === "cursor" ? "mcp.step.cursor" : "mcp.step.other")}</p>
            <Komut text={mcpSetup(client, install, env)} />
          </>)}
          {step(2, <p>{t("mcp.step.restart")}</p>)}
          {step(3, <p>{t("mcp.step.check")}</p>)}
        </ol>
        <div className="flex flex-col">
          <GelismisBolum label={t("mcp.permissions")} part="izinler">
            <p className="text-kit-small text-kit-soft">{t("mcp.permissions.note")}</p>
            <MetinKutusu type="number" label={t("mcp.permissions.budget")} hint={t("mcp.permissions.budgetHint")} value={permissions.budgetUsd!} onChange={(budgetUsd) => setPermissions((p) => ({ ...p, budgetUsd }))} />
            <div className="flex flex-col gap-1.5">
              <label htmlFor={dirsId} className="text-kit-small text-kit-soft">{t("mcp.permissions.dirs")}</label>
              <textarea id={dirsId} rows={2} spellCheck={false} aria-describedby={`${dirsId}-hint`} value={permissions.dirs} onChange={(event) => setPermissions((p) => ({ ...p, dirs: event.target.value }))} className="kit-focus w-full rounded-xl border border-kit-line bg-kit-field px-3 py-2.5 text-kit-text" />
              <p id={`${dirsId}-hint`} className="text-kit-tiny text-kit-soft">{t("mcp.permissions.dirsHint")}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <p className="text-kit-small text-kit-soft">{t("mcp.permissions.locale")}</p>
              <Secenek label={t("mcp.permissions.locale")} options={(["en", "tr"] as const).map((value) => ({ value, label: t(`mcp.permissions.${value}`) }))} value={permissions.locale} onChange={(locale) => setPermissions((p) => ({ ...p, locale }))} />
            </div>
          </GelismisBolum>
          <GelismisBolum label={t("mcp.byAddress")} part="adresle">
            <p>{t("mcp.byAddress.text", { port: http.port })}</p>
            <Komut text={mcpHttpCommand(install, t("mcp.byAddress.placeholder"), env)} />
            <p className="text-kit-small text-kit-soft">{t("mcp.byAddress.note")}</p>
          </GelismisBolum>
          <GelismisBolum label={t("mcp.trouble")} part="sorun">
            <ul className="flex list-disc flex-col gap-1.5 pl-5 break-words text-kit-soft">
              {(["exists", "folder", "install", "cost"] as const).map((key) => <li key={key}>{t(`mcp.trouble.${key}`)}</li>)}
            </ul>
          </GelismisBolum>
        </div>
      </section>

      <section data-part="skiller" aria-label={t("mcp.skills")} className={`flex flex-col gap-3 p-5 ${CARD}`}>
        <h2 className="text-base/[23px] font-semibold">{t("mcp.skills")}</h2>
        <p className="text-kit-soft">{t("mcp.skills.text")}</p>
        <p className={skillsText === "ready" ? "text-kit-green" : ""}>{t(`mcp.skills.${skillsText}`, { total: skills.total, installed: skills.installed, stale: skills.stale })}</p>
        {skillsText !== "ready" && <Komut text={avfSkillsInstallCommand(install, skills.agents.length ? skills.agents : ["claude", "codex"])} />}
        <a href="/skills/README.md" target="_blank" rel="noreferrer" className="kit-focus self-start rounded underline text-kit-soft hover:text-kit-text">{t("mcp.skills.read")}</a>
      </section>

      <section data-part="araclar" className={`px-5 pb-4 ${CARD} [&>div]:border-t-0`}>
        <GelismisBolum label={t("mcp.tools", { n: tools.length })}>
          {tools.length === 0 ? <p className="text-kit-soft">{t("mcp.tools.empty")}</p> : <>
            <p className="text-kit-small text-kit-soft">{t("mcp.tools.note")}</p>
            <ul className="flex flex-col">
              {tools.map((tool) => (
                <li key={tool} data-tool={tool} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-kit-line py-2.5">
                  <span className="min-w-0">
                    <span className="block">{toolName(tool)}</span>
                    <code className="block text-kit-tiny break-all text-kit-soft">{tool}</code>
                  </span>
                  {SPENDING_TOOLS.has(tool) && <span className="rounded-full border border-kit-accent px-2.5 py-0.5 text-kit-tiny text-kit-accent">{t("mcp.tools.spends")}</span>}
                </li>
              ))}
            </ul>
          </>}
        </GelismisBolum>
      </section>
    </div>
  );
}
