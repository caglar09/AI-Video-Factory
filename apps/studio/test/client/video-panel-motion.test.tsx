// @vitest-environment happy-dom
// Video panelinin hareketli çekim bölümü (F12, §6.11, §7.18): varsayılanlar, hareket notu, klip tutarı ve servis yokken uyarı.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { json, row } from "./fixtures.tsx";
import { advanced, button, panel, radio, send, type, valueOf, videoApi, videoEstimates } from "./video-fixtures.tsx";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NOTE = "yalnız yolculuk sahneleri hareketli olsun";
const part = (name: string) => document.querySelector(`[data-part=${name}]`);
const motion = () => within(part("hareket") as HTMLElement);
/** "Hareketli çekim" satırını açar. */
const openMotion = () => fireEvent.click(motion().getAllByRole("button")[0]!);
const chosen = () => motion().getAllByRole("button")[0]!.textContent!.replace("Hareketli çekim", "");
const estimated = () => waitFor(() => expect(part("klip-tutari")).toBeTruthy());
/** Girdi değişince eski tutar silinir; yenisi gelene kadar beklenir. */
const quoted = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 350)));

describe("Video paneli: hareketli çekim", () => {
  it("üç görünüş kutusu hep görünür; Animasyon 'Önemli anlar', Gerçekçi 'Hepsi' ile gelir, tek basışla değişir", async () => {
    const api = videoApi();
    panel();
    expect(within(part("gorunum") as HTMLElement).getAllByRole("radio").map((box) => box.textContent)).toEqual([
      expect.stringContaining("Animasyon"), expect.stringContaining("Çizgi"), expect.stringContaining("Gerçekçi"),
    ]);
    type("Ne anlatılsın?", "Galata");
    await estimated();
    expect(chosen()).toBe("Önemli anlar");
    expect(part("klip-tutari")!.textContent).toBe("Hareketli çekimler: Yaklaşık $0,80");
    fireEvent.click(radio(/^Gerçekçi/));
    await quoted();
    // Tutar düğmeye basmadan görünür; ötekilerin tutarı satırı açınca yanlarında yazar.
    expect(chosen()).toBe("Hepsi");
    expect(part("klip-tutari")!.textContent).toBe("Hareketli çekimler: Yaklaşık $4,00");
    openMotion();
    expect(motion().getAllByRole("radio").map((choice) => choice.textContent)).toEqual(["HepsiYaklaşık $4,00", "Önemli anlarYaklaşık $0,80", "HiçbiriEk tutar yok"]);
    fireEvent.click(motion().getByRole("radio", { name: /^Önemli anlar/ }));
    expect(part("klip-tutari")!.textContent).toBe("Hareketli çekimler: Yaklaşık $0,80");
    expect(await send(api)).toMatchObject({ look: "realistic", motionMode: "mixed" });
    fireEvent.click(motion().getByRole("radio", { name: /^Hiçbiri/ }));
    expect(part("klip-tutari")).toBeNull();
    expect(await send(api)).toMatchObject({ motionMode: "still" });
  });

  it("elle seçilen hareket ve not görünüm değişince korunur; not yazmak seçim sayılmaz; Çizgi'de satır yoktur ve not gitmez", async () => {
    const api = videoApi();
    panel();
    type("Ne anlatılsın?", "Galata");
    // Animasyon'da not alanı kapalıdır; satırla açılır.
    expect(screen.queryByLabelText("Nasıl hareket etsin?")).toBeNull();
    openMotion();
    type("Nasıl hareket etsin?", NOTE);
    expect(await send(api)).toMatchObject({ motionMode: "mixed", motionBrief: NOTE });
    fireEvent.click(radio(/^Gerçekçi/));
    expect(valueOf("Nasıl hareket etsin?")).toBe(NOTE);
    // Kullanıcı hareketi seçmedi: varsayılan yine görünüme göre gelir.
    expect(await send(api)).toMatchObject({ motionMode: "animated", motionBrief: NOTE });
    fireEvent.click(motion().getByRole("radio", { name: /^Hiçbiri/ }));
    fireEvent.click(radio(/^Animasyon/));
    expect(chosen()).toBe("Hiçbiri");
    expect(screen.getByText("Hareketli çekim kapalı. Notun yalnız kamerayı yönlendirir.")).toBeTruthy();
    expect(await send(api)).toMatchObject({ motionMode: "still", motionBrief: NOTE });
    fireEvent.click(radio(/^Çizgi/));
    expect(part("hareket")).toBeNull();
    expect(screen.queryByLabelText("Nasıl hareket etsin?")).toBeNull();
    const body = await send(api);
    expect(body).toMatchObject({ motionMode: "vector" });
    expect(body).not.toHaveProperty("motionBrief");
    fireEvent.click(radio(/^Gerçekçi/));
    expect(chosen()).toBe("Hiçbiri");
    expect(valueOf("Nasıl hareket etsin?")).toBe(NOTE);
  });

  it("not varken tutarlar tavandır", async () => {
    videoApi();
    panel();
    fireEvent.click(radio(/^Gerçekçi/));
    await estimated();
    const total = () => part("panel-alti")!.textContent;
    expect(total()).toContain("yaklaşık $5,00");
    type("Nasıl hareket etsin?", NOTE);
    await quoted();
    expect(part("klip-tutari")!.textContent).toBe("Hareketli çekimler: En çok $4,00");
    expect(total()).toContain("en çok $5,00");
    expect(screen.getByText("En çok $4,00. Kesin tutar çekimler belli olunca yazılır.")).toBeTruthy();
    // Döküm: ücretsiz adım yazılmaz.
    const detail = within(part("panel-alti") as HTMLElement);
    expect(detail.getByText("Resimler")).toBeTruthy();
    expect(detail.getByText("Hareketli çekimler")).toBeTruthy();
    expect(detail.queryByText("Senaryo")).toBeNull();
  });

  it("fiyatı bilinmeyen serviste tutar uydurulmaz; sınır alanı o servisi söyler", async () => {
    const rows = [row({ stage: "clips", providerId: "yeni:model", costUsd: 0, priceKnown: false })];
    videoApi({ estimate: () => json(videoEstimates({ animated: { rows, usd: 0, totalUsd: 0, priceKnown: false, unknownProviders: ["yeni:model"] } })) });
    panel();
    fireEvent.click(radio(/^Gerçekçi/));
    await quoted();
    await estimated();
    expect(part("klip-tutari")!.textContent).not.toContain("$0");
    expect(part("klip-tutari")!.textContent).toContain("yeni:model");
    type("Nasıl hareket etsin?", NOTE);
    await quoted();
    expect(screen.getByText("Hangi çekimlerin hareketli olacağı, çekimler belli olunca yazılır.")).toBeTruthy();
    advanced();
    type("Harcama sınırı ($)", "3");
    await quoted();
    expect(within(part("gelismis") as HTMLElement).getByText(/yeni:model/)).toBeTruthy();
  });

  it("servis bağlı değilken başlamadan uyarır; resim servisi de yoksa ana düğmenin altında yazar", async () => {
    const api = videoApi({
      estimate: () => json(videoEstimates({
        animated: { rows: [row({ stage: "clips", costUsd: 0, reason: "yok" }), row({ stage: "keyframes", costUsd: 0, priceKnown: false, reason: "yok" })] },
        mixed: { rows: [row({ stage: "clips", costUsd: 0, reason: "yok" })] },
        still: { rows: [] },
      })),
    });
    panel();
    type("Ne anlatılsın?", "Galata");
    await waitFor(() => expect(screen.getByText("Hareketli çekim servisi bağlı değil. Video, hareket ettirilen resimlerle yapılır.")).toBeTruthy());
    expect(part("klip-tutari")).toBeNull();
    expect(screen.getByText("Önce senaryoyu okur, onaylarsın")).toBeTruthy();
    fireEvent.click(radio(/^Gerçekçi/));
    await quoted();
    expect(screen.getByText("Resim çizebilen bağlı servis yok.")).toBeTruthy();
    expect(screen.getByText("bağlı servis yok")).toBeTruthy();
    // Uyarı işi durdurmaz: seçim yine gider, kararı kullanıcı verir.
    expect(await send(api)).toMatchObject({ motionMode: "animated" });
    openMotion();
    fireEvent.click(motion().getByRole("radio", { name: /^Hiçbiri/ }));
    expect(screen.queryByText(/Hareketli çekim servisi bağlı değil/)).toBeNull();
  });

  it("sınır aşılınca uyarır; Çizgi'nin tahmini ek tutarsızdır; 'Önemli anlar' payı yalnız orada sorulur", async () => {
    videoApi();
    panel();
    fireEvent.click(radio(/^Gerçekçi/));
    await estimated();
    advanced();
    const over = "Yaklaşık tutar bu sınırı aşıyor.";
    type("Harcama sınırı ($)", "3");
    await quoted();
    expect(screen.getByText(over)).toBeTruthy();
    type("Harcama sınırı ($)", "9");
    await quoted();
    expect(screen.queryByText(over)).toBeNull();
    expect(screen.queryByLabelText("Önemli anların payı")).toBeNull();
    fireEvent.click(radio(/^Animasyon/));
    await quoted();
    expect(valueOf("Önemli anların payı")).toBe("0.2");
    fireEvent.click(radio(/^Çizgi/));
    await quoted();
    expect(part("panel-alti")!.textContent).toContain("ek tutar yok");
  });

  it("tahmin: alanlar durulunca bir kez sorulur, seçimleri taşır; cevap yoksa ya da başka kaynakta tutar yazılmaz", async () => {
    let api = videoApi();
    panel();
    fireEvent.click(radio("3 dk"));
    fireEvent.click(radio("5 dk"));
    await estimated();
    expect(api.estimates).toHaveLength(1);
    expect(api.estimates[0]).toMatchObject({ minutes: 5 });
    fireEvent.click(radio("YouTube videosu"));
    expect(part("panel-alti")!.textContent).not.toContain("$");
    cleanup();
    for (const estimate of [() => json({ error: "bozuk" }, 500), () => { throw new Error("ağ"); }]) {
      localStorage.clear();
      api = videoApi({ estimate });
      panel();
      await waitFor(() => expect(api.estimates).toHaveLength(1));
      await act(async () => {});
      expect(part("klip-tutari")).toBeNull();
      expect(button("Senaryoyu yaz")).toBeTruthy();
      cleanup();
    }
    // Panel kapanınca gelen cevap yazılmaz.
    let answer!: () => void;
    api = videoApi({ estimate: () => new Promise<Response>((resolve) => { answer = () => resolve(json(videoEstimates())); }) });
    panel();
    await waitFor(() => expect(api.estimates).toHaveLength(1));
    cleanup();
    await act(async () => { answer(); });
  });
});
