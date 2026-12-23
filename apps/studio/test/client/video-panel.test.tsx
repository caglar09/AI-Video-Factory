// @vitest-environment happy-dom
// Video paneli (F12): dört kaynağın alanları yeni yerlerinde (§5.1, §5.2) ve istek gövdesi eski dört formunkiyle aynı.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { FootageForm } from "../../src/app/footage-form.tsx";
import { MotionForm } from "../../src/app/motion-form.tsx";
import { NewEpisodeForm } from "../../src/app/new-episode-form.tsx";
import { DosyaAlani } from "../../src/app/studio/upload-field.tsx";
import { YoutubeForm } from "../../src/app/youtube-form.tsx";
import { json, renderIn, tr } from "./fixtures.tsx";
import { advanced, button, DRAWN, isOn, ITEM, panel, people, picture, radio, send, toggle, type, valueOf, videoApi, type VideoApi } from "./video-fixtures.tsx";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  router.push.mockReset();
  router.refresh.mockReset();
});

const file = (name: string, mime = "video/mp4") => new File([new Uint8Array([1])], name, { type: mime });
const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;
const addFiles = (...files: File[]) => act(async () => { fireEvent.change(fileInput(), { target: { files } }); });
const start = "Senaryoyu yaz";

/** Eski formda yeri olmayan alanlar; gövdenin kalanı bire bir aynı olmalı. */
const NEW_FIELDS = ["look", "motionBrief", "aiClipRatio", "aspect", "fallbackProviderIds", "sceneImages"];
const shared = (body: Record<string, unknown>) => Object.fromEntries(Object.entries(body).filter(([key]) => !NEW_FIELDS.includes(key)));

