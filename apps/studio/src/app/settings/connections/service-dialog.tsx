"use client";

import { ACP_PRESETS, acpCommandLine, type AcpBackend } from "@ys/core/models";
import { useState } from "react";
import { BUILT_IN, EMPTY_DRAFT, isConfigured, SERVICE_FIELDS, type BuiltIn, type FieldDraft } from "../../../lib/connections";
import type { MessageKey } from "../../../lib/i18n";
import { draftFromTemplate, editDraft, OPENAI_TEMPLATES, uniqueId, type OpenAiTemplate } from "../../../lib/openai-draft";
import { GelismisBolum } from "../../../ui/kit/advanced";
import { Dugme } from "../../../ui/kit/button";
import { Pencere } from "../../../ui/kit/dialog";
import { SecimKutusu } from "../../../ui/kit/select-box";
import { MetinKutusu } from "../../../ui/kit/text-field";
import { useI18n } from "../../locale-provider";
import { call, errorLine, type AcpSaved } from "./connections-api";
import { OpenAiForm } from "./openai-form";
import { ComfyDosyalari, ProgramForm, saveAcp, YerlesikForm, type ServiceDesk } from "./service-forms";

/** Açık pencere: bir satırın düzenlemesi ya da "Servis ekle". `focus`: uyarı düğmesinden gelince ilk odak. */
export type DialogTarget = { id: string; focus?: "key" | "address" | "price" } | "add";

/** Uyarıdan gelince odaklanacak ayar alanı. */
const FOCUS_FIELD: Partial<Record<BuiltIn, { key?: string; address?: string }>> = {
  claude: { key: "ANTHROPIC_API_KEY" }, gemini: { key: "GEMINI_API_KEY" }, fal: { key: "FAL_KEY" }, elevenlabs: { key: "ELEVENLABS_API_KEY" }, voyslity: { key: "VOYSLITY_API_KEY" },
  omniroute: { key: "OMNIROUTE_KEY", address: "OMNIROUTE_URL" }, comfy: { address: "COMFYUI_URL" },
};

const template = (key: string): OpenAiTemplate => OPENAI_TEMPLATES.find((tpl) => tpl.key === key)!;
/** Kullanıcının kendi adresi: ad ve adres boş gelir. */
const BLANK: OpenAiTemplate = { key: "", id: "servis", label: "", baseUrl: "", chat: true, t2i: true, tts: false, video: false, billingKind: "unknown" };

type AddKind = "omniroute" | "openai" | "other" | "program" | BuiltIn;

interface DialogProps { desk: ServiceDesk; target: DialogTarget; onTarget: (next: DialogTarget) => void; onClose: () => void; onRemoved: (name: string) => void }

/** "Düzenle" ve "Servis ekle" (§6.20): iki alan, "Kaydet ve dene", sonuç aynı pencerede. */
export function ServisPenceresi(props: DialogProps) {
  const { t } = useI18n();
  const { desk, target, onClose } = props;
  if (target === "add") return <Ekle {...props} />;
  const [head, ref] = target.id.split(":");
  const item = head === "openai" ? desk.config.openaiProviders.items.find((p) => p.id === ref) : undefined;
  const program = head === "acp" ? desk.acp.find((b) => b.id === ref) : undefined;
  const builtIn = BUILT_IN.find((kind) => kind === target.id);
  if (!item && !program && !builtIn) return null;
  const title = item ? item.label || item.id : program ? program.label : t(`connections.name.${builtIn!}`);
  const focus = target.focus;
  return (
    <Pencere open title={title} onClose={onClose} part="servis-penceresi">
      {item && (
        <OpenAiForm key={item.id} saved initial={editDraft(item)} desk={desk} focus={focus} onSaved={() => undefined} onRemoved={props.onRemoved} />
      )}
      {program && <ProgramForm backend={program} desk={desk} onRemoved={props.onRemoved} />}
      {builtIn && <Yerlesik kind={builtIn} desk={desk} focus={focus && focus !== "price" ? FOCUS_FIELD[builtIn]?.[focus] : undefined} />}
    </Pencere>
  );
}

/** Eklenirken açma anahtarı açık gelir: "Codex ekle" demek onu kullanmak demektir. */
const switchedOn = (kind: BuiltIn): FieldDraft => ({
  ...EMPTY_DRAFT,
  values: Object.fromEntries(SERVICE_FIELDS[kind].main.flatMap((field) => (field.type === "switch" ? [[field.key, field.on]] : []))),
});

