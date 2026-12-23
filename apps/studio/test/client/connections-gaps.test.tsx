// @vitest-environment happy-dom
// Bağlantılar ekranının seyrek yolları (yeni arayüz kapsam tamamlaması).
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { AGY_BACKEND, CODEX_BACKEND } from "@ys/core/models";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AyarAlanlari } from "../../src/app/settings/connections/config-fields.tsx";
import { draftModels, probeService } from "../../src/app/settings/connections/connections-api.ts";
import { ConnectionsView } from "../../src/app/settings/connections/connections-view.tsx";
import { OpenAiForm } from "../../src/app/settings/connections/openai-form.tsx";
import { ServisPenceresi } from "../../src/app/settings/connections/service-dialog.tsx";
import { ProgramForm, type ServiceDesk } from "../../src/app/settings/connections/service-forms.tsx";
import { LocaleProvider } from "../../src/app/locale-provider.tsx";
import { EMPTY_DRAFT, type FieldDraft, type FieldSpec } from "../../src/lib/connections.ts";
import { draftFromTemplate, editDraft, OPENAI_TEMPLATES } from "../../src/lib/openai-draft.ts";
import { agy, openAi, snapshot, withOpenAi } from "../connection-fixtures.ts";
import { json, renderIn, tr } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const press = async (name: string | RegExp) => { await act(async () => void fireEvent.click(screen.getByRole("button", { name }))); };
const desk = (over: Partial<ServiceDesk> = {}): ServiceDesk => ({ config: snapshot(), acp: [], probes: {}, setConfig: vi.fn(), setAcp: vi.fn(), test: vi.fn(async () => undefined), keyChanged: vi.fn(), ...over });

describe("ayar alanları", () => {
  it("anahtar silinince taslaktan düşer; aday listesi olmayan program, anahtar ve seçim alanları taslağa yazar", () => {
    const seen: FieldDraft[] = [];
    const fields: FieldSpec[] = [
      { type: "secret", key: "FAL_KEY" },
      { type: "program", key: "YS_WHISPER" },
      { type: "switch", key: "YS_UPDATE_CHECK", on: "1", off: "0" },
      { type: "choice", key: "YS_RENDER_GL" },
    ];
    const config = snapshot({ sources: { YS_WHISPER: "panel", YS_RENDER_GL: "shell" }, execCandidates: {} as never });
    function Host() {
      const [draft, setDraft] = useState<FieldDraft>(EMPTY_DRAFT);
      return <AyarAlanlari fields={fields} config={config} draft={draft} onDraft={(next) => { seen.push(next); setDraft(next); }} />;
    }
    renderIn(<Host />);
    const key = screen.getByLabelText(tr("connections.field.FAL_KEY"));
    fireEvent.change(key, { target: { value: "k" } });
    fireEvent.change(key, { target: { value: "" } });
    expect(seen.at(-1)!.secrets).toEqual({});
    fireEvent.click(screen.getByRole("switch", { name: tr("connections.field.YS_UPDATE_CHECK") }));
    expect(seen.at(-1)!.values.YS_UPDATE_CHECK).toBe("0");
    fireEvent.click(screen.getByRole("switch", { name: tr("connections.field.YS_UPDATE_CHECK") }));
    expect(seen.at(-1)!.values.YS_UPDATE_CHECK).toBe("1");
    fireEvent.change(screen.getByLabelText(tr("connections.field.YS_RENDER_GL")), { target: { value: "swangle" } });
    expect(seen.at(-1)!.values.YS_RENDER_GL).toBe("swangle");
    fireEvent.change(screen.getByLabelText(tr("connections.field.YS_WHISPER")), { target: { value: "" } });
    expect(seen.at(-1)!.programs.YS_WHISPER).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: tr("common.undo") }));
    expect(seen.at(-1)!.programs).toEqual({});
    fireEvent.click(screen.getByRole("button", { name: tr("connections.reset") }));
    expect(seen.at(-1)!.programs.YS_WHISPER).toBeNull();
    expect(screen.getByText(tr("connections.locked"))).toBeTruthy();
  });
});

describe("bağlantı istekleri", () => {
  it("model adı vermeyen servis boş liste, bulunamayan program sıfır model sayılır", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.endsWith("/discover") ? json({ acp: { backends: [] }, models: {} }) : json({}))));
    expect(await draftModels({ id: "x", baseUrl: "http://x" }, "")).toEqual([]);
    expect((await probeService("acp:agy", tr, "tr")).note).toEqual({ status: "ok", text: tr("connections.probe.models", { n: 0 }) });
  });

  it("deneme sürerken dil değişirse eski yanıt yazılmaz; bildirim kapatılır", async () => {
    let answer!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => { answer = resolve; })));
    const config = snapshot();
    const view = <ConnectionsView initialConfig={config} initialAcp={[]} initialHealth={{}} />;
    const shown = renderIn(view);
    await press("Claude: dene");
    shown.rerender(<LocaleProvider locale="en">{view}</LocaleProvider>);
    await act(async () => answer(json({ status: "ok", detail: "Eski yanıt" })));
    expect(screen.queryByText("Eski yanıt")).toBeNull();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({ status: "ok", detail: "Bağlandı" })));
    renderIn(<ConnectionsView initialConfig={config} initialAcp={[]} initialHealth={{}} />);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await press(tr("connections.testAll"));
    await screen.findByText(tr("connections.tested", { n: 1, ok: 1 }));
    act(() => void vi.advanceTimersByTime(8000));
    vi.useRealTimers();
    expect(screen.queryByText(tr("connections.tested", { n: 1, ok: 1 }))).toBeNull();
  });
});