describe("istek gövdesi eski formla aynı", () => {
  const field = (id: string) => document.getElementById(id) as HTMLInputElement;
  const named = (name: string) => document.querySelector(`input[name="${name}"]`)!;
  const fill = (values: Record<string, string>) => { for (const [id, value] of Object.entries(values)) fireEvent.change(field(id), { target: { value } }); };
  const oldTopic = async (api: VideoApi) => {
    fireEvent.click(screen.getByRole("button", { name: /5\. / }));
    await act(async () => { fireEvent.submit(document.querySelector("form")!); });
    await waitFor(() => expect(api.creates).toHaveLength(1));
    cleanup();
    return api.creates.pop()!;
  };

  it("bir konu, Animasyon: dil, süre, kalite, ses, sınır, yayın yeri, karakter, model ve anahtarlar", async () => {
    const api = videoApi();
    renderIn(<NewEpisodeForm video projectId="p2" cardOptions={[{ id: "evliya", name: "Evliya" }, { id: "mira", name: "Mira" }]} />);
    fireEvent.click(field("motionMode-mixed"));
    fireEvent.change(field("videoPreset"), { target: { value: "tiktok" } });
    fill({ topic: "Galata Kulesi", lang: "en", minutes: "5", tier: "premium", voiceId: "", budgetUsd: "3", stylePack: "noir", styleHint: "sıcak ışık", series: "Kuleler" });
    fireEvent.click(screen.getByRole("radio", { name: new RegExp(tr("form.chars.ready")) }));
    for (const name of ["Evliya", "Mira"]) fireEvent.click(screen.getByLabelText(name));
    await waitFor(() => expect(screen.getByLabelText("Medya sağlayıcısı / modeli").querySelectorAll("option").length).toBeGreaterThan(1));
    fireEvent.change(screen.getByLabelText("Medya sağlayıcısı / modeli"), { target: { value: "fal:kling" } });
    for (const name of ["music", "realism"]) fireEvent.click(named(name));
    const old = await oldTopic(api);

    panel();
    advanced();
    type("Ne anlatılsın?", "Galata Kulesi");
    fireEvent.click(radio("5 dk"));
    fireEvent.click(button(/^Evliya/));
    fireEvent.click(button(/^Mira/));
    type("Nerede yayınlanacak?", "tiktok");
    type("Dil", "en");
    type("Kalite", "premium");
    type("Ses", "");
    type("Harcama sınırı ($)", "3");
    type("Stil notu", "sıcak ışık");
    type("Seri", "Kuleler");
    fireEvent.click(button("Değiştir"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Kara film/ }));
    fireEvent.click(button("Bu stili kullan"));
    await waitFor(() => expect(screen.getAllByRole("option", { name: "Kling" }).length).toBeGreaterThan(0));
    type("Hareketli çekimi yapan model", "fal:kling");
    fireEvent.click(toggle("Müzik"));
    fireEvent.click(toggle("Gerçeğe bakarak çiz"));
    const body = await send(api);
    expect(shared(body)).toEqual(old);
    expect(body).toMatchObject({ look: "animation", motionMode: "mixed", videoPreset: "tiktok", vertical: true, short: false, cardCharacters: ["evliya", "mira"], providerId: "fal:kling" });
    // Yalnız varsayılandan farklı olan yeni alanlar gider.
    for (const key of ["motionBrief", "aiClipRatio", "aspect", "fallbackProviderIds", "sceneImages"]) expect(body).not.toHaveProperty(key);
  });

  it("bir konu, Çizgi: anlatan, kadro, çizgi ve çizgi videonun anahtarları", async () => {
    const api = videoApi();
    renderIn(<NewEpisodeForm video initialVideoInput={{ episodeId: "eski", preset: "youtube", characterIds: [DRAWN(1), DRAWN(2)] }} />);
    fill({ topic: "Kahvehaneler", minutes: "3", lineStyle: "sketch" });
    for (const name of ["sideViews", "world", "reverseViews", "sfx"]) fireEvent.click(named(name));
    const old = await oldTopic(api);

    panel({ project: undefined });
    type("Ne anlatılsın?", "Kahvehaneler");
    advanced();
    fireEvent.click(radio("3 dk"));
    fireEvent.click(radio(/^Çizgi/));
    fireEvent.click(button(/^Evliya/));
    fireEvent.click(button(/^Kedi/));
    type("Anlatan kim?", "evliya");
    type("Çizgi", "sketch");
    for (const name of ["Yürürken yandan çiz", "3D sahne", "Aynı odayı iki yönden göster", "Ses efektleri"]) fireEvent.click(toggle(name));
    const body = await send(api);
    expect(shared(body)).toEqual(old);
    expect(body).toMatchObject({ look: "drawing", motionMode: "vector", presenter: DRAWN(1), bankCast: [DRAWN(2)], sfx: false, reverseViews: false, setDressing: true, world: true, sideViews: true });
    expect(body).not.toHaveProperty("projectId");
  });

  it("bir konu, Gerçekçi: her çekim hareketli ve gerçekçi stil", async () => {
    const api = videoApi();
    renderIn(<NewEpisodeForm video />);
    fill({ topic: "İpek Yolu", minutes: "1", stylePack: "photoreal-cinematic" });
    // Eski formda altyazı kapalı geliyordu; panelde açık gelir (tasarım).
    fireEvent.click(named("captions"));
    const old = await oldTopic(api);
    panel({ project: undefined });
    type("Ne anlatılsın?", "İpek Yolu");
    fireEvent.click(radio(/^Gerçekçi/));
    const body = await send(api);
    expect(shared(body)).toEqual(old);
    expect(body).toMatchObject({ look: "realistic", motionMode: "animated", qa: true });
  });

  it("kendi çekimlerim", async () => {
    const api = videoApi();
    renderIn(<FootageForm projectId="p2" />);
    await addFiles(file("yol.mp4"), file("ev.jpg", "image/jpeg"));
    fill({ topic: "Kahve günü", texts: "Bir\nİki", sec: "45", lang: "en", budgetUsd: "2" });
    for (const name of ["narration", "music"]) fireEvent.click(named(name));
    await act(async () => { fireEvent.submit(document.querySelector("form")!); });
    const old = api.creates.pop()!;
    cleanup();

    panel();
    fireEvent.click(radio("Kendi çekimlerim"));
    expect(button("Kurguyu hazırla").disabled).toBe(true);
    advanced();
    expect(screen.getByText("Önce çekimlerini ekle.")).toBeTruthy();
    await addFiles(file("yol.mp4"), file("ev.jpg", "image/jpeg"));
    await waitFor(() => expect(screen.getAllByText("yüklendi")).toHaveLength(2));
    type("Ne anlatsın?", "Kahve günü");
    fireEvent.click(radio("Başka"));
    type("Süre (saniye)", "45");
    type("Ekrana yazılacaklar", "Bir\nİki");
    type("Dil", "en");
    type("Harcama sınırı ($)", "2");
    fireEvent.click(toggle("Sesle anlat"));
    fireEvent.click(toggle("Müzik"));
    expect(await send(api, "Kurguyu hazırla")).toEqual(old);
  });

  it("YouTube videosu", async () => {
    const api = videoApi();
    renderIn(<YoutubeForm projectId="p2" />);
    fill({ url: "https://youtu.be/dQw4w9WgXcQ", topic: "para konuşulan yerler", count: "4", minSec: "25", maxSec: "50", lang: "de" });
    fireEvent.click(named("rights"));
    fireEvent.click(named("captions"));
    fireEvent.click(named("transcribe"));
    await act(async () => { fireEvent.submit(document.querySelector("form")!); });
    const old = api.creates.pop()!;
    cleanup();

    panel();
    fireEvent.click(radio("YouTube videosu"));
    type("Videonun adresi", "https://youtu.be/dQw4w9WgXcQ");
    advanced();
    // Haklar kutusu işaretlenmeden düğme çalışmaz ve nedeni yazar.
    expect(button("Videoyu incele").disabled).toBe(true);
    expect(screen.getByText("Önce kullanma hakkın olduğunu işaretle.")).toBeTruthy();
    fireEvent.click(toggle("Bu videoyu kullanma hakkım var"));
    type("Kaç Short önerilsin?", "4");
    type("Neye baksın?", "para konuşulan yerler");
    type("En kısa (saniye)", "25");
    type("En uzun (saniye)", "50");
    type("Dil", "de");
    fireEvent.click(toggle("Altyazı"));
    fireEvent.click(toggle("Konuşmaları yazıya dök"));
    expect(await send(api, "Videoyu incele")).toEqual(old);
    // Adres değişince onay yeniden istenir; işaret taslakta saklanmaz.
    type("Videonun adresi", "https://youtu.be/baska");
    expect(button("Videoyu incele").disabled).toBe(true);
    expect(localStorage.getItem("ys.draft.video.p2")).not.toContain("rights");
  });

  it("yazı ve grafik", async () => {
    const api = videoApi({ upload: () => json({ key: "uploads/footage/logo.png" }) });
    renderIn(<MotionForm projectId="p2" />);
    await addFiles(file("logo.png", "image/png"));
    fill({ topic: "Yeni ürün", sec: "60", aspect: "vertical", colors: "#2563EB, kırmızı #f59e0b" });
    fireEvent.click(document.querySelector('section input[type="checkbox"]:not([name])')!);
    fill({ voiceId: "" });
    fireEvent.click(named("sfx"));
    await act(async () => { fireEvent.submit(document.querySelector("form")!); });
    const old = api.creates.pop()!;
    cleanup();

    panel();
    fireEvent.click(radio("Yazı ve grafik"));
    expect(screen.getByText("Önce filmin ne anlatacağını yaz.")).toBeTruthy();
    advanced();
    await addFiles(file("logo.png", "image/png"));
    await waitFor(() => expect(screen.getByText("yüklendi")).toBeTruthy());
    type("Film ne anlatsın?", "Yeni ürün");
    fireEvent.click(radio("60 sn"));
    fireEvent.click(radio("Dikey"));
    type("Renklerin", "#2563EB, kırmızı #f59e0b");
    expect(screen.getAllByRole("img").map((swatch) => swatch.getAttribute("aria-label"))).toEqual(["#2563eb", "#f59e0b"]);
    expect(screen.queryByLabelText("Ses")).toBeNull();
    fireEvent.click(toggle("Sesle anlat"));
    type("Ses", "");
    fireEvent.click(toggle("Ses efektleri"));
    expect(await send(api, "Filmi planla")).toEqual(old);
  });
});

