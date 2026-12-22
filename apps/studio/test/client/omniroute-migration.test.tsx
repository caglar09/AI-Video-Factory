// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildProviderPayload, legacyOmniRouteCovered, OmniRouteMigration, omnirouteMigration } from "../../src/app/models/openai-providers.tsx";
import { json, renderIn } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const instance = (over: Record<string, unknown> = {}) => ({
  id: "omniroute", label: "OmniRoute", baseUrl: "http://localhost:20128/v1", enabled: true,
  capabilities: { t2i: true }, models: { t2i: "m" }, billing: { kind: "free" }, qualityPrior: 0.8,
  secretConfigured: false, secretSource: "none", ...over,
});
const config = (values: Record<string, string>, items: unknown[] = []) =>
  ({ effectiveValues: values, openaiProviders: { items, source: "default", warnings: [], allowedRemoteHosts: [] } }) as never;

describe("OmniRoute migration", () => {
  it("proposes one connection from the legacy variables unless a connection already covers the server", () => {
    expect(omnirouteMigration(config({}))).toBeNull();
    expect(omnirouteMigration(config({ OMNIROUTE_URL: "http://localhost:20128" }))).toBeNull();
    const values = { OMNIROUTE_URL: "http://localhost:20128", OMNIROUTE_IMAGE_MODEL: "ag/img", OMNIROUTE_I2I_ENABLED: "1" };
    expect(omnirouteMigration(config(values))).toMatchObject({ id: "omniroute", capabilities: { t2i: true, i2i: true }, models: { t2i: "ag/img" }, billing: { kind: "free" } });
    expect(omnirouteMigration(config({ ...values, OMNIROUTE_I2I_ENABLED: "0" }))!.capabilities).toEqual({ t2i: true });
    expect(omnirouteMigration(config(values, [instance()]))).toBeNull();
    expect(omnirouteMigration(config(values, [instance({ baseUrl: "http://other:1", id: "omniroute" })]))!.id).toBe("omniroute-2");
  });

  it("saves the merged list, reports success and shows errors", async () => {
    const values = { OMNIROUTE_URL: "http://localhost:20128", OMNIROUTE_IMAGE_MODEL: "ag/img" };
    const put = vi.fn(async (_u: string, _i?: RequestInit) => json({ config: config({}, [instance()]) }));
    vi.stubGlobal("fetch", put);
    const saved = vi.fn();
    renderIn(<OmniRouteMigration config={config(values)} onSaved={saved} />);
    fireEvent.click(screen.getByText("Tek bağlantıya taşı"));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    const sent = JSON.parse(String(put.mock.calls[0]![1]!.body));
    expect(sent.providers).toHaveLength(1);
    expect(sent.migrateLegacyKeyTo).toBe("omniroute");
    expect(screen.getByText(/Taşındı/)).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "reddedildi" }, 400)));
    renderIn(<OmniRouteMigration config={config(values)} onSaved={saved} />);
    fireEvent.click(screen.getByText("Tek bağlantıya taşı"));
    expect(await screen.findByText("reddedildi")).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => json({}, 500)));
    renderIn(<OmniRouteMigration config={config(values)} onSaved={saved} />);
    fireEvent.click(screen.getByText("Tek bağlantıya taşı"));
    expect(await screen.findByText("500")).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    renderIn(<OmniRouteMigration config={config(values)} onSaved={saved} />);
    fireEvent.click(screen.getByText("Tek bağlantıya taşı"));
    expect(await screen.findByText("offline")).toBeTruthy();
    cleanup();
    const { container } = renderIn(<OmniRouteMigration config={config({})} onSaved={saved} />);
    expect(container.textContent).toBe("");
  });

  it("keeps the other connections when migrating, and shows the status for an unreadable reply", async () => {
    const values = { OMNIROUTE_URL: "http://localhost:20128", OMNIROUTE_IMAGE_MODEL: "ag/img" };
    const other = instance({ id: "other", label: "Other", baseUrl: "http://other:1", capabilities: { i2i: true, t2i: true, i2iMaxRefs: 4 } });
    const put = vi.fn(async (_u: string, _i?: RequestInit) => new Response("<html>", { status: 502 }));
    vi.stubGlobal("fetch", put);
    const saved = vi.fn();
    renderIn(<OmniRouteMigration config={config(values, [other])} onSaved={saved} />);
    fireEvent.click(screen.getByText("Tek bağlantıya taşı"));
    expect(await screen.findByText("502")).toBeTruthy();
    const sent = JSON.parse(String(put.mock.calls[0]![1]!.body));
    expect(sent.providers.map((p: { id: string }) => p.id)).toEqual(["other", "omniroute"]);
    expect(sent.providers[0].capabilities.i2iMaxRefs).toBe(4);
    expect(saved).not.toHaveBeenCalled();
  });

  it("writes the i2i capability only for image servers that opted in", () => {
    const draft = { uid: "u", i2i: true, id: "o", label: "O", baseUrl: "http://x:1", enabled: true, chat: false, t2i: true, tts: false, video: false, chatModelsText: "", t2iModel: "m", ttsModel: "", ttsVoice: "", videoModel: "", billingKind: "free" as const, chatInputUsd: "", chatOutputUsd: "", t2iUsd: "", ttsUsd: "", videoUsd: "", qualityPrior: "", secretConfigured: false, secretSource: "none" as const };
    expect(buildProviderPayload(draft, "bad").capabilities.i2i).toBe(true);
    const multi = buildProviderPayload({ ...draft, t2iModel: "a, b", ttsModel: "t1, t2", videoModel: "v1, v2" }, "bad").models;
    expect(multi).toMatchObject({ t2i: "a", t2iMore: ["b"], tts: "t1", ttsMore: ["t2"], video: "v1", videoMore: ["v2"] });
    expect(buildProviderPayload({ ...draft, t2i: false }, "bad").capabilities.i2i).toBeUndefined();
    expect(buildProviderPayload({ ...draft, i2iMaxRefs: "1" }, "bad").capabilities.i2iMaxRefs).toBe(1);
    for (const bad of ["", "0", "11", "2.5", "x"]) expect(buildProviderPayload({ ...draft, i2iMaxRefs: bad }, "bad").capabilities.i2iMaxRefs).toBeUndefined();
  });

  it("keeps 'does not report prices' as its own billing kind", () => {
    const draft = { uid: "u", i2i: false, id: "o", label: "O", baseUrl: "http://x:1", enabled: true, chat: false, t2i: true, tts: false, video: false, chatModelsText: "", t2iModel: "m", ttsModel: "", ttsVoice: "", videoModel: "", billingKind: "unknown" as const, chatInputUsd: "", chatOutputUsd: "", t2iUsd: "", ttsUsd: "", videoUsd: "", qualityPrior: "", secretConfigured: false, secretSource: "none" as const };
    expect(buildProviderPayload(draft, "bad").billing).toEqual({ kind: "unknown" });
  });

  it("hides the legacy card once a connection covers the same server", () => {
    expect(legacyOmniRouteCovered(config({}))).toBe(false);
    expect(legacyOmniRouteCovered(config({ OMNIROUTE_URL: "http://localhost:20128" }))).toBe(false);
    expect(legacyOmniRouteCovered(config({ OMNIROUTE_URL: "http://localhost:20128" }, [instance()]))).toBe(true);
    expect(legacyOmniRouteCovered(config({ OMNIROUTE_URL: "http://localhost:20128" }, [instance({ enabled: false })]))).toBe(false);
  });
});