describe("servis penceresi ve formlar", () => {
  const dialog = (target: Parameters<typeof ServisPenceresi>[0]["target"], own = desk(), onTarget = vi.fn()) =>
    renderIn(<ServisPenceresi desk={own} target={target} onTarget={onTarget} onClose={vi.fn()} onRemoved={vi.fn()} />);

  it("artık olmayan satır pencere açmaz; yerleşik serviste fiyat uyarısı alana odaklanmaz", () => {
    dialog({ id: "openai:yok" });
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();
    dialog({ id: "fal", focus: "price" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    cleanup();
    dialog({ id: "fal", focus: "key" });
    expect(document.activeElement).toBe(screen.getByLabelText(tr("connections.field.FAL_KEY")));
  });

  it("hazır Codex programı eklenince Codex satırı açılır", async () => {
    const onTarget = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async () => json({ acp: { backends: [CODEX_BACKEND] }, models: {} })));
    dialog("add", desk(), onTarget);
    await press(new RegExp(`^${tr("connections.kind.program")}`));
    await press(CODEX_BACKEND.label);
    expect(onTarget).toHaveBeenCalledWith({ id: "codex" });
  });

  it("pencere açıkken kurulan tür listeden düşse de başlık kalır", async () => {
    const view = dialog("add");
    await press(new RegExp(`^${tr("connections.name.fal")}`));
    const set = snapshot({ secrets: { ...snapshot().secrets, FAL_KEY: { configured: true, source: "panel" } } });
    view.rerender(<LocaleProvider locale="tr"><ServisPenceresi desk={desk({ config: set })} target="add" onTarget={vi.fn()} onClose={vi.fn()} onRemoved={vi.fn()} /></LocaleProvider>);
    expect(screen.getByRole("dialog", { name: tr("connections.add") })).toBeTruthy();
  });

  it("programın model listesi boş dönerse sıfır yazar; elle eklenen model öteki programlara dokunmaz", async () => {
    const calls: { body: { backends?: { id: string; custom: unknown[] }[] } }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/discover")) return json({ acp: { backends: [] }, models: {} });
      calls.push({ body: JSON.parse(String(init!.body)) });
      return json({ acp: { backends: [agy] }, models: {} });
    }));
    const other = { ...AGY_BACKEND, id: "diger", label: "Diğer" };
    const own = { ...agy, custom: [{ id: "eski", name: "eski" }] };
    renderIn(<ProgramForm backend={own} desk={desk({ acp: [own, other] })} onRemoved={vi.fn()} />);
    await press(tr("connections.open.fetch"));
    expect(screen.getByText(tr("connections.probe.models", { n: 0 }))).toBeTruthy();
    fireEvent.change(screen.getByLabelText(tr("connections.program.modelId")), { target: { value: "yeni-model" } });
    await press(tr("connections.program.addModel"));
    expect(calls[0]!.body.backends!.map((b) => b.custom.length)).toEqual([2, 0]);
  });

  it("kayıt yanıtı servisi ya da ayarları döndürmezse form yerinde kalır", async () => {
    const item = openAi({ capabilities: { chat: true, t2i: true, i2i: true }, models: { chat: ["m"], t2i: "r" }, billing: { kind: "free" } });
    const config = withOpenAi([item]);
    let reply: unknown = { config: snapshot() };
    vi.stubGlobal("fetch", vi.fn(async () => json(reply)));
    const own = desk({ config });
    const onRemoved = vi.fn();
    renderIn(<OpenAiForm saved initial={editDraft(item)} desk={own} onSaved={vi.fn()} onRemoved={onRemoved} />);
    await press(tr("connections.save"));
    expect(own.setConfig).toHaveBeenCalledTimes(1);
    reply = {};
    await press(tr("connections.remove"));
    await press(tr("connections.removeYes"));
    expect(own.setConfig).toHaveBeenCalledTimes(1);
    expect(onRemoved).toHaveBeenCalled();
  });

  it("şablondan gelen serviste örnek resim sınırı boş başlar", async () => {
    const tpl = OPENAI_TEMPLATES.find((one) => one.key === "omniroute")!;
    renderIn(<OpenAiForm saved={false} initial={{ ...draftFromTemplate(tpl, []), t2i: true, i2i: true, i2iMaxRefs: undefined }} desk={desk()} onSaved={vi.fn()} onRemoved={vi.fn()} />);
    await press(tr("connections.details"));
    expect((screen.getByLabelText(tr("connections.open.refs")) as HTMLInputElement).value).toBe("");
  });
});