describe("Video paneli: bir konu", () => {
  it("projenin varsayılanları dolar; değişen alan 'Projeden farklı' yazar ve geri döner", async () => {
    const api = videoApi();
    panel({ project: "p1" });
    expect(screen.getByRole("region", { name: "Video yap" })).toBeTruthy();
    advanced();
    expect(screen.getByText("Stil projeden geldi")).toBeTruthy();
    // Silinmiş varsayılan karakter seçime girmez.
    expect(button(/^Evliya/).getAttribute("aria-pressed")).toBe("true");
    expect(valueOf("Dil")).toBe("en");
    expect(valueOf("Ses")).toBe("");
    expect(isOn(radio("Dikey"))).toBe(true);
    expect(valueOf("Nerede yayınlanacak?")).toBe("youtube-shorts");
    expect(screen.queryByText(/^Projeden farklı/)).toBeNull();
    type("Dil", "de");
    fireEvent.click(radio("Yatay"));
    expect(screen.getByText("Projeden farklı: dil ve biçim")).toBeTruthy();
    fireEvent.click(radio(/^Gerçekçi/));
    expect(screen.getByText("Projeden farklı: görünüm, stil, dil ve biçim")).toBeTruthy();
    fireEvent.click(button("Projenin ayarına dön"));
    expect(screen.queryByText(/^Projeden farklı/)).toBeNull();
    type("Ne anlatılsın?", "Rüya");
    expect(await send(api)).toMatchObject({ lang: "en", vertical: true, videoPreset: "youtube-shorts", short: false, stylePack: "flat-explainer", look: "animation", projectId: "p1" });
    // Yalnız dil değiştiyse biçim ve stil yerinde kalır.
    type("Dil", "de");
    fireEvent.click(button("Projenin ayarına dön"));
    expect(valueOf("Dil")).toBe("en");
  });

  it("kare projede biçim listesinde Kare de vardır ve ayrı alanla gider", async () => {
    const api = videoApi();
    panel({ project: "p3" });
    advanced();
    expect(isOn(radio("Kare"))).toBe(true);
    expect(isOn(radio(/^Gerçekçi/))).toBe(true);
    type("Ne anlatılsın?", "Kare video");
    expect(await send(api)).toMatchObject({ aspect: "1:1", vertical: false, videoPreset: "youtube", stylePack: "photoreal-cinematic" });
    // Yayın yeri biçimi birlikte getirir.
    type("Nerede yayınlanacak?", "tiktok");
    expect(isOn(radio("Dikey"))).toBe(true);
    type("Nerede yayınlanacak?", "youtube");
    expect(isOn(radio("Yatay"))).toBe(true);
    // Yazı ve grafik kare çekilmez: kare projede yatay gelir.
    fireEvent.click(radio("Kare"));
    fireEvent.click(radio("Yazı ve grafik"));
    expect(screen.queryByRole("radio", { name: "Kare" })).toBeNull();
    expect(isOn(radio("Yatay"))).toBe(true);
  });

  it("ana düğme eksik alanda kapalıdır ve nedenini yazar", () => {
    videoApi();
    panel();
    const why = () => screen.getByRole("region").querySelector("[data-part=panel-alti]")!.textContent;
    expect(button(start).disabled).toBe(true);
    expect(why()).toContain("Önce ne anlatılsın, onu yaz.");
    type("Ne anlatılsın?", "Gökyüzü");
    expect(button(start).disabled).toBe(false);
    for (const wrong of ["", "0,5", "0.5", "21"]) {
      type("Başka süre (dakika)", wrong);
      expect(why()).toContain("Süre 1 ile 20 dakika arasında olmalı.");
    }
    type("Başka süre (dakika)", "2.5");
    expect(screen.getAllByRole("radio", { name: /dk$/ }).some(isOn)).toBe(false);
    fireEvent.click(radio(/^Çizgi/));
    fireEvent.click(button(/^Evliya/));
    fireEvent.click(button(/^Dede/));
    expect(why()).toContain("Seçtiğin karakterler farklı stillerde çizilmiş");
    fireEvent.click(button(/^Dede/));
    expect(screen.getByText("Stil seçtiğin karakterlerden gelir")).toBeTruthy();
    fireEvent.click(button("Değiştir"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Benim stilim" }));
    fireEvent.click(button("Bu stili kullan"));
    expect(why()).toContain("Çizgi karakterler kendi stilinle birlikte kullanılamaz");
    fireEvent.click(button("Senaryo seçsin"));
    expect(button(start).disabled).toBe(false);
  });

  it("§7.8: ana resmi çizilen ya da kurulamayan karakter seçiliyken düğme kapalı; çıkarınca açılır", () => {
    videoApi();
    const [evliya] = people;
    const { rerender } = panel({ characters: [{ ...evliya!, drawn: undefined, usable: false, state: "preparing" }, people[1]!] });
    void rerender;
    type("Ne anlatılsın?", "Galata");
    fireEvent.click(button(/^Evliya/));
    expect(button(start).disabled).toBe(true);
    expect(screen.getByText("Evliya için ana resim çiziliyor.")).toBeTruthy();
    fireEvent.click(button(/^Evliya/));
    expect(button(start).disabled).toBe(false);
    cleanup();
    panel({ project: "p1", characters: [{ ...evliya!, drawn: undefined, usable: false, state: "failed" }, { ...people[1]!, state: "incomplete" }] });
    type("Ne anlatılsın?", "Galata");
    expect(screen.getByText("Evliya şu an kullanılamıyor; çıkar ya da tamamla.")).toBeTruthy();
    fireEvent.click(button("Nedenini gör"));
    expect(router.push).toHaveBeenCalledWith("/characters/evliya/build?return=video&project=p1&pick=evliya");
    fireEvent.click(button("Yeni"));
    expect(router.push).toHaveBeenLastCalledWith("/create/character?return=video&project=p1");
    cleanup();
    panel({ project: undefined });
    fireEvent.click(button("Yeni"));
    expect(router.push).toHaveBeenLastCalledWith("/create/character?return=video");
  });

  it("karakter kutuları: görünüme uyanlar; öbür görünümün seçimi korunur; fazlası pencerede", async () => {
    const api = videoApi();
    const many = [...people, ...["Ali", "Veli", "Can"].map((name, i) => ({ id: name.toLowerCase(), name, state: "ready" as const, usable: true, order: 10 + i }))];
    panel({ project: "p1", characters: many });
    const group = () => within(screen.getAllByRole("group", { name: "Karakterler" })[0]!);
    // Yalnız çizgi çizimi olan (Kedi, Dede) Animasyon'da yok; "Senaryo seçsin" ve "Yeni" ile beş düğme.
    expect(group().getAllByRole("button").map((box) => box.textContent)).toEqual(["Evliya", "Mira", "AAli", "Senaryo seçsin", "+Yeni"]);
    expect(button("Senaryo seçsin").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button("Bütün karakterler (5)"));
    const dialog = screen.getByRole("dialog", { name: "Karakter seç" });
    for (const name of [/Can$/, /Veli$/, /Ali$/]) fireEvent.click(within(dialog).getAllByRole("button", { name }).at(-1)!);
    expect(within(dialog).getByText("En çok 4 karakter seçebilirsin")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Kapat" }));
    fireEvent.click(radio(/^Çizgi/));
    // Çizgi'de yalnız çizimi olanlar; önce seçili Evliya.
    expect(group().getAllByRole("button").map((box) => box.textContent)).toEqual(["Evliya", "Kedi", "Dede", "Senaryo seçsin", "+Yeni"]);
    fireEvent.click(button(/^Evliya/));
    type("Ne anlatılsın?", "Kadro");
    expect(await send(api)).not.toHaveProperty("bankCast");
    fireEvent.click(radio(/^Animasyon/));
    expect(await send(api)).toMatchObject({ cardCharacters: ["can", "veli", "ali"] });
    cleanup();
    panel({ characters: [people[1]!] });
    fireEvent.click(radio(/^Çizgi/));
    expect(screen.getByText("Çizgi çizimi olan karakterin yok; kişileri senaryo seçer.")).toBeTruthy();
  });

  it("hazır resim videoda sahne olur: resim ve notu istekte `sceneImages` olarak gider", async () => {
    const api = videoApi({ gallery: [{ id: ITEM(1), key: `gallery/blobs/${"1".repeat(64)}.png`, media: "image", title: "Rüya" }, { id: ITEM(2), key: `gallery/blobs/${"2".repeat(64)}.png`, media: "image" }] });
    panel();
    type("Ne anlatılsın?", "Evliya'nın rüyası");
    fireEvent.click(button("Hazır resmini sahne yap"));
    fireEvent.click(button("Kütüphaneden seç"));
    fireEvent.click(await screen.findByRole("button", { name: "Rüya resmini seç" }));
    fireEvent.click(button("Adsız resim resmini seç"));
    fireEvent.click(button("Seçilenleri ekle"));
    type("Rüya nerede çıksın?", "  rüya sahnesinde ");
    expect(screen.getByLabelText("Adsız resim nerede çıksın?")).toBeTruthy();
    expect(await send(api)).toMatchObject({ sceneImages: [{ itemId: ITEM(1), note: "rüya sahnesinde" }, { itemId: ITEM(2) }] });
    // Taslakta resmin yalnız galeri kimliği durur.
    expect(JSON.parse(localStorage.getItem("ys.draft.video.p2")!).refs).toEqual([ITEM(1), ITEM(2)]);
  });

  it("seri adı eşleşince ayarlar son bölümden dolar; seri projeden önce gelir ve yazmaya devam etmek seçimi ezmez", () => {
    videoApi();
    panel({ project: "p1" });
    expect(screen.getByText("Aynı seri adındaki videolar aynı görünümü kullanır.")).toBeTruthy();
    type("Seri", "osmanlı  sırları");
    expect(screen.getByText("Seriden geldi: ayarlar son bölümden dolduruldu.")).toBeTruthy();
    expect(screen.getByText("Stil seriden geldi")).toBeTruthy();
    expect(screen.queryByText(/^Projeden farklı/)).toBeNull();
    expect(valueOf("Başka süre (dakika)")).toBe("4");
    expect(valueOf("Kalite")).toBe("premium");
    expect(valueOf("Harcama sınırı ($)")).toBe("7");
    // Listede olmayan dil ve ses de görünür.
    expect(valueOf("Dil")).toBe("pl");
    expect(valueOf("Ses")).toBe("ozel-ses");
    type("Kalite", "economy");
    type("Seri", "Osmanlı Sırları");
    expect(valueOf("Kalite")).toBe("economy");
    // Çizgi serinin yüzü kendiliğinden seçilir, kendi stili gelir.
    type("Seri", "Bilim Kısa");
    expect(isOn(radio(/^Çizgi/))).toBe(true);
    expect(button(/^Kedi/).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Benim stilim")).toBeTruthy();
    expect(valueOf("Harcama sınırı ($)")).toBe("");
  });

  it("Animasyon'dayken gerçekçi stil seçilince görünüm Gerçekçi'ye geçer ve söylenir; konuya göre stil yalnız ötekilerde", () => {
    videoApi();
    panel();
    fireEvent.click(button("Değiştir"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Gerçekçi" }));
    const cards = within(screen.getByRole("group", { name: "Stiller" })).getAllByRole("button");
    fireEvent.click(cards[0]!);
    fireEvent.click(button("Bu stili kullan"));
    expect(isOn(radio(/^Gerçekçi/))).toBe(true);
    expect(screen.getByText("Bu stil gerçekçi görünüm ister, değiştirdim.")).toBeTruthy();
    fireEvent.click(button("Değiştir"));
    expect(screen.queryByRole("button", { name: "Stili konuya göre sen seç" })).toBeNull();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Kapat" }));
    fireEvent.click(radio(/^Animasyon/));
    expect(screen.queryByText("Bu stil gerçekçi görünüm ister, değiştirdim.")).toBeNull();
    fireEvent.click(button("Değiştir"));
    fireEvent.click(button("Stili konuya göre sen seç"));
    expect(screen.getByText("Konuya göre seçilecek")).toBeTruthy();
  });

  it("Gelişmiş: modeller, yedek, payı ve kare denetimi; özet seçilen modeli söyler", async () => {
    const api = videoApi();
    panel();
    type("Ne anlatılsın?", "Modeller");
    expect(screen.getByText("Model otomatik")).toBeTruthy();
    advanced();
    await waitFor(() => expect(screen.getAllByRole("option", { name: "Kling" }).length).toBeGreaterThan(0));
    type("Hareketli çekimi yapan model", "fal:kling");
    type("Olmazsa denenecek", "fal:veo");
    type("Çekimleri planlayan model", "claude-haiku-5-5");
    type("Önemli anların payı", "0.5");
    advanced();
    expect(screen.getByText("Model: fal:kling")).toBeTruthy();
    advanced();
    fireEvent.click(toggle("Kareleri denetle"));
    fireEvent.click(toggle("Dikey Short da çıkar"));
    expect(await send(api)).toMatchObject({ providerId: "fal:kling", fallbackProviderIds: ["fal:veo"], agentModels: { director: "claude-haiku-5-5" }, aiClipRatio: 0.5, qa: false, short: false });
    // Çizgi'de klip modeli gösterilmez ve gönderilmez; plan modeli çizgi yönetmenine gider.
    fireEvent.click(radio(/^Çizgi/));
    expect(screen.queryByLabelText("Hareketli çekimi yapan model")).toBeNull();
    fireEvent.click(toggle("Odaları döşe"));
    const body = await send(api);
    expect(body).toMatchObject({ agentModels: { "vector-director": "claude-haiku-5-5" }, setDressing: false });
    for (const key of ["providerId", "fallbackProviderIds", "aiClipRatio"]) expect(body).not.toHaveProperty(key);
    // Karakter seçiliyken ve Gerçekçi'de denetim kapatılamaz, nedeni yazar.
    fireEvent.click(radio(/^Animasyon/));
    fireEvent.click(button(/^Mira/));
    expect((toggle("Kareleri denetle") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/kişi her karede aynı görünsün/)).toBeTruthy();
    expect(await send(api)).toMatchObject({ qa: true });
    fireEvent.click(radio(/^Gerçekçi/));
    expect(screen.getByText(/bozuk el ya da yüz/)).toBeTruthy();
  });

  it("gönderim: çift tık tek video açar; hata tek cümle; sunucu hatasında 'Tekrar dene'", async () => {
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => { finish = resolve; });
    let api = videoApi({ create: async () => { await gate; return json({ id: "v1", workId: "w1", projectId: "p2" }); } });
    const onStarted = vi.fn();
    panel({ onStarted });
    type("Ne anlatılsın?", " Galata ");
    fireEvent.click(button(start));
    fireEvent.click(button(start));
    await act(async () => { finish(); await gate; });
    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1));
    expect(api.creates).toHaveLength(1);
    expect(onStarted).toHaveBeenCalledWith({ id: "w1", projectId: "p2", kind: "video", input: { topic: "Galata" } });
    cleanup();
    const answers = [json({ error: "Konu gerekli" }, 400), json({ error: "Seri bozuk" }, 400), json({}, 500), new Response("bozuk", { status: 500 }), json({ id: "v2" })];
    let calls = 0;
    api = videoApi({ create: () => { calls++; if (calls === 5) throw new Error("ağ"); return answers.shift()!; } });
    panel({ onStarted });
    const press = async (name: string) => { await act(async () => { fireEvent.click(button(name)); }); };
    await press(start);
    // Bilinen sunucu cümlesi sözlükten (İngilizce arayüzde İngilizce) gelir.
    await waitFor(() => expect(screen.getByText(tr("err.topic"))).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Tekrar dene" })).toBeNull();
    await press(start);
    await waitFor(() => expect(screen.getByText("Seri bozuk")).toBeTruthy());
    await press(start);
    await waitFor(() => expect(screen.getByText("Video başlatılamadı.")).toBeTruthy());
    // Alan eksikken "Tekrar dene" istek göndermez.
    type("Ne anlatılsın?", "");
    await press("Tekrar dene");
    expect(calls).toBe(3);
    type("Ne anlatılsın?", " Galata ");
    await press("Tekrar dene");
    await waitFor(() => expect(calls).toBe(4));
    await press("Tekrar dene");
    await waitFor(() => expect(calls).toBe(5));
    await waitFor(() => expect(screen.getByText("Video başlatılamadı.")).toBeTruthy());
    await press("Tekrar dene");
    await waitFor(() => expect(onStarted).toHaveBeenLastCalledWith({ id: "v2", projectId: "", kind: "video", input: { topic: "Galata" } }));
    expect(screen.queryByText("Video başlatılamadı.")).toBeNull();
  });
});

describe("Video paneli: adresle gelen dolgu ve taslak", () => {
  it("dolgu taslağın üstüne bir kez yazılır; karakter ve resim konuya getirir", async () => {
    const api = videoApi();
    localStorage.setItem("ys.draft.video.p2", JSON.stringify({ v: 1, at: new Date().toISOString(), values: { source: "youtube", topic: "Taslak konu", characterIds: ["mira"], sceneRefs: [picture(3), picture(1), { id: "bozuk", image: "x" }] }, refs: [] }));
    const onPrefilled = vi.fn();
    panel({ prefill: { picks: ["evliya"], refs: [picture(1, "Kule")] }, onPrefilled });
    expect(onPrefilled).toHaveBeenCalledTimes(1);
    expect(isOn(radio("Bir konu"))).toBe(true);
    expect(valueOf("Ne anlatılsın?")).toBe("Taslak konu");
    const body = await send(api);
    expect(body).toMatchObject({ cardCharacters: ["mira", "evliya"], sceneImages: [{ itemId: ITEM(3) }, { itemId: ITEM(1) }] });
  });

  it("çizgi çizimiyle gelen karakter Çizgi'yi açar ve anlatan olur; silinmiş karakter söylenir", async () => {
    const api = videoApi();
    panel({ prefill: { values: { topic: "Kedi" }, picks: [DRAWN(2), "yok"] } });
    expect(isOn(radio(/^Çizgi/))).toBe(true);
    expect(screen.getByText("Seçtiğin bir karakter artık yok, seçimden çıkarıldı.")).toBeTruthy();
    expect(await send(api)).toMatchObject({ presenter: DRAWN(2), motionMode: "vector" });
  });

  it("kaynak 'kendi çekimlerim' ise gelen resim dosyalara yüklenir, bir kez", async () => {
    const api = videoApi({ upload: () => json({ key: "uploads/footage/kule.png" }) });
    panel({ prefill: { values: { source: "footage" }, refs: [picture(1, "Kule.png")] } });
    await waitFor(() => expect(screen.getByText("yüklendi")).toBeTruthy());
    fireEvent.click(radio("Bir konu"));
    fireEvent.click(radio("Kendi çekimlerim"));
    await act(async () => {});
    expect(api.uploads).toEqual(["Kule.png"]);
    expect(await send(api, "Kurguyu hazırla")).toMatchObject({ footage: { uploads: [{ key: "uploads/footage/kule.png", name: "Kule.png" }] } });
  });

  it("başlayan videoya giden dosyalar taslaktan düşer, öteki alanlar kalır; hata olursa liste durur", async () => {
    let fail = true;
    let finish!: () => void;
    let gate = Promise.resolve();
    const api = videoApi({ create: async () => { await gate; return fail ? json({ error: "Seri bozuk" }, 400) : json({ id: "v1" }); } });
    panel({ prefill: { values: { source: "footage", topic: "Kahve", files: [{ key: "k1", name: "yol.mp4" }], filmFiles: [{ key: "k2", name: "logo.png" }] } } });
    await act(async () => { fireEvent.click(button("Kurguyu hazırla")); });
    await waitFor(() => expect(screen.getByText("Seri bozuk")).toBeTruthy());
    expect(screen.getByText("yol.mp4")).toBeTruthy();
    fail = false;
    gate = new Promise<void>((resolve) => { finish = resolve; });
    fireEvent.click(button("Kurguyu hazırla"));
    // İstek sürerken eklenen dosya gönderilmedi: listede kalır.
    await addFiles(file("sonra.mp4"));
    await waitFor(() => expect(screen.getByText("sonra.mp4")).toBeTruthy());
    await act(async () => { finish(); await gate; });
    await waitFor(() => expect(screen.queryByText("yol.mp4")).toBeNull());
    expect(screen.getByText("sonra.mp4")).toBeTruthy();
    expect(valueOf("Ne anlatsın?")).toBe("Kahve");
    fireEvent.click(radio("Yazı ve grafik"));
    expect(screen.getByText("logo.png")).toBeTruthy();
    await send(api, "Filmi planla");
    await waitFor(() => expect(screen.queryByText("logo.png")).toBeNull());
    expect(valueOf("Film ne anlatsın?")).toBe("Kahve");
  });

  it("dört kaynak tek taslakta: kaynak değişince ortak alanlar korunur", async () => {
    videoApi();
    panel();
    type("Ne anlatılsın?", "Ortak konu");
    type("Dil", "fr");
    fireEvent.click(radio("Yazı ve grafik"));
    expect(valueOf("Film ne anlatsın?")).toBe("Ortak konu");
    expect(valueOf("Dil")).toBe("fr");
    fireEvent.click(button(/Gelişmiş/));
    cleanup();
    panel();
    expect(isOn(radio("Yazı ve grafik"))).toBe(true);
    // Başka sekmede yazılan taslak uyarılır ve alınır.
    const other = JSON.stringify({ v: 1, at: new Date().toISOString(), values: { source: "youtube", url: "https://youtu.be/x" }, refs: [] });
    localStorage.setItem("ys.draft.video.p2", other);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "ys.draft.video.p2", newValue: other })); });
    fireEvent.click(button("Oradakini getir"));
    expect(valueOf("Videonun adresi")).toBe("https://youtu.be/x");
  });

  it("öteki kaynakların sınırları nedeniyle yazılır", async () => {
    videoApi();
    panel({ prefill: { values: { source: "footage", files: [{ key: "k", name: "a.mp4" }], sec: "10" } } });
    expect(isOn(radio("Başka"))).toBe(true);
    expect(screen.getByText("Süre 15 ile 180 saniye arasında olmalı.")).toBeTruthy();
    fireEvent.click(radio("30 sn"));
    expect(button("Kurguyu hazırla").disabled).toBe(false);
    fireEvent.click(radio("YouTube videosu"));
    expect(screen.getByText("Önce videonun adresini yaz.")).toBeTruthy();
    type("Videonun adresi", "https://youtu.be/x");
    type("Kaç Short önerilsin?", "13");
    expect(screen.getByText("Short sayısı 1 ile 12 arasında olmalı.")).toBeTruthy();
    type("Kaç Short önerilsin?", "3");
    type("En kısa (saniye)", "70");
    expect(screen.getByText(/En kısa süre en uzundan büyük olamaz/)).toBeTruthy();
    type("En kısa (saniye)", "5");
    expect(screen.getByText(/En kısa süre en uzundan büyük olamaz/)).toBeTruthy();
    fireEvent.click(radio("Yazı ve grafik"));
    type("Film ne anlatsın?", "Film");
    fireEvent.click(radio("Başka"));
    type("Süre (saniye)", "5");
    expect(screen.getByText("Süre 10 ile 180 saniye arasında olmalı.")).toBeTruthy();
    type("Süre (saniye)", "12");
    expect(button("Filmi planla").disabled).toBe(false);
  });
});