function Yerlesik({ kind, desk, focus, onSaved }: { kind: BuiltIn; desk: ServiceDesk; focus?: string; onSaved?: () => void }) {
  return (
    <YerlesikForm kind={kind} desk={desk} focus={focus} initial={onSaved && switchedOn(kind)} onSaved={onSaved}>
      {kind === "comfy" && <ComfyDosyalari desk={desk} />}
      {kind === "codex" && <CodexYazi desk={desk} />}
    </YerlesikForm>
  );
}

/** Codex'in yazı yarısı: aynı programın komut satırı bağlantısı. Resim yarısı üstteki anahtardır. */
function CodexYazi({ desk }: { desk: ServiceDesk }) {
  const { t } = useI18n();
  const add = useProgramEkle(desk);
  const backend = desk.acp.find((b) => b.id === "codex");
  if (backend) return <ProgramForm backend={backend} desk={desk} onRemoved={() => undefined} removeLabel="connections.program.textOff" />;
  return (
    <>
      <Dugme busy={!!add.busy} onClick={() => void add.preset("codex")}>{t("connections.program.text")}</Dugme>
      {add.error && <p role="alert" className="text-kit-small text-kit-red">{add.error}</p>}
    </>
  );
}

/** Komut satırı programı ekleme: önce kayıt, sonra modellerini sorma. Sunucu izinsiz komutu sessizce atar; bu da hata olarak söylenir. */
function useProgramEkle(desk: ServiceDesk, onAdded?: (id: string) => void) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const add = async (backend: AcpBackend, key: string) => {
    setBusy(key);
    setError(undefined);
    try {
      const { acp } = await saveAcp([...desk.acp, backend]);
      if (!acp.backends.some((b) => b.id === backend.id)) throw new Error(t("connections.program.rejected"));
      desk.setAcp(acp.backends);
      const found = await call<AcpSaved>("/api/settings/acp/discover", "POST", { id: backend.id });
      desk.setAcp(found.acp.backends);
      onAdded?.(backend.id === "codex" ? "codex" : `acp:${backend.id}`);
    } catch (e) {
      setError(errorLine(e, t));
    } finally {
      setBusy(undefined);
    }
  };
  return { busy, error, add, preset: (id: string) => add(ACP_PRESETS.find((p) => p.id === id)!, id) };
}

const EMPTY_PROGRAM = { id: "", label: "", command: "", args: "" };
const plain = (id: string, label: string, command: string, args: string[]): AcpBackend => ({ id, label, command, args, models: [], custom: [], efforts: [], images: false });

