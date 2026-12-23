// @vitest-environment happy-dom
// "Bu bilgisayar" (§5.5): alanlar tek kayıtta, yerel araç denemeleri, terminalden gelen ayarlar, kullanılmayan servisler (F26).
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BuBilgisayar } from "../../src/app/settings/connections/this-computer.tsx";
import type { StudioConfigSnapshot } from "../../src/lib/config-types.ts";
import { snapshot } from "../connection-fixtures.ts";
import { json, renderIn } from "./fixtures.tsx";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Sahne({ start }: { start: StudioConfigSnapshot }) {
  const [config, setConfig] = useState(start);
  const [open, setOpen] = useState(false);
  return <BuBilgisayar config={config} setConfig={setConfig} open={open} onToggle={setOpen} />;
}
const show = (config: StudioConfigSnapshot) => {
  renderIn(<Sahne start={config} />);
  fireEvent.click(screen.getByRole("button", { name: /^Bu bilgisayar/ }));
};
const press = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole("button", { name })); }); };

describe("BuBilgisayar", () => {
  it("kapalı başlar; değişiklik yoksa Kaydet kapalıdır, değişenler tek istekte gider", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json(snapshot({ effectiveValues: { YS_RENDER_GL: "swangle", YS_UPDATE_CHECK: "0" } })));
    vi.stubGlobal("fetch", fetch);
    renderIn(<Sahne start={snapshot()} />);
    expect(screen.queryByLabelText("Videoyu çizme yöntemi")?.closest("[hidden]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Bu bilgisayar/ }));
    const save = screen.getByRole("button", { name: "Kaydet" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Videoyu çizme yöntemi"), { target: { value: "swangle" } });
    fireEvent.click(screen.getByRole("switch", { name: "Yeni sürüm çıkınca haber ver" }));
    fireEvent.change(screen.getByLabelText("Yüklenen dosya en çok kaç MB"), { target: { value: "2048" } });
    await press("Kaydet");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect([fetch.mock.calls[0]![0], fetch.mock.calls[0]![1]!.method, JSON.parse(String(fetch.mock.calls[0]![1]!.body))]).toEqual([
      "/api/settings/config", "PUT", { values: { YS_RENDER_GL: "swangle", YS_UPDATE_CHECK: "0", YS_FOOTAGE_MAX_MB: "2048" } },
    ]);
    expect(screen.getByText("Kaydedildi.")).toBeTruthy();
    expect((screen.getByLabelText("Videoyu çizme yöntemi") as HTMLSelectElement).value).toBe("swangle");
    expect(save.disabled).toBe(true);
  });

  it("kayıt reddedilirse nedeni yazar, yazılanlar kalır", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ error: "Değer geçersiz" }, 400)));
    show(snapshot({ effectiveValues: {}, sources: { YS_YOUTUBE_MAX_MIN: "shell" } }));
    expect((screen.getByLabelText("Videoyu çizme yöntemi") as HTMLSelectElement).value).toBe("angle");
    expect((screen.getByLabelText("YouTube videosu en çok kaç dakika") as HTMLInputElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Yüklenen dosya en çok kaç MB"), { target: { value: "-1" } });
    await press("Kaydet");
    expect(screen.getByText("Değer geçersiz")).toBeTruthy();
    expect((screen.getByLabelText("Yüklenen dosya en çok kaç MB") as HTMLInputElement).value).toBe("-1");
  });

  it("yerel araçlar tek tek denenir", async () => {
    const replies = [json({ status: "ok", detail: "Açıldı" }), json({}), json({ error: "yok" }, 500)];
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => replies.shift()!);
    vi.stubGlobal("fetch", fetch);
    show(snapshot());
    await press("Tarayıcı dene");
    expect(screen.getByText("Açıldı")).toBeTruthy();
    await press("Manim dene");
    await press("yt-dlp dene");
    expect(screen.getByText("yok")).toBeTruthy();
    expect(fetch.mock.calls.map(([url, init]) => [url, JSON.parse(String(init!.body)).target])).toEqual([["/api/settings/test", "browser"], ["/api/settings/test", "manim"], ["/api/settings/test", "ytdlp"]]);
  });

  it("terminalden gelen ayarlar ve kullanılmayan servislerin nedenleri okunur", () => {
    show(snapshot({
      bootstrap: [{ key: "YS_DATA_DIR", configured: true, value: ".data" }, { key: "S3_SECRET", configured: true }, { key: "YS_STUDIO_HOSTS", configured: false }],
      catalog: { providers: [], skipped: ["fal: anahtar yok"] },
      openaiProviders: { ...snapshot().openaiProviders, warnings: ["bozuk kayıt"] },
    }));
    const fixed = within(screen.getByRole("region", { name: "Terminalden gelen ayarlar" }));
    expect([fixed.getByText(".data"), fixed.getByText("Ayarlı"), fixed.getByText("Boş")]).toHaveLength(3);
    const unused = within(screen.getByRole("region", { name: "Kullanılmayan servisler ve nedenleri" }));
    expect(unused.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["bozuk kayıt", "fal: anahtar yok"]);
    cleanup();
    show(snapshot());
    expect(screen.queryByRole("region", { name: "Kullanılmayan servisler ve nedenleri" })).toBeNull();
  });
});