describe("DosyaAlani", () => {
  const show = (over: Partial<Parameters<typeof DosyaAlani>[0]> = {}) => {
    const onChange = vi.fn(), onBusy = vi.fn();
    renderIn(<DosyaAlani label="Dosyalar" drop="Bırak" hint="İpucu" accept={[".mp4", ".png"]} max={2} files={[]} onChange={onChange} onBusy={onBusy} {...over} />);
    return { onChange, onBusy };
  };

  it("sırayla yükler; tür ve sayı sınırı, sunucu ve ağ hatası dosyanın adıyla yazılır", async () => {
    let turn = 0;
    const api = videoApi({ upload: () => { turn++; if (turn === 1) return json({ error: "bozuk dosya" }, 400); if (turn === 2) throw new Error("ağ yok"); return new Response("x", { status: 413, statusText: "Too Large" }); } });
    const { onChange, onBusy } = show();
    await addFiles(file("a.mp4"), file("b.mp4"), file("c.mp4"), file("d.gif", "image/gif"));
    await waitFor(() => expect(onBusy.mock.calls.flat()).toEqual([1, -1]));
    expect(api.uploads).toEqual(["a.mp4", "b.mp4"]);
    expect(screen.getByRole("alert").textContent).toContain("a.mp4: bozuk dosya");
    expect(screen.getByRole("alert").textContent).toContain("b.mp4: ağ yok");
    expect(screen.getByRole("alert").textContent).toContain("En çok 2 dosya eklenebilir");
    expect(screen.getByRole("alert").textContent).toContain("d.gif eklenmedi");
    expect(onChange).not.toHaveBeenCalled();
    await addFiles(file("e.mp4", ""));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("e.mp4: Too Large"));
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject("düz")));
    await addFiles(file("f.mp4"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("f.mp4: düz"));
    // Boş seçim bir şey başlatmaz.
    onBusy.mockClear();
    await addFiles();
    expect(onBusy).not.toHaveBeenCalled();
  });

  it("bırakılan dosya yüklenir; yüklenirken satırı görünür; çıkarılan dosya listeden gider", async () => {
    let release!: () => void;
    videoApi({ upload: () => new Promise<Response>((resolve) => { release = () => resolve(json({ key: "yeni" })); }) });
    const { onChange } = show({ files: [{ key: "eski", name: "eski.mp4" }] });
    expect(screen.getByText("1 / 2")).toBeTruthy();
    const drop = button("Bırak");
    fireEvent.dragOver(drop);
    expect(drop.className).toContain("bg-kit-selected");
    fireEvent.dragLeave(drop);
    expect(drop.className).not.toContain("bg-kit-selected");
    const clicked = vi.spyOn(fileInput(), "click").mockImplementation(() => {});
    fireEvent.click(drop);
    expect(clicked).toHaveBeenCalled();
    await act(async () => { fireEvent.drop(drop, { dataTransfer: { files: [file("yeni.png", "image/png")] } }); });
    expect(screen.getByText("yükleniyor")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bırak" })).toBeNull();
    // Yükleme sürerken çıkarılan dosya, yükleme bitince geri gelmez.
    fireEvent.click(button("eski.mp4 dosyasını çıkar"));
    expect(onChange).toHaveBeenLastCalledWith([]);
    await act(async () => { release(); });
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
  });

  it("Kütüphane'den resim: indirilip yüklenir, aynı resim iki kez eklenmez, alınamayan söylenir", async () => {
    const row = (n: number, title?: string) => ({ id: ITEM(n), key: `gallery/blobs/${String(n).repeat(64)}.png`, media: "image", ...(title ? { title } : {}) });
    const api = videoApi({ upload: () => json({ key: "k" }), gallery: [row(1, "Kule.png"), row(9), row(2)] });
    const { onChange } = show({ library: true, project: "p2", files: [{ key: "x", name: "kule.png", gallery: ITEM(1) }], max: 5, incoming: [picture(1), picture(2)], onIncomingTaken: vi.fn() });
    // Listede olan (1) yeniden yüklenmez, adsız resmin adı kimliğidir.
    await waitFor(() => expect(onChange).toHaveBeenCalledWith([{ key: "x", name: "kule.png", gallery: ITEM(1) }, { key: "k", name: `${ITEM(2)}.png`, gallery: ITEM(2) }]));
    expect(api.uploads).toEqual([`${ITEM(2)}.png`]);
    fireEvent.click(button("Kütüphaneden resim seç"));
    const dialog = screen.getByRole("dialog", { name: "Kütüphaneden resim seç" });
    await waitFor(() => expect(within(dialog).getAllByRole("button", { name: /resmini seç$/ })).toHaveLength(2));
    fireEvent.click(within(dialog).getAllByRole("button", { name: /resmini seç$/ })[0]!);
    fireEvent.click(within(dialog).getByRole("button", { name: "Seçilenleri ekle" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(`${ITEM(9)}.png: Resim kütüphaneden alınamadı.`));
    fireEvent.click(button("Kütüphaneden resim seç"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Kapat" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("panelde yükleme sürerken ana düğme bekler", async () => {
    let release!: () => void;
    videoApi({ upload: () => new Promise<Response>((resolve) => { release = () => resolve(json({ key: "k" })); }) });
    panel({ prefill: { values: { source: "motion", topic: "Film" } } });
    await addFiles(file("logo.png", "image/png"));
    expect(screen.getByText("Yükleme bitince başlayabilirsin.")).toBeTruthy();
    await act(async () => { release(); });
    await waitFor(() => expect(button("Filmi planla").disabled).toBe(false));
    fireEvent.click(radio("Kendi çekimlerim"));
    await addFiles(file("yol.mp4"));
    expect(screen.getByText("Yükleme bitince başlayabilirsin.")).toBeTruthy();
    await act(async () => { release(); });
  });
});