/** İzinli komut satırından kısa ad: "gemini --experimental-acp" → "gemini", doluysa "gemini-2". */
export function programId(command: string, taken: Iterable<string>): string {
  const base = command.split(/[\\/]/).pop()!.replace(/[^a-z0-9-]/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "acp";
  return uniqueId(base.slice(0, 24), taken);
}

function ProgramEkle({ desk, onAdded }: { desk: ServiceDesk; onAdded: (id: string) => void }) {
  const { t } = useI18n();
  const { busy, error, add, preset } = useProgramEkle(desk, onAdded);
  const [own, setOwn] = useState(EMPTY_PROGRAM);
  const ids = desk.acp.map((b) => b.id);
  const lines = new Set(desk.acp.map(acpCommandLine));
  const allowed = [...new Set(desk.config.allowedAcpCommands.map((line) => line.trim().replace(/\s+/g, " ")))].filter((line) => line && !lines.has(line));
  const addLine = (line: string) => {
    const [command = "", ...args] = line.split(" ");
    void add(plain(programId(command, ids), command, command, args), line);
  };
  const presets = ACP_PRESETS.filter((p) => !ids.includes(p.id));
  return (
    <>
      {presets.length > 0 && (
        <div role="group" aria-label={t("connections.program.ready")} className="flex flex-col gap-2">
          <p className="text-kit-small text-kit-soft">{t("connections.program.ready")}</p>
          <div className="flex flex-wrap gap-2">{presets.map((p) => <Dugme key={p.id} busy={busy === p.id} disabled={!!busy} onClick={() => void preset(p.id)}>{p.label}</Dugme>)}</div>
        </div>
      )}
      {allowed.length > 0 && (
        <div role="group" aria-label={t("connections.program.allowed")} className="flex flex-col gap-2">
          <p className="text-kit-small text-kit-soft">{t("connections.program.allowed")}</p>
          <div className="flex flex-wrap gap-2">{allowed.map((line) => <Dugme key={line} busy={busy === line} disabled={!!busy} onClick={() => addLine(line)}><code>{line}</code></Dugme>)}</div>
        </div>
      )}
      <GelismisBolum label={t("connections.program.own")}>
        <p className="text-kit-small text-kit-soft">{t("connections.program.ownHint")}</p>
        {(["id", "label", "command", "args"] as const).map((field) => (
          <MetinKutusu key={field} label={t(`connections.program.${field}`)} value={own[field]} disabled={!!busy} onChange={(value) => setOwn((cur) => ({ ...cur, [field]: value }))} />
        ))}
        <Dugme
          look="primary"
          busy={busy === "own"}
          disabled={!!busy || !own.id.trim() || !own.command.trim()}
          onClick={() => void add(plain(own.id.trim(), own.label.trim() || own.id.trim(), own.command.trim(), own.args.split(/\s+/).filter(Boolean)), "own")}
        >
          {t("connections.program.add")}
        </Dugme>
      </GelismisBolum>
      {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
    </>
  );
}

function Ekle({ desk, onTarget, onClose, onRemoved }: DialogProps) {
  const { t } = useI18n();
  const [kind, setKind] = useState<AddKind>();
  const [preset, setPreset] = useState("");
  const { config, acp } = desk;
  const ids = config.openaiProviders.items.map((p) => p.id);
  const open = (id: string) => onTarget({ id });
  // Kurulu yerleşik servis yeniden eklenmez: satırının "Düzenle"si açılır. Mac'in sesi yalnız Mac'te vardır.
  const missing = (one: BuiltIn) => !isConfigured(one, config, acp) && (one !== "say" || config.flags.platform === "darwin");
  const kinds: { kind: AddKind; label: string; sub: string }[] = [
    { kind: "omniroute", label: template("omniroute").label, sub: t("connections.purpose.gemini") },
    { kind: "openai", label: template("openai").label, sub: t("connections.purpose.gemini") },
    ...(["fal", "elevenlabs", "voyslity", "gemini", "comfy", "codex", "say", "whisper"] as const).filter(missing).map((one) => ({ kind: one, label: t(`connections.name.${one}`), sub: t(`connections.purpose.${one}` as MessageKey) })),
    { kind: "other", label: t("connections.kind.other"), sub: t("connections.kind.otherSub") },
    { kind: "program", label: t("connections.kind.program"), sub: t("connections.kind.programSub") },
  ];
  if (!kind) {
    return (
      <Pencere open title={t("connections.add")} sub={t("connections.kind.ask")} onClose={onClose} part="servis-ekle">
        <div className="grid grid-cols-2 gap-2.5 max-[640px]:grid-cols-1">
          {kinds.map((one, at) => (
            <button key={one.kind} type="button" data-autofocus={at === 0 || undefined} onClick={() => setKind(one.kind)} className="kit-focus flex min-h-16 cursor-pointer flex-col items-start justify-center rounded-xl border border-kit-line bg-kit-field px-3.5 py-2.5 text-left hover:border-kit-dashed">
              <span className="font-semibold">{one.label}</span>
              <span className="text-kit-small text-kit-soft">{one.sub}</span>
            </button>
          ))}
        </div>
      </Pencere>
    );
  }
  const title = kinds.find((one) => one.kind === kind)?.label ?? t("connections.add");
  // İlk alan odaklansın diye pencere tür seçilince yeniden kurulur (key).
  const tpl = kind === "other" ? (preset ? template(preset) : BLANK) : kind === "omniroute" || kind === "openai" ? template(kind) : undefined;
  return (
    <Pencere key={kind} open title={title} onClose={onClose} part="servis-ekle">
      <Dugme look="ghost" size={36} onClick={() => setKind(undefined)}>{t("connections.kind.back")}</Dugme>
      {kind === "other" && (
        <SecimKutusu label={t("connections.kind.template")} value={preset} onChange={setPreset}>
          <option value="">{t("connections.kind.empty")}</option>
          {OPENAI_TEMPLATES.filter((one) => one.key !== "omniroute" && one.key !== "openai").map((one) => <option key={one.key} value={one.key}>{one.label}</option>)}
        </SecimKutusu>
      )}
      {tpl
        ? <OpenAiForm key={tpl.key} saved={false} initial={draftFromTemplate(tpl, ids)} desk={desk} focus={tpl.baseUrl ? "key" : "address"} onSaved={open} onRemoved={onRemoved} />
        : kind === "program"
          ? <ProgramEkle desk={desk} onAdded={open} />
          : <Yerlesik kind={kind as BuiltIn} desk={desk} focus={SERVICE_FIELDS[kind as BuiltIn].main[0]!.key} onSaved={() => open(kind)} />}
    </Pencere>
  );
}
